import mongoose from 'mongoose';
import {
  ErrorCode,
  type GameReport,
  type OptionDistribution,
  type ReportPlayerOutcome,
  type ReportPlayerRow,
  type ReportQuestionRow,
} from '@ps04/contracts';
import { AppError } from '../middleware/error.js';
import { GameModel } from '../models/game.js';
import { PlayerModel } from '../models/player.js';
import { COMPLETED_REPORT_CACHE_TTL_MS, backendCache } from './cache.js';
import type { CompletedRoundSummary, PlayerAnswerOutcomeRecord } from './checkpoints.js';

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function sanitizeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  // Prevent CSV formula injection in Excel / Google Sheets / LibreOffice Calc
  const formulaSafe = /^\s*[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const needsQuotes = /[",\n\r]/.test(formulaSafe) || formulaSafe !== str;
  if (!needsQuotes) {
    return formulaSafe;
  }
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export async function getGameReport(hostId: string, gameId: string): Promise<GameReport> {
  if (!mongoose.isValidObjectId(gameId)) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Game report not found');
  }

  const cacheKey = `reports:game:${gameId}:${hostId}`;
  const cached = backendCache.get<GameReport>(cacheKey);
  if (cached) {
    return cached;
  }

  const game = await GameModel.findById(gameId).lean();
  if (!game) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Game report not found');
  }

  if (String(game.hostId) !== hostId) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'You do not own this game report');
  }

  if (game.active && game.status === 'ACTIVE') {
    throw new AppError(
      409,
      ErrorCode.REPORT_NOT_READY,
      'Report is not available while the game is still active',
    );
  }

  const roundsByIndex = new Map<number, CompletedRoundSummary>();
  for (const rawRound of game.completedRounds) {
    const r = rawRound as CompletedRoundSummary;
    if (typeof r?.questionIndex === 'number') {
      roundsByIndex.set(r.questionIndex, r);
    }
  }

  const snapshotQuestions = game.quizSnapshot.questions;
  const questions: ReportQuestionRow[] = snapshotQuestions.map((q, index) => {
    const round = roundsByIndex.get(index);
    const eligibleCount = round?.eligibleCount ?? 0;
    const answeredCount = round?.answeredCount ?? 0;
    const correctCount = q.type === 'POLL' ? 0 : (round?.correctCount ?? 0);
    const accuracy =
      q.type === 'POLL' || eligibleCount === 0
        ? 0
        : roundToOneDecimal((correctCount / eligibleCount) * 100);

    const distribution: OptionDistribution[] = round?.distribution
      ? round.distribution
      : q.options.map((opt) => ({
          optionId: opt.id,
          text: opt.text,
          count: 0,
          isCorrect: opt.isCorrect,
        }));

    return {
      questionIndex: index,
      questionId: q.id,
      type: q.type,
      text: q.text,
      multiplier: q.multiplier as 0 | 1 | 2,
      eligibleCount,
      answeredCount,
      correctCount,
      accuracy,
      distribution,
    };
  });

  // Hardest 3 scored questions with eligible players; quiz order tie-break; polls excluded
  const hardestQuestions = questions
    .filter((q) => q.type !== 'POLL' && q.multiplier !== 0 && q.eligibleCount > 0)
    .sort((a, b) => {
      if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
      return a.questionIndex - b.questionIndex;
    })
    .slice(0, 3);

  const playerDocs = await PlayerModel.find({ gameId: game._id, kicked: false })
    .select('_id nickname score totalResponseMs answers')
    .sort({ score: -1, totalResponseMs: 1, joinedAt: 1 })
    .lean();

  const players: ReportPlayerRow[] = playerDocs.map((p, idx) => {
    const answersByIndex = new Map<number, PlayerAnswerOutcomeRecord>();
    for (const rawAns of p.answers) {
      const a = rawAns as PlayerAnswerOutcomeRecord;
      if (typeof a?.questionIndex === 'number') {
        answersByIndex.set(a.questionIndex, a);
      }
    }

    const outcomes: ReportPlayerOutcome[] = snapshotQuestions.map((q, qIdx) => {
      const ans = answersByIndex.get(qIdx);
      if (!ans) {
        return {
          questionIndex: qIdx,
          correct: q.type === 'POLL' ? null : false,
          points: 0,
          responseMs: 0,
          answered: false,
        };
      }
      return {
        questionIndex: qIdx,
        correct: ans.correct ?? null,
        points: ans.points ?? 0,
        responseMs: ans.responseMs ?? 0,
        answered: true,
      };
    });

    return {
      playerId: String(p._id),
      nickname: p.nickname,
      rank: idx + 1,
      score: p.score,
      totalResponseMs: p.totalResponseMs,
      outcomes,
    };
  });

  const totalPlayers = players.length;
  const averageScore =
    totalPlayers > 0
      ? roundToOneDecimal(players.reduce((sum, p) => sum + p.score, 0) / totalPlayers)
      : 0;

  const scoredCompleted = questions.filter(
    (q) => q.type !== 'POLL' && q.multiplier !== 0 && q.eligibleCount > 0,
  );
  const totalEligibleSlots = scoredCompleted.reduce((sum, q) => sum + q.eligibleCount, 0);
  const totalCorrectSlots = scoredCompleted.reduce((sum, q) => sum + q.correctCount, 0);
  const overallAccuracy =
    totalEligibleSlots > 0 ? roundToOneDecimal((totalCorrectSlots / totalEligibleSlots) * 100) : 0;

  const partialReport =
    game.status === 'INTERRUPTED' ||
    game.endReason === 'HOST_ENDED_EARLY' ||
    game.endReason === 'HOST_DISCONNECTED_TIMEOUT' ||
    game.endReason === 'SERVER_RESTART' ||
    roundsByIndex.size < snapshotQuestions.length;

  const report: GameReport = {
    game: {
      id: String(game._id),
      pin: game.pin,
      quizId: game.quizSnapshot.quizId,
      title: game.quizSnapshot.title,
      subject: game.quizSnapshot.subject ?? 'General',
      status: game.status,
      endReason: game.endReason ?? null,
      partialReport,
      startedAt: game.startedAt ? game.startedAt.toISOString() : null,
      endedAt: game.endedAt ? game.endedAt.toISOString() : null,
    },
    summary: {
      totalPlayers,
      totalQuestions: snapshotQuestions.length,
      completedQuestions: roundsByIndex.size,
      averageScore,
      overallAccuracy,
    },
    questions,
    hardestQuestions,
    players,
  };

  backendCache.set(cacheKey, report, COMPLETED_REPORT_CACHE_TTL_MS);
  return report;
}

export function formatGameReportCsv(report: GameReport): string {
  const headers = [
    'Rank',
    'Nickname',
    'Total Score',
    'Question #',
    'Question Type',
    'Question Text',
    'Answered',
    'Correct',
    'Points',
    'Response Time (ms)',
  ];

  const rows: string[] = [headers.map(sanitizeCsvCell).join(',')];

  for (const player of report.players) {
    for (const q of report.questions) {
      const outcome = player.outcomes.find((o) => o.questionIndex === q.questionIndex);
      const correctLabel =
        q.type === 'POLL'
          ? 'POLL'
          : outcome?.answered
            ? outcome.correct
              ? 'YES'
              : 'NO'
            : 'NO_ANSWER';

      const cells = [
        player.rank,
        player.nickname,
        player.score,
        q.questionIndex + 1,
        q.type,
        q.text,
        outcome?.answered ? 'YES' : 'NO',
        correctLabel,
        outcome?.points ?? 0,
        outcome?.responseMs ?? 0,
      ];
      rows.push(cells.map(sanitizeCsvCell).join(','));
    }
  }

  return `${rows.join('\r\n')}\r\n`;
}

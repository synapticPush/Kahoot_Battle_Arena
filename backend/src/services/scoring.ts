import {
  normalizeTypedAnswer,
  type LeaderboardEntry,
  type OptionDistribution,
  type Question,
} from '@ps04/contracts';

export const MAX_HALF_RTT_MS = 250;
export const MAX_STREAK_BONUS = 500;
export const STREAK_BONUS_STEP = 100;

export interface RawAnswerSubmission {
  optionIds?: string[];
  text?: string;
}

export interface GradedAnswerOutcome {
  correct: boolean | null;
  points: number;
  basePoints: number;
  streakBonus: number;
  nextStreak: number;
  normalizedOptionIds: string[];
  normalizedText: string | null;
}

export interface RankablePlayer {
  playerId: string;
  nickname: string;
  score: number;
  totalResponseMs: number;
  joinOrder: number;
  streak: number;
  correctCount?: number;
  accuracy?: number;
  averageResponseMs?: number;
}

export function estimateMedianRttMs(samplesMs: number[]): number {
  const valid = samplesMs
    .filter((sample) => Number.isFinite(sample) && sample >= 0)
    .sort((a, b) => a - b);

  if (valid.length === 0) {
    return 0;
  }

  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) {
    return valid[mid]!;
  }
  return (valid[mid - 1]! + valid[mid]!) / 2;
}

export function computeAdjustedResponseMs(
  serverElapsedMs: number,
  timeLimitMs: number,
  rttMs = 0,
): number {
  const halfRtt = Math.min(Math.max(0, rttMs) / 2, MAX_HALF_RTT_MS);
  const adjusted = serverElapsedMs - halfRtt;
  return Math.max(0, Math.min(timeLimitMs, adjusted));
}

function computeStreakBonus(streak: number): number {
  if (streak < 2) {
    return 0;
  }
  return Math.min(STREAK_BONUS_STEP * (streak - 1), MAX_STREAK_BONUS);
}

export function gradeAnswer(
  question: Question,
  submission: RawAnswerSubmission,
  responseMs: number,
  previousStreak: number,
): GradedAnswerOutcome {
  const timeLimitMs = question.timeLimitSec * 1000;
  const clampedResponseMs = Math.max(0, Math.min(timeLimitMs, responseMs));
  const validOptionSet = new Set(question.options.map((opt) => opt.id));
  const normalizedOptionIds = Array.from(
    new Set((submission.optionIds ?? []).filter((id) => validOptionSet.has(id))),
  ).sort();
  const normalizedText =
    submission.text !== undefined ? normalizeTypedAnswer(submission.text) : null;

  if (question.type === 'POLL') {
    return {
      correct: null,
      points: 0,
      basePoints: 0,
      streakBonus: 0,
      nextStreak: previousStreak,
      normalizedOptionIds: normalizedOptionIds.slice(0, 1),
      normalizedText: null,
    };
  }

  let isCorrect = false;
  let partialFactor = 0;

  if (question.type === 'MCQ' || question.type === 'TRUE_FALSE') {
    const selected = normalizedOptionIds[0];
    const correctOption = question.options.find((opt) => opt.isCorrect);
    isCorrect =
      normalizedOptionIds.length === 1 && Boolean(correctOption) && selected === correctOption!.id;
    partialFactor = isCorrect ? 1 : 0;
  } else if (question.type === 'MULTI_SELECT') {
    const correctIds = new Set(
      question.options.filter((opt) => opt.isCorrect).map((opt) => opt.id),
    );
    const totalCorrect = correctIds.size;
    const correctChosen = normalizedOptionIds.filter((id) => correctIds.has(id)).length;
    const wrongChosen = normalizedOptionIds.filter((id) => !correctIds.has(id)).length;

    isCorrect = totalCorrect > 0 && correctChosen === totalCorrect && wrongChosen === 0;
    partialFactor =
      totalCorrect > 0 ? Math.max(0, (correctChosen - wrongChosen) / totalCorrect) : 0;
  } else if (question.type === 'TYPED_ANSWER') {
    const acceptedSet = new Set(
      question.acceptedAnswers.map(normalizeTypedAnswer).filter((val) => val.length > 0),
    );
    isCorrect = Boolean(normalizedText && acceptedSet.has(normalizedText));
    partialFactor = isCorrect ? 1 : 0;
  }

  // Zero-point items are streak-neutral and award 0 points
  if (question.multiplier === 0) {
    return {
      correct: isCorrect,
      points: 0,
      basePoints: 0,
      streakBonus: 0,
      nextStreak: previousStreak,
      normalizedOptionIds,
      normalizedText,
    };
  }

  const speedPoints = 1000 * question.multiplier * (1 - clampedResponseMs / (2 * timeLimitMs));
  const basePoints = Math.round(speedPoints * partialFactor);

  if (isCorrect) {
    const nextStreak = previousStreak + 1;
    const streakBonus = computeStreakBonus(nextStreak);
    return {
      correct: true,
      points: basePoints + streakBonus,
      basePoints,
      streakBonus,
      nextStreak,
      normalizedOptionIds,
      normalizedText,
    };
  }

  return {
    correct: false,
    points: basePoints,
    basePoints,
    streakBonus: 0,
    nextStreak: 0,
    normalizedOptionIds,
    normalizedText,
  };
}

export function rankPlayers(
  players: RankablePlayer[],
  previousRanks: Map<string, number> = new Map(),
): LeaderboardEntry[] {
  const sorted = [...players].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.totalResponseMs !== b.totalResponseMs) return a.totalResponseMs - b.totalResponseMs;
    return a.joinOrder - b.joinOrder;
  });

  return sorted.map((player, index) => {
    const rank = index + 1;
    const prevRank = previousRanks.get(player.playerId);
    const rankDelta = prevRank !== undefined ? prevRank - rank : 0;
    return {
      playerId: player.playerId,
      nickname: player.nickname,
      score: player.score,
      rank,
      rankDelta,
      streak: player.streak,
      ...(player.correctCount !== undefined ? { correctCount: player.correctCount } : {}),
      ...(player.accuracy !== undefined ? { accuracy: player.accuracy } : {}),
      ...(player.averageResponseMs !== undefined
        ? { averageResponseMs: player.averageResponseMs }
        : {}),
    };
  });
}

export function buildOptionDistribution(
  question: Question,
  submissions: Array<{ optionIds: string[] }>,
): OptionDistribution[] {
  const counts = new Map<string, number>();
  for (const opt of question.options) {
    counts.set(opt.id, 0);
  }
  for (const sub of submissions) {
    for (const id of sub.optionIds) {
      if (counts.has(id)) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
  }

  return question.options.map((opt) => ({
    optionId: opt.id,
    text: opt.text,
    count: counts.get(opt.id) ?? 0,
    isCorrect: opt.isCorrect,
  }));
}

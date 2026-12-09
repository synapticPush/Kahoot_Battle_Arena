import mongoose from 'mongoose';
import type { GamePhase, OptionDistribution, QuestionType } from '@ps04/contracts';
import { GameModel } from '../models/game.js';
import { PlayerModel } from '../models/player.js';
import { QuizModel } from '../models/quiz.js';
import { invalidateQuizCaches, invalidateReportCache } from './cache.js';

export interface CompletedRoundSummary {
  questionIndex: number;
  questionId: string;
  type: QuestionType;
  eligibleCount: number;
  answeredCount: number;
  correctCount: number;
  distribution: OptionDistribution[];
  closedAt: string;
}

export interface PlayerAnswerOutcomeRecord {
  questionIndex: number;
  optionIds: string[];
  text: string | null;
  correct: boolean | null;
  points: number;
  basePoints: number;
  streakBonus: number;
  responseMs: number;
}

export interface CheckpointPlayerUpdate {
  playerId: string;
  score: number;
  streak: number;
  totalResponseMs: number;
  answerOutcome: PlayerAnswerOutcomeRecord | null;
}

export interface CheckpointRoundInput {
  gameId: string;
  quizId: string;
  currentIndex: number;
  nextPhase: GamePhase;
  roundSummary: CompletedRoundSummary;
  playerUpdates: CheckpointPlayerUpdate[];
}

export interface FinishGameInput {
  gameId: string;
  quizId: string;
  status: 'ENDED' | 'INTERRUPTED';
  phase: 'PODIUM' | 'ENDED';
  active: boolean;
  currentIndex: number;
  endReason: string;
  endedAt: Date;
}

function isUnsupportedTransactionError(error: unknown): boolean {
  return (
    error instanceof mongoose.mongo.MongoServerError &&
    error.code === 20 &&
    error.message.includes('Transaction numbers are only allowed on a replica set member')
  );
}

async function applyRoundCheckpoint(
  input: CheckpointRoundInput,
  session: mongoose.ClientSession | null,
): Promise<{ alreadyCommitted: boolean }> {
  const gameQuery = GameModel.findById(input.gameId);
  if (session) gameQuery.session(session);
  const game = await gameQuery;

  if (!game) {
    throw new Error(`Game ${input.gameId} not found during checkpoint`);
  }

  const alreadyExists = game.completedRounds.some(
    (entry) =>
      (entry as { questionIndex?: number }).questionIndex === input.roundSummary.questionIndex,
  );
  if (alreadyExists) {
    return { alreadyCommitted: true };
  }

  if (input.playerUpdates.length > 0) {
    const bulkOps = input.playerUpdates.map((upd) => {
      const setFields: Record<string, unknown> = {
        score: upd.score,
        streak: upd.streak,
        totalResponseMs: upd.totalResponseMs,
      };
      if (upd.answerOutcome) {
        return {
          updateOne: {
            filter: {
              _id: new mongoose.Types.ObjectId(upd.playerId),
              gameId: game._id,
              'answers.questionIndex': { $ne: upd.answerOutcome.questionIndex },
            },
            update: {
              $set: setFields,
              $push: { answers: upd.answerOutcome },
            },
          },
        };
      }
      return {
        updateOne: {
          filter: { _id: new mongoose.Types.ObjectId(upd.playerId), gameId: game._id },
          update: { $set: setFields },
        },
      };
    });

    await PlayerModel.bulkWrite(bulkOps, session ? { session } : {});
  }

  const result = await GameModel.updateOne(
    { _id: game._id, 'completedRounds.questionIndex': { $ne: input.roundSummary.questionIndex } },
    {
      $push: { completedRounds: input.roundSummary },
      $set: {
        phase: input.nextPhase,
        currentIndex: input.currentIndex,
      },
    },
    session ? { session } : {},
  );

  return { alreadyCommitted: result.modifiedCount === 0 };
}

export async function persistRoundCheckpoint(
  input: CheckpointRoundInput,
): Promise<{ alreadyCommitted: boolean }> {
  const session = await mongoose.startSession();
  try {
    let outcome: { alreadyCommitted: boolean } = { alreadyCommitted: false };
    try {
      await session.withTransaction(async () => {
        outcome = await applyRoundCheckpoint(input, session);
      });
      return outcome;
    } catch (error) {
      if (isUnsupportedTransactionError(error)) {
        // Standalone MongoDB fallback when replica set is not enabled in local dev
        return await applyRoundCheckpoint(input, null);
      }
      throw error;
    }
  } finally {
    await session.endSession();
  }
}

export async function persistGamePhase(params: {
  gameId: string;
  phase: GamePhase;
  currentIndex: number;
  startedAt?: Date;
}): Promise<void> {
  const setFields: Record<string, unknown> = {
    phase: params.phase,
    currentIndex: params.currentIndex,
  };
  if (params.startedAt) {
    setFields.startedAt = params.startedAt;
  }
  await GameModel.updateOne({ _id: params.gameId }, { $set: setFields });
}

export async function persistGameFinish(input: FinishGameInput): Promise<void> {
  const updated = await GameModel.findOneAndUpdate(
    { _id: input.gameId, endedAt: null },
    {
      $set: {
        status: input.status,
        phase: input.phase,
        active: input.active,
        currentIndex: input.currentIndex,
        endReason: input.endReason,
        endedAt: input.endedAt,
      },
    },
    { returnDocument: 'after' },
  );

  if (updated) {
    await QuizModel.updateOne(
      { _id: input.quizId },
      {
        $inc: { timesPlayed: 1 },
        $set: { lastPlayedAt: input.endedAt },
      },
    );
    invalidateQuizCaches(String(updated.hostId), input.quizId);
    invalidateReportCache(input.gameId);
    return;
  }

  // Game already had endedAt (e.g. PODIUM -> ENDED transition)
  await GameModel.updateOne(
    { _id: input.gameId },
    {
      $set: {
        status: input.status,
        phase: input.phase,
        active: input.active,
        currentIndex: input.currentIndex,
        endReason: input.endReason,
      },
    },
  );
  invalidateQuizCaches(undefined, input.quizId);
  invalidateReportCache(input.gameId);
}

export async function persistGameLock(gameId: string, locked: boolean): Promise<void> {
  await GameModel.updateOne({ _id: gameId }, { $set: { locked } });
}

export async function persistPlayerKick(gameId: string, playerId: string): Promise<void> {
  await PlayerModel.updateOne(
    { _id: playerId, gameId },
    { $set: { kicked: true, connected: false, nicknameActive: false } },
  );
}

export async function persistPlayerDisconnect(gameId: string, playerId: string): Promise<void> {
  await PlayerModel.updateOne(
    { _id: playerId, gameId, kicked: false },
    { $set: { connected: false, nicknameActive: false } },
  );
}

export async function persistPlayerConnect(gameId: string, playerId: string): Promise<void> {
  try {
    await PlayerModel.updateOne(
      { _id: playerId, gameId, kicked: false },
      { $set: { connected: true, nicknameActive: true } },
    );
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      await PlayerModel.updateOne(
        { _id: playerId, gameId, kicked: false },
        { $set: { connected: true } },
      );
      return;
    }
    throw error;
  }
}

export async function persistPlayerRename(
  gameId: string,
  playerId: string,
  nickname: string,
  nicknameKey: string,
): Promise<void> {
  await PlayerModel.updateOne({ _id: playerId, gameId }, { $set: { nickname, nicknameKey } });
}

export async function closeStaleActiveGamesOnStartup(): Promise<number> {
  const now = new Date();
  const result = await GameModel.updateMany(
    { active: true },
    {
      $set: {
        active: false,
        status: 'INTERRUPTED',
        phase: 'ENDED',
        endedAt: now,
        endReason: 'SERVER_RESTART',
      },
    },
  );
  return result.modifiedCount;
}

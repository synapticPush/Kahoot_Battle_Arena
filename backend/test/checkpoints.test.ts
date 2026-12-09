import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { GameModel } from '../src/models/game.js';
import { PlayerModel } from '../src/models/player.js';
import { QuizModel } from '../src/models/quiz.js';
import { UserModel } from '../src/models/user.js';
import {
  closeStaleActiveGamesOnStartup,
  persistRoundCheckpoint,
} from '../src/services/checkpoints.js';

describe('Phase 2 transactional checkpoints and restart recovery', () => {
  let replSet: MongoMemoryReplSet;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      binary: { version: '7.0.14' },
      replSet: { count: 1 },
    });
    await mongoose.connect(replSet.getUri());
    await Promise.all([
      UserModel.syncIndexes(),
      QuizModel.syncIndexes(),
      GameModel.syncIndexes(),
      PlayerModel.syncIndexes(),
    ]);
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      QuizModel.deleteMany({}),
      GameModel.deleteMany({}),
      PlayerModel.deleteMany({}),
    ]);
  });

  it('persists round checkpoints transactionally and stays idempotent on retry', async () => {
    const hostId = new mongoose.Types.ObjectId();
    const quiz = await QuizModel.create({
      ownerId: hostId,
      title: 'Checkpoint Quiz',
      questions: [
        {
          id: 'q1',
          type: 'MCQ',
          text: 'Test?',
          options: [
            { id: 'a', text: 'Yes', isCorrect: true },
            { id: 'b', text: 'No', isCorrect: false },
          ],
          timeLimitSec: 20,
          multiplier: 1,
          order: 0,
        },
      ],
    });

    const game = await GameModel.create({
      quizId: quiz._id,
      hostId,
      pin: '654321',
      active: true,
      status: 'ACTIVE',
      phase: 'QUESTION',
      currentIndex: 0,
      quizSnapshot: {
        quizId: String(quiz._id),
        title: quiz.title,
        revision: 1,
        questions: quiz.questions,
      },
    });

    const player = await PlayerModel.create({
      gameId: game._id,
      nickname: 'Sam',
      nicknameKey: 'sam',
      tokenHash: 'hash-1',
    });

    const checkpointInput = {
      gameId: String(game._id),
      quizId: String(quiz._id),
      currentIndex: 0,
      nextPhase: 'REVEAL' as const,
      roundSummary: {
        questionIndex: 0,
        questionId: 'q1',
        type: 'MCQ' as const,
        eligibleCount: 1,
        answeredCount: 1,
        correctCount: 1,
        distribution: [
          { optionId: 'a', text: 'Yes', count: 1, isCorrect: true },
          { optionId: 'b', text: 'No', count: 0, isCorrect: false },
        ],
        closedAt: new Date().toISOString(),
      },
      playerUpdates: [
        {
          playerId: String(player._id),
          score: 895,
          streak: 1,
          totalResponseMs: 4200,
          answerOutcome: {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 895,
            basePoints: 895,
            streakBonus: 0,
            responseMs: 4200,
          },
        },
      ],
    };

    const [first, concurrentRetry] = await Promise.all([
      persistRoundCheckpoint(checkpointInput),
      persistRoundCheckpoint(checkpointInput),
    ]);
    expect([first.alreadyCommitted, concurrentRetry.alreadyCommitted].sort()).toEqual([
      false,
      true,
    ]);

    // Retry same checkpoint identity (gameId + questionIndex=0)
    const retry = await persistRoundCheckpoint(checkpointInput);
    expect(retry.alreadyCommitted).toBe(true);

    const updatedGame = await GameModel.findById(game._id).lean();
    const updatedPlayer = await PlayerModel.findById(player._id).lean();
    expect(updatedGame?.completedRounds).toHaveLength(1);
    expect(updatedPlayer?.score).toBe(895);
    expect(updatedPlayer?.answers).toHaveLength(1);
  });

  it('marks stale active games as interrupted on startup and releases active PINs', async () => {
    const hostId = new mongoose.Types.ObjectId();
    const quizId = new mongoose.Types.ObjectId();

    const stale = await GameModel.create({
      quizId,
      hostId,
      pin: '111222',
      active: true,
      status: 'ACTIVE',
      phase: 'QUESTION',
      currentIndex: 0,
      quizSnapshot: {
        quizId: String(quizId),
        title: 'Interrupted Quiz',
        revision: 1,
        questions: [],
      },
      completedRounds: [{ questionIndex: 0 }],
    });

    const modified = await closeStaleActiveGamesOnStartup();
    expect(modified).toBe(1);

    const refreshed = await GameModel.findById(stale._id).lean();
    expect(refreshed?.active).toBe(false);
    expect(refreshed?.status).toBe('INTERRUPTED');
    expect(refreshed?.phase).toBe('ENDED');
    expect(refreshed?.endReason).toBe('SERVER_RESTART');
    expect(refreshed?.completedRounds).toHaveLength(1);

    // PIN can now be reserved by a new active game
    const replacement = await GameModel.create({
      quizId,
      hostId,
      pin: '111222',
      active: true,
      status: 'ACTIVE',
      phase: 'LOBBY',
      currentIndex: -1,
      quizSnapshot: {
        quizId: String(quizId),
        title: 'Fresh Quiz',
        revision: 1,
        questions: [],
      },
    });
    expect(replacement.pin).toBe('111222');
  });
});

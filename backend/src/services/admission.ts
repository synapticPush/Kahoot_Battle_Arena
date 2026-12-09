import crypto from 'node:crypto';
import {
  ErrorCode,
  MAX_QUESTIONS_PER_QUIZ,
  QuestionSchema,
  normalizeNicknameDisplay,
  normalizeNicknameKey,
  type CreateGameData,
  type JoinGameData,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { AppError } from '../middleware/error.js';
import { GameModel } from '../models/game.js';
import { PlayerModel } from '../models/player.js';
import { findOwnedQuizDoc } from './quizzes.js';

const BLOCKED_NICKNAME_TERMS = [
  'admin',
  'administrator',
  'moderator',
  'fuck',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'nigger',
  'faggot',
  'slut',
  'whore',
];

export function isNicknameAllowed(nickname: string): boolean {
  const normalized = normalizeNicknameDisplay(nickname);
  if (normalized.length < 2 || normalized.length > 15) {
    return false;
  }
  // Disallow control characters
  for (let i = 0; i < normalized.length; i += 1) {
    const code = normalized.charCodeAt(i);
    if (code < 32 || code === 127) {
      return false;
    }
  }
  const lower = normalized.toLowerCase();
  const compact = lower.replace(/[^a-z0-9]/g, '');
  for (const term of BLOCKED_NICKNAME_TERMS) {
    const wordBoundary = new RegExp(`\\b${term}\\b`, 'i');
    if (wordBoundary.test(lower) || compact === term) {
      return false;
    }
  }
  return true;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

function generateSixDigitPin(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export async function createGameForQuiz(
  hostId: string,
  quizId: string,
  maxPinAttempts = 12,
): Promise<CreateGameData> {
  const quiz = await findOwnedQuizDoc(hostId, quizId);

  if (quiz.questions.length < 1 || quiz.questions.length > MAX_QUESTIONS_PER_QUIZ) {
    throw new AppError(
      400,
      ErrorCode.QUIZ_NOT_PLAYABLE,
      `Quiz must have between 1 and ${MAX_QUESTIONS_PER_QUIZ} valid questions before hosting`,
    );
  }

  const validatedQuestions = quiz.questions.map((q, index) => {
    const result = QuestionSchema.safeParse({
      id: q.id,
      type: q.type,
      text: q.text,
      imageUrl: q.imageUrl ?? '',
      options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
      acceptedAnswers: [...q.acceptedAnswers],
      timeLimitSec: q.timeLimitSec,
      multiplier: q.multiplier,
      order: index,
    });
    if (!result.success) {
      throw new AppError(
        400,
        ErrorCode.QUIZ_NOT_PLAYABLE,
        `Question ${index + 1} is incomplete or invalid`,
        result.error.issues,
      );
    }
    return result.data;
  });

  const quizSnapshot = {
    quizId: String(quiz._id),
    title: quiz.title,
    description: quiz.description ?? '',
    subject: quiz.subject ?? 'General',
    coverUrl: quiz.coverUrl ?? '',
    revision: quiz.revision,
    questions: validatedQuestions,
  };

  for (let attempt = 0; attempt < maxPinAttempts; attempt += 1) {
    const pin = generateSixDigitPin();
    try {
      const game = await GameModel.create({
        quizId: quiz._id,
        hostId: quiz.ownerId,
        pin,
        active: true,
        locked: false,
        status: 'ACTIVE',
        phase: 'LOBBY',
        currentIndex: -1,
        quizSnapshot,
      });

      return {
        gameId: String(game._id),
        pin: game.pin,
        joinUrl: `/join/${game.pin}`,
      };
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        continue;
      }
      throw error;
    }
  }

  throw new AppError(
    503,
    ErrorCode.SERVICE_UNAVAILABLE,
    'Unable to reserve a unique game PIN. Please try again.',
  );
}

export async function joinGameByPin(
  pin: string,
  nicknameInput: string,
  config: AppConfig,
): Promise<JoinGameData> {
  const nickname = normalizeNicknameDisplay(nicknameInput);
  if (!isNicknameAllowed(nickname)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_NICKNAME,
      'Nickname must be 2–15 characters and appropriate for a classroom lobby',
    );
  }

  const game = await GameModel.findOne({ pin, active: true });
  if (!game) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'No active game found for that PIN');
  }

  if (game.phase !== 'LOBBY' || game.locked) {
    throw new AppError(
      409,
      ErrorCode.GAME_LOCKED,
      'This game lobby is locked or already in progress',
    );
  }

  const playerCount = await PlayerModel.countDocuments({
    gameId: game._id,
    kicked: false,
    nicknameActive: true,
  });
  if (playerCount >= config.maxPlayersPerGame) {
    throw new AppError(
      409,
      ErrorCode.GAME_FULL,
      `This game lobby has reached the ${config.maxPlayersPerGame}-player limit`,
    );
  }

  const nicknameKey = normalizeNicknameKey(nickname);
  const playerToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(playerToken).digest('hex');

  try {
    const player = await PlayerModel.create({
      gameId: game._id,
      nickname,
      nicknameKey,
      tokenHash,
      joinedAt: new Date(),
      connected: false,
      kicked: false,
      nicknameActive: true,
    });

    return {
      gameId: String(game._id),
      playerId: String(player._id),
      nickname: player.nickname,
      playerToken,
    };
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new AppError(
        409,
        ErrorCode.NICKNAME_TAKEN,
        'That nickname is already taken in this lobby',
      );
    }
    throw error;
  }
}

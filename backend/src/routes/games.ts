import { Router, type RequestHandler } from 'express';
import {
  CreateGameRequestSchema,
  GamePinParamSchema,
  JoinGameRequestSchema,
  normalizeNicknameKey,
  type ApiSuccessResponse,
  type CreateGameData,
  type GamePinParam,
  type JoinGameData,
  type JoinGameRequest,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { createGameForQuiz, joinGameByPin } from '../services/admission.js';

export interface GamesRouterOptions {
  joinLimiters?: RequestHandler[];
  onPlayerAdmitted?: (player: {
    gameId: string;
    playerId: string;
    nickname: string;
    nicknameKey: string;
    joinedAt: string;
  }) => Promise<void> | void;
}

export function createGamesRouter(config: AppConfig, options: GamesRouterOptions = {}): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);
  const joinLimiters = options.joinLimiters ?? [];

  router.post(
    '/',
    requireAuth,
    requireRole('HOST', 'ADMIN'),
    validateRequest({ body: CreateGameRequestSchema }),
    async (req, res, next) => {
      try {
        const data = await createGameForQuiz(req.auth!.userId, req.body.quizId);
        const payload: ApiSuccessResponse<CreateGameData> = {
          success: true,
          data,
        };
        res.status(201).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    '/:pin/join',
    ...joinLimiters,
    validateRequest({ params: GamePinParamSchema, body: JoinGameRequestSchema }),
    async (req, res, next) => {
      try {
        const { pin } = res.locals.validated!.params as GamePinParam;
        const { nickname } = req.body as JoinGameRequest;
        const data = await joinGameByPin(pin, nickname, config);
        await options.onPlayerAdmitted?.({
          gameId: data.gameId,
          playerId: data.playerId,
          nickname: data.nickname,
          nicknameKey: normalizeNicknameKey(data.nickname),
          joinedAt: new Date().toISOString(),
        });
        const payload: ApiSuccessResponse<JoinGameData> = {
          success: true,
          data,
        };
        res.status(201).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  return router;
}

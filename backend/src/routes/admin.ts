import { Router } from 'express';
import {
  AdminModerateQuizRequestSchema,
  AdminQuizzesQuerySchema,
  AdminUpdateUserRequestSchema,
  AdminUsersQuerySchema,
  type AdminMetricsData,
  type AdminQuizModerationItem,
  type AdminQuizzesQuery,
  type AdminUserItem,
  type AdminUsersQuery,
  type ApiSuccessResponse,
  type PaginatedData,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  listAdminUsers,
  listModerationQuizzes,
  moderatePublicQuiz,
  updateUserActiveStatus,
} from '../services/admin.js';

export interface AdminRouterOptions {
  getLiveMetrics?: () => AdminMetricsData;
  onUserDeactivated?: (userId: string) => void;
}

export function createAdminRouter(config: AppConfig, options: AdminRouterOptions = {}): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);

  router.use(requireAuth, requireRole('ADMIN'));

  router.get(
    '/users',
    validateRequest({ query: AdminUsersQuerySchema }),
    async (_req, res, next) => {
      try {
        const query = res.locals.validated!.query as AdminUsersQuery;
        const data = await listAdminUsers(query);
        const payload: ApiSuccessResponse<PaginatedData<AdminUserItem>> = {
          success: true,
          data,
        };
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/users/:id',
    validateRequest({ body: AdminUpdateUserRequestSchema }),
    async (req, res, next) => {
      try {
        const data = await updateUserActiveStatus({
          actingAdminId: req.auth!.userId,
          targetUserId: String(req.params.id),
          input: req.body,
          onUserDeactivated: options.onUserDeactivated,
        });
        const payload: ApiSuccessResponse<AdminUserItem> = {
          success: true,
          data,
        };
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    '/quizzes',
    validateRequest({ query: AdminQuizzesQuerySchema }),
    async (_req, res, next) => {
      try {
        const query = res.locals.validated!.query as AdminQuizzesQuery;
        const data = await listModerationQuizzes(query);
        const payload: ApiSuccessResponse<PaginatedData<AdminQuizModerationItem>> = {
          success: true,
          data,
        };
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.patch(
    '/quizzes/:id',
    validateRequest({ body: AdminModerateQuizRequestSchema }),
    async (req, res, next) => {
      try {
        const data = await moderatePublicQuiz(String(req.params.id), req.body);
        const payload: ApiSuccessResponse<AdminQuizModerationItem> = {
          success: true,
          data,
        };
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/metrics', (_req, res) => {
    const data: AdminMetricsData = options.getLiveMetrics
      ? options.getLiveMetrics()
      : { liveGames: 0, playersOnline: 0, asOf: new Date().toISOString() };
    const payload: ApiSuccessResponse<AdminMetricsData> = {
      success: true,
      data,
    };
    res.status(200).json(payload);
  });

  return router;
}

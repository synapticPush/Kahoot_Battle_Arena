import { Router } from 'express';
import {
  LibraryQuerySchema,
  type ApiSuccessResponse,
  type LibraryQuery,
  type LibraryQuizPreview,
  type PaginatedData,
  type QuizSummary,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import { getPublicLibraryPreview, listPublicLibraryQuizzes } from '../services/admin.js';

export function createLibraryRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);

  router.use(requireAuth, requireRole('HOST', 'ADMIN'));

  router.get('/', validateRequest({ query: LibraryQuerySchema }), async (_req, res, next) => {
    try {
      const query = res.locals.validated!.query as LibraryQuery;
      const data = await listPublicLibraryQuizzes(query);
      const payload: ApiSuccessResponse<PaginatedData<QuizSummary>> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const data = await getPublicLibraryPreview(String(req.params.id));
      const payload: ApiSuccessResponse<LibraryQuizPreview> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

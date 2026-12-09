import { Router } from 'express';
import {
  CreateQuizRequestSchema,
  DuplicateQuizRequestSchema,
  ListQuizzesQuerySchema,
  UpdateQuizRequestSchema,
  type ApiSuccessResponse,
  type ArchiveQuizData,
  type ListQuizzesQuery,
  type PaginatedData,
  type QuizDetail,
  type QuizResultSessionItem,
  type QuizSummary,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  archiveOwnedQuiz,
  createQuiz,
  duplicateQuiz,
  getOwnedQuiz,
  listOwnedQuizzes,
  listQuizResultSessions,
  updateOwnedQuiz,
} from '../services/quizzes.js';

export function createQuizzesRouter(config: AppConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);

  router.use(requireAuth, requireRole('HOST', 'ADMIN'));

  router.get('/', validateRequest({ query: ListQuizzesQuerySchema }), async (req, res, next) => {
    try {
      const query = res.locals.validated!.query as ListQuizzesQuery;
      const data = await listOwnedQuizzes(req.auth!.userId, query);
      const payload: ApiSuccessResponse<PaginatedData<QuizSummary>> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post('/', validateRequest({ body: CreateQuizRequestSchema }), async (req, res, next) => {
    try {
      const data = await createQuiz(req.auth!.userId, req.body);
      const payload: ApiSuccessResponse<QuizDetail> = {
        success: true,
        data,
      };
      res.status(201).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const data = await getOwnedQuiz(req.auth!.userId, String(req.params.id));
      const payload: ApiSuccessResponse<QuizDetail> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/:id/results', async (req, res, next) => {
    try {
      const data = await listQuizResultSessions(req.auth!.userId, String(req.params.id));
      const payload: ApiSuccessResponse<QuizResultSessionItem[]> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.patch(
    '/:id',
    validateRequest({ body: UpdateQuizRequestSchema }),
    async (req, res, next) => {
      try {
        const data = await updateOwnedQuiz(req.auth!.userId, String(req.params.id), req.body);
        const payload: ApiSuccessResponse<QuizDetail> = {
          success: true,
          data,
        };
        res.status(200).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.delete('/:id', async (req, res, next) => {
    try {
      const data = await archiveOwnedQuiz(req.auth!.userId, String(req.params.id));
      const payload: ApiSuccessResponse<ArchiveQuizData> = {
        success: true,
        data,
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/:id/duplicate',
    validateRequest({ body: DuplicateQuizRequestSchema }),
    async (req, res, next) => {
      try {
        const data = await duplicateQuiz(req.auth!.userId, String(req.params.id), req.body);
        const payload: ApiSuccessResponse<QuizDetail> = {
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

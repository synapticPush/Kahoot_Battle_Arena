import { Router } from 'express';
import {
  AiGenerateFormSchema,
  type AiGenerateResponse,
  type AiJobDetail,
  type ApiSuccessResponse,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { uploadAiMultipartMiddleware } from '../middleware/upload.js';
import { validateRequest } from '../middleware/validate.js';
import { generateAiDraftQuestions, getAiJobForHost, type AiProvider } from '../services/ai.js';

export function createAiRouter(config: AppConfig, provider?: AiProvider): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);

  router.use(requireAuth, requireRole('HOST', 'ADMIN'));

  router.post(
    '/generate',
    uploadAiMultipartMiddleware,
    validateRequest({ body: AiGenerateFormSchema }),
    async (req, res, next) => {
      try {
        const data = await generateAiDraftQuestions({
          hostId: req.auth!.userId,
          form: req.body,
          pdfFile: req.file,
          config,
          provider,
        });
        const payload: ApiSuccessResponse<AiGenerateResponse> = {
          success: true,
          data,
        };
        res.status(201).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/jobs/:id', async (req, res, next) => {
    try {
      const data = await getAiJobForHost(req.auth!.userId, String(req.params.id));
      const payload: ApiSuccessResponse<AiJobDetail> = {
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

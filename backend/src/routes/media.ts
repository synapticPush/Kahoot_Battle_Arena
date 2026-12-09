import { Router } from 'express';
import type { ApiSuccessResponse, MediaUploadResponse } from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware, requireRole } from '../middleware/auth.js';
import { uploadImageMiddleware } from '../middleware/upload.js';
import {
  createCloudinaryUploader,
  uploadValidatedImage,
  type ImageUploader,
} from '../services/media.js';

export function createMediaRouter(config: AppConfig, uploader?: ImageUploader): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);
  const resolvedUploader = uploader ?? createCloudinaryUploader(config);

  router.use(requireAuth, requireRole('HOST', 'ADMIN'));

  router.post('/images', uploadImageMiddleware, async (req, res, next) => {
    try {
      const data = await uploadValidatedImage(req.file, resolvedUploader);
      const payload: ApiSuccessResponse<MediaUploadResponse> = {
        success: true,
        data,
      };
      res.status(201).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

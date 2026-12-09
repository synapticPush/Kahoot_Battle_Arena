import { v2 as cloudinary } from 'cloudinary';
import { ErrorCode, type MediaUploadResponse } from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { AppError } from '../middleware/error.js';
import { detectImageMime, type SupportedImageMime } from '../middleware/upload.js';

export interface ImageUploader {
  upload(buffer: Buffer, mimeType: SupportedImageMime): Promise<MediaUploadResponse>;
}

export function createCloudinaryUploader(config: AppConfig): ImageUploader {
  return {
    async upload(buffer: Buffer, mimeType: SupportedImageMime): Promise<MediaUploadResponse> {
      if (!config.cloudinaryCloudName || !config.cloudinaryApiKey || !config.cloudinaryApiSecret) {
        throw new AppError(
          503,
          ErrorCode.SERVICE_UNAVAILABLE,
          'Image storage is not configured on this server',
        );
      }

      cloudinary.config({
        cloud_name: config.cloudinaryCloudName,
        api_key: config.cloudinaryApiKey,
        api_secret: config.cloudinaryApiSecret,
        secure: true,
      });

      return new Promise<MediaUploadResponse>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder: 'ps04-quiz-arena',
            resource_type: 'image',
            format: mimeType.split('/')[1],
          },
          (error, result) => {
            if (error || !result) {
              reject(
                new AppError(502, ErrorCode.BAD_GATEWAY, 'Failed to upload image to media storage'),
              );
              return;
            }
            resolve({
              assetId: result.public_id,
              url: result.secure_url,
              width: result.width ?? 0,
              height: result.height ?? 0,
            });
          },
        );
        stream.end(buffer);
      });
    },
  };
}

export async function uploadValidatedImage(
  file: Express.Multer.File | undefined,
  uploader: ImageUploader,
): Promise<MediaUploadResponse> {
  if (!file || file.buffer.length === 0) {
    throw new AppError(400, ErrorCode.VALIDATION_ERROR, 'Image file is required');
  }

  const detectedMime = detectImageMime(file.buffer);
  if (!detectedMime) {
    throw new AppError(
      415,
      ErrorCode.UNSUPPORTED_MEDIA_TYPE,
      'Unsupported image format. Upload JPEG, PNG, WebP, or GIF.',
    );
  }

  return uploader.upload(file.buffer, detectedMime);
}

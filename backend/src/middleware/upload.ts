import type { RequestHandler } from 'express';
import multer, { MulterError } from 'multer';
import { ErrorCode, MAX_IMAGE_BYTES, MAX_PDF_BYTES } from '@ps04/contracts';
import { AppError } from './error.js';

export type SupportedImageMime = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';

export function detectImageMime(buffer: Buffer): SupportedImageMime | null {
  if (buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  // GIF: GIF87a or GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('ascii');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
    return 'image/gif';
  }

  return null;
}

export function hasPdfSignature(buffer: Buffer): boolean {
  if (buffer.length < 5) return false;
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1');
  return headerSlice.includes('%PDF-');
}

function wrapMulterMiddleware(handler: RequestHandler, maxBytesLabel: string): RequestHandler {
  return (req, res, next) => {
    handler(req, res, (err: unknown) => {
      if (!err) {
        next();
        return;
      }
      if (err instanceof MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          next(
            new AppError(
              413,
              ErrorCode.PAYLOAD_TOO_LARGE,
              `Uploaded file exceeds the ${maxBytesLabel} limit`,
            ),
          );
          return;
        }
        next(new AppError(400, ErrorCode.VALIDATION_ERROR, err.message));
        return;
      }
      next(err);
    });
  };
}

const imageMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_BYTES,
    files: 1,
  },
}).single('image');

const pdfMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_BYTES,
    files: 1,
  },
}).single('pdf');

export const uploadImageMiddleware = wrapMulterMiddleware(imageMulter, '5 MB');
export const uploadAiMultipartMiddleware = wrapMulterMiddleware(pdfMulter, '10 MB');

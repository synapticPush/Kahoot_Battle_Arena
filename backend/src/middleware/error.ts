import crypto from 'node:crypto';
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { ErrorCode, type ApiErrorResponse } from '@ps04/contracts';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;
  readonly isOperational = true;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

export const requestIdMiddleware: RequestHandler = (req, res, next) => {
  const incoming = req.header('x-request-id');
  const requestId = incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
};

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, ErrorCode.NOT_FOUND, `Route not found: ${req.method} ${req.originalUrl}`));
};

function formatErrorPayload(code: string, message: string, details?: unknown): ApiErrorResponse {
  return {
    success: false,
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

export function redactSensitive(message: string): string {
  return message
    .replace(/(mongodb(?:\+srv)?:\/\/)[^\s@]+@/gi, '$1[REDACTED]@')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/((?:api[_-]?key|token|secret|password)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

export const errorHandler: ErrorRequestHandler = (
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) => {
  if (err instanceof AppError) {
    res.status(err.statusCode).json(formatErrorPayload(err.code, err.message, err.details));
    return;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    res
      .status(400)
      .json(formatErrorPayload(ErrorCode.VALIDATION_ERROR, 'Request validation failed', details));
    return;
  }

  if (
    err instanceof SyntaxError &&
    'status' in err &&
    (err as { status?: number }).status === 400
  ) {
    res
      .status(400)
      .json(formatErrorPayload(ErrorCode.VALIDATION_ERROR, 'Malformed JSON request body'));
    return;
  }

  const requestId = req.requestId ?? 'unknown';
  const errorMessage = err instanceof Error ? err.message : 'Unknown error';
  console.error(
    `[server] unhandled error requestId=${requestId}: ${redactSensitive(errorMessage)}`,
  );

  res.status(500).json(formatErrorPayload(ErrorCode.INTERNAL_ERROR, 'Internal server error'));
};

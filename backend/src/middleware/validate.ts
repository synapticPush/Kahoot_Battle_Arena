import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { ErrorCode } from '@ps04/contracts';
import { AppError } from './error.js';

export interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

export interface ValidatedRequestData {
  body?: unknown;
  query?: unknown;
  params?: unknown;
}

declare global {
  namespace Express {
    interface Locals {
      validated?: ValidatedRequestData;
    }
  }
}

/**
 * Validates request body, query, and/or route params against Zod schemas.
 * Parsed results are stored on res.locals.validated (and req.body when body schema is supplied).
 */
export function validateRequest(schemas: ValidationSchemas): RequestHandler {
  return (req, res, next) => {
    const issues: Array<{ location: 'body' | 'query' | 'params'; path: string; message: string }> =
      [];
    const validated: ValidatedRequestData = {};

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: 'params',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        validated.params = result.data;
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: 'query',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        validated.query = result.data;
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        for (const issue of result.error.issues) {
          issues.push({
            location: 'body',
            path: issue.path.join('.'),
            message: issue.message,
          });
        }
      } else {
        validated.body = result.data;
        req.body = result.data;
      }
    }

    if (issues.length > 0) {
      next(new AppError(400, ErrorCode.VALIDATION_ERROR, 'Request validation failed', issues));
      return;
    }

    res.locals.validated = validated;
    next();
  };
}

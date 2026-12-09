import rateLimit from 'express-rate-limit';
import { ErrorCode, type ApiErrorResponse } from '@ps04/contracts';

function rateLimitPayload(message: string): ApiErrorResponse {
  return {
    success: false,
    error: {
      code: ErrorCode.RATE_LIMITED,
      message,
    },
  };
}

export function createRateLimiters(enabled = true) {
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: enabled ? 60 : 10000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: rateLimitPayload('Too many authentication requests. Please try again later.'),
  });

  // Permits large classroom join bursts from a shared school IP (300+ players)
  const joinBurstLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: enabled ? 500 : 10000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: rateLimitPayload('Too many join requests from this network. Please slow down.'),
  });

  // Throttles repeated failed PIN / collision probing from the same IP
  const joinFailureLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: enabled ? 25 : 10000,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: rateLimitPayload('Too many failed join attempts. Please check the PIN and try again.'),
  });

  return {
    authLimiter,
    joinBurstLimiter,
    joinFailureLimiter,
  };
}

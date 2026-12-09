import type { RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { ErrorCode, type UserRole } from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { AuthSessionModel } from '../models/auth-session.js';
import { UserModel } from '../models/user.js';
import { AppError } from './error.js';

export interface AuthContext {
  userId: string;
  sessionId: string;
  role: UserRole;
  name: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

interface SessionJwtPayload extends JwtPayload {
  sub: string;
  sid: string;
  role: UserRole;
}

function extractSessionToken(
  authorizationHeader: string | undefined,
  cookieToken: unknown,
): string | undefined {
  if (typeof authorizationHeader === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
    if (match?.[1]) {
      return match[1].trim();
    }
  }
  return typeof cookieToken === 'string' && cookieToken.length > 0 ? cookieToken : undefined;
}

export function createAuthMiddleware(config: AppConfig): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = extractSessionToken(
        req.header('authorization'),
        req.cookies?.[config.cookieName],
      );
      if (!token) {
        next(new AppError(401, ErrorCode.UNAUTHENTICATED, 'Authentication required'));
        return;
      }

      let decoded: SessionJwtPayload;
      try {
        const verified = jwt.verify(token, config.jwtSecret, {
          issuer: config.jwtIssuer,
          audience: config.jwtAudience,
        });
        if (typeof verified === 'string' || !verified.sub || !verified.sid || !verified.role) {
          throw new Error('Malformed token claims');
        }
        decoded = verified as SessionJwtPayload;
      } catch {
        next(new AppError(401, ErrorCode.UNAUTHENTICATED, 'Invalid or expired session'));
        return;
      }

      const session = await AuthSessionModel.findOne({
        sessionId: decoded.sid,
        userId: decoded.sub,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      }).lean();

      if (!session) {
        next(new AppError(401, ErrorCode.UNAUTHENTICATED, 'Session has expired or been revoked'));
        return;
      }

      const user = await UserModel.findById(decoded.sub).lean();
      if (!user) {
        next(new AppError(401, ErrorCode.UNAUTHENTICATED, 'Account not found'));
        return;
      }

      if (!user.isActive) {
        next(new AppError(403, ErrorCode.FORBIDDEN, 'Account has been deactivated'));
        return;
      }

      req.auth = {
        userId: String(user._id),
        sessionId: session.sessionId,
        role: user.role,
        name: user.name,
        email: user.email,
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRole(...roles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(new AppError(401, ErrorCode.UNAUTHENTICATED, 'Authentication required'));
      return;
    }
    if (!roles.includes(req.auth.role)) {
      next(new AppError(403, ErrorCode.FORBIDDEN, 'You do not have permission for this action'));
      return;
    }
    next();
  };
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function createSameOriginCheck(config: AppConfig): RequestHandler {
  const allowedOrigins = new Set(config.allowedOrigins);

  return (req, _res, next) => {
    if (!UNSAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const originHeader = req.header('origin');
    const refererHeader = req.header('referer');
    const candidate = originHeader ?? refererHeader;

    if (!candidate) {
      next();
      return;
    }

    try {
      const candidateOrigin = new URL(candidate).origin;
      const hostHeader = req.header('host');
      const requestOrigin = hostHeader ? `${req.protocol}://${hostHeader}` : null;

      if (
        allowedOrigins.has(candidateOrigin) ||
        (requestOrigin && candidateOrigin === requestOrigin)
      ) {
        next();
        return;
      }
    } catch {
      // Invalid URL header falls through to 403
    }

    next(new AppError(403, ErrorCode.FORBIDDEN, 'Cross-origin request rejected'));
  };
}

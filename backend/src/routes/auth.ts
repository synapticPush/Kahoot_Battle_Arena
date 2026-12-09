import { Router } from 'express';
import {
  LoginRequestSchema,
  RegisterRequestSchema,
  type ApiSuccessResponse,
  type AuthUserData,
  type LogoutData,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { createAuthMiddleware } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validate.js';
import {
  getClearCookieOptions,
  getSessionCookieOptions,
  loginUser,
  logoutSession,
  registerHost,
} from '../services/auth.js';

export interface AuthRouterOptions {
  onLogout?: (userId: string) => void;
}

export function createAuthRouter(config: AppConfig, options: AuthRouterOptions = {}): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config);

  router.post(
    '/register',
    validateRequest({ body: RegisterRequestSchema }),
    async (req, res, next) => {
      try {
        const { user, token } = await registerHost(req.body, config);
        res.cookie(config.cookieName, token, getSessionCookieOptions(config));
        const payload: ApiSuccessResponse<AuthUserData> = {
          success: true,
          data: { user, token },
        };
        res.status(201).json(payload);
      } catch (error) {
        next(error);
      }
    },
  );

  router.post('/login', validateRequest({ body: LoginRequestSchema }), async (req, res, next) => {
    try {
      const { user, token } = await loginUser(req.body, config);
      res.cookie(config.cookieName, token, getSessionCookieOptions(config));
      const payload: ApiSuccessResponse<AuthUserData> = {
        success: true,
        data: { user, token },
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    const auth = req.auth!;
    const payload: ApiSuccessResponse<AuthUserData> = {
      success: true,
      data: {
        user: {
          id: auth.userId,
          name: auth.name,
          email: auth.email,
          role: auth.role,
        },
      },
    };
    res.status(200).json(payload);
  });

  router.post('/logout', requireAuth, async (req, res, next) => {
    try {
      await logoutSession(req.auth!.sessionId);
      options.onLogout?.(req.auth!.userId);
      res.clearCookie(config.cookieName, getClearCookieOptions(config));
      const payload: ApiSuccessResponse<LogoutData> = {
        success: true,
        data: { loggedOut: true },
      };
      res.status(200).json(payload);
    } catch (error) {
      next(error);
    }
  });

  return router;
}

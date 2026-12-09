import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Application } from 'express';
import helmet from 'helmet';
import type { AdminMetricsData } from '@ps04/contracts';
import { API_BASE_PATH } from '@ps04/contracts';
import { loadConfig, type AppConfig } from './config.js';
import { createSameOriginCheck } from './middleware/auth.js';
import { createGzipCompression } from './middleware/compression.js';
import { errorHandler, notFoundHandler, requestIdMiddleware } from './middleware/error.js';
import { createRateLimiters } from './middleware/rate-limit.js';
import { createAdminRouter } from './routes/admin.js';
import { createAuthRouter } from './routes/auth.js';
import { createAiRouter } from './routes/ai.js';
import { createGamesRouter } from './routes/games.js';
import { createHealthRouter, type ReadinessProvider } from './routes/health.js';
import { createLibraryRouter } from './routes/library.js';
import { createMediaRouter } from './routes/media.js';
import { createQuizzesRouter } from './routes/quizzes.js';
import { createReportsRouter } from './routes/reports.js';
import type { AiProvider } from './services/ai.js';
import type { ImageUploader } from './services/media.js';

export interface CreateAppOptions {
  config?: AppConfig;
  getReadiness?: ReadinessProvider;
  serveClient?: boolean;
  clientDistDir?: string;
  enableRateLimit?: boolean;
  aiProvider?: AiProvider;
  imageUploader?: ImageUploader;
  getLiveMetrics?: () => AdminMetricsData;
  onPlayerAdmitted?: (player: {
    gameId: string;
    playerId: string;
    nickname: string;
    nicknameKey: string;
    joinedAt: string;
  }) => Promise<void> | void;
  onUserLogout?: (userId: string) => void;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const defaultClientDistDir = path.resolve(currentDir, '../../frontend/dist');

export function createApp(options: CreateAppOptions = {}): Application {
  const config = options.config ?? loadConfig();
  const app = express();

  app.disable('x-powered-by');
  if (config.trustProxy > 0) {
    app.set('trust proxy', config.trustProxy);
  }
  app.use(requestIdMiddleware);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https:', ...config.allowedOrigins],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        },
      },
    }),
  );
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        try {
          const originNormalized = new URL(origin).origin;
          callback(null, config.allowedOrigins.includes(originNormalized));
        } catch {
          callback(null, false);
        }
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    }),
  );
  app.use(cookieParser());
  app.use(createGzipCompression());
  app.use(express.json({ limit: '1mb' }));
  app.use(createSameOriginCheck(config));

  const rateLimitEnabled = options.enableRateLimit ?? config.nodeEnv !== 'test';
  const { authLimiter, joinBurstLimiter, joinFailureLimiter } =
    createRateLimiters(rateLimitEnabled);

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, status: 'ok' });
  });
  app.use(`${API_BASE_PATH}/health`, createHealthRouter(options.getReadiness));
  app.use(
    `${API_BASE_PATH}/auth`,
    authLimiter,
    createAuthRouter(config, { onLogout: options.onUserLogout }),
  );
  app.use(`${API_BASE_PATH}/quizzes`, createQuizzesRouter(config));
  app.use(`${API_BASE_PATH}/library`, createLibraryRouter(config));
  app.use(
    `${API_BASE_PATH}/admin`,
    createAdminRouter(config, {
      getLiveMetrics: options.getLiveMetrics,
      onUserDeactivated: options.onUserLogout,
    }),
  );
  app.use(`${API_BASE_PATH}/media`, createMediaRouter(config, options.imageUploader));
  app.use(`${API_BASE_PATH}/ai`, createAiRouter(config, options.aiProvider));
  app.use(`${API_BASE_PATH}/games`, createReportsRouter(config));
  app.use(
    `${API_BASE_PATH}/games`,
    createGamesRouter(config, {
      joinLimiters: [joinBurstLimiter, joinFailureLimiter],
      onPlayerAdmitted: options.onPlayerAdmitted,
    }),
  );

  // Ensure unmatched API routes return structured JSON 404 rather than SPA HTML
  app.use(API_BASE_PATH, notFoundHandler);

  const shouldServeClient = options.serveClient ?? config.nodeEnv === 'production';
  const clientDistDir = options.clientDistDir ?? defaultClientDistDir;
  const indexHtmlPath = path.join(clientDistDir, 'index.html');

  if (shouldServeClient && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistDir));
    app.get(/^\/(?!api\/|socket\.io\/).*/, (_req, res) => {
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.use(notFoundHandler);
  }

  app.use(errorHandler);

  return app;
}

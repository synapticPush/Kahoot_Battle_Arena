import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const serverEnvPath = path.resolve(configDir, '../.env');
if (fs.existsSync(serverEnvPath)) {
  dotenv.config({ path: serverEnvPath, quiet: true });
}
dotenv.config({ quiet: true });

const DEFAULT_DEV_MONGODB_URI = 'mongodb://127.0.0.1:27017/ps04_quiz_arena?replicaSet=rs0';
const DEFAULT_DEV_JWT_SECRET = 'dev-only-jwt-secret-change-me-in-production-32chars';

const RawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  MONGODB_URI: z.string().trim().min(1).optional(),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),
  CORS_ORIGIN: z.string().trim().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  JWT_SECRET: z.string().min(32).optional(),
  JWT_ISSUER: z.string().trim().min(1).default('ps04-live-quiz-arena'),
  JWT_AUDIENCE: z.string().trim().min(1).default('ps04-clients'),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
  COOKIE_NAME: z.string().trim().min(1).default('ps04_session'),
  MAX_PLAYERS_PER_GAME: z.coerce.number().int().min(1).max(300).default(300),
  GEMINI_API_KEY: z.string().trim().min(1).optional(),
  GEMINI_MODEL: z.string().trim().min(1).default('gemini-2.5-flash'),
  AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(45000),
  CLOUDINARY_CLOUD_NAME: z.string().trim().min(1).optional(),
  CLOUDINARY_API_KEY: z.string().trim().min(1).optional(),
  CLOUDINARY_API_SECRET: z.string().trim().min(1).optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).optional(),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  mongodbUri: string;
  clientOrigin: string;
  allowedOrigins: string[];
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  jwtSecret: string;
  jwtIssuer: string;
  jwtAudience: string;
  sessionTtlHours: number;
  cookieName: string;
  maxPlayersPerGame: number;
  geminiApiKey?: string;
  geminiModel: string;
  aiRequestTimeoutMs: number;
  cloudinaryCloudName?: string;
  cloudinaryApiKey?: string;
  cloudinaryApiSecret?: string;
  trustProxy: number;
}

/**
 * Validates runtime environment variables on boot.
 * Requires explicit MONGODB_URI and JWT_SECRET in production while providing safe defaults in dev/test.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = RawEnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;

  if (data.NODE_ENV === 'production' && !data.MONGODB_URI) {
    throw new Error('Invalid environment configuration: MONGODB_URI is required in production');
  }
  if (data.NODE_ENV === 'production' && !data.JWT_SECRET) {
    throw new Error('Invalid environment configuration: JWT_SECRET is required in production');
  }

  const rawOrigins = (data.CORS_ORIGIN || data.CLIENT_ORIGIN)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const allowedOrigins = Array.from(
    new Set(
      rawOrigins.map((entry) => {
        try {
          return new URL(entry).origin;
        } catch {
          throw new Error(`Invalid environment configuration: invalid origin URL "${entry}"`);
        }
      }),
    ),
  );
  if (allowedOrigins.length === 0) {
    allowedOrigins.push(new URL(data.CLIENT_ORIGIN).origin);
  }

  return {
    nodeEnv: data.NODE_ENV,
    port: data.PORT,
    mongodbUri: data.MONGODB_URI ?? DEFAULT_DEV_MONGODB_URI,
    clientOrigin: allowedOrigins[0]!,
    allowedOrigins,
    logLevel: data.LOG_LEVEL,
    jwtSecret: data.JWT_SECRET ?? DEFAULT_DEV_JWT_SECRET,
    jwtIssuer: data.JWT_ISSUER,
    jwtAudience: data.JWT_AUDIENCE,
    sessionTtlHours: data.SESSION_TTL_HOURS,
    cookieName: data.COOKIE_NAME,
    maxPlayersPerGame: data.MAX_PLAYERS_PER_GAME,
    geminiApiKey: data.GEMINI_API_KEY,
    geminiModel: data.GEMINI_MODEL,
    aiRequestTimeoutMs: data.AI_REQUEST_TIMEOUT_MS,
    cloudinaryCloudName: data.CLOUDINARY_CLOUD_NAME,
    cloudinaryApiKey: data.CLOUDINARY_API_KEY,
    cloudinaryApiSecret: data.CLOUDINARY_API_SECRET,
    trustProxy: data.TRUST_PROXY ?? (data.NODE_ENV === 'production' || Boolean(env.RENDER) ? 1 : 0),
  };
}

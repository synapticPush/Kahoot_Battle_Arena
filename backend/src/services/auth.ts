import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import {
  ErrorCode,
  type LoginRequest,
  type RegisterRequest,
  type UserPublic,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { AppError } from '../middleware/error.js';
import { AuthSessionModel } from '../models/auth-session.js';
import { UserModel, type UserDocument } from '../models/user.js';

const BCRYPT_ROUNDS = 10;

function toUserPublic(user: UserDocument): UserPublic {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

function shouldUseCrossSiteCookie(config: AppConfig): boolean {
  return (
    config.nodeEnv === 'production' ||
    config.allowedOrigins.some((origin) => origin.startsWith('https://'))
  );
}

export function getSessionCookieOptions(config: AppConfig): CookieOptions {
  const crossSite = shouldUseCrossSiteCookie(config);
  return {
    httpOnly: true,
    sameSite: crossSite ? 'none' : 'lax',
    secure: crossSite,
    path: '/',
    maxAge: config.sessionTtlHours * 60 * 60 * 1000,
  };
}

export function getClearCookieOptions(config: AppConfig): CookieOptions {
  const crossSite = shouldUseCrossSiteCookie(config);
  return {
    httpOnly: true,
    sameSite: crossSite ? 'none' : 'lax',
    secure: crossSite,
    path: '/',
  };
}

async function issueSessionToken(user: UserDocument, config: AppConfig): Promise<string> {
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 60 * 60 * 1000);

  await AuthSessionModel.create({
    userId: user._id,
    sessionId,
    expiresAt,
  });

  return jwt.sign(
    {
      sub: String(user._id),
      sid: sessionId,
      role: user.role,
    },
    config.jwtSecret,
    {
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
      expiresIn: `${config.sessionTtlHours}h`,
    },
  );
}

export async function registerHost(
  input: RegisterRequest,
  config: AppConfig,
): Promise<{ user: UserPublic; token: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await UserModel.findOne({ email: normalizedEmail }).lean();
  if (existing) {
    throw new AppError(409, ErrorCode.CONFLICT, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  let user: UserDocument;
  try {
    user = await UserModel.create({
      name: input.name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: 'HOST',
      isActive: true,
    });
  } catch (error) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    ) {
      throw new AppError(409, ErrorCode.CONFLICT, 'An account with this email already exists');
    }
    throw error;
  }

  const token = await issueSessionToken(user, config);
  return { user: toUserPublic(user), token };
}

export async function loginUser(
  input: LoginRequest,
  config: AppConfig,
): Promise<{ user: UserPublic; token: string }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await UserModel.findOne({ email: normalizedEmail });
  if (!user) {
    throw new AppError(401, ErrorCode.UNAUTHENTICATED, 'Invalid email or password');
  }

  const matches = await bcrypt.compare(input.password, user.passwordHash);
  if (!matches) {
    throw new AppError(401, ErrorCode.UNAUTHENTICATED, 'Invalid email or password');
  }

  if (!user.isActive) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'Account has been deactivated');
  }

  const token = await issueSessionToken(user, config);
  return { user: toUserPublic(user), token };
}

export async function logoutSession(sessionId: string): Promise<void> {
  await AuthSessionModel.updateOne(
    { sessionId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
}

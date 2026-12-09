import mongoose, { type SortOrder } from 'mongoose';
import {
  ErrorCode,
  type AdminModerateQuizRequest,
  type AdminQuizModerationItem,
  type AdminQuizzesQuery,
  type AdminUpdateUserRequest,
  type AdminUserItem,
  type AdminUsersQuery,
  type LibraryQuery,
  type LibraryQuizPreview,
  type PaginatedData,
  type QuizSummary,
} from '@ps04/contracts';
import { AppError } from '../middleware/error.js';
import { AuthSessionModel } from '../models/auth-session.js';
import { QuizModel } from '../models/quiz.js';
import { UserModel } from '../models/user.js';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const LIBRARY_SORT_MAP: Record<LibraryQuery['sort'], Record<string, SortOrder>> = {
  'updatedAt:desc': { updatedAt: -1 },
  'timesPlayed:desc': { timesPlayed: -1, updatedAt: -1 },
  'title:asc': { title: 1, updatedAt: -1 },
};

export const LIBRARY_CACHE_TTL_MS = 60_000;
const MAX_LIBRARY_CACHE_ENTRIES = 200;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const libraryListCache = new Map<string, CacheEntry<PaginatedData<QuizSummary>>>();
const libraryPreviewCache = new Map<string, CacheEntry<LibraryQuizPreview>>();

export function invalidatePublicLibraryCache(): void {
  libraryListCache.clear();
  libraryPreviewCache.clear();
}

function getCached<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function setCached<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (cache.size >= MAX_LIBRARY_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + LIBRARY_CACHE_TTL_MS });
}

export async function listPublicLibraryQuizzes(
  query: LibraryQuery,
): Promise<PaginatedData<QuizSummary>> {
  const cacheKey = JSON.stringify({
    page: query.page,
    limit: query.limit,
    sort: query.sort,
    search: query.search?.trim().toLowerCase() ?? '',
    subject: query.subject?.trim().toLowerCase() ?? '',
  });
  const cached = getCached(libraryListCache, cacheKey);
  if (cached) {
    return cached;
  }

  const filter: Record<string, unknown> = {
    visibility: 'PUBLIC',
    moderationStatus: 'APPROVED',
    archivedAt: null,
  };

  if (query.subject && query.subject.trim().length > 0) {
    filter.subject = new RegExp(`^${escapeRegExp(query.subject.trim())}$`, 'i');
  }

  if (query.search && query.search.trim().length > 0) {
    const regex = new RegExp(escapeRegExp(query.search.trim()), 'i');
    filter.$or = [{ title: regex }, { description: regex }, { subject: regex }];
  }

  const skip = (query.page - 1) * query.limit;
  const sort = LIBRARY_SORT_MAP[query.sort] ?? LIBRARY_SORT_MAP['updatedAt:desc'];

  const [docs, total] = await Promise.all([
    QuizModel.find(filter)
      .select(
        'title description subject coverUrl visibility moderationStatus revision timesPlayed lastPlayedAt updatedAt createdAt questions.id',
      )
      .sort(sort)
      .skip(skip)
      .limit(query.limit)
      .lean(),
    QuizModel.countDocuments(filter),
  ]);

  const result: PaginatedData<QuizSummary> = {
    items: docs.map((doc) => ({
      id: String(doc._id),
      title: doc.title,
      description: doc.description ?? '',
      subject: doc.subject ?? 'General',
      coverUrl: doc.coverUrl ?? '',
      visibility: doc.visibility,
      moderationStatus: doc.moderationStatus,
      questionCount: doc.questions.length,
      revision: doc.revision,
      timesPlayed: doc.timesPlayed,
      lastPlayedAt: doc.lastPlayedAt ? doc.lastPlayedAt.toISOString() : null,
      updatedAt: doc.updatedAt.toISOString(),
      createdAt: doc.createdAt.toISOString(),
    })),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };

  setCached(libraryListCache, cacheKey, result);
  return result;
}

export async function getPublicLibraryPreview(quizId: string): Promise<LibraryQuizPreview> {
  if (!mongoose.isValidObjectId(quizId)) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Public quiz not found');
  }

  const cached = getCached(libraryPreviewCache, quizId);
  if (cached) {
    return cached;
  }

  const doc = await QuizModel.findOne({
    _id: quizId,
    visibility: 'PUBLIC',
    moderationStatus: 'APPROVED',
    archivedAt: null,
  }).lean();

  if (!doc) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Public quiz not found');
  }

  const owner = await UserModel.findById(doc.ownerId).select('name').lean();

  // Sanitized preview: explicitly exclude isCorrect and acceptedAnswers
  const preview: LibraryQuizPreview = {
    id: String(doc._id),
    title: doc.title,
    description: doc.description ?? '',
    subject: doc.subject ?? 'General',
    coverUrl: doc.coverUrl ?? '',
    visibility: doc.visibility,
    moderationStatus: doc.moderationStatus,
    questionCount: doc.questions.length,
    revision: doc.revision,
    timesPlayed: doc.timesPlayed,
    lastPlayedAt: doc.lastPlayedAt ? doc.lastPlayedAt.toISOString() : null,
    updatedAt: doc.updatedAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
    ownerName: owner?.name ?? 'Community Host',
    questions: doc.questions.map((q, index) => ({
      id: q.id,
      type: q.type,
      text: q.text,
      imageUrl: q.imageUrl ?? '',
      options: q.options.map((opt) => ({
        id: opt.id,
        text: opt.text,
      })),
      timeLimitSec: q.timeLimitSec,
      multiplier: q.multiplier as 0 | 1 | 2,
      order: index,
    })),
  };

  setCached(libraryPreviewCache, quizId, preview);
  return preview;
}

export async function listAdminUsers(
  query: AdminUsersQuery,
): Promise<PaginatedData<AdminUserItem>> {
  const filter: Record<string, unknown> = {};
  if (query.role) {
    filter.role = query.role;
  }
  if (query.search && query.search.trim().length > 0) {
    const regex = new RegExp(escapeRegExp(query.search.trim()), 'i');
    filter.$or = [{ name: regex }, { email: regex }];
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    UserModel.find(filter)
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    UserModel.countDocuments(filter),
  ]);

  return {
    items: docs.map((u) => ({
      id: String(u._id),
      name: u.name,
      email: u.email,
      role: u.role,
      isActive: u.isActive,
      createdAt: u.createdAt.toISOString(),
      updatedAt: u.updatedAt.toISOString(),
    })),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
}

export async function updateUserActiveStatus(params: {
  actingAdminId: string;
  targetUserId: string;
  input: AdminUpdateUserRequest;
  onUserDeactivated?: (userId: string) => void;
}): Promise<AdminUserItem> {
  const { actingAdminId, targetUserId, input, onUserDeactivated } = params;

  if (!mongoose.isValidObjectId(targetUserId)) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'User not found');
  }

  if (actingAdminId === targetUserId && input.isActive === false) {
    throw new AppError(
      409,
      ErrorCode.CONFLICT,
      'Administrators cannot deactivate their own account',
    );
  }

  const updates: Record<string, unknown> = {};
  if (input.isActive !== undefined) {
    updates.isActive = input.isActive;
  }
  if (input.name !== undefined) {
    updates.name = input.name;
  }

  const updated = await UserModel.findByIdAndUpdate(
    targetUserId,
    { $set: updates },
    { returnDocument: 'after' },
  )
    .select('-passwordHash')
    .lean();

  if (!updated) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'User not found');
  }

  if (input.isActive === false) {
    await AuthSessionModel.updateMany(
      { userId: updated._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
    );
    onUserDeactivated?.(String(updated._id));
  }

  return {
    id: String(updated._id),
    name: updated.name,
    email: updated.email,
    role: updated.role,
    isActive: updated.isActive,
    createdAt: updated.createdAt.toISOString(),
    updatedAt: updated.updatedAt.toISOString(),
  };
}

export async function listModerationQuizzes(
  query: AdminQuizzesQuery,
): Promise<PaginatedData<AdminQuizModerationItem>> {
  const filter: Record<string, unknown> = {
    visibility: 'PUBLIC',
    archivedAt: null,
  };
  if (query.status) {
    filter.moderationStatus = query.status;
  }
  if (query.search && query.search.trim().length > 0) {
    const regex = new RegExp(escapeRegExp(query.search.trim()), 'i');
    filter.$or = [{ title: regex }, { subject: regex }];
  }

  const skip = (query.page - 1) * query.limit;
  const [docs, total] = await Promise.all([
    QuizModel.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(query.limit).lean(),
    QuizModel.countDocuments(filter),
  ]);

  const ownerIds = Array.from(new Set(docs.map((d) => String(d.ownerId))));
  const owners = await UserModel.find({ _id: { $in: ownerIds } })
    .select('name')
    .lean();
  const ownerNameMap = new Map(owners.map((o) => [String(o._id), o.name]));

  return {
    items: docs.map((doc) => ({
      id: String(doc._id),
      ownerId: String(doc.ownerId),
      ownerName: ownerNameMap.get(String(doc.ownerId)) ?? 'Unknown Host',
      title: doc.title,
      subject: doc.subject ?? 'General',
      visibility: doc.visibility,
      moderationStatus: doc.moderationStatus,
      moderationReason: doc.moderationReason ?? '',
      questionCount: doc.questions.length,
      timesPlayed: doc.timesPlayed,
      updatedAt: doc.updatedAt.toISOString(),
    })),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
}

export async function moderatePublicQuiz(
  quizId: string,
  input: AdminModerateQuizRequest,
): Promise<AdminQuizModerationItem> {
  if (!mongoose.isValidObjectId(quizId)) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Public quiz not found');
  }

  const updated = await QuizModel.findOneAndUpdate(
    { _id: quizId, visibility: 'PUBLIC', archivedAt: null },
    {
      $set: {
        moderationStatus: input.moderationStatus,
        moderationReason: input.reason ?? '',
      },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!updated) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Public quiz not found');
  }

  invalidatePublicLibraryCache();
  const owner = await UserModel.findById(updated.ownerId).select('name').lean();

  return {
    id: String(updated._id),
    ownerId: String(updated.ownerId),
    ownerName: owner?.name ?? 'Unknown Host',
    title: updated.title,
    subject: updated.subject ?? 'General',
    visibility: updated.visibility,
    moderationStatus: updated.moderationStatus,
    moderationReason: updated.moderationReason ?? '',
    questionCount: updated.questions.length,
    timesPlayed: updated.timesPlayed,
    updatedAt: updated.updatedAt.toISOString(),
  };
}

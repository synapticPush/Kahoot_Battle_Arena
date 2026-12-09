import mongoose, { type SortOrder } from 'mongoose';
import {
  ErrorCode,
  type CreateQuizRequest,
  type DuplicateQuizRequest,
  type ListQuizzesQuery,
  type PaginatedData,
  type Question,
  type QuizDetail,
  type QuizResultSessionItem,
  type QuizSort,
  type QuizSummary,
  type UpdateQuizRequest,
} from '@ps04/contracts';
import { AppError } from '../middleware/error.js';
import { GameModel } from '../models/game.js';
import { PlayerModel } from '../models/player.js';
import { QuizModel, type QuizDocument } from '../models/quiz.js';
import { invalidatePublicLibraryCache } from './admin.js';
import {
  QUIZ_DETAIL_CACHE_TTL_MS,
  QUIZ_LIST_CACHE_TTL_MS,
  backendCache,
  invalidateQuizCaches,
} from './cache.js';

function toQuizSummary(
  doc: QuizDocument,
  meta?: { latestGameId: string | null; completedSessionsCount: number },
): QuizSummary {
  return {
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
    ...(meta !== undefined ? meta : {}),
  };
}

function toQuizDetail(doc: QuizDocument): QuizDetail {
  return {
    ...toQuizSummary(doc),
    ownerId: String(doc.ownerId),
    questions: doc.questions.map((q, index) => ({
      id: q.id,
      type: q.type,
      text: q.text,
      imageUrl: q.imageUrl ?? '',
      options: q.options.map((opt) => ({
        id: opt.id,
        text: opt.text,
        isCorrect: opt.isCorrect,
      })),
      acceptedAnswers: [...q.acceptedAnswers],
      timeLimitSec: q.timeLimitSec,
      multiplier: q.multiplier as 0 | 1 | 2,
      order: index,
    })),
  };
}

function normalizeQuestions(questions: Question[]): Question[] {
  return questions.map((q, index) => ({
    ...q,
    imageUrl: q.imageUrl ?? '',
    order: index,
  }));
}

const SORT_MAP: Record<QuizSort, Record<string, SortOrder>> = {
  'createdAt:desc': { createdAt: -1, updatedAt: -1 },
  'createdAt:asc': { createdAt: 1, updatedAt: 1 },
  'updatedAt:desc': { updatedAt: -1 },
  'updatedAt:asc': { updatedAt: 1 },
  'title:asc': { title: 1, updatedAt: -1 },
  'lastPlayedAt:desc': { lastPlayedAt: -1, updatedAt: -1 },
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function listOwnedQuizzes(
  ownerId: string,
  query: ListQuizzesQuery,
): Promise<PaginatedData<QuizSummary>> {
  const cacheKey = `quizzes:user:${ownerId}:${JSON.stringify({
    page: query.page,
    limit: query.limit,
    sort: query.sort,
    search: query.search?.trim().toLowerCase() ?? '',
  })}`;
  const cached = backendCache.get<PaginatedData<QuizSummary>>(cacheKey);
  if (cached) {
    return cached;
  }

  const filter: Record<string, unknown> = {
    ownerId: new mongoose.Types.ObjectId(ownerId),
    archivedAt: null,
  };

  if (query.search && query.search.trim().length > 0) {
    const regex = new RegExp(escapeRegExp(query.search.trim()), 'i');
    filter.$or = [{ title: regex }, { subject: regex }];
  }

  const skip = (query.page - 1) * query.limit;
  const sort = SORT_MAP[query.sort] ?? SORT_MAP['updatedAt:desc'];

  const [docs, total] = await Promise.all([
    QuizModel.find(filter)
      .select(
        'ownerId title description subject coverUrl visibility moderationStatus revision timesPlayed lastPlayedAt updatedAt createdAt questions.id',
      )
      .sort(sort)
      .skip(skip)
      .limit(query.limit)
      .lean(),
    QuizModel.countDocuments(filter),
  ]);

  const metaByQuizId = new Map<
    string,
    { latestGameId: string | null; completedSessionsCount: number }
  >();
  if (docs.length > 0) {
    const quizObjectIds = docs.map((d) => d._id);
    const endedGames = await GameModel.find({
      hostId: new mongoose.Types.ObjectId(ownerId),
      quizId: { $in: quizObjectIds },
      $or: [{ active: false }, { status: { $in: ['ENDED', 'INTERRUPTED'] } }],
    })
      .select('_id quizId endedAt createdAt')
      .sort({ endedAt: -1, createdAt: -1 })
      .lean();

    for (const game of endedGames) {
      const qId = String(game.quizId);
      const existing = metaByQuizId.get(qId);
      if (!existing) {
        metaByQuizId.set(qId, {
          latestGameId: String(game._id),
          completedSessionsCount: 1,
        });
      } else {
        existing.completedSessionsCount += 1;
      }
    }
  }

  const result: PaginatedData<QuizSummary> = {
    items: docs.map((doc) =>
      toQuizSummary(
        doc,
        metaByQuizId.get(String(doc._id)) ?? { latestGameId: null, completedSessionsCount: 0 },
      ),
    ),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
  backendCache.set(cacheKey, result, QUIZ_LIST_CACHE_TTL_MS);
  return result;
}

export async function listQuizResultSessions(
  ownerId: string,
  quizId: string,
): Promise<QuizResultSessionItem[]> {
  const quiz = await findOwnedQuizDoc(ownerId, quizId);
  const games = await GameModel.find({
    quizId: quiz._id,
    hostId: quiz.ownerId,
    $or: [{ active: false }, { status: { $in: ['ENDED', 'INTERRUPTED'] } }],
  })
    .select('_id pin status endReason phase completedRounds startedAt endedAt createdAt')
    .sort({ endedAt: -1, createdAt: -1 })
    .limit(25)
    .lean();

  if (games.length === 0) {
    return [];
  }

  const gameIds = games.map((g) => g._id);
  const playerCounts = await PlayerModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>(
    [
      { $match: { gameId: { $in: gameIds }, kicked: false } },
      { $group: { _id: '$gameId', count: { $sum: 1 } } },
    ],
  );
  const countMap = new Map(playerCounts.map((row) => [String(row._id), row.count]));

  return games.map((game) => ({
    gameId: String(game._id),
    pin: game.pin,
    status: game.status,
    endReason: game.endReason ?? null,
    partialReport:
      game.status === 'INTERRUPTED' ||
      game.endReason === 'HOST_ENDED_EARLY' ||
      game.endReason === 'HOST_DISCONNECTED_TIMEOUT' ||
      game.endReason === 'SERVER_RESTART' ||
      (game.completedRounds?.length ?? 0) < quiz.questions.length,
    startedAt: game.startedAt ? game.startedAt.toISOString() : null,
    endedAt: game.endedAt ? game.endedAt.toISOString() : null,
    createdAt: game.createdAt.toISOString(),
    totalPlayers: countMap.get(String(game._id)) ?? 0,
  }));
}

export async function createQuiz(ownerId: string, input: CreateQuizRequest): Promise<QuizDetail> {
  const doc = await QuizModel.create({
    ownerId: new mongoose.Types.ObjectId(ownerId),
    title: input.title,
    description: input.description ?? '',
    subject: input.subject ?? 'General',
    coverUrl: input.coverUrl ?? '',
    visibility: input.visibility ?? 'PRIVATE',
    moderationStatus: 'PENDING',
    questions: normalizeQuestions(input.questions ?? []),
    revision: 1,
  });

  invalidateQuizCaches(ownerId);
  invalidatePublicLibraryCache();
  return toQuizDetail(doc);
}

export async function findOwnedQuizDoc(ownerId: string, quizId: string): Promise<QuizDocument> {
  if (!mongoose.isValidObjectId(quizId)) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Quiz not found');
  }

  const doc = await QuizModel.findOne({ _id: quizId, archivedAt: null }).lean();
  if (!doc) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Quiz not found');
  }

  if (String(doc.ownerId) !== ownerId) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'You do not own this quiz');
  }

  return doc;
}

export async function getOwnedQuiz(ownerId: string, quizId: string): Promise<QuizDetail> {
  const cacheKey = `quiz:${ownerId}:${quizId}`;
  const cached = backendCache.get<QuizDetail>(cacheKey);
  if (cached) {
    return cached;
  }

  const doc = await findOwnedQuizDoc(ownerId, quizId);
  const detail = toQuizDetail(doc);
  backendCache.set(cacheKey, detail, QUIZ_DETAIL_CACHE_TTL_MS);
  return detail;
}

export async function updateOwnedQuiz(
  ownerId: string,
  quizId: string,
  input: UpdateQuizRequest,
): Promise<QuizDetail> {
  const existing = await findOwnedQuizDoc(ownerId, quizId);

  const updates: Record<string, unknown> = {};
  if (input.title !== undefined) updates.title = input.title;
  if (input.description !== undefined) updates.description = input.description;
  if (input.subject !== undefined) updates.subject = input.subject;
  if (input.coverUrl !== undefined) updates.coverUrl = input.coverUrl;
  if (input.visibility !== undefined) {
    updates.visibility = input.visibility;
    if (input.visibility === 'PUBLIC' && existing.visibility === 'PRIVATE') {
      updates.moderationStatus = 'PENDING';
    }
  }
  if (input.questions !== undefined) {
    updates.questions = normalizeQuestions(input.questions);
  }

  const updated = await QuizModel.findOneAndUpdate(
    {
      _id: existing._id,
      ownerId: existing.ownerId,
      archivedAt: null,
      revision: input.revision,
    },
    {
      $set: updates,
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  ).lean();

  if (!updated) {
    throw new AppError(
      409,
      ErrorCode.STALE_REVISION,
      'This quiz has been updated elsewhere. Reload the latest version before saving.',
      { currentRevision: existing.revision },
    );
  }

  invalidateQuizCaches(ownerId, quizId);
  invalidatePublicLibraryCache();
  return toQuizDetail(updated);
}

export async function archiveOwnedQuiz(
  ownerId: string,
  quizId: string,
): Promise<{ id: string; archived: true }> {
  const existing = await findOwnedQuizDoc(ownerId, quizId);
  await QuizModel.updateOne({ _id: existing._id }, { $set: { archivedAt: new Date() } });
  invalidateQuizCaches(ownerId, quizId);
  invalidatePublicLibraryCache();
  return { id: String(existing._id), archived: true };
}

export async function duplicateQuiz(
  ownerId: string,
  quizId: string,
  input: DuplicateQuizRequest,
): Promise<QuizDetail> {
  if (!mongoose.isValidObjectId(quizId)) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Quiz not found');
  }

  const source = await QuizModel.findOne({ _id: quizId, archivedAt: null }).lean();
  if (!source) {
    throw new AppError(404, ErrorCode.NOT_FOUND, 'Quiz not found');
  }

  const isOwner = String(source.ownerId) === ownerId;
  const isApprovedPublic = source.visibility === 'PUBLIC' && source.moderationStatus === 'APPROVED';

  if (!isOwner && !isApprovedPublic) {
    throw new AppError(403, ErrorCode.FORBIDDEN, 'You cannot duplicate this quiz');
  }

  const copyTitle = input.title?.trim() || `${source.title} (Copy)`.slice(0, 140);
  const copy = await QuizModel.create({
    ownerId: new mongoose.Types.ObjectId(ownerId),
    title: copyTitle,
    description: source.description ?? '',
    subject: source.subject ?? 'General',
    coverUrl: source.coverUrl ?? '',
    visibility: 'PRIVATE',
    moderationStatus: 'PENDING',
    questions: source.questions.map((q, index) => ({
      id: q.id,
      type: q.type,
      text: q.text,
      imageUrl: q.imageUrl ?? '',
      options: q.options.map((opt) => ({
        id: opt.id,
        text: opt.text,
        isCorrect: opt.isCorrect,
      })),
      acceptedAnswers: [...q.acceptedAnswers],
      timeLimitSec: q.timeLimitSec,
      multiplier: q.multiplier,
      order: index,
    })),
    revision: 1,
  });

  invalidateQuizCaches(ownerId);
  return toQuizDetail(copy);
}

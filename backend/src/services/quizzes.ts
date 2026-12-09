import mongoose, { type SortOrder } from 'mongoose';
import {
  ErrorCode,
  type CreateQuizRequest,
  type DuplicateQuizRequest,
  type ListQuizzesQuery,
  type PaginatedData,
  type Question,
  type QuizDetail,
  type QuizSort,
  type QuizSummary,
  type UpdateQuizRequest,
} from '@ps04/contracts';
import { AppError } from '../middleware/error.js';
import { QuizModel, type QuizDocument } from '../models/quiz.js';
import { invalidatePublicLibraryCache } from './admin.js';

function toQuizSummary(doc: QuizDocument): QuizSummary {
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
    QuizModel.find(filter).sort(sort).skip(skip).limit(query.limit).lean(),
    QuizModel.countDocuments(filter),
  ]);

  return {
    items: docs.map(toQuizSummary),
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.ceil(total / query.limit),
  };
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
  const doc = await findOwnedQuizDoc(ownerId, quizId);
  return toQuizDetail(doc);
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

  invalidatePublicLibraryCache();
  return toQuizDetail(updated);
}

export async function archiveOwnedQuiz(
  ownerId: string,
  quizId: string,
): Promise<{ id: string; archived: true }> {
  const existing = await findOwnedQuizDoc(ownerId, quizId);
  await QuizModel.updateOne({ _id: existing._id }, { $set: { archivedAt: new Date() } });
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

  return toQuizDetail(copy);
}

import { z } from 'zod';
import { PaginationQuerySchema } from './common.js';
import { GameStatusSchema } from './game.js';
import { MAX_QUESTIONS_PER_QUIZ, OptionalImageUrlSchema, QuestionSchema } from './question.js';

export const QuizVisibilitySchema = z.enum(['PRIVATE', 'PUBLIC']);
export type QuizVisibility = z.infer<typeof QuizVisibilitySchema>;

export const ModerationStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export type ModerationStatus = z.infer<typeof ModerationStatusSchema>;

export const QuizSortSchema = z
  .enum([
    'createdAt:desc',
    'createdAt:asc',
    'updatedAt:desc',
    'updatedAt:asc',
    'title:asc',
    'lastPlayedAt:desc',
  ])
  .default('updatedAt:desc');
export type QuizSort = z.infer<typeof QuizSortSchema>;

export const ListQuizzesQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  sort: QuizSortSchema,
});
export type ListQuizzesQuery = z.infer<typeof ListQuizzesQuerySchema>;

export const QuizSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  subject: z.string(),
  coverUrl: z.string(),
  visibility: QuizVisibilitySchema,
  moderationStatus: ModerationStatusSchema,
  questionCount: z.number().int().min(0),
  revision: z.number().int().min(1),
  timesPlayed: z.number().int().min(0),
  lastPlayedAt: z.string().nullable(),
  updatedAt: z.string(),
  createdAt: z.string(),
  latestGameId: z.string().nullable().optional(),
  completedSessionsCount: z.number().int().min(0).optional(),
});
export type QuizSummary = z.infer<typeof QuizSummarySchema>;

export const QuizDetailSchema = QuizSummarySchema.extend({
  ownerId: z.string(),
  questions: z.array(QuestionSchema),
});
export type QuizDetail = z.infer<typeof QuizDetailSchema>;

export const CreateQuizRequestSchema = z.object({
  title: z.string().trim().min(1, 'Quiz title is required').max(140),
  description: z.string().trim().max(1000).optional().default(''),
  subject: z.string().trim().max(80).optional().default('General'),
  coverUrl: OptionalImageUrlSchema.optional().default(''),
  visibility: QuizVisibilitySchema.optional().default('PRIVATE'),
  questions: z.array(QuestionSchema).max(MAX_QUESTIONS_PER_QUIZ).optional().default([]),
});
export type CreateQuizInput = z.input<typeof CreateQuizRequestSchema>;
export type CreateQuizRequest = z.infer<typeof CreateQuizRequestSchema>;

export const UpdateQuizRequestSchema = z.object({
  revision: z.number().int().min(1),
  title: z.string().trim().min(1, 'Quiz title is required').max(140).optional(),
  description: z.string().trim().max(1000).optional(),
  subject: z.string().trim().max(80).optional(),
  coverUrl: OptionalImageUrlSchema.optional(),
  visibility: QuizVisibilitySchema.optional(),
  questions: z.array(QuestionSchema).max(MAX_QUESTIONS_PER_QUIZ).optional(),
});
export type UpdateQuizRequest = z.infer<typeof UpdateQuizRequestSchema>;

export const DuplicateQuizRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(140).optional(),
  })
  .optional()
  .default({});
export type DuplicateQuizRequest = z.infer<typeof DuplicateQuizRequestSchema>;

export const ArchiveQuizDataSchema = z.object({
  id: z.string(),
  archived: z.literal(true),
});
export type ArchiveQuizData = z.infer<typeof ArchiveQuizDataSchema>;

export const QuizResultSessionItemSchema = z.object({
  gameId: z.string(),
  pin: z.string(),
  status: GameStatusSchema,
  endReason: z.string().nullable(),
  partialReport: z.boolean(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  createdAt: z.string(),
  totalPlayers: z.number().int().min(0),
});
export type QuizResultSessionItem = z.infer<typeof QuizResultSessionItemSchema>;

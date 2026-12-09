import { z } from 'zod';
import { UserRoleSchema } from './auth.js';
import { PaginationQuerySchema } from './common.js';
import { QuestionMultiplierSchema, QuestionTypeSchema } from './question.js';
import { ModerationStatusSchema, QuizSummarySchema, QuizVisibilitySchema } from './quiz.js';

export const LibraryQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  subject: z.string().trim().max(80).optional(),
  sort: z.enum(['updatedAt:desc', 'timesPlayed:desc', 'title:asc']).default('updatedAt:desc'),
});
export type LibraryQuery = z.infer<typeof LibraryQuerySchema>;

export const LibraryQuestionPreviewSchema = z.object({
  id: z.string(),
  type: QuestionTypeSchema,
  text: z.string(),
  imageUrl: z.string(),
  options: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
    }),
  ),
  timeLimitSec: z.number().int().min(5).max(120),
  multiplier: QuestionMultiplierSchema,
  order: z.number().int().min(0),
});
export type LibraryQuestionPreview = z.infer<typeof LibraryQuestionPreviewSchema>;

export const LibraryQuizPreviewSchema = QuizSummarySchema.extend({
  ownerName: z.string(),
  questions: z.array(LibraryQuestionPreviewSchema),
});
export type LibraryQuizPreview = z.infer<typeof LibraryQuizPreviewSchema>;

export const AdminUsersQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(100).optional(),
  role: UserRoleSchema.optional(),
});
export type AdminUsersQuery = z.infer<typeof AdminUsersQuerySchema>;

export const AdminUserItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string().email(),
  role: UserRoleSchema,
  isActive: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AdminUserItem = z.infer<typeof AdminUserItemSchema>;

export const AdminUpdateUserRequestSchema = z
  .object({
    isActive: z.boolean().optional(),
    name: z.string().trim().min(2).max(60).optional(),
  })
  .refine((v) => v.isActive !== undefined || v.name !== undefined, {
    message: 'Provide at least one field to update',
  });
export type AdminUpdateUserRequest = z.infer<typeof AdminUpdateUserRequestSchema>;

export const AdminQuizzesQuerySchema = PaginationQuerySchema.extend({
  status: ModerationStatusSchema.optional(),
  search: z.string().trim().max(100).optional(),
});
export type AdminQuizzesQuery = z.infer<typeof AdminQuizzesQuerySchema>;

export const AdminQuizModerationItemSchema = z.object({
  id: z.string(),
  ownerId: z.string(),
  ownerName: z.string(),
  title: z.string(),
  subject: z.string(),
  visibility: QuizVisibilitySchema,
  moderationStatus: ModerationStatusSchema,
  moderationReason: z.string(),
  questionCount: z.number().int().min(0),
  timesPlayed: z.number().int().min(0),
  updatedAt: z.string(),
});
export type AdminQuizModerationItem = z.infer<typeof AdminQuizModerationItemSchema>;

export const AdminModerateQuizRequestSchema = z.object({
  moderationStatus: ModerationStatusSchema,
  reason: z.string().trim().max(300).optional(),
});
export type AdminModerateQuizRequest = z.infer<typeof AdminModerateQuizRequestSchema>;

export const AdminMetricsDataSchema = z.object({
  liveGames: z.number().int().min(0),
  playersOnline: z.number().int().min(0),
  asOf: z.string(),
});
export type AdminMetricsData = z.infer<typeof AdminMetricsDataSchema>;

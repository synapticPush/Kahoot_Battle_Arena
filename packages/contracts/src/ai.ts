import { z } from 'zod';
import { QuestionSchema, QuestionTypeSchema } from './question.js';

export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_AI_QUESTIONS_COUNT = 20;
export const MAX_AI_SPECIFICATIONS_CHARS = 1000;

export const AiSourceSchema = z.enum(['TOPIC', 'PDF']);
export type AiSource = z.infer<typeof AiSourceSchema>;

export const AiDifficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']);
export type AiDifficulty = z.infer<typeof AiDifficultySchema>;

export const AiJobStatusSchema = z.enum(['PENDING', 'READY_FOR_REVIEW', 'FAILED']);
export type AiJobStatus = z.infer<typeof AiJobStatusSchema>;

export const AiGenerateFormSchema = z.object({
  topic: z.string().trim().max(500).optional(),
  count: z.coerce.number().int().min(1).max(MAX_AI_QUESTIONS_COUNT).default(5),
  types: z.preprocess(
    (raw) => {
      if (Array.isArray(raw)) return raw;
      if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed.startsWith('[')) {
          try {
            return JSON.parse(trimmed) as unknown;
          } catch {
            return trimmed
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
          }
        }
        return trimmed
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      return ['MCQ'];
    },
    z.array(QuestionTypeSchema).min(1).max(5).default(['MCQ']),
  ),
  difficulty: AiDifficultySchema.default('MEDIUM'),
  specifications: z.string().trim().max(MAX_AI_SPECIFICATIONS_CHARS).optional(),
});
export type AiGenerateForm = z.infer<typeof AiGenerateFormSchema>;

export const AiGenerateResponseSchema = z.object({
  jobId: z.string(),
  status: z.literal('READY_FOR_REVIEW'),
  draftQuestions: z.array(QuestionSchema),
});
export type AiGenerateResponse = z.infer<typeof AiGenerateResponseSchema>;

export const AiJobDetailSchema = z.object({
  id: z.string(),
  source: AiSourceSchema,
  status: AiJobStatusSchema,
  draftQuestions: z.array(QuestionSchema).optional(),
  errorCode: z.string().optional(),
  createdAt: z.string(),
});
export type AiJobDetail = z.infer<typeof AiJobDetailSchema>;

export const MediaUploadResponseSchema = z.object({
  assetId: z.string(),
  url: z.string().url(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
});
export type MediaUploadResponse = z.infer<typeof MediaUploadResponseSchema>;

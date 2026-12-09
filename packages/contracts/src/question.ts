import { z } from 'zod';

export const MAX_QUESTIONS_PER_QUIZ = 50;

export const QuestionTypeSchema = z.enum([
  'MCQ',
  'TRUE_FALSE',
  'MULTI_SELECT',
  'TYPED_ANSWER',
  'POLL',
]);
export type QuestionType = z.infer<typeof QuestionTypeSchema>;

export const QuestionMultiplierSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
export type QuestionMultiplier = z.infer<typeof QuestionMultiplierSchema>;

export const QuestionOptionSchema = z.object({
  id: z.string().trim().min(1).max(64),
  text: z.string().trim().min(1, 'Option text is required').max(200),
  isCorrect: z.boolean(),
});
export type QuestionOption = z.infer<typeof QuestionOptionSchema>;

export function normalizeTypedAnswer(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export const OptionalImageUrlSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (val === '') return true;
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Image URL must be a valid http(s) URL' },
  );

export const QuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    type: QuestionTypeSchema,
    text: z.string().trim().min(1, 'Question text is required').max(500),
    imageUrl: OptionalImageUrlSchema.optional().default(''),
    options: z.array(QuestionOptionSchema).max(6).default([]),
    acceptedAnswers: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
    timeLimitSec: z.number().int().min(5).max(120).default(20),
    multiplier: QuestionMultiplierSchema.default(1),
    order: z.number().int().min(0),
  })
  .superRefine((q, ctx) => {
    const optionIds = new Set<string>();
    for (const opt of q.options) {
      if (optionIds.has(opt.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['options'],
          message: 'Option IDs must be unique within a question',
        });
        break;
      }
      optionIds.add(opt.id);
    }

    const correctCount = q.options.filter((o) => o.isCorrect).length;

    switch (q.type) {
      case 'MCQ': {
        if (q.options.length < 2 || q.options.length > 4) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'MCQ questions must have between 2 and 4 options',
          });
        }
        if (correctCount !== 1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'MCQ questions must have exactly 1 correct option',
          });
        }
        break;
      }
      case 'TRUE_FALSE': {
        if (q.options.length !== 2) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'True/False questions must have exactly 2 options',
          });
        }
        if (correctCount !== 1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'True/False questions must have exactly 1 correct option',
          });
        }
        break;
      }
      case 'MULTI_SELECT': {
        if (q.options.length < 2 || q.options.length > 6) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'Multi-select questions must have between 2 and 6 options',
          });
        }
        if (correctCount < 2) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'Multi-select questions must have at least 2 correct options',
          });
        }
        break;
      }
      case 'TYPED_ANSWER': {
        const normalized = q.acceptedAnswers.map(normalizeTypedAnswer).filter(Boolean);
        if (normalized.length < 1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['acceptedAnswers'],
            message: 'Typed-answer questions require at least 1 accepted answer variant',
          });
        }
        break;
      }
      case 'POLL': {
        if (q.options.length < 2 || q.options.length > 6) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'Poll questions must have between 2 and 6 options',
          });
        }
        if (correctCount !== 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['options'],
            message: 'Poll questions cannot have any correct option',
          });
        }
        if (q.multiplier !== 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['multiplier'],
            message: 'Poll questions must have a 0x points multiplier',
          });
        }
        break;
      }
    }
  });

export type Question = z.infer<typeof QuestionSchema>;

import { z } from 'zod';
import { GameStatusSchema } from './game.js';
import { QuestionTypeSchema } from './question.js';
import { OptionDistributionSchema } from './socket.js';

export const ReportGameInfoSchema = z.object({
  id: z.string(),
  pin: z.string(),
  quizId: z.string(),
  title: z.string(),
  subject: z.string(),
  status: GameStatusSchema,
  endReason: z.string().nullable(),
  partialReport: z.boolean(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
});
export type ReportGameInfo = z.infer<typeof ReportGameInfoSchema>;

export const ReportSummarySchema = z.object({
  totalPlayers: z.number().int().min(0),
  totalQuestions: z.number().int().min(0),
  completedQuestions: z.number().int().min(0),
  averageScore: z.number().min(0),
  overallAccuracy: z.number().min(0).max(100),
});
export type ReportSummary = z.infer<typeof ReportSummarySchema>;

export const ReportQuestionRowSchema = z.object({
  questionIndex: z.number().int().min(0),
  questionId: z.string(),
  type: QuestionTypeSchema,
  text: z.string(),
  multiplier: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  eligibleCount: z.number().int().min(0),
  answeredCount: z.number().int().min(0),
  correctCount: z.number().int().min(0),
  accuracy: z.number().min(0).max(100),
  distribution: z.array(OptionDistributionSchema),
});
export type ReportQuestionRow = z.infer<typeof ReportQuestionRowSchema>;

export const ReportPlayerOutcomeSchema = z.object({
  questionIndex: z.number().int().min(0),
  correct: z.boolean().nullable(),
  points: z.number().int().min(0),
  responseMs: z.number().int().min(0),
  answered: z.boolean(),
});
export type ReportPlayerOutcome = z.infer<typeof ReportPlayerOutcomeSchema>;

export const ReportPlayerRowSchema = z.object({
  playerId: z.string(),
  nickname: z.string(),
  rank: z.number().int().min(1),
  score: z.number().int().min(0),
  totalResponseMs: z.number().int().min(0),
  outcomes: z.array(ReportPlayerOutcomeSchema),
});
export type ReportPlayerRow = z.infer<typeof ReportPlayerRowSchema>;

export const GameReportSchema = z.object({
  game: ReportGameInfoSchema,
  summary: ReportSummarySchema,
  questions: z.array(ReportQuestionRowSchema),
  hardestQuestions: z.array(ReportQuestionRowSchema),
  players: z.array(ReportPlayerRowSchema),
});
export type GameReport = z.infer<typeof GameReportSchema>;

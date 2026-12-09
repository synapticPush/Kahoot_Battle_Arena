import { z } from 'zod';
import {
  GAME_PIN_REGEX,
  GamePhaseSchema,
  GameStatusSchema,
  normalizeNicknameDisplay,
} from './game.js';
import { QuestionMultiplierSchema, QuestionTypeSchema } from './question.js';

export const SocketCommandErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});
export type SocketCommandError = z.infer<typeof SocketCommandErrorSchema>;

export type SocketCommandAck<T = Record<string, unknown>> =
  { ok: true; data?: T } | { ok: false; error: SocketCommandError };

export const HostConnectPayloadSchema = z.object({
  pin: z.string().trim().regex(GAME_PIN_REGEX, 'PIN must be 6 digits'),
});
export type HostConnectPayload = z.infer<typeof HostConnectPayloadSchema>;

export const PlayerConnectPayloadSchema = z.object({
  pin: z.string().trim().regex(GAME_PIN_REGEX, 'PIN must be 6 digits'),
  playerToken: z.string().trim().min(16, 'Invalid player token').max(256),
});
export type PlayerConnectPayload = z.infer<typeof PlayerConnectPayloadSchema>;

export const HostExpectedVersionSchema = z.object({
  expectedVersion: z.number().int().min(0),
});
export type HostExpectedVersionPayload = z.infer<typeof HostExpectedVersionSchema>;

export const HostLockPayloadSchema = HostExpectedVersionSchema.extend({
  locked: z.boolean(),
});
export type HostLockPayload = z.infer<typeof HostLockPayloadSchema>;

export const HostUpdateSettingsPayloadSchema = HostExpectedVersionSchema.extend({
  autoAdvance: z.boolean().optional(),
  showCorrectOption: z.boolean().optional(),
  showLeaderboardAfterEachQuestion: z.boolean().optional(),
});
export type HostUpdateSettingsPayload = z.infer<typeof HostUpdateSettingsPayloadSchema>;

export const GameSettingsUpdatedPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  autoAdvance: z.boolean(),
  showCorrectOption: z.boolean(),
  showLeaderboardAfterEachQuestion: z.boolean().default(true),
});
export type GameSettingsUpdatedPayload = z.infer<typeof GameSettingsUpdatedPayloadSchema>;

export const HostKickPayloadSchema = HostExpectedVersionSchema.extend({
  playerId: z.string().trim().min(1),
});
export type HostKickPayload = z.infer<typeof HostKickPayloadSchema>;

export const HostRenamePayloadSchema = HostExpectedVersionSchema.extend({
  playerId: z.string().trim().min(1),
  nickname: z
    .string()
    .transform((v) => normalizeNicknameDisplay(v))
    .pipe(z.string().min(2).max(15)),
});
export type HostRenamePayload = z.infer<typeof HostRenamePayloadSchema>;

export const AnswerSubmitPayloadSchema = z
  .object({
    questionIndex: z.number().int().min(0),
    optionIds: z.array(z.string().trim().min(1)).max(6).optional(),
    text: z.string().max(300).optional(),
    clientElapsedMs: z.number().nonnegative().optional(),
  })
  .refine(
    (data) => data.optionIds !== undefined || data.text !== undefined,
    'Answer must include optionIds or text',
  );
export type AnswerSubmitPayload = z.infer<typeof AnswerSubmitPayloadSchema>;

export const AnswerAckSchema = z.object({
  questionIndex: z.number().int().min(0),
  accepted: z.boolean(),
  duplicate: z.boolean().optional(),
  code: z.string().optional(),
  message: z.string().optional(),
});
export type AnswerAck = z.infer<typeof AnswerAckSchema>;

export const LobbyPlayerSummarySchema = z.object({
  playerId: z.string(),
  nickname: z.string(),
  connected: z.boolean(),
  joinedAt: z.string(),
});
export type LobbyPlayerSummary = z.infer<typeof LobbyPlayerSummarySchema>;

export const LobbyPlayersEventSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  players: z.array(LobbyPlayerSummarySchema),
  totalCount: z.number().int().min(0),
  connectedCount: z.number().int().min(0),
});
export type LobbyPlayersEvent = z.infer<typeof LobbyPlayersEventSchema>;

export const AnswerCountEventSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  questionIndex: z.number().int().min(0),
  answered: z.number().int().min(0),
  total: z.number().int().min(0),
});
export type AnswerCountEvent = z.infer<typeof AnswerCountEventSchema>;

export const PublicQuestionOptionSchema = z.object({
  id: z.string(),
  text: z.string(),
});
export type PublicQuestionOption = z.infer<typeof PublicQuestionOptionSchema>;

export const QuestionShowPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  index: z.number().int().min(0),
  total: z.number().int().min(1),
  type: QuestionTypeSchema,
  text: z.string(),
  imageUrl: z.string(),
  options: z.array(PublicQuestionOptionSchema),
  timeLimitSec: z.number().int().min(5).max(120),
  multiplier: QuestionMultiplierSchema,
  releasedAt: z.number(),
  deadlineAt: z.number(),
});
export type QuestionShowPayload = z.infer<typeof QuestionShowPayloadSchema>;

export const OptionDistributionSchema = z.object({
  optionId: z.string(),
  text: z.string(),
  count: z.number().int().min(0),
  isCorrect: z.boolean(),
});
export type OptionDistribution = z.infer<typeof OptionDistributionSchema>;

export const QuestionRevealPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  questionIndex: z.number().int().min(0),
  type: QuestionTypeSchema,
  correctOptionIds: z.array(z.string()),
  acceptedAnswers: z.array(z.string()),
  distribution: z.array(OptionDistributionSchema),
  totalEligible: z.number().int().min(0),
  totalAnswered: z.number().int().min(0),
  correctCount: z.number().int().min(0),
  autoAdvanceAt: z.number().nullable(),
});
export type QuestionRevealPayload = z.infer<typeof QuestionRevealPayloadSchema>;

export const LeaderboardEntrySchema = z.object({
  playerId: z.string(),
  nickname: z.string(),
  score: z.number().int().min(0),
  rank: z.number().int().min(1),
  rankDelta: z.number().int(),
  streak: z.number().int().min(0),
  correctCount: z.number().int().min(0).optional(),
  accuracy: z.number().min(0).max(100).optional(),
  averageResponseMs: z.number().min(0).optional(),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const LeaderboardPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  questionIndex: z.number().int().min(0),
  entries: z.array(LeaderboardEntrySchema),
  totalPlayers: z.number().int().min(0),
});
export type LeaderboardPayload = z.infer<typeof LeaderboardPayloadSchema>;

export const QuizReviewOptionSchema = z.object({
  id: z.string(),
  text: z.string(),
  isCorrect: z.boolean(),
});
export type QuizReviewOption = z.infer<typeof QuizReviewOptionSchema>;

export const QuizReviewQuestionSchema = z.object({
  questionIndex: z.number().int().min(0),
  type: QuestionTypeSchema,
  text: z.string(),
  timeLimitSec: z.number().int().min(1),
  options: z.array(QuizReviewOptionSchema),
  acceptedAnswers: z.array(z.string()),
});
export type QuizReviewQuestion = z.infer<typeof QuizReviewQuestionSchema>;

export const PlayerQuestionOutcomeSchema = z.object({
  questionIndex: z.number().int().min(0),
  submittedOptionIds: z.array(z.string()),
  submittedText: z.string().nullable(),
  correct: z.boolean().nullable(),
  points: z.number().int().min(0),
  responseMs: z.number().min(0),
});
export type PlayerQuestionOutcome = z.infer<typeof PlayerQuestionOutcomeSchema>;

export const GamePodiumPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  entries: z.array(LeaderboardEntrySchema),
  totalPlayers: z.number().int().min(0),
  reportAvailable: z.boolean(),
  quizTitle: z.string().optional(),
  quizReview: z.array(QuizReviewQuestionSchema).optional(),
});
export type GamePodiumPayload = z.infer<typeof GamePodiumPayloadSchema>;

export const PlayerResultPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  questionIndex: z.number().int().min(0),
  correct: z.boolean().nullable(),
  points: z.number().int().min(0),
  basePoints: z.number().int().min(0),
  streakBonus: z.number().int().min(0),
  streak: z.number().int().min(0),
  rank: z.number().int().min(1),
  score: z.number().int().min(0),
  totalPlayers: z.number().int().min(0),
});
export type PlayerResultPayload = z.infer<typeof PlayerResultPayloadSchema>;

export const PlayerPodiumPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  rank: z.number().int().min(1),
  score: z.number().int().min(0),
  totalPlayers: z.number().int().min(0),
  correctCount: z.number().int().min(0).optional(),
  accuracy: z.number().min(0).max(100).optional(),
  averageResponseMs: z.number().min(0).optional(),
  questionOutcomes: z.array(PlayerQuestionOutcomeSchema).optional(),
});
export type PlayerPodiumPayload = z.infer<typeof PlayerPodiumPayloadSchema>;

export const GamePausedPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  reason: z.string(),
  remainingMs: z.number().nonnegative(),
  resumeDeadlineAt: z.number().nullable(),
});
export type GamePausedPayload = z.infer<typeof GamePausedPayloadSchema>;

export const GameResumedPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  phase: GamePhaseSchema,
  deadlineAt: z.number().nullable(),
  remainingMs: z.number().nonnegative(),
});
export type GameResumedPayload = z.infer<typeof GameResumedPayloadSchema>;

export const GameEndedPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  endReason: z.string(),
  partialReport: z.boolean(),
  reportAvailable: z.boolean(),
});
export type GameEndedPayload = z.infer<typeof GameEndedPayloadSchema>;

export const CheckpointStatusPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  stateVersion: z.number().int().min(0),
  questionIndex: z.number().int().min(0),
  status: z.enum(['SAVING', 'SAVED', 'ERROR']),
  errorMessage: z.string().optional(),
});
export type CheckpointStatusPayload = z.infer<typeof CheckpointStatusPayloadSchema>;

export const PlayerKickedPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  reason: z.string(),
});
export type PlayerKickedPayload = z.infer<typeof PlayerKickedPayloadSchema>;

export const PlayerRenamedPayloadSchema = z.object({
  gameId: z.string(),
  serverNow: z.number(),
  playerId: z.string(),
  nickname: z.string(),
});
export type PlayerRenamedPayload = z.infer<typeof PlayerRenamedPayloadSchema>;

export const HostSnapshotSchema = z.object({
  gameId: z.string(),
  pin: z.string(),
  quizTitle: z.string(),
  totalQuestions: z.number().int().min(1),
  status: GameStatusSchema,
  phase: GamePhaseSchema,
  stateVersion: z.number().int().min(0),
  serverNow: z.number(),
  locked: z.boolean(),
  autoAdvance: z.boolean().default(true),
  showCorrectOption: z.boolean().default(true),
  showLeaderboardAfterEachQuestion: z.boolean().default(true),
  paused: z.boolean(),
  pauseReason: z.string().nullable(),
  pausedRemainingMs: z.number().nonnegative(),
  resumeDeadlineAt: z.number().nullable(),
  currentIndex: z.number().int().min(-1),
  players: z.array(LobbyPlayerSummarySchema),
  totalPlayers: z.number().int().min(0),
  connectedPlayers: z.number().int().min(0),
  answeredCount: z.number().int().min(0),
  eligibleCount: z.number().int().min(0),
  currentQuestion: QuestionShowPayloadSchema.nullable(),
  reveal: QuestionRevealPayloadSchema.nullable(),
  leaderboard: LeaderboardPayloadSchema.nullable(),
  podium: GamePodiumPayloadSchema.nullable(),
  checkpointStatus: CheckpointStatusPayloadSchema.nullable(),
  endReason: z.string().nullable(),
  partialReport: z.boolean(),
});
export type HostSnapshot = z.infer<typeof HostSnapshotSchema>;

export const PlayerSnapshotSchema = z.object({
  gameId: z.string(),
  pin: z.string(),
  quizTitle: z.string(),
  totalQuestions: z.number().int().min(1),
  playerId: z.string(),
  nickname: z.string(),
  score: z.number().int().min(0),
  streak: z.number().int().min(0),
  rank: z.number().int().min(1).nullable(),
  status: GameStatusSchema,
  phase: GamePhaseSchema,
  stateVersion: z.number().int().min(0),
  serverNow: z.number(),
  locked: z.boolean(),
  autoAdvance: z.boolean().default(true),
  showCorrectOption: z.boolean().default(true),
  showLeaderboardAfterEachQuestion: z.boolean().default(true),
  paused: z.boolean(),
  pauseReason: z.string().nullable(),
  pausedRemainingMs: z.number().nonnegative(),
  currentIndex: z.number().int().min(-1),
  currentQuestion: QuestionShowPayloadSchema.nullable(),
  answerLocked: z.boolean(),
  submittedOptionIds: z.array(z.string()).nullable(),
  submittedText: z.string().nullable(),
  reveal: QuestionRevealPayloadSchema.nullable(),
  lastResult: PlayerResultPayloadSchema.nullable(),
  leaderboard: LeaderboardPayloadSchema.nullable(),
  podium: GamePodiumPayloadSchema.nullable(),
  finalStanding: PlayerPodiumPayloadSchema.nullable(),
  endReason: z.string().nullable(),
  partialReport: z.boolean(),
});
export type PlayerSnapshot = z.infer<typeof PlayerSnapshotSchema>;

export const RttPingPayloadSchema = z.object({
  probeId: z.string(),
  serverSentMs: z.number(),
});
export type RttPingPayload = z.infer<typeof RttPingPayloadSchema>;

export const RttPongPayloadSchema = z.object({
  probeId: z.string(),
});
export type RttPongPayload = z.infer<typeof RttPongPayloadSchema>;

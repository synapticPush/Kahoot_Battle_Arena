import { z } from 'zod';

export const MAX_PLAYERS_PER_GAME = 300;
export const GAME_PIN_REGEX = /^\d{6}$/;

export const GameStatusSchema = z.enum(['ACTIVE', 'ENDED', 'INTERRUPTED']);
export type GameStatus = z.infer<typeof GameStatusSchema>;

export const GamePhaseSchema = z.enum([
  'LOBBY',
  'QUESTION',
  'REVEAL',
  'LEADERBOARD',
  'PODIUM',
  'ENDED',
]);
export type GamePhase = z.infer<typeof GamePhaseSchema>;

export const CreateGameRequestSchema = z.object({
  quizId: z.string().trim().min(1, 'quizId is required'),
});
export type CreateGameRequest = z.infer<typeof CreateGameRequestSchema>;

export const CreateGameDataSchema = z.object({
  gameId: z.string(),
  pin: z.string().regex(GAME_PIN_REGEX),
  joinUrl: z.string(),
});
export type CreateGameData = z.infer<typeof CreateGameDataSchema>;

export const GamePinParamSchema = z.object({
  pin: z.string().trim().regex(GAME_PIN_REGEX, 'PIN must be a 6-digit code'),
});
export type GamePinParam = z.infer<typeof GamePinParamSchema>;

export function normalizeNicknameDisplay(nickname: string): string {
  return nickname.trim().replace(/\s+/g, ' ');
}

export function normalizeNicknameKey(nickname: string): string {
  return normalizeNicknameDisplay(nickname).toLowerCase();
}

export const JoinGameRequestSchema = z.object({
  nickname: z
    .string()
    .transform((v) => normalizeNicknameDisplay(v))
    .pipe(
      z
        .string()
        .min(2, 'Nickname must be between 2 and 15 characters')
        .max(15, 'Nickname must be between 2 and 15 characters'),
    ),
});
export type JoinGameRequest = z.infer<typeof JoinGameRequestSchema>;

export const JoinGameDataSchema = z.object({
  gameId: z.string(),
  playerId: z.string(),
  nickname: z.string(),
  playerToken: z.string(),
});
export type JoinGameData = z.infer<typeof JoinGameDataSchema>;

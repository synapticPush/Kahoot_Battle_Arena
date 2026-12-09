import { z } from 'zod';

export const API_BASE_PATH = '/api/v1' as const;

export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  STALE_REVISION: 'STALE_REVISION',
  QUIZ_NOT_PLAYABLE: 'QUIZ_NOT_PLAYABLE',
  GAME_LOCKED: 'GAME_LOCKED',
  GAME_FULL: 'GAME_FULL',
  NICKNAME_TAKEN: 'NICKNAME_TAKEN',
  INVALID_NICKNAME: 'INVALID_NICKNAME',
  PLAYER_KICKED: 'PLAYER_KICKED',
  REPORT_NOT_READY: 'REPORT_NOT_READY',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  RATE_LIMITED: 'RATE_LIMITED',
  BAD_GATEWAY: 'BAD_GATEWAY',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  GATEWAY_TIMEOUT: 'GATEWAY_TIMEOUT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ApiErrorDetailSchema = z.object({
  code: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});

export const ApiErrorResponseSchema = z.object({
  success: z.literal(false),
  error: ApiErrorDetailSchema,
});

export type ApiErrorResponse = z.infer<typeof ApiErrorResponseSchema>;

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  message?: string;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export function createApiSuccessSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    success: z.literal(true),
    data: dataSchema,
    message: z.string().optional(),
  });
}

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export interface PaginatedData<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function createPaginatedSchema<T extends z.ZodTypeAny>(itemSchema: T) {
  return z.object({
    items: z.array(itemSchema),
    page: z.number().int().min(1),
    limit: z.number().int().min(1),
    total: z.number().int().min(0),
    totalPages: z.number().int().min(0),
  });
}

export const MongoConnectionStateSchema = z.enum([
  'disconnected',
  'connected',
  'connecting',
  'disconnecting',
]);

export type MongoConnectionState = z.infer<typeof MongoConnectionStateSchema>;

export const AdmissionStateSchema = z.enum(['ready', 'unavailable']);

export type AdmissionState = z.infer<typeof AdmissionStateSchema>;

export const HealthLiveDataSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: z.string(),
});

export type HealthLiveData = z.infer<typeof HealthLiveDataSchema>;

export const HealthReadyDataSchema = z.object({
  status: z.literal('ready'),
  checks: z.object({
    mongo: z.literal('connected'),
    admission: z.literal('ready'),
  }),
  timestamp: z.string(),
});

export type HealthReadyData = z.infer<typeof HealthReadyDataSchema>;

export const HealthReadinessDetailsSchema = z.object({
  mongo: MongoConnectionStateSchema,
  admission: AdmissionStateSchema,
});

export type HealthReadinessDetails = z.infer<typeof HealthReadinessDetailsSchema>;

import {
  API_BASE_PATH,
  type AdminMetricsData,
  type AdminModerateQuizRequest,
  type AdminQuizModerationItem,
  type AdminQuizzesQuery,
  type AdminUpdateUserRequest,
  type AdminUserItem,
  type AdminUsersQuery,
  type AiGenerateResponse,
  type AiJobDetail,
  type ApiResponse,
  type ArchiveQuizData,
  type AuthUserData,
  type CreateGameData,
  type CreateQuizInput,
  type DuplicateQuizRequest,
  type GameReport,
  type HealthLiveData,
  type HealthReadyData,
  type JoinGameData,
  type LibraryQuery,
  type LibraryQuizPreview,
  type ListQuizzesQuery,
  type LoginRequest,
  type LogoutData,
  type MediaUploadResponse,
  type PaginatedData,
  type QuizDetail,
  type QuizSummary,
  type RegisterRequest,
  type UpdateQuizRequest,
} from '@ps04/contracts';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const API_ORIGIN = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');
const API_ROOT = `${API_ORIGIN}${API_BASE_PATH}`;

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const response = await fetch(`${API_ROOT}${path}`, {
    credentials: 'include',
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  let payload: ApiResponse<T>;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    throw new ApiClientError(
      response.status,
      'INVALID_RESPONSE',
      `Unexpected non-JSON response (${response.status})`,
    );
  }

  if (!response.ok || !payload.success) {
    const errorBody = !payload.success ? payload.error : undefined;
    throw new ApiClientError(
      response.status,
      errorBody?.code ?? 'REQUEST_FAILED',
      errorBody?.message ?? `Request failed with status ${response.status}`,
      errorBody?.details,
    );
  }

  return payload.data;
}

export function fetchHealthLive(): Promise<HealthLiveData> {
  return apiRequest<HealthLiveData>('/health/live');
}

export function fetchHealthReady(): Promise<HealthReadyData> {
  return apiRequest<HealthReadyData>('/health/ready');
}

export function apiRegister(input: RegisterRequest): Promise<AuthUserData> {
  return apiRequest<AuthUserData>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function apiLogin(input: LoginRequest): Promise<AuthUserData> {
  return apiRequest<AuthUserData>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function apiGetMe(): Promise<AuthUserData> {
  return apiRequest<AuthUserData>('/auth/me');
}

export function apiLogout(): Promise<LogoutData> {
  return apiRequest<LogoutData>('/auth/logout', {
    method: 'POST',
  });
}

export function apiListQuizzes(
  query: Partial<ListQuizzesQuery> = {},
): Promise<PaginatedData<QuizSummary>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.sort) params.set('sort', query.sort);
  if (query.search) params.set('search', query.search);
  const qs = params.toString();
  return apiRequest<PaginatedData<QuizSummary>>(`/quizzes${qs ? `?${qs}` : ''}`);
}

export function apiCreateQuiz(input: CreateQuizInput): Promise<QuizDetail> {
  return apiRequest<QuizDetail>('/quizzes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function apiGetQuiz(id: string): Promise<QuizDetail> {
  return apiRequest<QuizDetail>(`/quizzes/${encodeURIComponent(id)}`);
}

export function apiUpdateQuiz(id: string, input: UpdateQuizRequest): Promise<QuizDetail> {
  return apiRequest<QuizDetail>(`/quizzes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function apiArchiveQuiz(id: string): Promise<ArchiveQuizData> {
  return apiRequest<ArchiveQuizData>(`/quizzes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function apiDuplicateQuiz(
  id: string,
  input: DuplicateQuizRequest = {},
): Promise<QuizDetail> {
  return apiRequest<QuizDetail>(`/quizzes/${encodeURIComponent(id)}/duplicate`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function apiCreateGame(quizId: string): Promise<CreateGameData> {
  return apiRequest<CreateGameData>('/games', {
    method: 'POST',
    body: JSON.stringify({ quizId }),
  });
}

export function apiJoinGame(pin: string, nickname: string): Promise<JoinGameData> {
  return apiRequest<JoinGameData>(`/games/${encodeURIComponent(pin)}/join`, {
    method: 'POST',
    body: JSON.stringify({ nickname }),
  });
}

export function apiUploadImage(file: File): Promise<MediaUploadResponse> {
  const formData = new FormData();
  formData.append('image', file);
  return apiRequest<MediaUploadResponse>('/media/images', {
    method: 'POST',
    body: formData,
  });
}

export function apiGenerateAiQuiz(formData: FormData): Promise<AiGenerateResponse> {
  return apiRequest<AiGenerateResponse>('/ai/generate', {
    method: 'POST',
    body: formData,
  });
}

export function apiGetAiJob(jobId: string): Promise<AiJobDetail> {
  return apiRequest<AiJobDetail>(`/ai/jobs/${encodeURIComponent(jobId)}`);
}

export function apiGetGameReport(gameId: string): Promise<GameReport> {
  return apiRequest<GameReport>(`/games/${encodeURIComponent(gameId)}/report`);
}

export function getGameReportCsvUrl(gameId: string): string {
  return `${API_ROOT}/games/${encodeURIComponent(gameId)}/report.csv`;
}

export function apiListLibrary(
  query: Partial<LibraryQuery> = {},
): Promise<PaginatedData<QuizSummary>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.sort) params.set('sort', query.sort);
  if (query.search) params.set('search', query.search);
  if (query.subject) params.set('subject', query.subject);
  const qs = params.toString();
  return apiRequest<PaginatedData<QuizSummary>>(`/library${qs ? `?${qs}` : ''}`);
}

export function apiGetLibraryPreview(id: string): Promise<LibraryQuizPreview> {
  return apiRequest<LibraryQuizPreview>(`/library/${encodeURIComponent(id)}`);
}

export function apiListAdminUsers(
  query: Partial<AdminUsersQuery> = {},
): Promise<PaginatedData<AdminUserItem>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.search) params.set('search', query.search);
  if (query.role) params.set('role', query.role);
  const qs = params.toString();
  return apiRequest<PaginatedData<AdminUserItem>>(`/admin/users${qs ? `?${qs}` : ''}`);
}

export function apiUpdateAdminUser(
  id: string,
  input: AdminUpdateUserRequest,
): Promise<AdminUserItem> {
  return apiRequest<AdminUserItem>(`/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function apiListAdminQuizzes(
  query: Partial<AdminQuizzesQuery> = {},
): Promise<PaginatedData<AdminQuizModerationItem>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.status) params.set('status', query.status);
  if (query.search) params.set('search', query.search);
  const qs = params.toString();
  return apiRequest<PaginatedData<AdminQuizModerationItem>>(`/admin/quizzes${qs ? `?${qs}` : ''}`);
}

export function apiModerateAdminQuiz(
  id: string,
  input: AdminModerateQuizRequest,
): Promise<AdminQuizModerationItem> {
  return apiRequest<AdminQuizModerationItem>(`/admin/quizzes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function apiGetAdminMetrics(): Promise<AdminMetricsData> {
  return apiRequest<AdminMetricsData>('/admin/metrics');
}

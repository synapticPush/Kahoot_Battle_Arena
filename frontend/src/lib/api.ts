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
  type QuizResultSessionItem,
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
export const AUTH_TOKEN_STORAGE_KEY = 'ps04_auth_token';

export function getStoredAuthToken(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const token = localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function clearStoredAuthToken(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

const API_CACHE_FRESH_MS = 15_000;
const API_CACHE_STALE_MS = 120_000;
const MAX_API_CACHE_ENTRIES = 200;

interface CachedApiEntry {
  data: unknown;
  freshUntil: number;
  staleUntil: number;
}

const apiResponseCache = new Map<string, CachedApiEntry>();
const inflightGetRequests = new Map<string, Promise<unknown>>();
let apiCacheEpoch = 0;

function isCacheableGetPath(path: string): boolean {
  return (
    path.startsWith('/quizzes') ||
    path.startsWith('/library') ||
    /^\/games\/[^/]+\/report/.test(path)
  );
}

export function clearApiCache(): void {
  apiCacheEpoch += 1;
  apiResponseCache.clear();
  inflightGetRequests.clear();
}

export function invalidateApiCache(prefixes: string[]): void {
  apiCacheEpoch += 1;
  for (const key of apiResponseCache.keys()) {
    const [, pathPart = ''] = key.split('|', 2);
    if (prefixes.some((prefix) => pathPart.startsWith(prefix) || pathPart.includes(prefix))) {
      apiResponseCache.delete(key);
    }
  }
}

export function getApiCacheStats(): {
  cacheSize: number;
  inflightSize: number;
  epoch: number;
} {
  return {
    cacheSize: apiResponseCache.size,
    inflightSize: inflightGetRequests.size,
    epoch: apiCacheEpoch,
  };
}

function setApiCacheEntry(key: string, data: unknown): void {
  if (apiResponseCache.has(key)) {
    apiResponseCache.delete(key);
  } else if (apiResponseCache.size >= MAX_API_CACHE_ENTRIES) {
    const oldest = apiResponseCache.keys().next().value;
    if (oldest !== undefined) {
      apiResponseCache.delete(oldest);
    }
  }
  const now = Date.now();
  apiResponseCache.set(key, {
    data,
    freshUntil: now + API_CACHE_FRESH_MS,
    staleUntil: now + API_CACHE_STALE_MS,
  });
}

async function executeFetchRequest<T>(
  path: string,
  init: RequestInit | undefined,
  storedToken: string | null,
): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
  const headers = new Headers(init?.headers);
  if (!isFormData && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (storedToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${storedToken}`);
  }

  const response = await fetch(`${API_ROOT}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  });

  let payload: ApiResponse<T>;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    if (response.status === 401) {
      clearStoredAuthToken();
      clearApiCache();
    }
    throw new ApiClientError(
      response.status,
      'INVALID_RESPONSE',
      `Unexpected non-JSON response (${response.status})`,
    );
  }

  if (!response.ok || !payload.success) {
    if (response.status === 401) {
      clearStoredAuthToken();
      clearApiCache();
    }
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

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  const storedToken = getStoredAuthToken();

  if (method === 'GET' && isCacheableGetPath(path)) {
    const scope = storedToken ? storedToken.slice(-12) : 'anon';
    const cacheKey = `${scope}|${path}`;
    const now = Date.now();
    const cached = apiResponseCache.get(cacheKey);

    if (cached && now <= cached.freshUntil) {
      // Promote LRU entry
      apiResponseCache.delete(cacheKey);
      apiResponseCache.set(cacheKey, cached);
      return cached.data as T;
    }

    const startNetworkGet = (): Promise<T> => {
      const existingInflight = inflightGetRequests.get(cacheKey);
      if (existingInflight) {
        return existingInflight as Promise<T>;
      }
      const startEpoch = apiCacheEpoch;
      const promise = executeFetchRequest<T>(path, init, storedToken)
        .then((data) => {
          if (apiCacheEpoch === startEpoch) {
            setApiCacheEntry(cacheKey, data);
          }
          return data;
        })
        .finally(() => {
          inflightGetRequests.delete(cacheKey);
        });
      inflightGetRequests.set(cacheKey, promise);
      return promise;
    };

    // Stale-While-Revalidate window: return stale data instantly and refresh in background
    if (cached && now <= cached.staleUntil) {
      void startNetworkGet().catch(() => {
        // Keep stale UI intact if background revalidation fails
      });
      return cached.data as T;
    }

    return startNetworkGet();
  }

  const data = await executeFetchRequest<T>(path, init, storedToken);
  if (method !== 'GET') {
    if (path.startsWith('/auth/logout')) {
      clearApiCache();
    } else if (
      path.startsWith('/quizzes') ||
      path.startsWith('/games') ||
      path.startsWith('/admin/quizzes')
    ) {
      invalidateApiCache(['/quizzes', '/library', '/report']);
    }
  }
  return data;
}

export function fetchHealthLive(): Promise<HealthLiveData> {
  return apiRequest<HealthLiveData>('/health/live');
}

export function fetchHealthReady(): Promise<HealthReadyData> {
  return apiRequest<HealthReadyData>('/health/ready');
}

export async function apiRegister(input: RegisterRequest): Promise<AuthUserData> {
  const data = await apiRequest<AuthUserData>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (data.token) {
    setStoredAuthToken(data.token);
  }
  return data;
}

export async function apiLogin(input: LoginRequest): Promise<AuthUserData> {
  const data = await apiRequest<AuthUserData>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (data.token) {
    setStoredAuthToken(data.token);
  }
  return data;
}

export function apiGetMe(): Promise<AuthUserData> {
  return apiRequest<AuthUserData>('/auth/me');
}

export async function apiLogout(): Promise<LogoutData> {
  try {
    return await apiRequest<LogoutData>('/auth/logout', {
      method: 'POST',
    });
  } finally {
    clearStoredAuthToken();
  }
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

export function apiListQuizResults(id: string): Promise<QuizResultSessionItem[]> {
  return apiRequest<QuizResultSessionItem[]>(`/quizzes/${encodeURIComponent(id)}/results`);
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

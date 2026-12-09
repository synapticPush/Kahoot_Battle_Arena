import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateQuizRequestSchema, QuestionSchema } from '@ps04/contracts';
import {
  STARTER_TEMPLATES,
  STARTER_TEMPLATE_CATEGORIES,
  filterStarterTemplates,
  toCreateQuizPayload,
} from '../src/data/starter-templates';
import {
  AUTH_TOKEN_STORAGE_KEY,
  apiRequest,
  clearStoredAuthToken,
  getStoredAuthToken,
  setStoredAuthToken,
} from '../src/lib/api';
import {
  clearPlayerSession,
  getActivePlayerSession,
  getPlayerSessionByGameId,
  getPlayerSessionForPin,
  savePlayerSession,
  type StoredPlayerSession,
} from '../src/lib/player-session';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Starter quiz templates and filtering', () => {
  it('defines 8 schema-valid starter templates with 5-6 questions each across core variants', () => {
    expect(STARTER_TEMPLATES).toHaveLength(8);

    const templateIds = new Set<string>();
    const observedTypes = new Set<string>();

    for (const template of STARTER_TEMPLATES) {
      expect(templateIds.has(template.id)).toBe(false);
      templateIds.add(template.id);

      expect(template.title.trim().length).toBeGreaterThan(0);
      expect(template.subject.trim().length).toBeGreaterThan(0);
      expect(template.description.trim().length).toBeGreaterThan(0);
      expect(template.icon.trim().length).toBeGreaterThan(0);
      expect(STARTER_TEMPLATE_CATEGORIES).toContain(template.category);

      expect(template.questions.length).toBeGreaterThanOrEqual(5);
      expect(template.questions.length).toBeLessThanOrEqual(6);

      const questionIds = new Set<string>();
      template.questions.forEach((question, index) => {
        expect(questionIds.has(question.id)).toBe(false);
        questionIds.add(question.id);
        expect(question.order).toBe(index);
        expect(question.text.trim().length).toBeGreaterThan(0);
        expect(question.timeLimitSec).toBeGreaterThanOrEqual(10);
        expect(question.timeLimitSec).toBeLessThanOrEqual(60);

        const parsedQuestion = QuestionSchema.safeParse(question);
        expect(parsedQuestion.success).toBe(true);

        if (question.type !== 'TYPED_ANSWER') {
          expect(question.options.length).toBeGreaterThanOrEqual(2);
          const correctCount = question.options.filter((opt) => opt.isCorrect).length;
          if (question.type === 'MCQ' || question.type === 'TRUE_FALSE') {
            expect(correctCount).toBe(1);
          } else if (question.type === 'MULTI_SELECT') {
            expect(correctCount).toBeGreaterThanOrEqual(2);
          }
        } else {
          expect(question.acceptedAnswers.length).toBeGreaterThanOrEqual(1);
        }

        observedTypes.add(question.type);
      });

      const createPayload = toCreateQuizPayload(template);
      const parsedCreate = CreateQuizRequestSchema.safeParse(createPayload);
      expect(parsedCreate.success).toBe(true);
    }

    expect(observedTypes.has('MCQ')).toBe(true);
    expect(observedTypes.has('TRUE_FALSE')).toBe(true);
    expect(observedTypes.has('MULTI_SELECT')).toBe(true);
    expect(observedTypes.has('TYPED_ANSWER')).toBe(true);
  });

  it('filters starter templates by category, search query, and combined criteria', () => {
    expect(filterStarterTemplates(STARTER_TEMPLATES, {})).toHaveLength(8);
    expect(filterStarterTemplates(STARTER_TEMPLATES, { category: 'All' })).toHaveLength(8);

    const cloudTemplates = filterStarterTemplates(STARTER_TEMPLATES, {
      category: 'Cloud & DevOps',
    });
    expect(cloudTemplates).toHaveLength(1);
    expect(cloudTemplates[0]?.title).toBe('Cloud & DevOps');

    const spaceBySearch = filterStarterTemplates(STARTER_TEMPLATES, {
      search: '  astrophysics  ',
    });
    expect(spaceBySearch).toHaveLength(1);
    expect(spaceBySearch[0]?.id).toBe('tpl-science-space');

    const logicMatch = filterStarterTemplates(STARTER_TEMPLATES, {
      category: 'Algorithms & Logic',
      search: 'fibonacci',
    });
    expect(logicMatch).toHaveLength(1);
    expect(logicMatch[0]?.id).toBe('tpl-logic-aptitude');

    const noMatch = filterStarterTemplates(STARTER_TEMPLATES, {
      category: 'General Knowledge',
      search: 'kubernetes',
    });
    expect(noMatch).toHaveLength(0);
  });
});

describe('player-session localStorage persistence and recovery', () => {
  let memoryStorage: Storage;

  beforeEach(() => {
    memoryStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', memoryStorage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('saves, reads, and switches between multiple stored game sessions by PIN or gameId', () => {
    const gameOne: StoredPlayerSession = {
      gameId: 'game-101',
      playerId: 'player-a',
      nickname: 'Nova',
      playerToken: 'token-aaa-1234567890',
      pin: '111222',
      joinedAt: '2026-12-09T10:00:00.000Z',
    };
    const gameTwo: StoredPlayerSession = {
      gameId: 'game-202',
      playerId: 'player-b',
      nickname: 'Orion',
      playerToken: 'token-bbb-1234567890',
      pin: '333444',
      joinedAt: '2026-12-09T10:05:00.000Z',
    };

    savePlayerSession(gameOne);
    expect(getActivePlayerSession()).toEqual(gameOne);
    expect(getPlayerSessionByGameId('game-101')).toEqual(gameOne);

    // Saving gameTwo switches active session pointer, while PIN scan still recovers gameOne
    savePlayerSession(gameTwo);
    expect(getActivePlayerSession()).toEqual(gameTwo);
    expect(getPlayerSessionForPin('111222')).toEqual(gameOne);
    expect(getPlayerSessionForPin('333444')).toEqual(gameTwo);
    expect(getPlayerSessionForPin('999999')).toBeNull();

    // Clearing gameOne keeps gameTwo as active session
    clearPlayerSession('game-101');
    expect(getPlayerSessionByGameId('game-101')).toBeNull();
    expect(getActivePlayerSession()).toEqual(gameTwo);

    // Clearing active gameTwo removes active pointer too
    clearPlayerSession('game-202');
    expect(getActivePlayerSession()).toBeNull();
  });

  it('handles corrupted JSON, partial session payloads, and storage quota failures gracefully', () => {
    memoryStorage.setItem('ps04_active_player_game_id', 'corrupt-game');
    memoryStorage.setItem('ps04_player_session:corrupt-game', '{not-valid-json');
    expect(getActivePlayerSession()).toBeNull();
    expect(getPlayerSessionForPin('123456')).toBeNull();

    memoryStorage.setItem('ps04_active_player_game_id', 'partial-game');
    memoryStorage.setItem(
      'ps04_player_session:partial-game',
      JSON.stringify({ gameId: 'partial-game', nickname: 'MissingToken' }),
    );
    expect(getActivePlayerSession()).toBeNull();

    const throwingStorage: Storage = {
      length: 0,
      clear() {
        throw new Error('Blocked');
      },
      getItem() {
        throw new Error('Blocked');
      },
      key() {
        throw new Error('Blocked');
      },
      removeItem() {
        throw new Error('Blocked');
      },
      setItem() {
        throw new Error('QuotaExceededError');
      },
    };
    vi.stubGlobal('localStorage', throwingStorage);

    expect(() =>
      savePlayerSession({
        gameId: 'g-err',
        playerId: 'p-err',
        nickname: 'Safe',
        playerToken: 'token-1234567890123456',
        pin: '654321',
        joinedAt: '2026-12-09T11:00:00.000Z',
      }),
    ).not.toThrow();
    expect(getActivePlayerSession()).toBeNull();
    expect(getPlayerSessionForPin('654321')).toBeNull();
    expect(() => clearPlayerSession('g-err')).not.toThrow();
  });

  it('stores, attaches as Bearer header, and clears auth tokens on 401 responses', async () => {
    setStoredAuthToken('jwt-sample-token-123');
    expect(getStoredAuthToken()).toBe('jwt-sample-token-123');
    expect(memoryStorage.getItem(AUTH_TOKEN_STORAGE_KEY)).toBe('jwt-sample-token-123');

    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { status: 'ok' } }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/health/live');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.credentials).toBe('include');
    const sentHeaders = init.headers as Headers;
    expect(sentHeaders.get('Authorization')).toBe('Bearer jwt-sample-token-123');

    // A 401 response clears the stored token
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      json: async () => ({
        success: false,
        error: { code: 'UNAUTHENTICATED', message: 'Expired' },
      }),
    });
    await expect(apiRequest('/auth/me')).rejects.toMatchObject({ status: 401 });
    expect(getStoredAuthToken()).toBeNull();

    clearStoredAuthToken();
    expect(getStoredAuthToken()).toBeNull();
  });
});

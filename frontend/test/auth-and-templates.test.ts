import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CreateQuizRequestSchema,
  QuestionSchema,
  type LeaderboardEntry,
  type Question,
  type QuizReviewQuestion,
} from '@ps04/contracts';
import {
  shuffleAllQuizOptions,
  shuffleQuestionOptions,
  swapQuestionOptions,
} from '../src/lib/question-options';
import { paginateStandings } from '../src/lib/game-state';
import {
  buildQuizAnswersPdfData,
  buildRankingListPdfData,
  buildResultScorecardPdfData,
} from '../src/lib/pdf-export';
import {
  STARTER_TEMPLATES,
  STARTER_TEMPLATE_CATEGORIES,
  filterStarterTemplates,
  toCreateQuizPayload,
} from '../src/data/starter-templates';
import {
  AUTH_TOKEN_STORAGE_KEY,
  apiRequest,
  clearApiCache,
  clearStoredAuthToken,
  getApiCacheStats,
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

  it('paginates full podium standings at 10 rows per page and clamps out-of-range pages', () => {
    const entries: LeaderboardEntry[] = Array.from({ length: 23 }, (_, idx) => ({
      playerId: `p-${idx + 1}`,
      nickname: `Player ${idx + 1}`,
      score: (25 - idx) * 100,
      rank: idx + 1,
      rankDelta: 0,
      streak: 1,
    }));

    const p1 = paginateStandings(entries, 1);
    expect(p1.page).toBe(1);
    expect(p1.totalPages).toBe(3);
    expect(p1.pageEntries).toHaveLength(10);
    expect(p1.pageEntries[0]?.rank).toBe(1);

    const p3 = paginateStandings(entries, 99);
    expect(p3.page).toBe(3);
    expect(p3.pageEntries).toHaveLength(3);
    expect(p3.pageEntries[0]?.rank).toBe(21);

    const empty = paginateStandings([], 2);
    expect(empty.page).toBe(1);
    expect(empty.totalPages).toBe(1);
    expect(empty.pageEntries).toHaveLength(0);
  });

  it('builds structured Quiz & Answers and Result Scorecard PDF datasets accurately', () => {
    const quizReview: QuizReviewQuestion[] = [
      {
        questionIndex: 0,
        type: 'MCQ',
        text: 'Which protocol powers real-time Socket.IO fallback?',
        timeLimitSec: 20,
        options: [
          { id: 'o1', text: 'HTTP Long Polling', isCorrect: true },
          { id: 'o2', text: 'FTP', isCorrect: false },
        ],
        acceptedAnswers: [],
      },
      {
        questionIndex: 1,
        type: 'TYPED_ANSWER',
        text: 'Name the runtime.',
        timeLimitSec: 25,
        options: [],
        acceptedAnswers: ['Node.js', 'node'],
      },
    ];

    const quizData = buildQuizAnswersPdfData({
      quizTitle: 'Realtime Systems',
      quizReview,
    });
    expect(quizData.totalQuestions).toBe(2);
    expect(quizData.questions[0]?.options[0]?.letter).toBe('A');
    expect(quizData.questions[0]?.options[0]?.isCorrect).toBe(true);
    expect(quizData.questions[1]?.acceptedAnswers).toEqual(['Node.js', 'node']);

    const scorecard = buildResultScorecardPdfData({
      quizTitle: 'Realtime Systems',
      playerName: 'Aarav',
      rank: 2,
      totalPlayers: 12,
      score: 1850,
      podiumEntries: [
        { playerId: 'x1', nickname: 'Champion', score: 1990, rank: 1, rankDelta: 0, streak: 2 },
        { playerId: 'x2', nickname: 'Aarav', score: 1850, rank: 2, rankDelta: 1, streak: 1 },
      ],
      quizReview,
      questionOutcomes: [
        {
          questionIndex: 0,
          submittedOptionIds: ['o1'],
          submittedText: null,
          correct: true,
          points: 950,
          responseMs: 1200,
        },
        {
          questionIndex: 1,
          submittedOptionIds: [],
          submittedText: 'deno',
          correct: false,
          points: 0,
          responseMs: 3000,
        },
      ],
    });

    expect(scorecard.rankLabel).toBe('#2 of 12');
    expect(scorecard.accuracyPercent).toBe(50);
    expect(scorecard.topThree).toHaveLength(2);
    expect(scorecard.breakdown[0]?.status).toBe('Correct');
    expect(scorecard.breakdown[0]?.yourAnswer).toBe('HTTP Long Polling');
    expect(scorecard.breakdown[1]?.status).toBe('Incorrect');
    expect(scorecard.breakdown[1]?.correctAnswer).toBe('Node.js, node');

    const rankingPdf = buildRankingListPdfData({
      quizTitle: 'Realtime Systems',
      entries: [
        {
          playerId: 'x2',
          nickname: 'Aarav',
          score: 1850,
          rank: 2,
          rankDelta: 1,
          streak: 1,
          correctCount: 1,
          accuracy: 50,
        },
        {
          playerId: 'x1',
          nickname: 'Champion',
          score: 1990,
          rank: 1,
          rankDelta: 0,
          streak: 2,
          correctCount: 2,
          accuracy: 100,
        },
      ],
      currentPlayerId: 'x2',
    });

    expect(rankingPdf.totalPlayers).toBe(2);
    expect(rankingPdf.currentPlayerRankLabel).toBe('Your Rank: #2 of 2 • 1,850 pts • 50% Accuracy');
    expect(rankingPdf.rankings[0]?.nickname).toBe('Champion');
    expect(rankingPdf.rankings[1]?.isCurrentUser).toBe(true);
    expect(rankingPdf.topThree).toHaveLength(2);
  });

  it('deduplicates concurrent GET requests, serves fresh cache, and invalidates on mutations', async () => {
    clearApiCache();
    setStoredAuthToken('token-cache-test-1');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { items: ['quiz-1'] } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { id: 'q-new' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { items: ['quiz-1', 'quiz-new'] } }),
      });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Concurrent identical GETs coalesce into a single fetch call
    const [first, second] = await Promise.all([
      apiRequest<{ items: string[] }>('/quizzes?page=1'),
      apiRequest<{ items: string[] }>('/quizzes?page=1'),
    ]);
    expect(first).toEqual({ items: ['quiz-1'] });
    expect(second).toEqual({ items: ['quiz-1'] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getApiCacheStats().cacheSize).toBe(1);

    // 2. Subsequent fresh read hits cache with zero extra network call
    const third = await apiRequest<{ items: string[] }>('/quizzes?page=1');
    expect(third).toEqual({ items: ['quiz-1'] });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 3. POST mutation invalidates /quizzes cache so next read fetches updated items
    await apiRequest('/quizzes', { method: 'POST', body: JSON.stringify({ title: 'New' }) });
    const afterMutation = await apiRequest<{ items: string[] }>('/quizzes?page=1');
    expect(afterMutation).toEqual({ items: ['quiz-1', 'quiz-new'] });
    expect(fetchMock).toHaveBeenCalledTimes(3);

    clearApiCache();
  });

  it('swaps and shuffles MCQ options while preserving exact correct flags and skipping TRUE_FALSE', () => {
    const mcq: Question = {
      id: 'q1',
      type: 'MCQ',
      text: 'Which is prime?',
      imageUrl: '',
      options: [
        { id: 'o1', text: '2', isCorrect: true },
        { id: 'o2', text: '4', isCorrect: false },
        { id: 'o3', text: '6', isCorrect: false },
        { id: 'o4', text: '8', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 20,
      multiplier: 1,
      order: 0,
    };

    const swapped = swapQuestionOptions(mcq, 0, 2);
    expect(swapped.options.map((o) => o.id)).toEqual(['o3', 'o2', 'o1', 'o4']);
    expect(swapped.options.find((o) => o.id === 'o1')?.isCorrect).toBe(true);
    expect(swapped.options.filter((o) => o.isCorrect)).toHaveLength(1);

    const shuffled = shuffleQuestionOptions(mcq, () => 0);
    expect(shuffled.options.map((o) => o.id)).toEqual(['o2', 'o3', 'o4', 'o1']);
    expect(shuffled.options[3]?.isCorrect).toBe(true);

    const tf: Question = {
      id: 'q2',
      type: 'TRUE_FALSE',
      text: '2 is even?',
      imageUrl: '',
      options: [
        { id: 't', text: 'True', isCorrect: true },
        { id: 'f', text: 'False', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 15,
      multiplier: 1,
      order: 1,
    };

    const batch = shuffleAllQuizOptions([mcq, tf], () => 0);
    expect(batch[0]?.options.map((o) => o.id)).toEqual(['o2', 'o3', 'o4', 'o1']);
    expect(batch[1]?.options.map((o) => o.id)).toEqual(['t', 'f']);
  });
});

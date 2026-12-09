import { describe, expect, it, vi } from 'vitest';
import type { Question } from '@ps04/contracts';
import { BoundedTtlCache } from '../src/services/cache.js';
import {
  computeAdjustedResponseMs,
  estimateMedianRttMs,
  gradeAnswer,
  rankPlayers,
} from '../src/services/scoring.js';

const mcq20s: Question = {
  id: 'q-mcq',
  type: 'MCQ',
  text: 'What is 2+2?',
  imageUrl: '',
  options: [
    { id: 'a', text: '4', isCorrect: true },
    { id: 'b', text: '5', isCorrect: false },
  ],
  acceptedAnswers: [],
  timeLimitSec: 20,
  multiplier: 1,
  order: 0,
};

describe('Phase 2 scoring and fairness', () => {
  it('reproduces 895 and 700 on 20-second examples at 4.2s and 12s', () => {
    const first = gradeAnswer(mcq20s, { optionIds: ['a'] }, 4200, 0);
    expect(first.correct).toBe(true);
    expect(first.basePoints).toBe(895);
    expect(first.streakBonus).toBe(0);
    expect(first.points).toBe(895);
    expect(first.nextStreak).toBe(1);

    const second = gradeAnswer(mcq20s, { optionIds: ['a'] }, 12000, 0);
    expect(second.correct).toBe(true);
    expect(second.basePoints).toBe(700);
    expect(second.points).toBe(700);
  });

  it('estimates median RTT and caps deducted half-RTT at 250 ms', () => {
    expect(estimateMedianRttMs([100, 40, 200])).toBe(100);
    expect(estimateMedianRttMs([100, 200])).toBe(150);
    expect(computeAdjustedResponseMs(4300, 20000, 200)).toBe(4200);
    // 800ms RTT -> half-RTT 400ms capped at 250ms
    expect(computeAdjustedResponseMs(4450, 20000, 800)).toBe(4200);
    expect(computeAdjustedResponseMs(100, 20000, 500)).toBe(0);
  });

  it('applies streak bonuses starting at streak 2 and caps bonus at 500', () => {
    const s2 = gradeAnswer(mcq20s, { optionIds: ['a'] }, 12000, 1);
    expect(s2.nextStreak).toBe(2);
    expect(s2.streakBonus).toBe(100);
    expect(s2.points).toBe(800);

    const s7 = gradeAnswer(mcq20s, { optionIds: ['a'] }, 12000, 6);
    expect(s7.nextStreak).toBe(7);
    expect(s7.streakBonus).toBe(500);
    expect(s7.points).toBe(1200);

    const wrong = gradeAnswer(mcq20s, { optionIds: ['b'] }, 1000, 5);
    expect(wrong.correct).toBe(false);
    expect(wrong.points).toBe(0);
    expect(wrong.nextStreak).toBe(0);
  });

  it('handles multi-select partial credit vs full match streak', () => {
    const multi: Question = {
      id: 'q-multi',
      type: 'MULTI_SELECT',
      text: 'Pick primes',
      imageUrl: '',
      options: [
        { id: '1', text: '2', isCorrect: true },
        { id: '2', text: '3', isCorrect: true },
        { id: '3', text: '4', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 20,
      multiplier: 1,
      order: 0,
    };

    // 1 correct, 0 wrong of 2 totalCorrect -> 0.5 * 700 = 350, streak resets
    const partial = gradeAnswer(multi, { optionIds: ['1'] }, 12000, 3);
    expect(partial.correct).toBe(false);
    expect(partial.points).toBe(350);
    expect(partial.nextStreak).toBe(0);

    // 1 correct, 1 wrong -> max(0, 0) = 0
    const canceled = gradeAnswer(multi, { optionIds: ['1', '3'] }, 12000, 3);
    expect(canceled.points).toBe(0);
    expect(canceled.nextStreak).toBe(0);

    // Full match preserves and increments streak
    const full = gradeAnswer(multi, { optionIds: ['1', '2'] }, 12000, 2);
    expect(full.correct).toBe(true);
    expect(full.basePoints).toBe(700);
    expect(full.streakBonus).toBe(200);
    expect(full.points).toBe(900);
    expect(full.nextStreak).toBe(3);
  });

  it('normalizes typed answers and keeps polls and 0x items streak-neutral', () => {
    const typed: Question = {
      id: 'q-typed',
      type: 'TYPED_ANSWER',
      text: 'Capital of Japan?',
      imageUrl: '',
      options: [],
      acceptedAnswers: ['Tokyo', '  New   Delhi '],
      timeLimitSec: 20,
      multiplier: 2,
      order: 0,
    };

    const res = gradeAnswer(typed, { text: '  new   delhi ' }, 12000, 1);
    expect(res.correct).toBe(true);
    expect(res.basePoints).toBe(1400);
    expect(res.streakBonus).toBe(100);
    expect(res.nextStreak).toBe(2);

    const poll: Question = {
      id: 'q-poll',
      type: 'POLL',
      text: 'Favorite color?',
      imageUrl: '',
      options: [
        { id: 'r', text: 'Red', isCorrect: false },
        { id: 'b', text: 'Blue', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 20,
      multiplier: 0,
      order: 0,
    };
    const pollRes = gradeAnswer(poll, { optionIds: ['r'] }, 2000, 4);
    expect(pollRes.correct).toBeNull();
    expect(pollRes.points).toBe(0);
    expect(pollRes.nextStreak).toBe(4);

    const zeroPointMcq: Question = { ...mcq20s, multiplier: 0 };
    const zeroWrong = gradeAnswer(zeroPointMcq, { optionIds: ['b'] }, 2000, 4);
    expect(zeroWrong.points).toBe(0);
    expect(zeroWrong.nextStreak).toBe(4);
  });

  it('ranks deterministically by score desc, totalResponseMs asc, joinOrder asc', () => {
    const ranked = rankPlayers([
      {
        playerId: 'p3',
        nickname: 'C',
        score: 1000,
        totalResponseMs: 3000,
        joinOrder: 0,
        streak: 1,
      },
      {
        playerId: 'p2',
        nickname: 'B',
        score: 1000,
        totalResponseMs: 2500,
        joinOrder: 2,
        streak: 1,
      },
      {
        playerId: 'p1',
        nickname: 'A',
        score: 1000,
        totalResponseMs: 2500,
        joinOrder: 1,
        streak: 1,
      },
      {
        playerId: 'p4',
        nickname: 'D',
        score: 1500,
        totalResponseMs: 5000,
        joinOrder: 3,
        streak: 2,
      },
    ]);

    expect(ranked.map((r) => r.playerId)).toEqual(['p4', 'p1', 'p2', 'p3']);
  });
});

describe('BoundedTtlCache LRU eviction and prefix invalidation', () => {
  it('enforces maxEntries LRU eviction, prefix invalidation, TTL expiration, and metrics', () => {
    vi.useFakeTimers();
    try {
      const cache = new BoundedTtlCache<string>(2);
      cache.set('quizzes:u1:p1', 'v1', 1000);
      cache.set('quizzes:u1:p2', 'v2', 1000);

      // Promote p1 so p2 becomes least-recently-used
      expect(cache.get('quizzes:u1:p1')).toBe('v1');

      // Inserting p3 evicts p2
      cache.set('quiz:q3', 'v3', 1000);
      expect(cache.get('quizzes:u1:p2')).toBeUndefined();
      expect(cache.get('quizzes:u1:p1')).toBe('v1');
      expect(cache.get('quiz:q3')).toBe('v3');
      expect(cache.getMetrics().evictions).toBe(1);

      // Prefix invalidation removes remaining quizzes:u1:* entries cleanly
      expect(cache.invalidatePrefix('quizzes:u1:')).toBe(1);
      expect(cache.get('quizzes:u1:p1')).toBeUndefined();

      // TTL expiration evicts expired key on read
      vi.advanceTimersByTime(1500);
      expect(cache.get('quiz:q3')).toBeUndefined();
      expect(cache.getMetrics().hits).toBe(3);
      expect(cache.getMetrics().misses).toBeGreaterThanOrEqual(3);
    } finally {
      vi.useRealTimers();
    }
  });
});

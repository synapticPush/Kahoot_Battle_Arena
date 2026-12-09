export interface CacheMetrics {
  hits: number;
  misses: number;
  evictions: number;
  size: number;
  maxEntries: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded in-memory LRU + TTL cache for read-heavy endpoints.
 */
export class BoundedTtlCache<T = unknown> {
  private readonly maxEntries: number;
  private readonly store = new Map<string, CacheEntry<T>>();
  private hits = 0;
  private misses = 0;
  private evictions = 0;

  constructor(maxEntries = 500) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get<V extends T = T>(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) {
      this.misses += 1;
      return undefined;
    }

    if (Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      this.misses += 1;
      return undefined;
    }

    // Promote key to most-recently-used tail
    this.store.delete(key);
    this.store.set(key, entry);
    this.hits += 1;
    return entry.value as V;
  }

  set<V extends T = T>(key: string, value: V, ttlMs: number): void {
    if (ttlMs <= 0) {
      this.store.delete(key);
      return;
    }

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
        this.evictions += 1;
      }
    }

    this.store.set(key, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  delete(key: string): boolean {
    return this.store.delete(key);
  }

  invalidatePrefix(prefix: string): number {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  clear(): void {
    this.store.clear();
  }

  getMetrics(): CacheMetrics {
    return {
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      size: this.store.size,
      maxEntries: this.maxEntries,
    };
  }
}

export const QUIZ_LIST_CACHE_TTL_MS = 30_000;
export const QUIZ_DETAIL_CACHE_TTL_MS = 60_000;
export const COMPLETED_REPORT_CACHE_TTL_MS = 10 * 60 * 1000;

export const backendCache = new BoundedTtlCache<unknown>(500);

export function invalidateQuizCaches(ownerId?: string, quizId?: string): void {
  if (ownerId) {
    backendCache.invalidatePrefix(`quizzes:user:${ownerId}:`);
    if (quizId) {
      backendCache.delete(`quiz:${ownerId}:${quizId}`);
    }
  } else {
    backendCache.invalidatePrefix('quizzes:user:');
  }
  if (quizId && !ownerId) {
    backendCache.invalidatePrefix('quiz:');
  }
}

export function invalidateReportCache(gameId: string): void {
  backendCache.invalidatePrefix(`reports:game:${gameId}:`);
}

export interface LatencyStats {
  count: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  meanMs: number;
}

export function computePercentile(sortedAscending: number[], percentile: number): number {
  if (sortedAscending.length === 0) return 0;
  const idx = Math.ceil((percentile / 100) * sortedAscending.length) - 1;
  const clamped = Math.max(0, Math.min(sortedAscending.length - 1, idx));
  return Math.round(sortedAscending[clamped]! * 100) / 100;
}

export function summarizeLatencies(samplesMs: number[]): LatencyStats {
  if (samplesMs.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0 };
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: Math.round(sorted[0]! * 100) / 100,
    p50Ms: computePercentile(sorted, 50),
    p95Ms: computePercentile(sorted, 95),
    maxMs: Math.round(sorted[sorted.length - 1]! * 100) / 100,
    meanMs: Math.round((sum / sorted.length) * 100) / 100,
  };
}

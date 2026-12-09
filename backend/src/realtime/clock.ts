export interface TimerHandle {
  readonly id: number;
}

export interface Clock {
  nowMs(): number;
  monotonicMs(): number;
  setTimeout(callback: () => void, delayMs: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export class SystemClock implements Clock {
  private nextId = 1;
  private readonly timers = new Map<number, ReturnType<typeof globalThis.setTimeout>>();

  nowMs(): number {
    return Date.now();
  }

  monotonicMs(): number {
    return performance.now();
  }

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const id = this.nextId++;
    const safeDelay = Math.max(0, Math.ceil(delayMs));
    const timer = globalThis.setTimeout(() => {
      this.timers.delete(id);
      callback();
    }, safeDelay);
    this.timers.set(id, timer);
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    const timer = this.timers.get(handle.id);
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
      this.timers.delete(handle.id);
    }
  }
}

interface ScheduledTask {
  id: number;
  runAtMonoMs: number;
  callback: () => void;
}

export class FakeClock implements Clock {
  private epochMs: number;
  private monoMs: number;
  private nextId = 1;
  private readonly tasks = new Map<number, ScheduledTask>();

  constructor(initialEpochMs = 1_700_000_000_000, initialMonoMs = 0) {
    this.epochMs = initialEpochMs;
    this.monoMs = initialMonoMs;
  }

  nowMs(): number {
    return this.epochMs;
  }

  monotonicMs(): number {
    return this.monoMs;
  }

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const id = this.nextId++;
    const safeDelay = Math.max(0, delayMs);
    this.tasks.set(id, {
      id,
      runAtMonoMs: this.monoMs + safeDelay,
      callback,
    });
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    this.tasks.delete(handle.id);
  }

  get pendingTimers(): number {
    return this.tasks.size;
  }

  advanceBy(ms: number): void {
    const safeAdvance = Math.max(0, ms);
    const targetMonoMs = this.monoMs + safeAdvance;
    const startEpochOffset = this.epochMs - this.monoMs;

    while (true) {
      let nextTask: ScheduledTask | null = null;
      for (const task of this.tasks.values()) {
        if (task.runAtMonoMs <= targetMonoMs) {
          if (
            nextTask === null ||
            task.runAtMonoMs < nextTask.runAtMonoMs ||
            (task.runAtMonoMs === nextTask.runAtMonoMs && task.id < nextTask.id)
          ) {
            nextTask = task;
          }
        }
      }

      if (!nextTask) {
        break;
      }

      this.tasks.delete(nextTask.id);
      this.monoMs = nextTask.runAtMonoMs;
      this.epochMs = startEpochOffset + this.monoMs;
      nextTask.callback();
    }

    this.monoMs = targetMonoMs;
    this.epochMs = startEpochOffset + targetMonoMs;
  }
}

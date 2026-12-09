import {
  ErrorCode,
  normalizeNicknameDisplay,
  normalizeNicknameKey,
  normalizeTypedAnswer,
  type AnswerAck,
  type AnswerCountEvent,
  type AnswerSubmitPayload,
  type CheckpointStatusPayload,
  type GamePhase,
  type GamePodiumPayload,
  type GameStatus,
  type HostSnapshot,
  type LeaderboardEntry,
  type LeaderboardPayload,
  type LobbyPlayerSummary,
  type LobbyPlayersEvent,
  type PlayerPodiumPayload,
  type PlayerQuestionOutcome,
  type PlayerResultPayload,
  type PlayerSnapshot,
  type Question,
  type QuestionRevealPayload,
  type QuestionShowPayload,
  type QuizReviewQuestion,
  type SocketCommandAck,
} from '@ps04/contracts';
import type {
  CheckpointRoundInput,
  CompletedRoundSummary,
  FinishGameInput,
  PlayerAnswerOutcomeRecord,
} from '../services/checkpoints.js';
import {
  buildOptionDistribution,
  computeAdjustedResponseMs,
  estimateMedianRttMs,
  gradeAnswer,
  rankPlayers,
} from '../services/scoring.js';
import { isNicknameAllowed } from '../services/admission.js';
import type { Clock, TimerHandle } from './clock.js';
import {
  buildEndedPayload,
  buildHostSnapshot,
  buildLeaderboardPayload,
  buildPlayerResultPayload,
  buildPlayerRevealPayload,
  buildPlayerSnapshot,
  buildPodiumPayload,
  buildQuestionShowPayload,
} from './projections.js';

export const ANSWER_GRACE_MS = 500;
export const REVEAL_AUTO_ADVANCE_MS = 5000;
export const LEADERBOARD_AUTO_ADVANCE_MS = 5000;
export const HOST_DISCONNECT_GRACE_MS = 60_000;
export const LOBBY_BATCH_INTERVAL_MS = 500;
export const ANSWER_COUNT_BATCH_INTERVAL_MS = 250;

export interface EnginePlayerState {
  playerId: string;
  nickname: string;
  nicknameKey: string;
  joinedAt: string;
  joinOrder: number;
  connected: boolean;
  kicked: boolean;
  nicknameActive?: boolean;
  score: number;
  streak: number;
  totalResponseMs: number;
  rttSamplesMs: number[];
  answers: Map<number, PlayerAnswerOutcomeRecord>;
}

export interface EngineQuizSnapshot {
  quizId: string;
  title: string;
  questions: Question[];
}

export interface GameEngineInit {
  gameId: string;
  pin: string;
  hostId: string;
  quizSnapshot: EngineQuizSnapshot;
  locked: boolean;
  autoAdvance?: boolean;
  showCorrectOption?: boolean;
  showLeaderboardAfterEachQuestion?: boolean;
  status: GameStatus;
  phase: GamePhase;
  currentIndex: number;
  players: EnginePlayerState[];
}

export interface EngineEventSink {
  emitToRoom(gameId: string, event: string, payload: unknown): void;
  emitToHost(gameId: string, event: string, payload: unknown): void;
  emitToPlayer(gameId: string, playerId: string, event: string, payload: unknown): void;
  disconnectPlayer(gameId: string, playerId: string, reason: string): void;
}

export interface EnginePersistence {
  saveRound(input: CheckpointRoundInput): Promise<unknown>;
  saveFinish(input: FinishGameInput): Promise<void>;
  savePhase?(params: {
    gameId: string;
    phase: GamePhase;
    currentIndex: number;
    startedAt?: Date;
  }): Promise<void>;
  saveLock?(gameId: string, locked: boolean): Promise<void>;
  saveKick?(gameId: string, playerId: string): Promise<void>;
  saveDisconnect?(gameId: string, playerId: string): Promise<void>;
  saveRename?(
    gameId: string,
    playerId: string,
    nickname: string,
    nicknameKey: string,
  ): Promise<void>;
}

interface PendingSubmission {
  optionIds: string[];
  text: string | null;
  responseMs: number;
  signature: string;
}

function buildSubmissionSignature(
  question: Question,
  optionIds?: string[],
  text?: string,
): { signature: string; normalizedOptionIds: string[]; normalizedText: string | null } {
  if (question.type === 'TYPED_ANSWER') {
    const normalizedText = normalizeTypedAnswer(text ?? '');
    return {
      signature: `text:${normalizedText}`,
      normalizedOptionIds: [],
      normalizedText,
    };
  }
  const normalizedOptionIds = Array.from(new Set(optionIds ?? [])).sort();
  return {
    signature: `opts:${normalizedOptionIds.join(',')}`,
    normalizedOptionIds,
    normalizedText: null,
  };
}

export class GameEngine {
  readonly gameId: string;
  readonly pin: string;
  readonly hostId: string;
  private readonly quiz: EngineQuizSnapshot;
  private readonly clock: Clock;
  private readonly sink: EngineEventSink;
  private readonly persistence: EnginePersistence;

  private status: GameStatus;
  private phase: GamePhase;
  private stateVersion = 1;
  private locked: boolean;
  private autoAdvance: boolean;
  private showCorrectOption: boolean;
  private showLeaderboardAfterEachQuestion: boolean;
  private currentIndex: number;

  private paused = false;
  private pauseReason: string | null = null;
  private pausedRemainingMs = 0;
  private resumeDeadlineAt: number | null = null;
  private pausedAtMonoMs: number | null = null;
  private pausedPhaseTimerTarget: 'QUESTION' | 'REVEAL_ADVANCE' | 'LEADERBOARD_ADVANCE' | null =
    null;
  private leaderboardAdvanceAt: number | null = null;

  private hostConnected = false;
  private closingRound = false;

  private questionReleasedEpochMs = 0;
  private questionDeadlineEpochMs = 0;
  private questionReleasedMonoMs = 0;
  private questionDeadlineMonoMs = 0;
  private questionPausedTotalMs = 0;

  private currentQuestionPayload: QuestionShowPayload | null = null;
  private lastRevealPayload: QuestionRevealPayload | null = null;
  private lastLeaderboardPayload: LeaderboardPayload | null = null;
  private lastPodiumPayload: GamePodiumPayload | null = null;
  private checkpointStatus: CheckpointStatusPayload | null = null;
  private lastCheckpointInput: CheckpointRoundInput | null = null;
  private endReason: string | null = null;
  private partialReport = false;

  private readonly players = new Map<string, EnginePlayerState>();
  private readonly activeNicknameKeys = new Set<string>();
  private readonly totalEligibleIds = new Set<string>();
  private readonly connectedEligibleIds = new Set<string>();
  private readonly connectedSubmittedIds = new Set<string>();
  private readonly playerResults = new Map<string, PlayerResultPayload>();
  private readonly playerFinalStandings = new Map<string, PlayerPodiumPayload>();
  private readonly previousRanks = new Map<string, number>();
  private readonly cachedRankByPlayerId = new Map<string, number>();
  private readonly currentSubmissions = new Map<string, PendingSubmission>();

  private activeTimer: TimerHandle | null = null;
  private disposed = false;
  private activeTimerGen = 0;
  private hostDisconnectTimer: TimerHandle | null = null;
  private hostDisconnectTimerGen = 0;
  private lobbyBatchTimer: TimerHandle | null = null;
  private countBatchTimer: TimerHandle | null = null;

  private commandQueue: Promise<void> = Promise.resolve();

  constructor(
    init: GameEngineInit,
    clock: Clock,
    sink: EngineEventSink,
    persistence: EnginePersistence,
  ) {
    this.gameId = init.gameId;
    this.pin = init.pin;
    this.hostId = init.hostId;
    this.quiz = init.quizSnapshot;
    this.clock = clock;
    this.sink = sink;
    this.persistence = persistence;

    this.locked = init.locked;
    this.autoAdvance = init.autoAdvance ?? true;
    this.showCorrectOption = init.showCorrectOption ?? true;
    this.showLeaderboardAfterEachQuestion = init.showLeaderboardAfterEachQuestion ?? true;
    this.status = init.status;
    this.phase = init.phase;
    this.currentIndex = init.currentIndex;

    for (const player of init.players) {
      const nicknameActive = player.nicknameActive ?? !player.kicked;
      this.players.set(player.playerId, {
        ...player,
        nicknameActive,
      });
      if (!player.kicked) {
        this.totalEligibleIds.add(player.playerId);
        if (player.connected) {
          this.connectedEligibleIds.add(player.playerId);
        }
        if (nicknameActive) {
          this.activeNicknameKeys.add(player.nicknameKey);
        }
      }
    }
  }

  private syncActiveNicknameKeys(): void {
    this.activeNicknameKeys.clear();
    for (const p of this.players.values()) {
      if (!p.kicked && p.nicknameActive !== false) {
        this.activeNicknameKeys.add(p.nicknameKey);
      }
    }
  }

  isNicknameActive(rawNickname: string): boolean {
    const key = normalizeNicknameKey(normalizeNicknameDisplay(rawNickname));
    return this.activeNicknameKeys.has(key);
  }

  private enqueue<T>(task: () => Promise<T> | T): Promise<T> {
    const run = this.commandQueue.then(() => task());
    this.commandQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private clearActiveTimer(): void {
    this.activeTimerGen += 1;
    if (this.activeTimer) {
      this.clock.clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
  }

  private clearHostDisconnectTimer(): void {
    this.hostDisconnectTimerGen += 1;
    if (this.hostDisconnectTimer) {
      this.clock.clearTimeout(this.hostDisconnectTimer);
      this.hostDisconnectTimer = null;
    }
  }

  private clearBatchTimers(): void {
    if (this.lobbyBatchTimer) {
      this.clock.clearTimeout(this.lobbyBatchTimer);
      this.lobbyBatchTimer = null;
    }
    if (this.countBatchTimer) {
      this.clock.clearTimeout(this.countBatchTimer);
      this.countBatchTimer = null;
    }
  }

  private getLobbyPlayers(): LobbyPlayerSummary[] {
    return Array.from(this.players.values())
      .filter((p) => !p.kicked && p.nicknameActive !== false)
      .sort((a, b) => a.joinOrder - b.joinOrder)
      .map((p) => ({
        playerId: p.playerId,
        nickname: p.nickname,
        connected: p.connected,
        joinedAt: p.joinedAt,
      }));
  }

  private getConnectedEligibleCount(): number {
    return this.connectedEligibleIds.size;
  }

  private getTotalEligibleCount(): number {
    return this.totalEligibleIds.size;
  }

  private scheduleLobbyBroadcast(): void {
    if (this.disposed || this.lobbyBatchTimer) return;
    this.lobbyBatchTimer = this.clock.setTimeout(() => {
      this.lobbyBatchTimer = null;
      this.emitLobbyPlayers();
    }, LOBBY_BATCH_INTERVAL_MS);
  }

  private emitLobbyPlayers(): void {
    const players = this.getLobbyPlayers();
    const payload: LobbyPlayersEvent = {
      gameId: this.gameId,
      serverNow: this.clock.nowMs(),
      stateVersion: this.stateVersion,
      players,
      totalCount: players.length,
      connectedCount: players.filter((p) => p.connected).length,
    };
    this.sink.emitToHost(this.gameId, 'lobby:players', payload);
  }

  private scheduleAnswerCountBroadcast(): void {
    if (this.disposed || this.countBatchTimer) return;
    this.countBatchTimer = this.clock.setTimeout(() => {
      this.countBatchTimer = null;
      this.emitAnswerCount();
    }, ANSWER_COUNT_BATCH_INTERVAL_MS);
  }

  private emitAnswerCount(): void {
    if (this.currentIndex < 0) return;
    const payload: AnswerCountEvent = {
      gameId: this.gameId,
      serverNow: this.clock.nowMs(),
      questionIndex: this.currentIndex,
      answered: this.currentSubmissions.size,
      total: this.getTotalEligibleCount(),
    };
    this.sink.emitToHost(this.gameId, 'answer:count', payload);
  }

  getMetrics(): {
    gameId: string;
    pin: string;
    active: boolean;
    connectedPlayers: number;
    phase: GamePhase;
    stateVersion: number;
  } {
    return {
      gameId: this.gameId,
      pin: this.pin,
      active: this.status === 'ACTIVE',
      connectedPlayers: this.getConnectedEligibleCount(),
      phase: this.phase,
      stateVersion: this.stateVersion,
    };
  }

  getHostSnapshot(): HostSnapshot {
    return buildHostSnapshot({
      gameId: this.gameId,
      pin: this.pin,
      quizTitle: this.quiz.title,
      totalQuestions: this.quiz.questions.length,
      status: this.status,
      phase: this.phase,
      stateVersion: this.stateVersion,
      serverNow: this.clock.nowMs(),
      locked: this.locked,
      autoAdvance: this.autoAdvance,
      showCorrectOption: this.showCorrectOption,
      showLeaderboardAfterEachQuestion: this.showLeaderboardAfterEachQuestion,
      paused: this.paused,
      pauseReason: this.pauseReason,
      pausedRemainingMs: this.pausedRemainingMs,
      resumeDeadlineAt: this.resumeDeadlineAt,
      currentIndex: this.currentIndex,
      players: this.getLobbyPlayers(),
      answeredCount: this.currentSubmissions.size,
      eligibleCount: this.getTotalEligibleCount(),
      currentQuestion: this.currentQuestionPayload,
      reveal: this.lastRevealPayload,
      leaderboard: this.lastLeaderboardPayload,
      podium: this.lastPodiumPayload,
      checkpointStatus: this.checkpointStatus,
      endReason: this.endReason,
      partialReport: this.partialReport,
    });
  }

  getPlayerSnapshot(playerId: string): PlayerSnapshot | null {
    const player = this.players.get(playerId);
    if (!player || player.kicked) return null;

    const currentSub = this.currentSubmissions.get(playerId);
    const myRank = this.cachedRankByPlayerId.get(playerId) ?? null;

    return buildPlayerSnapshot({
      gameId: this.gameId,
      pin: this.pin,
      quizTitle: this.quiz.title,
      totalQuestions: this.quiz.questions.length,
      playerId: player.playerId,
      nickname: player.nickname,
      score: player.score,
      streak: player.streak,
      rank: myRank,
      status: this.status,
      phase: this.phase,
      stateVersion: this.stateVersion,
      serverNow: this.clock.nowMs(),
      locked: this.locked,
      autoAdvance: this.autoAdvance,
      showCorrectOption: this.showCorrectOption,
      showLeaderboardAfterEachQuestion: this.showLeaderboardAfterEachQuestion,
      paused: this.paused,
      pauseReason: this.pauseReason,
      pausedRemainingMs: this.pausedRemainingMs,
      currentIndex: this.currentIndex,
      currentQuestion: this.currentQuestionPayload,
      answerLocked: Boolean(currentSub),
      submittedOptionIds: currentSub ? currentSub.optionIds : null,
      submittedText: currentSub ? currentSub.text : null,
      reveal: this.lastRevealPayload,
      lastResult: this.playerResults.get(playerId) ?? null,
      leaderboard: this.lastLeaderboardPayload,
      podium: this.lastPodiumPayload,
      finalStanding: this.playerFinalStandings.get(playerId) ?? null,
      endReason: this.endReason,
      partialReport: this.partialReport,
    });
  }

  registerAdmittedPlayer(player: {
    playerId: string;
    nickname: string;
    nicknameKey: string;
    joinedAt: string;
  }): Promise<void> {
    return this.enqueue(() => {
      if (this.players.has(player.playerId)) return;
      for (const existing of this.players.values()) {
        if (
          existing.nicknameKey === player.nicknameKey &&
          (existing.kicked || !existing.connected)
        ) {
          existing.nicknameActive = false;
        }
      }
      this.players.set(player.playerId, {
        playerId: player.playerId,
        nickname: player.nickname,
        nicknameKey: player.nicknameKey,
        joinedAt: player.joinedAt,
        joinOrder: this.players.size,
        connected: false,
        kicked: false,
        nicknameActive: true,
        score: 0,
        streak: 0,
        totalResponseMs: 0,
        rttSamplesMs: [],
        answers: new Map(),
      });
      this.totalEligibleIds.add(player.playerId);
      this.syncActiveNicknameKeys();
      this.scheduleLobbyBroadcast();
    });
  }

  onHostConnected(): Promise<HostSnapshot> {
    return this.enqueue(() => {
      this.hostConnected = true;
      return this.getHostSnapshot();
    });
  }

  onHostDisconnected(): Promise<void> {
    return this.enqueue(() => {
      this.hostConnected = false;
      if (
        this.disposed ||
        this.status !== 'ACTIVE' ||
        this.phase === 'LOBBY' ||
        this.phase === 'PODIUM' ||
        this.phase === 'ENDED' ||
        this.paused
      ) {
        return;
      }

      const nowMono = this.clock.monotonicMs();
      const nowEpoch = this.clock.nowMs();

      if (this.phase === 'QUESTION') {
        this.pausedRemainingMs = Math.max(0, this.questionDeadlineMonoMs - nowMono);
        this.pausedPhaseTimerTarget = 'QUESTION';
      } else if (this.phase === 'REVEAL' && this.lastRevealPayload?.autoAdvanceAt) {
        this.pausedRemainingMs = Math.max(0, this.lastRevealPayload.autoAdvanceAt - nowEpoch);
        this.pausedPhaseTimerTarget = 'REVEAL_ADVANCE';
      } else if (this.phase === 'LEADERBOARD' && this.leaderboardAdvanceAt) {
        this.pausedRemainingMs = Math.max(0, this.leaderboardAdvanceAt - nowEpoch);
        this.pausedPhaseTimerTarget = 'LEADERBOARD_ADVANCE';
        this.leaderboardAdvanceAt = null;
      } else {
        this.pausedRemainingMs = 0;
        this.pausedPhaseTimerTarget = null;
      }

      this.clearActiveTimer();
      this.paused = true;
      this.pauseReason = 'HOST_DISCONNECTED';
      this.pausedAtMonoMs = nowMono;
      this.resumeDeadlineAt = nowEpoch + HOST_DISCONNECT_GRACE_MS;
      this.stateVersion += 1;

      this.sink.emitToRoom(this.gameId, 'game:paused', {
        gameId: this.gameId,
        serverNow: nowEpoch,
        stateVersion: this.stateVersion,
        reason: this.pauseReason,
        remainingMs: this.pausedRemainingMs,
        resumeDeadlineAt: this.resumeDeadlineAt,
      });

      this.scheduleHostDisconnectTimeout(HOST_DISCONNECT_GRACE_MS);
    });
  }

  private scheduleHostDisconnectTimeout(delayMs: number): void {
    this.clearHostDisconnectTimer();
    if (this.disposed) return;
    const gen = this.hostDisconnectTimerGen;
    this.hostDisconnectTimer = this.clock.setTimeout(() => {
      void this.enqueue(async () => {
        if (gen !== this.hostDisconnectTimerGen || !this.paused || this.status !== 'ACTIVE') {
          return;
        }
        try {
          await this.finalizeGame('INTERRUPTED', 'HOST_DISCONNECTED_TIMEOUT', true);
        } catch {
          // Retry releasing the PIN while the game stays paused.
          this.scheduleHostDisconnectTimeout(5_000);
        }
      });
    }, delayMs);
  }

  onPlayerConnected(playerId: string): Promise<PlayerSnapshot | null> {
    return this.enqueue(() => {
      const player = this.players.get(playerId);
      if (!player || player.kicked) return null;
      player.connected = true;
      this.connectedEligibleIds.add(playerId);
      if (this.phase === 'QUESTION' && this.currentSubmissions.has(playerId)) {
        this.connectedSubmittedIds.add(playerId);
      }
      if (!this.activeNicknameKeys.has(player.nicknameKey)) {
        player.nicknameActive = true;
        this.activeNicknameKeys.add(player.nicknameKey);
      }
      if (this.phase === 'LOBBY') {
        this.scheduleLobbyBroadcast();
      }
      return this.getPlayerSnapshot(playerId);
    });
  }

  onPlayerDisconnected(playerId: string): Promise<void> {
    return this.enqueue(async () => {
      const player = this.players.get(playerId);
      if (!player) return;
      player.connected = false;
      player.nicknameActive = false;
      this.connectedEligibleIds.delete(playerId);
      this.connectedSubmittedIds.delete(playerId);
      this.syncActiveNicknameKeys();
      await this.persistence.saveDisconnect?.(this.gameId, playerId);
      if (this.phase === 'LOBBY') {
        this.scheduleLobbyBroadcast();
      }
    });
  }

  recordPlayerRtt(playerId: string, rttMs: number): void {
    const player = this.players.get(playerId);
    if (!player || !Number.isFinite(rttMs) || rttMs < 0) return;
    player.rttSamplesMs.push(rttMs);
    if (player.rttSamplesMs.length > 7) {
      player.rttSamplesMs.shift();
    }
  }

  private validateHostVersion(expectedVersion: number): SocketCommandAck | null {
    if (expectedVersion !== this.stateVersion) {
      return {
        ok: false,
        error: {
          code: ErrorCode.CONFLICT,
          message: `Stale command version ${expectedVersion}; current version is ${this.stateVersion}`,
        },
      };
    }
    return null;
  }

  handleHostStart(expectedVersion: number): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (this.status !== 'ACTIVE' || this.phase !== 'LOBBY') {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Game can only start from the lobby' },
        };
      }

      if (this.getConnectedEligibleCount() < 1) {
        return {
          ok: false,
          error: {
            code: ErrorCode.CONFLICT,
            message: 'At least one connected player is required to start',
          },
        };
      }

      await this.startQuestion(0, true);
      return { ok: true, data: { stateVersion: this.stateVersion } };
    });
  }

  handleHostNext(expectedVersion: number): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (this.status !== 'ACTIVE' || this.paused) {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Game is not active or is paused' },
        };
      }

      if (this.checkpointStatus?.status === 'ERROR' || this.checkpointStatus?.status === 'SAVING') {
        return {
          ok: false,
          error: {
            code: ErrorCode.CONFLICT,
            message: 'Round checkpoint must finish saving before advancing',
          },
        };
      }

      if (this.phase === 'REVEAL') {
        this.clearActiveTimer();
        const isLast = this.currentIndex >= this.quiz.questions.length - 1;
        if (isLast) {
          await this.enterPodium();
        } else if (this.showLeaderboardAfterEachQuestion) {
          await this.enterLeaderboard();
        } else {
          await this.startQuestion(this.currentIndex + 1, false);
        }
        return { ok: true, data: { stateVersion: this.stateVersion } };
      }

      if (this.phase === 'LEADERBOARD') {
        this.clearActiveTimer();
        this.leaderboardAdvanceAt = null;
        const nextIndex = this.currentIndex + 1;
        if (nextIndex >= this.quiz.questions.length) {
          await this.enterPodium();
        } else {
          await this.startQuestion(nextIndex, false);
        }
        return { ok: true, data: { stateVersion: this.stateVersion } };
      }

      if (this.phase === 'PODIUM') {
        await this.finalizeGame('ENDED', 'COMPLETED', false);
        return { ok: true, data: { stateVersion: this.stateVersion } };
      }

      return {
        ok: false,
        error: {
          code: ErrorCode.CONFLICT,
          message: `Cannot advance from phase ${this.phase}`,
        },
      };
    });
  }

  handleHostSkip(expectedVersion: number): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (this.status !== 'ACTIVE' || this.phase !== 'QUESTION' || this.paused) {
        return {
          ok: false,
          error: {
            code: ErrorCode.CONFLICT,
            message: 'Can only skip during an active unpaused question',
          },
        };
      }

      await this.closeAndRevealCurrentQuestion();
      return { ok: true, data: { stateVersion: this.stateVersion } };
    });
  }

  handleHostResume(expectedVersion: number): Promise<SocketCommandAck> {
    return this.enqueue(() => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (!this.paused || this.status !== 'ACTIVE') {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Game is not paused' },
        };
      }

      const nowMono = this.clock.monotonicMs();
      const nowEpoch = this.clock.nowMs();
      const pauseDuration =
        this.pausedAtMonoMs !== null ? Math.max(0, nowMono - this.pausedAtMonoMs) : 0;
      if (pauseDuration >= HOST_DISCONNECT_GRACE_MS) {
        return { ok: false, error: { code: ErrorCode.CONFLICT, message: 'Resume window expired' } };
      }
      this.clearHostDisconnectTimer();

      this.paused = false;
      this.pauseReason = null;
      this.pausedAtMonoMs = null;
      this.resumeDeadlineAt = null;
      this.stateVersion += 1;

      let resumedDeadlineAt: number | null = null;
      const remainingMs = this.pausedRemainingMs;
      this.pausedRemainingMs = 0;

      if (this.pausedPhaseTimerTarget === 'QUESTION' && this.phase === 'QUESTION') {
        this.questionPausedTotalMs += pauseDuration;
        this.questionDeadlineMonoMs += pauseDuration;
        const timeUntilDeadline = this.questionDeadlineMonoMs - nowMono;
        this.questionDeadlineEpochMs = nowEpoch + timeUntilDeadline;
        resumedDeadlineAt = this.questionDeadlineEpochMs;
        if (this.currentQuestionPayload) {
          this.currentQuestionPayload = {
            ...this.currentQuestionPayload,
            deadlineAt: resumedDeadlineAt,
            serverNow: nowEpoch,
            stateVersion: this.stateVersion,
          };
        }
        this.scheduleQuestionClose(timeUntilDeadline + ANSWER_GRACE_MS + 1);
      } else if (
        this.pausedPhaseTimerTarget === 'REVEAL_ADVANCE' &&
        this.phase === 'REVEAL' &&
        this.autoAdvance
      ) {
        resumedDeadlineAt = nowEpoch + remainingMs;
        if (this.lastRevealPayload) {
          this.lastRevealPayload = {
            ...this.lastRevealPayload,
            autoAdvanceAt: resumedDeadlineAt,
            serverNow: nowEpoch,
            stateVersion: this.stateVersion,
          };
        }
        this.scheduleRevealAutoAdvance(remainingMs);
      } else if (
        this.pausedPhaseTimerTarget === 'LEADERBOARD_ADVANCE' &&
        this.phase === 'LEADERBOARD' &&
        this.autoAdvance
      ) {
        resumedDeadlineAt = nowEpoch + remainingMs;
        this.scheduleLeaderboardAutoAdvance(remainingMs);
      }

      this.pausedPhaseTimerTarget = null;
      this.sink.emitToRoom(this.gameId, 'game:resumed', {
        gameId: this.gameId,
        serverNow: nowEpoch,
        stateVersion: this.stateVersion,
        phase: this.phase,
        deadlineAt: resumedDeadlineAt,
        remainingMs,
      });

      return { ok: true, data: { stateVersion: this.stateVersion } };
    });
  }

  handleHostRetryCheckpoint(expectedVersion: number): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (
        this.status !== 'ACTIVE' ||
        this.phase !== 'REVEAL' ||
        !this.lastCheckpointInput ||
        this.checkpointStatus?.status !== 'ERROR'
      ) {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'No failed checkpoint to retry' },
        };
      }

      const succeeded = await this.executeCheckpoint(this.lastCheckpointInput);
      if (!succeeded) {
        return {
          ok: false,
          error: {
            code: ErrorCode.SERVICE_UNAVAILABLE,
            message: 'Checkpoint retry failed. Please try again.',
          },
        };
      }

      if (this.autoAdvance) {
        const autoAdvanceAt = this.clock.nowMs() + REVEAL_AUTO_ADVANCE_MS;
        if (this.lastRevealPayload) {
          this.lastRevealPayload = {
            ...this.lastRevealPayload,
            autoAdvanceAt,
          };
        }
        if (this.paused) {
          this.pausedPhaseTimerTarget = 'REVEAL_ADVANCE';
          this.pausedRemainingMs = REVEAL_AUTO_ADVANCE_MS;
        } else {
          this.scheduleRevealAutoAdvance(REVEAL_AUTO_ADVANCE_MS);
        }
      }

      return { ok: true, data: { stateVersion: this.stateVersion } };
    });
  }

  handleHostEnd(expectedVersion: number): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (this.status !== 'ACTIVE') {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Game has already ended' },
        };
      }

      if (this.checkpointStatus?.status === 'ERROR') {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Retry the failed checkpoint before ending' },
        };
      }

      const isComplete =
        this.phase === 'PODIUM' ||
        (this.phase === 'REVEAL' && this.currentIndex >= this.quiz.questions.length - 1);
      await this.finalizeGame('ENDED', isComplete ? 'COMPLETED' : 'HOST_ENDED_EARLY', !isComplete);
      return { ok: true, data: { stateVersion: this.stateVersion } };
    });
  }

  handleHostLock(expectedVersion: number, locked: boolean): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (this.status !== 'ACTIVE') {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Game is not active' },
        };
      }

      this.locked = locked;
      this.stateVersion += 1;
      await this.persistence.saveLock?.(this.gameId, locked);
      return { ok: true, data: { locked, stateVersion: this.stateVersion } };
    });
  }

  handleHostUpdateSettings(
    expectedVersion: number,
    settings: {
      autoAdvance?: boolean;
      showCorrectOption?: boolean;
      showLeaderboardAfterEachQuestion?: boolean;
    },
  ): Promise<SocketCommandAck> {
    return this.enqueue(() => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      if (this.status !== 'ACTIVE') {
        return {
          ok: false,
          error: { code: ErrorCode.CONFLICT, message: 'Game is not active' },
        };
      }

      if (settings.autoAdvance !== undefined) {
        this.autoAdvance = settings.autoAdvance;
      }
      if (settings.showCorrectOption !== undefined) {
        this.showCorrectOption = settings.showCorrectOption;
      }
      if (settings.showLeaderboardAfterEachQuestion !== undefined) {
        this.showLeaderboardAfterEachQuestion = settings.showLeaderboardAfterEachQuestion;
      }

      const nowEpoch = this.clock.nowMs();
      this.stateVersion += 1;

      if (this.phase === 'REVEAL') {
        if (!this.autoAdvance) {
          this.clearActiveTimer();
          if (this.pausedPhaseTimerTarget === 'REVEAL_ADVANCE') {
            this.pausedPhaseTimerTarget = null;
            this.pausedRemainingMs = 0;
          }
          if (this.lastRevealPayload) {
            this.lastRevealPayload = {
              ...this.lastRevealPayload,
              autoAdvanceAt: null,
              serverNow: nowEpoch,
              stateVersion: this.stateVersion,
            };
          }
        } else if (!this.paused && this.checkpointStatus?.status !== 'ERROR' && !this.activeTimer) {
          const autoAdvanceAt = nowEpoch + REVEAL_AUTO_ADVANCE_MS;
          if (this.lastRevealPayload) {
            this.lastRevealPayload = {
              ...this.lastRevealPayload,
              autoAdvanceAt,
              serverNow: nowEpoch,
              stateVersion: this.stateVersion,
            };
          }
          this.scheduleRevealAutoAdvance(REVEAL_AUTO_ADVANCE_MS);
        }
      } else if (this.phase === 'LEADERBOARD') {
        if (!this.autoAdvance) {
          this.clearActiveTimer();
          this.leaderboardAdvanceAt = null;
          if (this.pausedPhaseTimerTarget === 'LEADERBOARD_ADVANCE') {
            this.pausedPhaseTimerTarget = null;
            this.pausedRemainingMs = 0;
          }
        } else if (!this.paused && !this.activeTimer) {
          this.scheduleLeaderboardAutoAdvance(LEADERBOARD_AUTO_ADVANCE_MS);
        }
      }

      this.sink.emitToRoom(this.gameId, 'game:settings_updated', {
        gameId: this.gameId,
        serverNow: nowEpoch,
        stateVersion: this.stateVersion,
        autoAdvance: this.autoAdvance,
        showCorrectOption: this.showCorrectOption,
        showLeaderboardAfterEachQuestion: this.showLeaderboardAfterEachQuestion,
      });

      return {
        ok: true,
        data: {
          autoAdvance: this.autoAdvance,
          showCorrectOption: this.showCorrectOption,
          showLeaderboardAfterEachQuestion: this.showLeaderboardAfterEachQuestion,
          stateVersion: this.stateVersion,
        },
      };
    });
  }

  handleHostKick(expectedVersion: number, playerId: string): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      const player = this.players.get(playerId);
      if (!player || player.kicked) {
        return {
          ok: false,
          error: { code: ErrorCode.NOT_FOUND, message: 'Player not found in this game' },
        };
      }

      player.kicked = true;
      player.connected = false;
      player.nicknameActive = false;
      this.totalEligibleIds.delete(playerId);
      this.connectedEligibleIds.delete(playerId);
      this.connectedSubmittedIds.delete(playerId);
      this.syncActiveNicknameKeys();
      this.stateVersion += 1;

      await this.persistence.saveKick?.(this.gameId, playerId);

      this.sink.emitToPlayer(this.gameId, playerId, 'player:kicked', {
        gameId: this.gameId,
        serverNow: this.clock.nowMs(),
        reason: 'Removed by host',
      });
      this.sink.disconnectPlayer(this.gameId, playerId, 'Removed by host');
      this.emitLobbyPlayers();

      return { ok: true, data: { stateVersion: this.stateVersion } };
    });
  }

  handleHostRename(
    expectedVersion: number,
    playerId: string,
    rawNickname: string,
  ): Promise<SocketCommandAck> {
    return this.enqueue(async () => {
      const versionErr = this.validateHostVersion(expectedVersion);
      if (versionErr) return versionErr;

      const player = this.players.get(playerId);
      if (!player || player.kicked) {
        return {
          ok: false,
          error: { code: ErrorCode.NOT_FOUND, message: 'Player not found in this game' },
        };
      }

      const nickname = normalizeNicknameDisplay(rawNickname);
      if (!isNicknameAllowed(nickname)) {
        return {
          ok: false,
          error: {
            code: ErrorCode.INVALID_NICKNAME,
            message: 'Nickname must be 2–15 appropriate characters',
          },
        };
      }

      const nicknameKey = normalizeNicknameKey(nickname);
      for (const other of this.players.values()) {
        if (
          other.playerId !== playerId &&
          !other.kicked &&
          other.nicknameActive !== false &&
          other.nicknameKey === nicknameKey
        ) {
          return {
            ok: false,
            error: { code: ErrorCode.NICKNAME_TAKEN, message: 'That nickname is already taken' },
          };
        }
      }

      player.nickname = nickname;
      player.nicknameKey = nicknameKey;
      player.nicknameActive = true;
      this.syncActiveNicknameKeys();
      this.stateVersion += 1;

      await this.persistence.saveRename?.(this.gameId, playerId, nickname, nicknameKey);

      this.sink.emitToRoom(this.gameId, 'player:renamed', {
        gameId: this.gameId,
        serverNow: this.clock.nowMs(),
        playerId,
        nickname,
      });
      this.emitLobbyPlayers();

      return { ok: true, data: { nickname, stateVersion: this.stateVersion } };
    });
  }

  submitAnswer(playerId: string, payload: AnswerSubmitPayload): Promise<AnswerAck> {
    // Capture ingress monotonic timestamp BEFORE queuing so queue time does not penalize players
    const receivedMonoMs = this.clock.monotonicMs();

    return this.enqueue(() => {
      const player = this.players.get(playerId);
      if (!player || player.kicked) {
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: ErrorCode.FORBIDDEN,
          message: 'Player is not active in this game',
        };
      }

      if (payload.questionIndex !== this.currentIndex || this.currentIndex < 0) {
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: ErrorCode.CONFLICT,
          message: 'Question index does not match the active round',
        };
      }

      const question = this.quiz.questions[this.currentIndex]!;
      const { signature, normalizedOptionIds, normalizedText } = buildSubmissionSignature(
        question,
        payload.optionIds,
        payload.text,
      );

      // Identical retry gets accepted duplicate even after close; different payload gets ALREADY_ANSWERED
      const existingSub = this.currentSubmissions.get(playerId);
      if (existingSub) {
        if (existingSub.signature === signature) {
          return {
            questionIndex: payload.questionIndex,
            accepted: true,
            duplicate: true,
          };
        }
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: 'ALREADY_ANSWERED',
          message: 'You have already submitted an answer for this question',
        };
      }

      // Check persisted answer if already revealed/closed for currentIndex
      const persistedAnswer = player.answers.get(this.currentIndex);
      if (persistedAnswer) {
        const persistedSig =
          question.type === 'TYPED_ANSWER'
            ? `text:${persistedAnswer.text ?? ''}`
            : `opts:${[...persistedAnswer.optionIds].sort().join(',')}`;
        if (persistedSig === signature) {
          return {
            questionIndex: payload.questionIndex,
            accepted: true,
            duplicate: true,
          };
        }
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: 'ALREADY_ANSWERED',
          message: 'You have already submitted an answer for this question',
        };
      }

      if (this.status !== 'ACTIVE' || this.phase !== 'QUESTION' || this.closingRound) {
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: 'ROUND_CLOSED',
          message: 'Submissions are closed for this question',
        };
      }

      if (this.paused) {
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: 'GAME_PAUSED',
          message: 'Game is currently paused while waiting for the host',
        };
      }

      if (receivedMonoMs > this.questionDeadlineMonoMs + ANSWER_GRACE_MS) {
        return {
          questionIndex: payload.questionIndex,
          accepted: false,
          code: 'TIME_EXPIRED',
          message: 'Answer deadline has passed',
        };
      }

      if (question.type === 'TYPED_ANSWER') {
        if (!normalizedText) {
          return {
            questionIndex: payload.questionIndex,
            accepted: false,
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Answer text cannot be empty',
          };
        }
      } else {
        const validSet = new Set(question.options.map((o) => o.id));
        const filtered = normalizedOptionIds.filter((id) => validSet.has(id));
        if (
          filtered.length === 0 ||
          filtered.length !== normalizedOptionIds.length ||
          (question.type !== 'MULTI_SELECT' && filtered.length !== 1)
        ) {
          return {
            questionIndex: payload.questionIndex,
            accepted: false,
            code: ErrorCode.VALIDATION_ERROR,
            message: 'Invalid option selection for this question',
          };
        }
      }

      const rawElapsedMs = Math.max(
        0,
        receivedMonoMs - this.questionReleasedMonoMs - this.questionPausedTotalMs,
      );
      const medianRttMs = estimateMedianRttMs(player.rttSamplesMs);
      const responseMs = computeAdjustedResponseMs(
        rawElapsedMs,
        question.timeLimitSec * 1000,
        medianRttMs,
      );

      this.currentSubmissions.set(playerId, {
        optionIds: normalizedOptionIds,
        text: normalizedText,
        responseMs,
        signature,
      });
      if (this.connectedEligibleIds.has(playerId)) {
        this.connectedSubmittedIds.add(playerId);
      }

      this.scheduleAnswerCountBroadcast();

      // Early reveal in O(1) once >= 1 connected eligible player and ALL connected eligible players submitted
      if (
        this.connectedEligibleIds.size >= 1 &&
        this.connectedSubmittedIds.size >= this.connectedEligibleIds.size
      ) {
        const index = this.currentIndex;
        // Release the answer acknowledgement before waiting on round persistence.
        void this.enqueue(async () => {
          if (!this.disposed && !this.paused && this.currentIndex === index) {
            await this.closeAndRevealCurrentQuestion();
          }
        });
      }

      return {
        questionIndex: payload.questionIndex,
        accepted: true,
      };
    });
  }

  private async startQuestion(index: number, isFirstQuestion: boolean): Promise<void> {
    await this.persistence.savePhase?.({
      gameId: this.gameId,
      phase: 'QUESTION',
      currentIndex: index,
      ...(isFirstQuestion ? { startedAt: new Date(this.clock.nowMs()) } : {}),
    });
    if (this.disposed) return;
    this.clearActiveTimer();
    this.leaderboardAdvanceAt = null;
    this.currentSubmissions.clear();
    this.connectedSubmittedIds.clear();
    this.playerResults.clear();
    this.lastRevealPayload = null;
    this.lastLeaderboardPayload = null;
    this.checkpointStatus = null;
    this.lastCheckpointInput = null;
    this.closingRound = false;

    const question = this.quiz.questions[index]!;
    const nowEpoch = this.clock.nowMs();
    const nowMono = this.clock.monotonicMs();
    const limitMs = question.timeLimitSec * 1000;

    this.currentIndex = index;
    this.phase = 'QUESTION';
    this.stateVersion += 1;
    this.questionReleasedEpochMs = nowEpoch;
    this.questionDeadlineEpochMs = nowEpoch + limitMs;
    this.questionReleasedMonoMs = nowMono;
    this.questionDeadlineMonoMs = nowMono + limitMs;
    this.questionPausedTotalMs = 0;

    // Snapshot previous ranks before this round changes scores
    const currentRanks = this.computeRankedList();
    this.previousRanks.clear();
    for (const entry of currentRanks) {
      this.previousRanks.set(entry.playerId, entry.rank);
    }

    const payload = buildQuestionShowPayload({
      gameId: this.gameId,
      serverNow: nowEpoch,
      stateVersion: this.stateVersion,
      question,
      index,
      total: this.quiz.questions.length,
      releasedAt: this.questionReleasedEpochMs,
      deadlineAt: this.questionDeadlineEpochMs,
    });
    this.currentQuestionPayload = payload;

    this.sink.emitToRoom(this.gameId, 'question:show', payload);
    this.emitAnswerCount();
    this.scheduleQuestionClose(limitMs + ANSWER_GRACE_MS + 1);
  }

  private scheduleQuestionClose(delayMs: number): void {
    this.clearActiveTimer();
    if (this.disposed) return;
    const gen = this.activeTimerGen;
    this.activeTimer = this.clock.setTimeout(() => {
      void this.enqueue(async () => {
        if (
          gen !== this.activeTimerGen ||
          this.status !== 'ACTIVE' ||
          this.phase !== 'QUESTION' ||
          this.paused
        ) {
          return;
        }
        await this.closeAndRevealCurrentQuestion();
      });
    }, delayMs);
  }

  private scheduleRevealAutoAdvance(delayMs: number): void {
    this.clearActiveTimer();
    if (this.disposed || !this.autoAdvance) return;
    const gen = this.activeTimerGen;
    this.activeTimer = this.clock.setTimeout(() => {
      void this.enqueue(async () => {
        if (
          gen !== this.activeTimerGen ||
          this.status !== 'ACTIVE' ||
          this.phase !== 'REVEAL' ||
          this.paused ||
          !this.autoAdvance ||
          this.checkpointStatus?.status === 'ERROR'
        ) {
          return;
        }
        try {
          const isLast = this.currentIndex >= this.quiz.questions.length - 1;
          if (isLast) {
            await this.enterPodium();
          } else if (this.showLeaderboardAfterEachQuestion) {
            await this.enterLeaderboard();
          } else {
            await this.startQuestion(this.currentIndex + 1, false);
          }
        } catch {
          this.scheduleRevealAutoAdvance(REVEAL_AUTO_ADVANCE_MS);
        }
      });
    }, delayMs);
  }

  private scheduleLeaderboardAutoAdvance(delayMs: number): void {
    this.clearActiveTimer();
    if (this.disposed || !this.autoAdvance) {
      this.leaderboardAdvanceAt = null;
      return;
    }
    this.leaderboardAdvanceAt = this.clock.nowMs() + delayMs;
    const gen = this.activeTimerGen;
    this.activeTimer = this.clock.setTimeout(() => {
      void this.enqueue(async () => {
        if (
          gen !== this.activeTimerGen ||
          this.status !== 'ACTIVE' ||
          this.phase !== 'LEADERBOARD' ||
          this.paused ||
          !this.autoAdvance
        ) {
          return;
        }
        this.leaderboardAdvanceAt = null;
        try {
          const nextIndex = this.currentIndex + 1;
          if (nextIndex >= this.quiz.questions.length) {
            await this.enterPodium();
          } else {
            await this.startQuestion(nextIndex, false);
          }
        } catch {
          this.scheduleLeaderboardAutoAdvance(LEADERBOARD_AUTO_ADVANCE_MS);
        }
      });
    }, delayMs);
  }

  private computeRankedList(): LeaderboardEntry[] {
    const playedQuestionsCount =
      this.currentIndex >= 0
        ? this.quiz.questions.slice(0, this.currentIndex + 1).filter((q) => q.type !== 'POLL')
            .length
        : 0;
    const activePlayers = Array.from(this.players.values())
      .filter((p) => !p.kicked)
      .map((p) => {
        let correctCount = 0;
        let answeredCount = 0;
        for (const ans of p.answers.values()) {
          answeredCount += 1;
          if (ans.correct === true) {
            correctCount += 1;
          }
        }
        const accuracy =
          playedQuestionsCount > 0 ? Math.round((correctCount / playedQuestionsCount) * 100) : 0;
        const averageResponseMs =
          answeredCount > 0 ? Math.round(p.totalResponseMs / answeredCount) : 0;
        return {
          playerId: p.playerId,
          nickname: p.nickname,
          score: p.score,
          totalResponseMs: p.totalResponseMs,
          joinOrder: p.joinOrder,
          streak: p.streak,
          correctCount,
          accuracy,
          averageResponseMs,
        };
      });
    return rankPlayers(activePlayers, this.previousRanks);
  }

  private async closeAndRevealCurrentQuestion(): Promise<void> {
    if (this.phase !== 'QUESTION' || this.closingRound) return;

    this.closingRound = true;
    this.clearActiveTimer();
    if (this.countBatchTimer) {
      this.clock.clearTimeout(this.countBatchTimer);
      this.countBatchTimer = null;
    }

    const question = this.quiz.questions[this.currentIndex]!;
    const nowEpoch = this.clock.nowMs();
    const eligiblePlayers = Array.from(this.players.values()).filter((p) => !p.kicked);
    const totalEligible = eligiblePlayers.length;

    let correctCount = 0;
    const perPlayerOutcomes = new Map<
      string,
      {
        correct: boolean | null;
        points: number;
        basePoints: number;
        streakBonus: number;
        streak: number;
        answerRecord: PlayerAnswerOutcomeRecord | null;
      }
    >();

    for (const player of eligiblePlayers) {
      const sub = this.currentSubmissions.get(player.playerId);
      if (sub) {
        const graded = gradeAnswer(
          question,
          { optionIds: sub.optionIds, text: sub.text ?? undefined },
          sub.responseMs,
          player.streak,
        );
        player.score += graded.points;
        player.streak = graded.nextStreak;
        player.totalResponseMs += Math.round(sub.responseMs);

        if (graded.correct === true) {
          correctCount += 1;
        }

        const record: PlayerAnswerOutcomeRecord = {
          questionIndex: this.currentIndex,
          optionIds: graded.normalizedOptionIds,
          text: graded.normalizedText,
          correct: graded.correct,
          points: graded.points,
          basePoints: graded.basePoints,
          streakBonus: graded.streakBonus,
          responseMs: Math.round(sub.responseMs),
        };
        player.answers.set(this.currentIndex, record);
        perPlayerOutcomes.set(player.playerId, {
          correct: graded.correct,
          points: graded.points,
          basePoints: graded.basePoints,
          streakBonus: graded.streakBonus,
          streak: player.streak,
          answerRecord: record,
        });
      } else {
        // Missed scored question resets streak; polls and 0-point items are streak-neutral
        if (question.type !== 'POLL' && question.multiplier !== 0) {
          player.streak = 0;
        }
        perPlayerOutcomes.set(player.playerId, {
          correct: question.type === 'POLL' ? null : false,
          points: 0,
          basePoints: 0,
          streakBonus: 0,
          streak: player.streak,
          answerRecord: null,
        });
      }
    }

    const ranked = this.computeRankedList();
    this.cachedRankByPlayerId.clear();
    for (const entry of ranked) {
      this.cachedRankByPlayerId.set(entry.playerId, entry.rank);
    }
    const rankByPlayerId = this.cachedRankByPlayerId;
    const distribution = buildOptionDistribution(
      question,
      Array.from(this.currentSubmissions.values()).map((s) => ({ optionIds: s.optionIds })),
    );

    this.phase = 'REVEAL';
    this.stateVersion += 1;

    const autoAdvanceAt = this.autoAdvance ? nowEpoch + REVEAL_AUTO_ADVANCE_MS : null;

    const revealPayload: QuestionRevealPayload = {
      gameId: this.gameId,
      serverNow: nowEpoch,
      stateVersion: this.stateVersion,
      questionIndex: this.currentIndex,
      type: question.type,
      correctOptionIds: question.options.filter((o) => o.isCorrect).map((o) => o.id),
      acceptedAnswers: question.type === 'TYPED_ANSWER' ? [...question.acceptedAnswers] : [],
      distribution,
      totalEligible,
      totalAnswered: this.currentSubmissions.size,
      correctCount,
      autoAdvanceAt,
    };
    this.lastRevealPayload = revealPayload;

    this.emitAnswerCount();
    if (this.showCorrectOption) {
      this.sink.emitToRoom(this.gameId, 'question:reveal', revealPayload);
    } else {
      this.sink.emitToHost(this.gameId, 'question:reveal', revealPayload);
      const maskedReveal = buildPlayerRevealPayload(revealPayload, false);
      for (const player of eligiblePlayers) {
        this.sink.emitToPlayer(this.gameId, player.playerId, 'question:reveal', maskedReveal);
      }
    }

    for (const player of eligiblePlayers) {
      const outcome = perPlayerOutcomes.get(player.playerId)!;
      const resultPayload: PlayerResultPayload = {
        gameId: this.gameId,
        serverNow: nowEpoch,
        stateVersion: this.stateVersion,
        questionIndex: this.currentIndex,
        correct: outcome.correct,
        points: outcome.points,
        basePoints: outcome.basePoints,
        streakBonus: outcome.streakBonus,
        streak: outcome.streak,
        rank: rankByPlayerId.get(player.playerId) ?? totalEligible,
        score: player.score,
        totalPlayers: totalEligible,
      };
      this.playerResults.set(player.playerId, resultPayload);
      this.sink.emitToPlayer(
        this.gameId,
        player.playerId,
        'player:result',
        buildPlayerResultPayload(resultPayload, this.showCorrectOption),
      );
    }

    const roundSummary: CompletedRoundSummary = {
      questionIndex: this.currentIndex,
      questionId: question.id,
      type: question.type,
      eligibleCount: totalEligible,
      answeredCount: this.currentSubmissions.size,
      correctCount,
      distribution,
      closedAt: new Date(nowEpoch).toISOString(),
    };

    const checkpointInput: CheckpointRoundInput = {
      gameId: this.gameId,
      quizId: this.quiz.quizId,
      currentIndex: this.currentIndex,
      nextPhase: 'REVEAL',
      roundSummary,
      playerUpdates: eligiblePlayers.map((p) => ({
        playerId: p.playerId,
        score: p.score,
        streak: p.streak,
        totalResponseMs: p.totalResponseMs,
        answerOutcome: perPlayerOutcomes.get(p.playerId)?.answerRecord ?? null,
      })),
    };
    this.lastCheckpointInput = checkpointInput;

    const saved = await this.executeCheckpoint(checkpointInput);
    if (
      saved &&
      this.autoAdvance &&
      !this.paused &&
      this.status === 'ACTIVE' &&
      this.phase === 'REVEAL'
    ) {
      this.scheduleRevealAutoAdvance(Math.max(0, autoAdvanceAt! - this.clock.nowMs()));
    } else if (!saved && this.lastRevealPayload) {
      this.lastRevealPayload = {
        ...this.lastRevealPayload,
        autoAdvanceAt: null,
      };
    }
  }

  private async executeCheckpoint(input: CheckpointRoundInput): Promise<boolean> {
    const savingStatus: CheckpointStatusPayload = {
      gameId: this.gameId,
      serverNow: this.clock.nowMs(),
      stateVersion: this.stateVersion,
      questionIndex: input.currentIndex,
      status: 'SAVING',
    };
    this.checkpointStatus = savingStatus;
    this.sink.emitToHost(this.gameId, 'game:checkpoint_status', savingStatus);

    try {
      await this.persistence.saveRound(input);
      const savedStatus: CheckpointStatusPayload = {
        gameId: this.gameId,
        serverNow: this.clock.nowMs(),
        stateVersion: this.stateVersion,
        questionIndex: input.currentIndex,
        status: 'SAVED',
      };
      this.checkpointStatus = savedStatus;
      this.sink.emitToHost(this.gameId, 'game:checkpoint_status', savedStatus);
      return true;
    } catch {
      const errStatus: CheckpointStatusPayload = {
        gameId: this.gameId,
        serverNow: this.clock.nowMs(),
        stateVersion: this.stateVersion,
        questionIndex: input.currentIndex,
        status: 'ERROR',
        errorMessage: 'Failed to save round. Retry the checkpoint.',
      };
      this.checkpointStatus = errStatus;
      this.sink.emitToHost(this.gameId, 'game:checkpoint_status', errStatus);
      return false;
    }
  }

  private async enterLeaderboard(): Promise<void> {
    await this.persistence.savePhase?.({
      gameId: this.gameId,
      phase: 'LEADERBOARD',
      currentIndex: this.currentIndex,
    });
    if (this.disposed) return;
    this.clearActiveTimer();
    this.leaderboardAdvanceAt = null;
    this.phase = 'LEADERBOARD';
    this.stateVersion += 1;

    const ranked = this.computeRankedList();
    const payload = buildLeaderboardPayload({
      gameId: this.gameId,
      serverNow: this.clock.nowMs(),
      stateVersion: this.stateVersion,
      questionIndex: this.currentIndex,
      ranked,
      limit: 5,
    });
    this.lastLeaderboardPayload = payload;

    this.sink.emitToRoom(this.gameId, 'leaderboard', payload);
    if (
      this.autoAdvance &&
      !this.paused &&
      this.status === 'ACTIVE' &&
      this.phase === 'LEADERBOARD'
    ) {
      this.scheduleLeaderboardAutoAdvance(LEADERBOARD_AUTO_ADVANCE_MS);
    }
  }

  private async enterPodium(): Promise<void> {
    const nowEpoch = this.clock.nowMs();
    await this.persistence.saveFinish({
      gameId: this.gameId,
      quizId: this.quiz.quizId,
      status: 'ENDED',
      phase: 'PODIUM',
      active: false,
      currentIndex: this.currentIndex,
      endReason: 'COMPLETED',
      endedAt: new Date(nowEpoch),
    });
    if (this.disposed) return;
    this.clearActiveTimer();
    this.leaderboardAdvanceAt = null;
    this.clearBatchTimers();
    this.phase = 'PODIUM';
    this.stateVersion += 1;

    const ranked = this.computeRankedList();
    const quizReview: QuizReviewQuestion[] = this.quiz.questions.map((q, questionIndex) => ({
      questionIndex,
      type: q.type,
      text: q.text,
      timeLimitSec: q.timeLimitSec,
      options: q.options.map((o) => ({
        id: o.id,
        text: o.text,
        isCorrect: o.isCorrect,
      })),
      acceptedAnswers: [...q.acceptedAnswers],
    }));
    const podiumPayload = buildPodiumPayload({
      gameId: this.gameId,
      serverNow: nowEpoch,
      stateVersion: this.stateVersion,
      ranked,
      reportAvailable: true,
      quizTitle: this.quiz.title,
      quizReview,
    });
    this.lastPodiumPayload = podiumPayload;

    this.sink.emitToRoom(this.gameId, 'game:podium', podiumPayload);

    for (const entry of ranked) {
      const player = this.players.get(entry.playerId);
      const questionOutcomes: PlayerQuestionOutcome[] = this.quiz.questions.map((q, qIdx) => {
        const record = player?.answers.get(qIdx);
        if (record) {
          return {
            questionIndex: qIdx,
            submittedOptionIds: record.optionIds,
            submittedText: record.text,
            correct: record.correct,
            points: record.points,
            responseMs: record.responseMs,
          };
        }
        return {
          questionIndex: qIdx,
          submittedOptionIds: [],
          submittedText: null,
          correct: q.type === 'POLL' ? null : false,
          points: 0,
          responseMs: 0,
        };
      });
      const standing: PlayerPodiumPayload = {
        gameId: this.gameId,
        serverNow: nowEpoch,
        stateVersion: this.stateVersion,
        rank: entry.rank,
        score: entry.score,
        totalPlayers: ranked.length,
        ...(entry.correctCount !== undefined ? { correctCount: entry.correctCount } : {}),
        ...(entry.accuracy !== undefined ? { accuracy: entry.accuracy } : {}),
        ...(entry.averageResponseMs !== undefined
          ? { averageResponseMs: entry.averageResponseMs }
          : {}),
        questionOutcomes,
      };
      this.playerFinalStandings.set(entry.playerId, standing);
      this.sink.emitToPlayer(this.gameId, entry.playerId, 'player:podium', standing);
    }
  }

  private async finalizeGame(
    status: 'ENDED' | 'INTERRUPTED',
    endReason: string,
    partialReport: boolean,
  ): Promise<void> {
    const nowEpoch = this.clock.nowMs();
    await this.persistence.saveFinish({
      gameId: this.gameId,
      quizId: this.quiz.quizId,
      status,
      phase: 'ENDED',
      active: false,
      currentIndex: this.currentIndex,
      endReason,
      endedAt: new Date(nowEpoch),
    });
    if (this.disposed) return;
    this.clearActiveTimer();
    this.leaderboardAdvanceAt = null;
    this.clearHostDisconnectTimer();
    this.clearBatchTimers();

    this.paused = false;
    this.pauseReason = null;
    this.pausedRemainingMs = 0;
    this.resumeDeadlineAt = null;
    this.status = status;
    this.phase = 'ENDED';
    this.endReason = endReason;
    this.partialReport = partialReport;
    this.stateVersion += 1;

    this.sink.emitToRoom(
      this.gameId,
      'game:ended',
      buildEndedPayload({
        gameId: this.gameId,
        serverNow: nowEpoch,
        stateVersion: this.stateVersion,
        endReason,
        partialReport,
        reportAvailable: true,
      }),
    );
  }

  isHostConnected(): boolean {
    return this.hostConnected;
  }

  dispose(): void {
    this.disposed = true;
    this.clearActiveTimer();
    this.leaderboardAdvanceAt = null;
    this.clearHostDisconnectTimer();
    this.clearBatchTimers();
  }
}

import { GameModel } from '../models/game.js';
import { PlayerModel } from '../models/player.js';
import {
  persistGameFinish,
  persistGameLock,
  persistGamePhase,
  persistPlayerDisconnect,
  persistPlayerKick,
  persistPlayerRename,
  persistRoundCheckpoint,
} from '../services/checkpoints.js';
import { SystemClock, type Clock, type TimerHandle } from './clock.js';
import {
  GameEngine,
  type EngineEventSink,
  type EnginePersistence,
  type EnginePlayerState,
} from './engine.js';

export const TERMINAL_GAME_RETENTION_MS = 60_000;

export class GameRegistry {
  private readonly enginesByGameId = new Map<string, GameEngine>();
  private readonly gameIdByPin = new Map<string, string>();
  private readonly loadingPromises = new Map<string, Promise<GameEngine | null>>();
  private readonly evictionTimers = new Map<string, TimerHandle>();
  private disposed = false;
  private readonly clock: Clock;
  private readonly sink: EngineEventSink;
  private readonly persistence: EnginePersistence;

  constructor(
    sink: EngineEventSink,
    clock: Clock = new SystemClock(),
    persistence: EnginePersistence = {
      saveRound: persistRoundCheckpoint,
      saveFinish: persistGameFinish,
      savePhase: persistGamePhase,
      saveLock: persistGameLock,
      saveKick: persistPlayerKick,
      saveDisconnect: persistPlayerDisconnect,
      saveRename: persistPlayerRename,
    },
  ) {
    this.sink = sink;
    this.clock = clock;
    this.persistence = persistence;
  }

  getByGameId(gameId: string): GameEngine | undefined {
    return this.enginesByGameId.get(gameId);
  }

  getByPin(pin: string): GameEngine | undefined {
    const gameId = this.gameIdByPin.get(pin);
    return gameId ? this.enginesByGameId.get(gameId) : undefined;
  }

  async getOrLoadByPin(pin: string): Promise<GameEngine | null> {
    if (this.disposed) return null;
    const existing = this.getByPin(pin);
    if (existing && !this.evictionTimers.has(existing.gameId)) {
      return existing;
    }

    const pending = this.loadingPromises.get(pin);
    if (pending) {
      return pending;
    }

    const loader = this.loadFromDbByPin(pin, existing).finally(() => {
      this.loadingPromises.delete(pin);
    });
    this.loadingPromises.set(pin, loader);
    return loader;
  }

  private async loadFromDbByPin(pin: string, terminal?: GameEngine): Promise<GameEngine | null> {
    const game = await GameModel.findOne({ pin, active: true }).lean();
    if (this.disposed) return null;
    if (!game) {
      return terminal ? (this.enginesByGameId.get(terminal.gameId) ?? null) : null;
    }

    const gameId = String(game._id);
    const already = this.enginesByGameId.get(gameId);
    if (already) {
      return already;
    }

    const playerDocs = await PlayerModel.find({ gameId: game._id }).sort({ joinedAt: 1 }).lean();
    if (this.disposed) return null;
    const players: EnginePlayerState[] = playerDocs.map((p, index) => ({
      playerId: String(p._id),
      nickname: p.nickname,
      nicknameKey: p.nicknameKey,
      joinedAt: p.joinedAt.toISOString(),
      joinOrder: index,
      connected: false,
      kicked: p.kicked,
      nicknameActive: p.nicknameActive ?? !p.kicked,
      score: p.score,
      streak: p.streak,
      totalResponseMs: p.totalResponseMs,
      rttSamplesMs: [],
      answers: new Map(),
    }));

    const engine = new GameEngine(
      {
        gameId,
        pin: game.pin,
        hostId: String(game.hostId),
        quizSnapshot: {
          quizId: game.quizSnapshot.quizId,
          title: game.quizSnapshot.title,
          questions: game.quizSnapshot.questions.map((q, idx) => ({
            id: q.id,
            type: q.type,
            text: q.text,
            imageUrl: q.imageUrl ?? '',
            options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
            acceptedAnswers: [...q.acceptedAnswers],
            timeLimitSec: q.timeLimitSec,
            multiplier: q.multiplier as 0 | 1 | 2,
            order: idx,
          })),
        },
        locked: game.locked,
        status: game.status,
        phase: game.phase,
        currentIndex: game.currentIndex,
        players,
      },
      this.clock,
      this.sink,
      this.persistence,
    );

    this.enginesByGameId.set(gameId, engine);
    this.gameIdByPin.set(game.pin, gameId);
    return engine;
  }

  retainTerminalGame(gameId: string): void {
    const engine = this.enginesByGameId.get(gameId);
    if (!engine || this.evictionTimers.has(gameId)) return;
    this.evictionTimers.set(
      gameId,
      this.clock.setTimeout(() => {
        this.evictionTimers.delete(gameId);
        this.enginesByGameId.delete(gameId);
        if (this.gameIdByPin.get(engine.pin) === gameId) {
          this.gameIdByPin.delete(engine.pin);
        }
        engine.dispose();
      }, TERMINAL_GAME_RETENTION_MS),
    );
  }

  getLiveMetrics(): { liveGames: number; playersOnline: number; asOf: string } {
    let liveGames = 0;
    let playersOnline = 0;
    for (const engine of this.enginesByGameId.values()) {
      const m = engine.getMetrics();
      if (m.active) {
        liveGames += 1;
        playersOnline += m.connectedPlayers;
      }
    }
    return {
      liveGames,
      playersOnline,
      asOf: new Date(this.clock.nowMs()).toISOString(),
    };
  }

  disposeAll(): void {
    this.disposed = true;
    for (const timer of this.evictionTimers.values()) this.clock.clearTimeout(timer);
    this.evictionTimers.clear();
    for (const engine of this.enginesByGameId.values()) {
      engine.dispose();
    }
    this.enginesByGameId.clear();
    this.gameIdByPin.clear();
  }
}

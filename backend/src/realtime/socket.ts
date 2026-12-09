import type http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import type { AppConfig } from '../config.js';
import { SystemClock, type Clock } from './clock.js';
import type { EngineEventSink, EnginePersistence } from './engine.js';
import { registerHostHandlers, type HostSocketTracker } from './host-handlers.js';
import { registerPlayerHandlers, type PlayerSocketTracker } from './player-handlers.js';
import { GameRegistry } from './registry.js';

export interface CreateSocketServerOptions {
  clock?: Clock;
  persistence?: EnginePersistence;
}

export interface SocketRuntime {
  io: SocketIOServer;
  registry: GameRegistry;
  disconnectUserSockets: (userId: string) => void;
  close: () => Promise<void>;
}

export function createSocketServer(
  httpServer: http.Server,
  config: AppConfig,
  options: CreateSocketServerOptions = {},
): SocketRuntime {
  const allowedOrigins = new Set(config.allowedOrigins);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.allowedOrigins,
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization'],
    },
    pingInterval: 10_000,
    pingTimeout: 10_000,
  });

  // Same-origin handshake enforcement when Origin or Referer is supplied
  io.use((socket, next) => {
    const origin = socket.handshake.headers.origin;
    const referer = socket.handshake.headers.referer;
    const candidate = origin ?? referer;
    if (!candidate) {
      next();
      return;
    }

    try {
      const candidateOrigin = new URL(candidate).origin;
      const hostHeader = socket.handshake.headers.host;
      const protocol = socket.handshake.secure ? 'https' : 'http';
      const serverOrigin = hostHeader ? `${protocol}://${hostHeader}` : null;

      if (
        allowedOrigins.has(candidateOrigin) ||
        (serverOrigin && candidateOrigin === serverOrigin)
      ) {
        next();
        return;
      }
    } catch {
      // Fall through to reject invalid origin
    }
    next(new Error('Cross-origin socket handshake rejected'));
  });

  const sink: EngineEventSink = {
    emitToRoom(gameId, event, payload) {
      const room = `game:${gameId}`;
      io.to(room).emit(event, payload);
      if (event === 'game:podium' || event === 'game:ended') {
        for (const socketId of io.sockets.adapter.rooms.get(room) ?? []) {
          const stopRtt: unknown = io.sockets.sockets.get(socketId)?.data.stopPlayerRtt;
          if (typeof stopRtt === 'function') stopRtt();
        }
        registry.retainTerminalGame(gameId);
      }
    },
    emitToHost(gameId, event, payload) {
      io.to(`host:${gameId}`).emit(event, payload);
    },
    emitToPlayer(gameId, playerId, event, payload) {
      io.to(`player:${gameId}:${playerId}`).emit(event, payload);
    },
    disconnectPlayer(gameId, playerId) {
      io.in(`player:${gameId}:${playerId}`).disconnectSockets(true);
    },
  };

  const clock = options.clock ?? new SystemClock();
  const registry = new GameRegistry(sink, clock, options.persistence);

  const hostTracker: HostSocketTracker = {
    activeSocketByGameId: new Map(),
    socketsByUserId: new Map(),
  };
  const playerTracker: PlayerSocketTracker = {
    activeSocketByPlayerId: new Map(),
  };

  io.on('connection', (socket) => {
    registerHostHandlers(socket, registry, config, hostTracker);
    registerPlayerHandlers(socket, registry, clock, playerTracker);
  });

  function disconnectUserSockets(userId: string): void {
    const socketIds = hostTracker.socketsByUserId.get(userId);
    if (!socketIds) return;
    for (const sid of socketIds) {
      io.sockets.sockets.get(sid)?.disconnect(true);
    }
    hostTracker.socketsByUserId.delete(userId);
  }

  async function close(): Promise<void> {
    registry.disposeAll();
    await new Promise<void>((resolve) => {
      void io.close(() => resolve());
    });
  }

  return {
    io,
    registry,
    disconnectUserSockets,
    close,
  };
}

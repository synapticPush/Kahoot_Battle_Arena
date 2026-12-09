import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { Socket } from 'socket.io';
import {
  ErrorCode,
  HostConnectPayloadSchema,
  HostExpectedVersionSchema,
  HostKickPayloadSchema,
  HostLockPayloadSchema,
  HostRenamePayloadSchema,
  HostUpdateSettingsPayloadSchema,
  type SocketCommandAck,
  type UserRole,
} from '@ps04/contracts';
import type { AppConfig } from '../config.js';
import { AuthSessionModel } from '../models/auth-session.js';
import { UserModel } from '../models/user.js';
import type { GameRegistry } from './registry.js';

export interface HostSocketTracker {
  activeSocketByGameId: Map<string, string>;
  socketsByUserId: Map<string, Set<string>>;
}

interface SessionJwtPayload extends JwtPayload {
  sub: string;
  sid: string;
  role: UserRole;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

async function authenticateHostSocket(
  socket: Socket,
  config: AppConfig,
): Promise<{ ok: true; userId: string; role: UserRole } | { ok: false; ack: SocketCommandAck }> {
  const authToken =
    typeof socket.handshake.auth?.token === 'string' && socket.handshake.auth.token.trim()
      ? socket.handshake.auth.token.trim()
      : undefined;
  const authHeader = socket.handshake.headers.authorization;
  const bearerMatch =
    typeof authHeader === 'string' ? /^Bearer\s+(.+)$/i.exec(authHeader.trim()) : null;
  const cookies = parseCookies(socket.handshake.headers.cookie);
  const token = authToken ?? bearerMatch?.[1]?.trim() ?? cookies[config.cookieName];
  if (!token) {
    return {
      ok: false,
      ack: {
        ok: false,
        error: { code: ErrorCode.UNAUTHENTICATED, message: 'Host authentication required' },
      },
    };
  }

  let decoded: SessionJwtPayload;
  try {
    const verified = jwt.verify(token, config.jwtSecret, {
      issuer: config.jwtIssuer,
      audience: config.jwtAudience,
    });
    if (typeof verified === 'string' || !verified.sub || !verified.sid || !verified.role) {
      throw new Error('Malformed token');
    }
    decoded = verified as SessionJwtPayload;
  } catch {
    return {
      ok: false,
      ack: {
        ok: false,
        error: { code: ErrorCode.UNAUTHENTICATED, message: 'Invalid or expired host session' },
      },
    };
  }

  const session = await AuthSessionModel.findOne({
    sessionId: decoded.sid,
    userId: decoded.sub,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).lean();

  if (!session) {
    return {
      ok: false,
      ack: {
        ok: false,
        error: { code: ErrorCode.UNAUTHENTICATED, message: 'Host session expired or revoked' },
      },
    };
  }

  const user = await UserModel.findById(decoded.sub).lean();
  if (!user || !user.isActive) {
    return {
      ok: false,
      ack: {
        ok: false,
        error: { code: ErrorCode.FORBIDDEN, message: 'Host account is inactive' },
      },
    };
  }

  return { ok: true, userId: String(user._id), role: user.role };
}

function replyAck(ack: ((res: SocketCommandAck) => void) | undefined, res: SocketCommandAck): void {
  if (typeof ack === 'function') {
    ack(res);
  }
}

export function registerHostHandlers(
  socket: Socket,
  registry: GameRegistry,
  config: AppConfig,
  tracker: HostSocketTracker,
): void {
  let boundGameId: string | null = null;
  let boundUserId: string | null = null;
  let connecting = false;

  socket.on('host:connect', async (rawPayload: unknown, ack?: (res: SocketCommandAck) => void) => {
    if (connecting || boundGameId) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.CONFLICT, message: 'Host socket is already connecting or bound' },
      });
      return;
    }
    connecting = true;
    try {
      const parsed = HostConnectPayloadSchema.safeParse(rawPayload);
      if (!parsed.success) {
        replyAck(ack, {
          ok: false,
          error: { code: ErrorCode.VALIDATION_ERROR, message: 'Invalid game PIN' },
        });
        return;
      }

      const auth = await authenticateHostSocket(socket, config);
      if (!auth.ok) {
        replyAck(ack, auth.ack);
        return;
      }

      const engine = await registry.getOrLoadByPin(parsed.data.pin);
      if (!engine) {
        replyAck(ack, {
          ok: false,
          error: { code: ErrorCode.NOT_FOUND, message: 'Active game not found for PIN' },
        });
        return;
      }

      if (engine.hostId !== auth.userId && auth.role !== 'ADMIN') {
        replyAck(ack, {
          ok: false,
          error: { code: ErrorCode.FORBIDDEN, message: 'You do not own this live game' },
        });
        return;
      }

      if (!socket.connected) return;
      boundGameId = engine.gameId;
      boundUserId = auth.userId;

      const previousSocket = tracker.activeSocketByGameId.get(engine.gameId);
      tracker.activeSocketByGameId.set(engine.gameId, socket.id);
      if (previousSocket && previousSocket !== socket.id) {
        socket.nsp.sockets.get(previousSocket)?.disconnect(true);
      }
      let userSockets = tracker.socketsByUserId.get(auth.userId);
      if (!userSockets) {
        userSockets = new Set();
        tracker.socketsByUserId.set(auth.userId, userSockets);
      }
      userSockets.add(socket.id);

      await socket.join([`game:${engine.gameId}`, `host:${engine.gameId}`]);
      if (!socket.connected) return;

      const snapshot = await engine.onHostConnected();
      replyAck(ack, { ok: true, data: snapshot as unknown as Record<string, unknown> });
    } catch {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.INTERNAL_ERROR, message: 'Host connect failed' },
      });
      if (boundGameId) socket.disconnect(true);
    } finally {
      connecting = false;
    }
  });

  async function withAuthorizedHost(
    ack: ((res: SocketCommandAck) => void) | undefined,
    handler: (
      engine: NonNullable<ReturnType<GameRegistry['getByGameId']>>,
    ) => Promise<SocketCommandAck>,
  ): Promise<void> {
    if (!boundGameId || tracker.activeSocketByGameId.get(boundGameId) !== socket.id) {
      replyAck(ack, {
        ok: false,
        error: {
          code: ErrorCode.UNAUTHENTICATED,
          message: 'Socket is not connected as active host',
        },
      });
      return;
    }

    const engine = registry.getByGameId(boundGameId);
    if (!engine) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.NOT_FOUND, message: 'Game engine is no longer active' },
      });
      return;
    }

    try {
      replyAck(ack, await handler(engine));
    } catch {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.SERVICE_UNAVAILABLE, message: 'Host command could not be saved' },
      });
    }
  }

  socket.on('host:start', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostExpectedVersionSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'expectedVersion is required' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) => engine.handleHostStart(parsed.data.expectedVersion));
  });

  socket.on('host:next', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostExpectedVersionSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'expectedVersion is required' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) => engine.handleHostNext(parsed.data.expectedVersion));
  });

  socket.on('host:skip', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostExpectedVersionSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'expectedVersion is required' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) => engine.handleHostSkip(parsed.data.expectedVersion));
  });

  socket.on('host:end', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostExpectedVersionSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'expectedVersion is required' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) => engine.handleHostEnd(parsed.data.expectedVersion));
  });

  socket.on('host:resume', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostExpectedVersionSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'expectedVersion is required' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) => engine.handleHostResume(parsed.data.expectedVersion));
  });

  socket.on('host:retry_checkpoint', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostExpectedVersionSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'expectedVersion is required' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) =>
      engine.handleHostRetryCheckpoint(parsed.data.expectedVersion),
    );
  });

  socket.on('host:lock', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostLockPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'Invalid lock payload' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) =>
      engine.handleHostLock(parsed.data.expectedVersion, parsed.data.locked),
    );
  });

  socket.on('host:update_settings', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostUpdateSettingsPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'Invalid settings payload' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) =>
      engine.handleHostUpdateSettings(parsed.data.expectedVersion, {
        autoAdvance: parsed.data.autoAdvance,
        showCorrectOption: parsed.data.showCorrectOption,
        showLeaderboardAfterEachQuestion: parsed.data.showLeaderboardAfterEachQuestion,
      }),
    );
  });

  socket.on('host:kick', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostKickPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: { code: ErrorCode.VALIDATION_ERROR, message: 'Invalid kick payload' },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) =>
      engine.handleHostKick(parsed.data.expectedVersion, parsed.data.playerId),
    );
  });

  socket.on('host:rename', (raw: unknown, ack?: (res: SocketCommandAck) => void) => {
    const parsed = HostRenamePayloadSchema.safeParse(raw);
    if (!parsed.success) {
      replyAck(ack, {
        ok: false,
        error: {
          code: ErrorCode.INVALID_NICKNAME,
          message: 'Nickname must be between 2 and 15 characters',
        },
      });
      return;
    }
    void withAuthorizedHost(ack, (engine) =>
      engine.handleHostRename(
        parsed.data.expectedVersion,
        parsed.data.playerId,
        parsed.data.nickname,
      ),
    );
  });

  socket.on('disconnect', () => {
    if (boundUserId) {
      const userSockets = tracker.socketsByUserId.get(boundUserId);
      userSockets?.delete(socket.id);
      if (userSockets?.size === 0) tracker.socketsByUserId.delete(boundUserId);
    }
    if (!boundGameId) return;

    // Only pause if this socket is still the active host socket
    if (tracker.activeSocketByGameId.get(boundGameId) === socket.id) {
      tracker.activeSocketByGameId.delete(boundGameId);
      const engine = registry.getByGameId(boundGameId);
      void engine?.onHostDisconnected();
    }
  });
}

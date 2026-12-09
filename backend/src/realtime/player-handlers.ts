import crypto from 'node:crypto';
import type { Socket } from 'socket.io';
import {
  AnswerSubmitPayloadSchema,
  ErrorCode,
  PlayerConnectPayloadSchema,
  RttPongPayloadSchema,
  type AnswerAck,
  type SocketCommandAck,
} from '@ps04/contracts';
import { PlayerModel } from '../models/player.js';
import { persistPlayerConnect } from '../services/checkpoints.js';
import type { Clock, TimerHandle } from './clock.js';
import type { GameRegistry } from './registry.js';

export interface PlayerSocketTracker {
  activeSocketByPlayerId: Map<string, string>;
}

const RTT_PROBE_INTERVAL_MS = 10_000;

export function registerPlayerHandlers(
  socket: Socket,
  registry: GameRegistry,
  clock: Clock,
  tracker: PlayerSocketTracker,
): void {
  let boundGameId: string | null = null;
  let boundPlayerId: string | null = null;
  let connecting = false;
  const pendingProbes = new Map<string, number>();
  let rttTimer: TimerHandle | null = null;

  function stopRttProbes(): void {
    if (rttTimer !== null) clock.clearTimeout(rttTimer);
    rttTimer = null;
    pendingProbes.clear();
  }

  socket.data.stopPlayerRtt = stopRttProbes;

  function sendRttProbe(): void {
    const probeId = crypto.randomUUID();
    pendingProbes.set(probeId, clock.monotonicMs());
    if (pendingProbes.size > 10) {
      const oldest = pendingProbes.keys().next().value;
      if (oldest) pendingProbes.delete(oldest);
    }
    socket.emit('rtt:ping', {
      probeId,
      serverSentMs: clock.nowMs(),
    });
    rttTimer = clock.setTimeout(sendRttProbe, RTT_PROBE_INTERVAL_MS);
  }

  socket.on(
    'player:connect',
    async (rawPayload: unknown, ack?: (res: SocketCommandAck) => void) => {
      const reply = (res: SocketCommandAck) => {
        if (typeof ack === 'function') ack(res);
      };

      if (connecting || boundPlayerId) {
        reply({
          ok: false,
          error: {
            code: ErrorCode.CONFLICT,
            message: 'Player socket is already connecting or bound',
          },
        });
        return;
      }
      connecting = true;
      try {
        const parsed = PlayerConnectPayloadSchema.safeParse(rawPayload);
        if (!parsed.success) {
          reply({
            ok: false,
            error: { code: ErrorCode.VALIDATION_ERROR, message: 'Invalid connection payload' },
          });
          return;
        }

        const engine = await registry.getOrLoadByPin(parsed.data.pin);
        if (!engine) {
          reply({
            ok: false,
            error: { code: ErrorCode.NOT_FOUND, message: 'No active game found for this PIN' },
          });
          return;
        }

        const tokenHash = crypto.createHash('sha256').update(parsed.data.playerToken).digest('hex');

        const playerDoc = await PlayerModel.findOne({
          gameId: engine.gameId,
          tokenHash,
        }).lean();

        if (!playerDoc) {
          reply({
            ok: false,
            error: { code: ErrorCode.UNAUTHENTICATED, message: 'Invalid player session token' },
          });
          return;
        }

        if (playerDoc.kicked) {
          reply({
            ok: false,
            error: { code: ErrorCode.PLAYER_KICKED, message: 'You were removed from this game' },
          });
          return;
        }

        const playerId = String(playerDoc._id);
        await engine.registerAdmittedPlayer({
          playerId,
          nickname: playerDoc.nickname,
          nicknameKey: playerDoc.nicknameKey,
          joinedAt: playerDoc.joinedAt.toISOString(),
        });

        await persistPlayerConnect(engine.gameId, playerId);

        if (!socket.connected) return;
        boundGameId = engine.gameId;
        boundPlayerId = playerId;
        const previousSocket = tracker.activeSocketByPlayerId.get(playerId);
        tracker.activeSocketByPlayerId.set(playerId, socket.id);
        if (previousSocket && previousSocket !== socket.id) {
          socket.nsp.sockets.get(previousSocket)?.disconnect(true);
        }

        await socket.join([`game:${engine.gameId}`, `player:${engine.gameId}:${playerId}`]);
        if (!socket.connected) return;
        const snapshot = await engine.onPlayerConnected(playerId);
        if (!socket.connected || tracker.activeSocketByPlayerId.get(playerId) !== socket.id) return;
        if (!snapshot) {
          reply({
            ok: false,
            error: { code: ErrorCode.PLAYER_KICKED, message: 'You were removed from this game' },
          });
          socket.disconnect(true);
          return;
        }

        if (snapshot.status === 'ACTIVE' && snapshot.phase !== 'PODIUM') {
          sendRttProbe();
        }

        reply({ ok: true, data: snapshot as unknown as Record<string, unknown> });
      } catch {
        reply({
          ok: false,
          error: { code: ErrorCode.INTERNAL_ERROR, message: 'Player connect failed' },
        });
        if (boundPlayerId) socket.disconnect(true);
      } finally {
        connecting = false;
      }
    },
  );

  socket.on('rtt:pong', (raw: unknown) => {
    if (
      !boundGameId ||
      !boundPlayerId ||
      tracker.activeSocketByPlayerId.get(boundPlayerId) !== socket.id
    )
      return;
    const parsed = RttPongPayloadSchema.safeParse(raw);
    if (!parsed.success) return;

    const sentMonoMs = pendingProbes.get(parsed.data.probeId);
    if (sentMonoMs === undefined) return;
    pendingProbes.delete(parsed.data.probeId);

    const rttMs = Math.max(0, clock.monotonicMs() - sentMonoMs);
    registry.getByGameId(boundGameId)?.recordPlayerRtt(boundPlayerId, rttMs);
  });

  socket.on('answer:submit', async (raw: unknown, ack?: (res: AnswerAck) => void) => {
    const reply = (res: AnswerAck) => {
      socket.emit('answer:ack', res);
      if (typeof ack === 'function') ack(res);
    };

    const parsed = AnswerSubmitPayloadSchema.safeParse(raw);
    if (!parsed.success) {
      reply({
        questionIndex:
          typeof raw === 'object' && raw !== null && 'questionIndex' in raw
            ? Number((raw as { questionIndex?: unknown }).questionIndex ?? -1)
            : -1,
        accepted: false,
        code: ErrorCode.VALIDATION_ERROR,
        message: 'Invalid answer payload',
      });
      return;
    }

    if (
      !boundGameId ||
      !boundPlayerId ||
      tracker.activeSocketByPlayerId.get(boundPlayerId) !== socket.id
    ) {
      reply({
        questionIndex: parsed.data.questionIndex,
        accepted: false,
        code: ErrorCode.UNAUTHENTICATED,
        message: 'Connect as a player before submitting answers',
      });
      return;
    }

    const engine = registry.getByGameId(boundGameId);
    if (!engine) {
      reply({
        questionIndex: parsed.data.questionIndex,
        accepted: false,
        code: ErrorCode.NOT_FOUND,
        message: 'Game is no longer active',
      });
      return;
    }

    const result = await engine.submitAnswer(boundPlayerId, parsed.data);
    reply(result);
  });

  socket.on('disconnect', () => {
    stopRttProbes();
    if (!boundGameId || !boundPlayerId) return;

    // Stale socket check: only clear presence if this socket is still the active one
    if (tracker.activeSocketByPlayerId.get(boundPlayerId) === socket.id) {
      tracker.activeSocketByPlayerId.delete(boundPlayerId);
      const engine = registry.getByGameId(boundGameId);
      void engine?.onPlayerDisconnected(boundPlayerId);
    }
  });
}

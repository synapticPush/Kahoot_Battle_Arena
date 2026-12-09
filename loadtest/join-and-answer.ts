import http from 'node:http';
import os from 'node:os';
import { performance } from 'node:perf_hooks';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { io as createSocketClient, type Socket as ClientSocket } from 'socket.io-client';
import {
  API_BASE_PATH,
  type AnswerAck,
  type CheckpointStatusPayload,
  type HostSnapshot,
  type PlayerSnapshot,
  type QuestionShowPayload,
  type SocketCommandAck,
} from '@ps04/contracts';
import { createApp } from '../backend/src/app.js';
import { loadConfig } from '../backend/src/config.js';
import { AuthSessionModel } from '../backend/src/models/auth-session.js';
import { GameModel } from '../backend/src/models/game.js';
import { PlayerModel } from '../backend/src/models/player.js';
import { QuizModel } from '../backend/src/models/quiz.js';
import { UserModel } from '../backend/src/models/user.js';
import { createSocketServer } from '../backend/src/realtime/socket.js';
import { summarizeLatencies } from './metrics.js';

function parseNumericArg(name: string, fallback: number): number {
  const prefix = `--${name}=`;
  const arg = process.argv.find((a) => a.startsWith(prefix));
  if (!arg) return fallback;
  const parsed = Number(arg.slice(prefix.length));
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function waitForEvent<T>(socket: ClientSocket, event: string, timeoutMs = 15_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      socket.off(event, onEvent);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);

    const onEvent = (payload: T) => {
      globalThis.clearTimeout(timer);
      resolve(payload);
    };
    socket.once(event, onEvent);
  });
}

function waitForCheckpointSaved(
  hostSocket: ClientSocket,
  questionIndex: number,
  timeoutMs = 15_000,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      hostSocket.off('game:checkpoint_status', onStatus);
      reject(new Error(`Timed out waiting for checkpoint SAVED on Q${questionIndex + 1}`));
    }, timeoutMs);

    const onStatus = (payload: CheckpointStatusPayload) => {
      if (payload.questionIndex !== questionIndex) return;
      if (payload.status === 'SAVED') {
        globalThis.clearTimeout(timer);
        hostSocket.off('game:checkpoint_status', onStatus);
        resolve();
      } else if (payload.status === 'ERROR') {
        globalThis.clearTimeout(timer);
        hostSocket.off('game:checkpoint_status', onStatus);
        reject(new Error(`Checkpoint failed: ${payload.errorMessage ?? 'unknown'}`));
      }
    };
    hostSocket.on('game:checkpoint_status', onStatus);
  });
}

function emitAck<T>(
  socket: ClientSocket,
  event: string,
  payload: unknown,
  timeoutMs = 15_000,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(`Socket ack timeout on "${event}"`));
    }, timeoutMs);

    socket.emit(event, payload, (res: T) => {
      globalThis.clearTimeout(timer);
      resolve(res);
    });
  });
}

async function run(): Promise<void> {
  const playerCount = parseNumericArg('players', 300);
  const reconnectCount = Math.min(playerCount, parseNumericArg('reconnects', 20));
  const transportMode = 'websocket';

  console.error(`[loadtest] starting MongoMemoryReplSet for ${playerCount} players...`);
  const replSet = await MongoMemoryReplSet.create({
    binary: { version: '7.0.14' },
    replSet: { count: 1 },
  });
  await mongoose.connect(replSet.getUri());
  await Promise.all([
    UserModel.syncIndexes(),
    AuthSessionModel.syncIndexes(),
    QuizModel.syncIndexes(),
    GameModel.syncIndexes(),
    PlayerModel.syncIndexes(),
  ]);

  const config = loadConfig({ NODE_ENV: 'test', MAX_PLAYERS_PER_GAME: '300' });
  let socketRuntime: ReturnType<typeof createSocketServer> | null = null;

  const app = createApp({
    config,
    serveClient: false,
    enableRateLimit: false,
    onPlayerAdmitted: async (player) => {
      await socketRuntime?.registry.getByGameId(player.gameId)?.registerAdmittedPlayer(player);
    },
  });

  const httpServer = http.createServer(app);
  socketRuntime = createSocketServer(httpServer, config);

  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const playerSockets: ClientSocket[] = [];
  let hostSocket: ClientSocket | null = null;

  try {
    const regRes = await fetch(`${baseUrl}${API_BASE_PATH}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Load Test Host',
        email: 'loadhost@example.com',
        password: 'Password123!',
      }),
    });
    const setCookie = regRes.headers.get('set-cookie')?.split(';')[0] ?? '';

    const quizRes = await fetch(`${baseUrl}${API_BASE_PATH}/quizzes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: setCookie },
      body: JSON.stringify({
        title: '300-Player Load Test Quiz',
        questions: [
          {
            id: 'q1',
            type: 'MCQ',
            text: 'Load Q1: 2 + 2 = ?',
            options: [
              { id: 'a', text: '4', isCorrect: true },
              { id: 'b', text: '5', isCorrect: false },
            ],
            timeLimitSec: 30,
            multiplier: 1,
            order: 0,
          },
          {
            id: 'q2',
            type: 'TRUE_FALSE',
            text: 'Load Q2: Node.js uses an event loop.',
            options: [
              { id: 't', text: 'True', isCorrect: true },
              { id: 'f', text: 'False', isCorrect: false },
            ],
            timeLimitSec: 30,
            multiplier: 1,
            order: 1,
          },
        ],
      }),
    });
    const quizJson = (await quizRes.json()) as { data: { id: string } };

    const gameRes = await fetch(`${baseUrl}${API_BASE_PATH}/games`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: setCookie },
      body: JSON.stringify({ quizId: quizJson.data.id }),
    });
    const gameJson = (await gameRes.json()) as { data: { gameId: string; pin: string } };
    const { gameId, pin } = gameJson.data;

    hostSocket = createSocketClient(baseUrl, {
      extraHeaders: { cookie: setCookie },
      transports: [transportMode],
      forceNew: true,
    });
    const hostAck = await emitAck<SocketCommandAck<HostSnapshot>>(hostSocket, 'host:connect', {
      pin,
    });
    if (!hostAck.ok || !hostAck.data) {
      throw new Error('Host failed to connect');
    }
    let stateVersion = hostAck.data.stateVersion;

    console.error(`[loadtest] running classroom join burst for ${playerCount} players...`);
    const joinLatenciesMs: number[] = [];
    const tokens: Array<{ playerId: string; playerToken: string; nickname: string }> = [];
    const errors: string[] = [];

    const batchSize = 50;
    for (let start = 0; start < playerCount; start += batchSize) {
      const end = Math.min(playerCount, start + batchSize);
      const batchPromises: Array<Promise<void>> = [];
      for (let i = start; i < end; i += 1) {
        const idx = i;
        batchPromises.push(
          (async () => {
            const t0 = performance.now();
            const joinResp = await fetch(`${baseUrl}${API_BASE_PATH}/games/${pin}/join`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ nickname: `P_${idx + 1}` }),
            });
            if (!joinResp.ok) {
              errors.push(`Join HTTP ${joinResp.status} for P_${idx + 1}`);
              return;
            }
            const joined = (await joinResp.json()) as {
              data: { playerId: string; playerToken: string; nickname: string };
            };
            const socket = createSocketClient(baseUrl, {
              transports: [transportMode],
              forceNew: true,
            });
            playerSockets.push(socket);

            const snapAck = await emitAck<SocketCommandAck<PlayerSnapshot>>(
              socket,
              'player:connect',
              { pin, playerToken: joined.data.playerToken },
            );
            const elapsed = performance.now() - t0;
            if (!snapAck.ok) {
              errors.push(`Socket connect error for P_${idx + 1}: ${snapAck.error.code}`);
              return;
            }
            joinLatenciesMs.push(elapsed);
            tokens.push(joined.data);
          })(),
        );
      }
      await Promise.all(batchPromises);
    }

    console.error(`[loadtest] starting Q1 and testing ${reconnectCount} reconnects...`);
    const q1Promise = waitForEvent<QuestionShowPayload>(hostSocket, 'question:show');
    const startAck = await emitAck<SocketCommandAck>(hostSocket, 'host:start', {
      expectedVersion: stateVersion,
    });
    if (!startAck.ok) throw new Error(`Start failed: ${startAck.error.message}`);
    const q1Show = await q1Promise;
    stateVersion = q1Show.stateVersion;

    const reconnectLatenciesMs: number[] = [];
    for (let i = 0; i < reconnectCount; i += 1) {
      const oldSocket = playerSockets[i]!;
      const creds = tokens[i]!;
      oldSocket.close();

      const t0 = performance.now();
      const replacement = createSocketClient(baseUrl, {
        transports: [transportMode],
        forceNew: true,
      });
      playerSockets[i] = replacement;
      const reAck = await emitAck<SocketCommandAck<PlayerSnapshot>>(replacement, 'player:connect', {
        pin,
        playerToken: creds.playerToken,
      });
      const elapsed = performance.now() - t0;
      if (!reAck.ok) {
        errors.push(`Reconnect error for ${creds.nickname}: ${reAck.error.code}`);
      } else {
        reconnectLatenciesMs.push(elapsed);
      }
    }

    console.error('[loadtest] submitting 300 Q1 answers in burst...');
    const reveal1Promise = waitForEvent<{ stateVersion: number }>(hostSocket, 'question:reveal');
    const checkpoint1Promise = waitForCheckpointSaved(hostSocket, 0);
    const ackLatenciesMs: number[] = [];
    let acceptedAnswers = 0;

    await Promise.all(
      playerSockets.map(async (socket, idx) => {
        const t0 = performance.now();
        const ack = await emitAck<AnswerAck>(socket, 'answer:submit', {
          questionIndex: 0,
          optionIds: [idx % 2 === 0 ? 'a' : 'b'],
        });
        const elapsed = performance.now() - t0;
        if (ack?.accepted) {
          acceptedAnswers += 1;
          ackLatenciesMs.push(elapsed);
        } else {
          errors.push(`Q1 answer rejected for idx=${idx}: ${ack?.code ?? 'unknown'}`);
        }
      }),
    );

    const reveal1 = await reveal1Promise;
    stateVersion = reveal1.stateVersion;
    await checkpoint1Promise;

    const lbAck = await emitAck<SocketCommandAck<{ stateVersion: number }>>(
      hostSocket,
      'host:next',
      { expectedVersion: stateVersion },
    );
    if (!lbAck.ok || !lbAck.data) {
      throw new Error(
        `Advance to leaderboard failed: ${lbAck.ok ? 'no data' : lbAck.error.message}`,
      );
    }
    stateVersion = lbAck.data.stateVersion;

    const q2Promise = waitForEvent<QuestionShowPayload>(hostSocket, 'question:show');
    const q2StartAck = await emitAck<SocketCommandAck>(hostSocket, 'host:next', {
      expectedVersion: stateVersion,
    });
    if (!q2StartAck.ok) throw new Error(`Q2 start failed: ${q2StartAck.error.message}`);
    const q2Show = await q2Promise;
    stateVersion = q2Show.stateVersion;

    console.error('[loadtest] submitting 300 Q2 answers in burst...');
    const reveal2Promise = waitForEvent<{ stateVersion: number }>(hostSocket, 'question:reveal');
    const checkpoint2Promise = waitForCheckpointSaved(hostSocket, 1);

    await Promise.all(
      playerSockets.map(async (socket, idx) => {
        const t0 = performance.now();
        const ack = await emitAck<AnswerAck>(socket, 'answer:submit', {
          questionIndex: 1,
          optionIds: [idx % 3 === 0 ? 'f' : 't'],
        });
        const elapsed = performance.now() - t0;
        if (ack?.accepted) {
          acceptedAnswers += 1;
          ackLatenciesMs.push(elapsed);
        } else {
          errors.push(`Q2 answer rejected for idx=${idx}: ${ack?.code ?? 'unknown'}`);
        }
      }),
    );

    const reveal2 = await reveal2Promise;
    stateVersion = reveal2.stateVersion;
    await checkpoint2Promise;

    const podiumPromise = waitForEvent<{ entries: Array<{ nickname: string; score: number }> }>(
      hostSocket,
      'game:podium',
    );
    const podiumAck = await emitAck<SocketCommandAck>(hostSocket, 'host:next', {
      expectedVersion: stateVersion,
    });
    if (!podiumAck.ok) throw new Error(`Podium transition failed: ${podiumAck.error.message}`);
    const podium = await podiumPromise;

    const summary = {
      environment: {
        node: process.version,
        platform: `${os.platform()} ${os.arch()}`,
        cpus: os.cpus().length,
        transport: transportMode,
        database: 'MongoMemoryReplSet 7.0.14 (single-node replica set)',
      },
      counts: {
        targetPlayers: playerCount,
        admittedAndConnected: tokens.length,
        reconnectSamples: reconnectLatenciesMs.length,
        expectedValidAnswers: playerCount * 2,
        acceptedAnswers,
        droppedValidAnswers: playerCount * 2 - acceptedAnswers,
        errorCount: errors.length,
      },
      latencies: {
        joinAndConnectMs: summarizeLatencies(joinLatenciesMs),
        reconnectMs: summarizeLatencies(reconnectLatenciesMs),
        answerAckMs: summarizeLatencies(ackLatenciesMs),
      },
      podiumTop3: podium.entries,
      gameId,
      errors: errors.slice(0, 10),
    };

    console.log(JSON.stringify(summary, null, 2));

    if (
      errors.length > 0 ||
      acceptedAnswers !== playerCount * 2 ||
      summary.latencies.joinAndConnectMs.p95Ms >= 2000 ||
      summary.latencies.answerAckMs.p95Ms >= 200
    ) {
      process.exitCode = 1;
    }
  } finally {
    hostSocket?.close();
    for (const s of playerSockets) {
      s.close();
    }
    await socketRuntime?.close();
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    await mongoose.disconnect();
    await replSet.stop();
  }
}

void run().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});

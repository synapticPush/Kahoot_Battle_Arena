import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API_BASE_PATH,
  ErrorCode,
  type AnswerAck,
  type GamePausedPayload,
  type QuestionRevealPayload,
  type HostSnapshot,
  type PlayerSnapshot,
  type QuestionShowPayload,
  type SocketCommandAck,
} from '@ps04/contracts';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { AuthSessionModel } from '../src/models/auth-session.js';
import { GameModel } from '../src/models/game.js';
import { PlayerModel } from '../src/models/player.js';
import { QuizModel } from '../src/models/quiz.js';
import { UserModel } from '../src/models/user.js';
import { FakeClock } from '../src/realtime/clock.js';
import { TERMINAL_GAME_RETENTION_MS } from '../src/realtime/registry.js';
import { createSocketServer } from '../src/realtime/socket.js';

function waitForEvent<T>(socket: ClientSocket, event: string): Promise<T> {
  return new Promise<T>((resolve) => {
    socket.once(event, (data: T) => resolve(data));
  });
}

function expectNoAnswerKeys(payload: unknown): void {
  expect(JSON.stringify(payload)).not.toMatch(
    /"(?:isCorrect|correctOptionIds|acceptedAnswers|explanation|correct)"\s*:/,
  );
}

describe('Phase 2 Socket.IO live game integration', () => {
  let mongoServer: MongoMemoryServer;
  let httpServer: http.Server;
  let baseUrl: string;
  let socketRuntime: ReturnType<typeof createSocketServer>;
  const clock = new FakeClock();
  const config = loadConfig({ NODE_ENV: 'test' });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      UserModel.syncIndexes(),
      AuthSessionModel.syncIndexes(),
      QuizModel.syncIndexes(),
      GameModel.syncIndexes(),
      PlayerModel.syncIndexes(),
    ]);

    const app = createApp({
      config,
      serveClient: false,
      enableRateLimit: false,
      onPlayerAdmitted: async (player) => {
        await socketRuntime.registry.getByGameId(player.gameId)?.registerAdmittedPlayer(player);
      },
    });
    httpServer = http.createServer(app);
    socketRuntime = createSocketServer(httpServer, config, { clock });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  }, 120000);

  afterAll(async () => {
    await socketRuntime.close();
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      AuthSessionModel.deleteMany({}),
      QuizModel.deleteMany({}),
      GameModel.deleteMany({}),
      PlayerModel.deleteMany({}),
    ]);
  });

  it('plays a 3-player game through podium, isolates answer keys, and handles reconnect & kick', async () => {
    // Register host and create quiz
    const regRes = await request(httpServer).post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Host Pro',
      email: 'host@example.com',
      password: 'Password123!',
    });
    expect(regRes.status).toBe(201);
    const cookieHeader = regRes.headers['set-cookie']?.[0]?.split(';')[0] ?? '';

    const quizRes = await request(httpServer)
      .post(`${API_BASE_PATH}/quizzes`)
      .set('Cookie', cookieHeader)
      .send({
        title: 'Socket Live Test',
        questions: [
          {
            id: 'q1',
            type: 'MCQ',
            text: 'Capital of India?',
            options: [
              { id: 'a', text: 'New Delhi', isCorrect: true },
              { id: 'b', text: 'Mumbai', isCorrect: false },
            ],
            timeLimitSec: 20,
            multiplier: 1,
            order: 0,
          },
          {
            id: 'q2',
            type: 'TYPED_ANSWER',
            text: 'HTTP status for Created?',
            acceptedAnswers: ['201'],
            timeLimitSec: 20,
            multiplier: 1,
            order: 1,
          },
          {
            id: 'q3',
            type: 'TRUE_FALSE',
            text: 'Is this question true?',
            options: [
              { id: 't', text: 'True', isCorrect: true },
              { id: 'f', text: 'False', isCorrect: false },
            ],
            timeLimitSec: 20,
            multiplier: 1,
            order: 2,
          },
          {
            id: 'q4',
            type: 'MULTI_SELECT',
            text: 'Pick the vowels.',
            options: [
              { id: 'a', text: 'A', isCorrect: true },
              { id: 'e', text: 'E', isCorrect: true },
              { id: 'z', text: 'Z', isCorrect: false },
            ],
            timeLimitSec: 20,
            multiplier: 1,
            order: 3,
          },
        ],
      });
    expect(quizRes.status).toBe(201);

    const gameRes = await request(httpServer)
      .post(`${API_BASE_PATH}/games`)
      .set('Cookie', cookieHeader)
      .send({ quizId: quizRes.body.data.id });
    expect(gameRes.status).toBe(201);
    const { pin, gameId } = gameRes.body.data as { pin: string; gameId: string };

    // Join 3 players via REST
    const [p1Join, p2Join, p3Join] = await Promise.all([
      request(httpServer).post(`${API_BASE_PATH}/games/${pin}/join`).send({ nickname: 'Phone1' }),
      request(httpServer).post(`${API_BASE_PATH}/games/${pin}/join`).send({ nickname: 'Phone2' }),
      request(httpServer).post(`${API_BASE_PATH}/games/${pin}/join`).send({ nickname: 'Phone3' }),
    ]);

    const hostSocket = createClient(baseUrl, {
      extraHeaders: { cookie: cookieHeader },
      forceNew: true,
    });
    const p1Socket = createClient(baseUrl, { forceNew: true });
    const p2Socket = createClient(baseUrl, { forceNew: true });
    const p3Socket = createClient(baseUrl, { forceNew: true });

    const replacements: ClientSocket[] = [];
    try {
      const hostConnectAck = await new Promise<SocketCommandAck<HostSnapshot>>((resolve) => {
        hostSocket.emit('host:connect', { pin }, resolve);
      });
      expect(hostConnectAck.ok).toBe(true);
      let stateVersion = hostConnectAck.ok ? hostConnectAck.data!.stateVersion : 0;

      const [p1Snap, p2Snap, p3Snap] = await Promise.all([
        new Promise<SocketCommandAck<PlayerSnapshot>>((resolve) =>
          p1Socket.emit(
            'player:connect',
            { pin, playerToken: p1Join.body.data.playerToken },
            resolve,
          ),
        ),
        new Promise<SocketCommandAck<PlayerSnapshot>>((resolve) =>
          p2Socket.emit(
            'player:connect',
            { pin, playerToken: p2Join.body.data.playerToken },
            resolve,
          ),
        ),
        new Promise<SocketCommandAck<PlayerSnapshot>>((resolve) =>
          p3Socket.emit(
            'player:connect',
            { pin, playerToken: p3Join.body.data.playerToken },
            resolve,
          ),
        ),
      ]);
      expect(p1Snap.ok && p2Snap.ok && p3Snap.ok).toBe(true);

      // Kick Phone3 from lobby and verify kicked player cannot reconnect
      const kickedPromise = waitForEvent<{ reason: string }>(p3Socket, 'player:kicked');
      const kickAck = await new Promise<SocketCommandAck>((resolve) => {
        hostSocket.emit(
          'host:kick',
          { expectedVersion: stateVersion, playerId: p3Join.body.data.playerId },
          resolve,
        );
      });
      expect(kickAck.ok).toBe(true);
      stateVersion = (kickAck.ok && (kickAck.data?.stateVersion as number)) || stateVersion + 1;
      await kickedPromise;

      const kickedReconnect = createClient(baseUrl, { forceNew: true });
      const kickedReconnectAck = await new Promise<SocketCommandAck>((resolve) => {
        kickedReconnect.emit(
          'player:connect',
          { pin, playerToken: p3Join.body.data.playerToken },
          resolve,
        );
      });
      kickedReconnect.close();
      expect(kickedReconnectAck.ok).toBe(false);
      if (!kickedReconnectAck.ok) {
        expect(kickedReconnectAck.error.code).toBe(ErrorCode.PLAYER_KICKED);
      }

      // Start Q1
      const q1ShowPromise = waitForEvent<QuestionShowPayload>(p1Socket, 'question:show');
      const startAck = await new Promise<SocketCommandAck>((resolve) => {
        hostSocket.emit('host:start', { expectedVersion: stateVersion }, resolve);
      });
      expect(startAck.ok).toBe(true);
      const q1Payload = await q1ShowPromise;
      stateVersion = q1Payload.stateVersion;

      expectNoAnswerKeys(q1Payload);
      const paused = waitForEvent<GamePausedPayload>(p2Socket, 'game:paused');
      clock.advanceBy(4_200);
      hostSocket.disconnect();
      expect(await paused).toMatchObject({ remainingMs: 15_800 });
      clock.advanceBy(20_000);
      hostSocket.connect();
      const hostReconnect = await hostSocket.timeout(5_000).emitWithAck('host:connect', { pin });
      expect(hostReconnect).toMatchObject({ ok: true, data: { phase: 'QUESTION', paused: true } });
      const staleResume = await hostSocket.timeout(5_000).emitWithAck('host:resume', {
        expectedVersion: stateVersion,
      });
      expect(staleResume).toMatchObject({ ok: false, error: { code: ErrorCode.CONFLICT } });
      const resume = await hostSocket.timeout(5_000).emitWithAck('host:resume', {
        expectedVersion: hostReconnect.data.stateVersion,
      });
      expect(resume.ok).toBe(true);
      stateVersion = resume.data.stateVersion;

      async function rejoin(expectSnapshot: Partial<PlayerSnapshot>): Promise<ClientSocket> {
        const replacement = createClient(baseUrl, { forceNew: true });
        replacements.push(replacement);
        const ack: SocketCommandAck<PlayerSnapshot> = await replacement
          .timeout(5_000)
          .emitWithAck('player:connect', { pin, playerToken: p1Join.body.data.playerToken });
        expect(ack).toMatchObject({ ok: true, data: expectSnapshot });
        expectNoAnswerKeys(ack);
        return replacement;
      }

      const firstAnswer: AnswerAck = await p1Socket.timeout(5_000).emitWithAck('answer:submit', {
        questionIndex: 0,
        optionIds: ['a'],
      });
      expect(firstAnswer.accepted).toBe(true);
      const staleClosed = waitForEvent(p1Socket, 'disconnect');
      let p1Replacement = await rejoin({
        phase: 'QUESTION',
        stateVersion,
        reveal: null,
        answerLocked: true,
        submittedOptionIds: ['a'],
      });
      await staleClosed;
      expect(p1Socket.connected).toBe(false);

      // Both remaining connected players answer Q1 -> triggers early reveal!
      const reveal1Promise = waitForEvent<{ questionIndex: number; correctOptionIds: string[] }>(
        p1Replacement,
        'question:reveal',
      );
      const [duplicateAck] = await Promise.all([
        new Promise<AnswerAck>((resolve) =>
          p1Replacement.emit('answer:submit', { questionIndex: 0, optionIds: ['a'] }, resolve),
        ),
        new Promise((resolve) =>
          p2Socket.emit('answer:submit', { questionIndex: 0, optionIds: ['b'] }, resolve),
        ),
      ]);
      expect(duplicateAck).toMatchObject({ accepted: true, duplicate: true });
      const reveal1 = await reveal1Promise;
      expect(reveal1.correctOptionIds).toEqual(['a']);

      // Advance REVEAL -> LEADERBOARD -> Q2
      const hostNext1 = await new Promise<SocketCommandAck>((resolve) => {
        hostSocket.emit(
          'host:next',
          { expectedVersion: (reveal1 as { stateVersion?: number }).stateVersion ?? stateVersion },
          resolve,
        );
      });
      expect(hostNext1.ok).toBe(true);
      const lbVersion = (hostNext1.ok && (hostNext1.data?.stateVersion as number)) || 0;

      const q2ShowPromise = waitForEvent<QuestionShowPayload>(p1Replacement, 'question:show');
      const hostNext2 = await new Promise<SocketCommandAck>((resolve) => {
        hostSocket.emit('host:next', { expectedVersion: lbVersion }, resolve);
      });
      expect(hostNext2.ok).toBe(true);
      const q2Payload = await q2ShowPromise;
      expect(q2Payload.type).toBe('TYPED_ANSWER');
      expectNoAnswerKeys(q2Payload);
      p1Replacement = await rejoin({
        phase: 'QUESTION',
        stateVersion: q2Payload.stateVersion,
        currentQuestion: q2Payload,
        reveal: null,
        lastResult: null,
        answerLocked: false,
      });

      // Answer Q2 typed answer
      const reveal2Promise = waitForEvent<{ stateVersion: number; acceptedAnswers: string[] }>(
        p1Replacement,
        'question:reveal',
      );
      await Promise.all([
        new Promise((resolve) =>
          p1Replacement.emit('answer:submit', { questionIndex: 1, text: ' 201 ' }, resolve),
        ),
        new Promise((resolve) =>
          p2Socket.emit('answer:submit', { questionIndex: 1, text: '200' }, resolve),
        ),
      ]);
      const reveal2 = await reveal2Promise;
      expect(reveal2.acceptedAnswers).toEqual(['201']);

      let revealVersion = reveal2.stateVersion;
      for (const round of [
        { index: 2, type: 'TRUE_FALSE', correct: ['t'], wrong: ['f'] },
        { index: 3, type: 'MULTI_SELECT', correct: ['a', 'e'], wrong: ['z'] },
      ]) {
        const leaderboard = await hostSocket.timeout(5_000).emitWithAck('host:next', {
          expectedVersion: revealVersion,
        });
        expect(leaderboard.ok).toBe(true);
        const nextQuestion = waitForEvent<QuestionShowPayload>(p2Socket, 'question:show');
        const advance = await hostSocket.timeout(5_000).emitWithAck('host:next', {
          expectedVersion: leaderboard.data.stateVersion,
        });
        expect(advance.ok).toBe(true);
        const question = await nextQuestion;
        expect(question.type).toBe(round.type);
        expectNoAnswerKeys(question);
        p1Replacement = await rejoin({
          phase: 'QUESTION',
          currentQuestion: question,
          stateVersion: question.stateVersion,
          reveal: null,
          lastResult: null,
          answerLocked: false,
        });
        const reveal = waitForEvent<QuestionRevealPayload>(p1Replacement, 'question:reveal');
        await Promise.all([
          p1Replacement.timeout(5_000).emitWithAck('answer:submit', {
            questionIndex: round.index,
            optionIds: round.correct,
          }),
          p2Socket.timeout(5_000).emitWithAck('answer:submit', {
            questionIndex: round.index,
            optionIds: round.wrong,
          }),
        ]);
        const result = await reveal;
        expect(result.correctOptionIds).toEqual(round.correct);
        revealVersion = result.stateVersion;
      }

      // Advance final REVEAL -> PODIUM
      const podiumPromise = waitForEvent<{ entries: Array<{ nickname: string }> }>(
        p1Replacement,
        'game:podium',
      );
      const finalNext = await new Promise<SocketCommandAck>((resolve) => {
        hostSocket.emit('host:next', { expectedVersion: revealVersion }, resolve);
      });
      expect(finalNext.ok).toBe(true);
      const podium = await podiumPromise;
      expect(podium.entries[0]?.nickname).toBe('Phone1');

      clock.advanceBy(TERMINAL_GAME_RETENTION_MS);
      expect(socketRuntime.registry.getByGameId(gameId)).toBeUndefined();
      expect(clock.pendingTimers).toBe(0);
    } finally {
      hostSocket.close();
      p1Socket.close();
      p2Socket.close();
      p3Socket.close();
      for (const socket of replacements) socket.close();
    }
  });

  it('accepts all 300 Socket.IO submissions in a final-second burst and checkpoints once', async () => {
    const registered = await request(httpServer).post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Load Test Host',
      email: 'load@example.com',
      password: 'Password123!',
    });
    expect(registered.status).toBe(201);
    const cookie = registered.headers['set-cookie']?.[0]?.split(';')[0] ?? '';
    const quiz = await request(httpServer)
      .post(`${API_BASE_PATH}/quizzes`)
      .set('Cookie', cookie)
      .send({
        title: 'Local socket stress',
        questions: [
          {
            id: 'q1',
            type: 'MCQ',
            text: 'Choose A.',
            options: [
              { id: 'a', text: 'A', isCorrect: true },
              { id: 'b', text: 'B', isCorrect: false },
            ],
            timeLimitSec: 20,
            multiplier: 1,
            order: 0,
          },
        ],
      });
    expect(quiz.status).toBe(201);
    const game = await request(httpServer)
      .post(`${API_BASE_PATH}/games`)
      .set('Cookie', cookie)
      .send({ quizId: quiz.body.data.id });
    expect(game.status).toBe(201);
    const { pin, gameId } = game.body.data as { pin: string; gameId: string };
    const tokens = Array.from({ length: 300 }, () => randomBytes(32).toString('hex'));
    await PlayerModel.insertMany(
      tokens.map((token, index) => ({
        gameId,
        nickname: `Phone${index}`,
        nicknameKey: `phone${index}`,
        tokenHash: createHash('sha256').update(token).digest('hex'),
      })),
    );

    const host = createClient(baseUrl, { extraHeaders: { cookie }, forceNew: true });
    const players = tokens.map((playerToken) => ({
      playerToken,
      socket: createClient(baseUrl, { forceNew: true, transports: ['websocket'] }),
    }));
    try {
      const hostSnapshot = await host.timeout(15_000).emitWithAck('host:connect', { pin });
      expect(hostSnapshot.ok).toBe(true);
      const admitted = await Promise.all(
        players.map(({ playerToken, socket }) =>
          socket.timeout(15_000).emitWithAck('player:connect', { pin, playerToken }),
        ),
      );
      expect(admitted.filter((ack) => ack.ok)).toHaveLength(300);
      const playerIds = admitted.map((ack) => ack.data.playerId);
      expect(new Set(playerIds).size).toBe(300);

      const started = await host.timeout(15_000).emitWithAck('host:start', {
        expectedVersion: hostSnapshot.data.stateVersion,
      });
      expect(started.ok).toBe(true);
      clock.advanceBy(19_500);

      const reveal = waitForEvent<QuestionRevealPayload>(host, 'question:reveal');
      const answers: AnswerAck[] = await Promise.all(
        players.map(({ socket }) =>
          socket
            .timeout(15_000)
            .emitWithAck('answer:submit', { questionIndex: 0, optionIds: ['a'] }),
        ),
      );
      expect(answers.filter((ack) => ack.accepted && !ack.duplicate)).toHaveLength(300);
      const revealed = await reveal;
      expect(revealed).toMatchObject({ totalAnswered: 300, correctCount: 300 });
      const podium = await host.timeout(15_000).emitWithAck('host:next', {
        expectedVersion: revealed.stateVersion,
      });
      expect(podium.ok).toBe(true);
      expect(await PlayerModel.countDocuments({ gameId, 'answers.questionIndex': 0 })).toBe(300);
      expect((await GameModel.findById(gameId).lean())?.completedRounds).toHaveLength(1);
      clock.advanceBy(TERMINAL_GAME_RETENTION_MS);
      expect(clock.pendingTimers).toBe(0);
    } finally {
      host.close();
      for (const { socket } of players) socket.close();
    }
  }, 45_000);
});

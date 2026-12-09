import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH, ErrorCode } from '@ps04/contracts';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { AuthSessionModel } from '../src/models/auth-session.js';
import { GameModel } from '../src/models/game.js';
import { PlayerModel } from '../src/models/player.js';
import { QuizModel } from '../src/models/quiz.js';
import { UserModel } from '../src/models/user.js';

describe('Phase 1 game creation, PIN reservation, and player admission', () => {
  let mongoServer: MongoMemoryServer;
  const config = loadConfig({ NODE_ENV: 'test', MAX_PLAYERS_PER_GAME: '3' });
  const app = createApp({ config, serveClient: false, enableRateLimit: false });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      UserModel.syncIndexes(),
      AuthSessionModel.syncIndexes(),
      QuizModel.syncIndexes(),
      GameModel.syncIndexes(),
      PlayerModel.syncIndexes(),
    ]);
  }, 120000);

  afterAll(async () => {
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

  async function createHostAndPlayableQuiz() {
    const agent = request.agent(app);
    await agent.post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Quiz Host',
      email: 'host@example.com',
      password: 'Password123!',
    });

    const quizRes = await agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Live Launch Quiz',
      questions: [
        {
          id: 'q1',
          type: 'MCQ',
          text: '2 + 2 = ?',
          options: [
            { id: 'a', text: '4', isCorrect: true },
            { id: 'b', text: '5', isCorrect: false },
          ],
          timeLimitSec: 20,
          multiplier: 1,
          order: 0,
        },
      ],
    });
    expect(quizRes.status).toBe(201);
    return { agent, quizId: quizRes.body.data.id as string };
  }

  it('rejects launching an empty quiz and reserves unique PINs concurrently', async () => {
    const { agent, quizId } = await createHostAndPlayableQuiz();

    const emptyQuiz = await agent.post(`${API_BASE_PATH}/quizzes`).send({ title: 'Empty Draft' });
    const badLaunch = await agent
      .post(`${API_BASE_PATH}/games`)
      .send({ quizId: emptyQuiz.body.data.id });
    expect(badLaunch.status).toBe(400);
    expect(badLaunch.body.error.code).toBe(ErrorCode.QUIZ_NOT_PLAYABLE);

    const launches = await Promise.all([
      agent.post(`${API_BASE_PATH}/games`).send({ quizId }),
      agent.post(`${API_BASE_PATH}/games`).send({ quizId }),
      agent.post(`${API_BASE_PATH}/games`).send({ quizId }),
    ]);

    const pins = launches.map((res) => {
      expect(res.status).toBe(201);
      expect(res.body.data.pin).toMatch(/^\d{6}$/);
      return res.body.data.pin as string;
    });
    expect(new Set(pins).size).toBe(3);
  });

  it('admits three distinct players, enforces concurrent nickname uniqueness, lock, and full lobby', async () => {
    const { agent, quizId } = await createHostAndPlayableQuiz();
    const gameRes = await agent.post(`${API_BASE_PATH}/games`).send({ quizId });
    const { gameId, pin } = gameRes.body.data as { gameId: string; pin: string };

    // Concurrent case-insensitive collision on "Alex" vs "  alex  "
    const [joinA, joinB] = await Promise.all([
      request(app).post(`${API_BASE_PATH}/games/${pin}/join`).send({ nickname: 'Alex' }),
      request(app).post(`${API_BASE_PATH}/games/${pin}/join`).send({ nickname: '  alex  ' }),
    ]);

    const statuses = [joinA.status, joinB.status].sort();
    expect(statuses).toEqual([201, 409]);
    const conflict = joinA.status === 409 ? joinA : joinB;
    expect(conflict.body.error.code).toBe(ErrorCode.NICKNAME_TAKEN);

    // Join 2 more players (total 3, matching MAX_PLAYERS_PER_GAME=3)
    const p2 = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'Priya' });
    const p3 = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'Sam' });
    expect(p2.status).toBe(201);
    expect(p3.status).toBe(201);

    const winner = joinA.status === 201 ? joinA : joinB;
    const tokens = [
      winner.body.data.playerToken,
      p2.body.data.playerToken,
      p3.body.data.playerToken,
    ];
    expect(new Set(tokens).size).toBe(3);

    // Token is hashed in DB
    const stored = await PlayerModel.findById(p2.body.data.playerId).lean();
    expect(stored?.tokenHash).toBeTruthy();
    expect(stored?.tokenHash).not.toBe(p2.body.data.playerToken);

    // 4th player hits full lobby
    const full = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'Fourth' });
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe(ErrorCode.GAME_FULL);

    // Locked lobby rejects new joins
    await GameModel.updateOne({ _id: gameId }, { $set: { locked: true } });
    const locked = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'Late' });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe(ErrorCode.GAME_LOCKED);
  });

  it('rejects profanity and out-of-range nicknames', async () => {
    const { agent, quizId } = await createHostAndPlayableQuiz();
    const gameRes = await agent.post(`${API_BASE_PATH}/games`).send({ quizId });
    const { pin } = gameRes.body.data as { pin: string };

    const shortNick = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'A' });
    expect(shortNick.status).toBe(400);

    const blockedNick = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'admin' });
    expect(blockedNick.status).toBe(400);
    expect(blockedNick.body.error.code).toBe(ErrorCode.INVALID_NICKNAME);
  });

  it('allows rejoining with the same nickname after kick or disconnect while keeping active nicknames unique', async () => {
    const { agent, quizId } = await createHostAndPlayableQuiz();
    const gameRes = await agent.post(`${API_BASE_PATH}/games`).send({ quizId });
    const { gameId, pin } = gameRes.body.data as { gameId: string; pin: string };

    const joinOne = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'Maya' });
    expect(joinOne.status).toBe(201);

    // While Maya is active, duplicate Maya is rejected
    const dupActive = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: '  maya ' });
    expect(dupActive.status).toBe(409);
    expect(dupActive.body.error.code).toBe(ErrorCode.NICKNAME_TAKEN);

    // Simulate host kick -> nicknameActive becomes false
    await PlayerModel.updateOne(
      { _id: joinOne.body.data.playerId, gameId },
      { $set: { kicked: true, connected: false, nicknameActive: false } },
    );

    const rejoinAfterKick = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'Maya' });
    expect(rejoinAfterKick.status).toBe(201);

    // Simulate player disconnect -> nicknameActive becomes false
    await PlayerModel.updateOne(
      { _id: rejoinAfterKick.body.data.playerId, gameId },
      { $set: { connected: false, nicknameActive: false } },
    );

    const rejoinAfterDisconnect = await request(app)
      .post(`${API_BASE_PATH}/games/${pin}/join`)
      .send({ nickname: 'maya' });
    expect(rejoinAfterDisconnect.status).toBe(201);
  });
});

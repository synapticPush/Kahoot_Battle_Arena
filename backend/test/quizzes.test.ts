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
import { invalidateQuizCaches } from '../src/services/cache.js';

describe('Phase 1 quiz CRUD, validation, revisions, and ownership', () => {
  let mongoServer: MongoMemoryServer;
  const config = loadConfig({ NODE_ENV: 'test' });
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

  async function registerAgent(email: string, name = 'Host User') {
    const agent = request.agent(app);
    const res = await agent.post(`${API_BASE_PATH}/auth/register`).send({
      name,
      email,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    return { agent, userId: res.body.data.user.id as string };
  }

  it('creates an empty draft, updates across all 5 question types, and enforces stale revision', async () => {
    const { agent } = await registerAgent('owner@example.com');

    const created = await agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Computer Science Basics',
      subject: 'CS',
    });
    expect(created.status).toBe(201);
    expect(created.body.data.revision).toBe(1);
    expect(created.body.data.questions).toEqual([]);

    const quizId = created.body.data.id as string;

    const validQuestions = [
      {
        id: 'q1',
        type: 'MCQ',
        text: 'What is HTTP 409?',
        options: [
          { id: 'o1', text: 'Conflict', isCorrect: true },
          { id: 'o2', text: 'OK', isCorrect: false },
        ],
        timeLimitSec: 20,
        multiplier: 1,
        order: 0,
      },
      {
        id: 'q2',
        type: 'TRUE_FALSE',
        text: 'Node.js is single-threaded for JS execution.',
        options: [
          { id: 't1', text: 'True', isCorrect: true },
          { id: 't2', text: 'False', isCorrect: false },
        ],
        timeLimitSec: 15,
        multiplier: 1,
        order: 1,
      },
      {
        id: 'q3',
        type: 'MULTI_SELECT',
        text: 'Select prime numbers.',
        options: [
          { id: 'm1', text: '2', isCorrect: true },
          { id: 'm2', text: '3', isCorrect: true },
          { id: 'm3', text: '4', isCorrect: false },
        ],
        timeLimitSec: 30,
        multiplier: 2,
        order: 2,
      },
      {
        id: 'q4',
        type: 'TYPED_ANSWER',
        text: 'Capital of France?',
        acceptedAnswers: ['Paris'],
        timeLimitSec: 20,
        multiplier: 1,
        order: 3,
      },
      {
        id: 'q5',
        type: 'POLL',
        text: 'Preferred study mode?',
        options: [
          { id: 'p1', text: 'Solo', isCorrect: false },
          { id: 'p2', text: 'Group', isCorrect: false },
        ],
        timeLimitSec: 20,
        multiplier: 0,
        order: 4,
      },
    ];

    const updated = await agent.patch(`${API_BASE_PATH}/quizzes/${quizId}`).send({
      revision: 1,
      questions: validQuestions,
    });
    expect(updated.status).toBe(200);
    expect(updated.body.data.revision).toBe(2);
    expect(updated.body.data.questionCount).toBe(5);

    const stale = await agent.patch(`${API_BASE_PATH}/quizzes/${quizId}`).send({
      revision: 1,
      title: 'Stale Write',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe(ErrorCode.STALE_REVISION);
  });

  it('rejects invalid question variants and enforces owner boundaries and archive', async () => {
    const owner = await registerAgent('host1@example.com');
    const other = await registerAgent('host2@example.com');

    const invalid = await owner.agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Invalid Poll',
      questions: [
        {
          id: 'q1',
          type: 'POLL',
          text: 'Poll with points?',
          options: [
            { id: 'a', text: 'Yes', isCorrect: false },
            { id: 'b', text: 'No', isCorrect: false },
          ],
          multiplier: 1,
          order: 0,
        },
      ],
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe(ErrorCode.VALIDATION_ERROR);

    const created = await owner.agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Private Quiz',
    });
    const quizId = created.body.data.id as string;

    const forbiddenGet = await other.agent.get(`${API_BASE_PATH}/quizzes/${quizId}`);
    expect(forbiddenGet.status).toBe(403);

    const forbiddenDup = await other.agent.post(`${API_BASE_PATH}/quizzes/${quizId}/duplicate`);
    expect(forbiddenDup.status).toBe(403);

    const dup = await owner.agent
      .post(`${API_BASE_PATH}/quizzes/${quizId}/duplicate`)
      .send({ title: 'Private Quiz v2' });
    expect(dup.status).toBe(201);
    expect(dup.body.data.title).toBe('Private Quiz v2');

    const archived = await owner.agent.delete(`${API_BASE_PATH}/quizzes/${quizId}`);
    expect(archived.status).toBe(200);
    expect(archived.body.data).toEqual({ id: quizId, archived: true });

    const afterArchive = await owner.agent.get(`${API_BASE_PATH}/quizzes/${quizId}`);
    expect(afterArchive.status).toBe(404);
  });

  it('sorts owned quizzes date-wise with pagination and lists completed game results', async () => {
    const owner = await registerAgent('datesort@example.com');

    const first = await owner.agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Quiz Alpha',
      questions: [
        {
          id: 'q1',
          type: 'TRUE_FALSE',
          text: 'Sky is blue?',
          options: [
            { id: 't', text: 'True', isCorrect: true },
            { id: 'f', text: 'False', isCorrect: false },
          ],
          timeLimitSec: 15,
          multiplier: 1,
          order: 0,
        },
      ],
    });
    const second = await owner.agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Quiz Beta',
    });

    const firstId = first.body.data.id as string;
    const secondId = second.body.data.id as string;

    // Force distinct timestamps so createdAt ordering is deterministic
    await QuizModel.updateOne(
      { _id: firstId },
      { $set: { createdAt: new Date('2026-01-01T10:00:00.000Z') } },
    );
    await QuizModel.updateOne(
      { _id: secondId },
      { $set: { createdAt: new Date('2026-01-02T10:00:00.000Z') } },
    );

    const newest = await owner.agent.get(
      `${API_BASE_PATH}/quizzes?sort=createdAt:desc&limit=1&page=1`,
    );
    expect(newest.status).toBe(200);
    expect(newest.body.data.total).toBe(2);
    expect(newest.body.data.totalPages).toBe(2);
    expect(newest.body.data.items[0].id).toBe(secondId);

    const oldest = await owner.agent.get(
      `${API_BASE_PATH}/quizzes?sort=createdAt:asc&limit=1&page=1`,
    );
    expect(oldest.status).toBe(200);
    expect(oldest.body.data.items[0].id).toBe(firstId);

    // Create a completed game session for Quiz Alpha and verify summary + results list
    const createdGame = await GameModel.create({
      quizId: new mongoose.Types.ObjectId(firstId),
      hostId: new mongoose.Types.ObjectId(owner.userId),
      pin: '888999',
      active: false,
      locked: false,
      status: 'ENDED',
      phase: 'PODIUM',
      currentIndex: 0,
      endReason: 'COMPLETED',
      endedAt: new Date('2026-01-03T12:00:00.000Z'),
      quizSnapshot: {
        quizId: firstId,
        title: 'Quiz Alpha',
        description: '',
        subject: 'General',
        coverUrl: '',
        revision: 1,
        questions: first.body.data.questions,
      },
    });
    await PlayerModel.create({
      gameId: createdGame._id,
      nickname: 'TopStudent',
      nicknameKey: 'topstudent',
      tokenHash: 'hash_abc_123',
      score: 950,
    });
    invalidateQuizCaches(owner.userId, firstId);

    const listAfterGame = await owner.agent.get(`${API_BASE_PATH}/quizzes?sort=createdAt:asc`);
    const alphaSummary = listAfterGame.body.data.items.find(
      (q: { id: string }) => q.id === firstId,
    );
    expect(alphaSummary.completedSessionsCount).toBe(1);
    expect(alphaSummary.latestGameId).toBe(String(createdGame._id));

    const resultsRes = await owner.agent.get(`${API_BASE_PATH}/quizzes/${firstId}/results`);
    expect(resultsRes.status).toBe(200);
    expect(resultsRes.body.data).toHaveLength(1);
    expect(resultsRes.body.data[0].pin).toBe('888999');
    expect(resultsRes.body.data[0].totalPlayers).toBe(1);
  });
});

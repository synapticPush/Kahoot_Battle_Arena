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

describe('Phase 3 post-game reports and CSV export', () => {
  let mongoServer: MongoMemoryServer;
  const config = loadConfig({ NODE_ENV: 'test' });
  const app = createApp({ config, serveClient: false, enableRateLimit: false });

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

  async function registerHost(email: string) {
    const agent = request.agent(app);
    const res = await agent.post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Report Host',
      email,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    return { agent, userId: res.body.data.user.id as string };
  }

  it('enforces ownership, 409 on active game, snapshot immutability, hardest 3 (poll excluded), and formula-safe CSV', async () => {
    const owner = await registerHost('owner@example.com');
    const other = await registerHost('other@example.com');

    const quizRes = await owner.agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Original Snapshot Title',
      questions: [
        {
          id: 'q1',
          type: 'MCQ',
          text: 'Easy Q',
          options: [
            { id: 'a', text: 'Right', isCorrect: true },
            { id: 'b', text: 'Wrong', isCorrect: false },
          ],
          timeLimitSec: 20,
          multiplier: 1,
          order: 0,
        },
        {
          id: 'q2',
          type: 'POLL',
          text: 'Poll Q',
          options: [
            { id: 'p1', text: 'Opt 1', isCorrect: false },
            { id: 'p2', text: 'Opt 2', isCorrect: false },
          ],
          timeLimitSec: 20,
          multiplier: 0,
          order: 1,
        },
        {
          id: 'q3',
          type: 'MCQ',
          text: 'Hard Q',
          options: [
            { id: 'c', text: 'Right', isCorrect: true },
            { id: 'd', text: 'Wrong', isCorrect: false },
          ],
          timeLimitSec: 20,
          multiplier: 1,
          order: 2,
        },
      ],
    });
    const quizId = quizRes.body.data.id as string;

    const launchRes = await owner.agent.post(`${API_BASE_PATH}/games`).send({ quizId });
    const gameId = launchRes.body.data.gameId as string;

    // Active game returns 409 REPORT_NOT_READY
    const activeReport = await owner.agent.get(`${API_BASE_PATH}/games/${gameId}/report`);
    expect(activeReport.status).toBe(409);
    expect(activeReport.body.error.code).toBe(ErrorCode.REPORT_NOT_READY);

    // Populate completed rounds & players (including formula-injection nickname)
    await PlayerModel.create([
      {
        gameId,
        nickname: '=SUM(1,2)',
        nicknameKey: '=sum(1,2)',
        tokenHash: 'tok1',
        score: 1800,
        totalResponseMs: 3000,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 900,
            basePoints: 900,
            streakBonus: 0,
            responseMs: 1500,
          },
          {
            questionIndex: 1,
            optionIds: ['p1'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 1000,
          },
          {
            questionIndex: 2,
            optionIds: ['c'],
            text: null,
            correct: true,
            points: 900,
            basePoints: 900,
            streakBonus: 0,
            responseMs: 1500,
          },
        ],
      },
      {
        gameId,
        nickname: 'Alice',
        nicknameKey: 'alice',
        tokenHash: 'tok2',
        score: 800,
        totalResponseMs: 5000,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 800,
            basePoints: 800,
            streakBonus: 0,
            responseMs: 2500,
          },
          // Did not answer q3
        ],
      },
    ]);

    await GameModel.updateOne(
      { _id: gameId },
      {
        $set: {
          active: false,
          status: 'ENDED',
          phase: 'ENDED',
          endedAt: new Date(),
          endReason: 'COMPLETED',
          completedRounds: [
            {
              questionIndex: 0,
              questionId: 'q1',
              type: 'MCQ',
              eligibleCount: 2,
              answeredCount: 2,
              correctCount: 2,
              distribution: [],
              closedAt: new Date().toISOString(),
            },
            {
              questionIndex: 1,
              questionId: 'q2',
              type: 'POLL',
              eligibleCount: 2,
              answeredCount: 1,
              correctCount: 0,
              distribution: [],
              closedAt: new Date().toISOString(),
            },
            {
              questionIndex: 2,
              questionId: 'q3',
              type: 'MCQ',
              eligibleCount: 2,
              answeredCount: 1,
              correctCount: 1,
              distribution: [],
              closedAt: new Date().toISOString(),
            },
          ],
        },
      },
    );

    // Edit & archive source quiz; historical report must stay unchanged!
    await owner.agent.patch(`${API_BASE_PATH}/quizzes/${quizId}`).send({
      revision: 1,
      title: 'Mutated After Game',
    });
    await owner.agent.delete(`${API_BASE_PATH}/quizzes/${quizId}`);

    // Cross-owner denied
    const forbidden = await other.agent.get(`${API_BASE_PATH}/games/${gameId}/report`);
    expect(forbidden.status).toBe(403);

    const reportRes = await owner.agent.get(`${API_BASE_PATH}/games/${gameId}/report`);
    expect(reportRes.status).toBe(200);
    const report = reportRes.body.data;

    expect(report.game.title).toBe('Original Snapshot Title');
    expect(report.summary.totalPlayers).toBe(2);
    // Q3: 1 correct / 2 eligible = 50% (NOT 1/1 = 100%)
    expect(report.questions[2].eligibleCount).toBe(2);
    expect(report.questions[2].answeredCount).toBe(1);
    expect(report.questions[2].accuracy).toBe(50);

    // Hardest questions exclude POLL (q2) and rank q3 (50%) ahead of q1 (100%)
    expect(report.hardestQuestions.map((q: { questionId: string }) => q.questionId)).toEqual([
      'q3',
      'q1',
    ]);

    // CSV export checks
    const csvRes = await owner.agent.get(`${API_BASE_PATH}/games/${gameId}/report.csv`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('"\'=SUM(1,2)"');
    expect(csvRes.text).not.toContain(',=SUM(1,2),');
  });
});

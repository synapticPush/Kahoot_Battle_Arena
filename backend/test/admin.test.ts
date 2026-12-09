import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH, ErrorCode } from '@ps04/contracts';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { AuthSessionModel } from '../src/models/auth-session.js';
import { QuizModel } from '../src/models/quiz.js';
import { UserModel } from '../src/models/user.js';
import { invalidatePublicLibraryCache } from '../src/services/admin.js';

describe('Phase 4 public library, moderation, admin users, and metrics', () => {
  let mongoServer: MongoMemoryServer;
  const config = loadConfig({ NODE_ENV: 'test' });
  const app = createApp({
    config,
    serveClient: false,
    enableRateLimit: false,
    getLiveMetrics: () => ({
      liveGames: 2,
      playersOnline: 45,
      asOf: '2026-12-09T12:00:00.000Z',
    }),
  });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      UserModel.syncIndexes(),
      AuthSessionModel.syncIndexes(),
      QuizModel.syncIndexes(),
    ]);
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    invalidatePublicLibraryCache();
    await Promise.all([
      UserModel.deleteMany({}),
      AuthSessionModel.deleteMany({}),
      QuizModel.deleteMany({}),
    ]);
  });

  async function registerUser(email: string, role: 'HOST' | 'ADMIN' = 'HOST') {
    const agent = request.agent(app);
    const res = await agent.post(`${API_BASE_PATH}/auth/register`).send({
      name: role === 'ADMIN' ? 'Admin User' : 'Host User',
      email,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    const userId = res.body.data.user.id as string;
    if (role === 'ADMIN') {
      await UserModel.updateOne({ _id: userId }, { $set: { role: 'ADMIN' } });
    }
    return { agent, userId };
  }

  it('enforces admin role boundaries, user deactivation/session revocation, and self-deactivation protection', async () => {
    const host = await registerUser('host@example.com', 'HOST');
    const admin = await registerUser('admin@example.com', 'ADMIN');

    // Host cannot access admin endpoints
    expect((await host.agent.get(`${API_BASE_PATH}/admin/users`)).status).toBe(403);
    expect((await host.agent.get(`${API_BASE_PATH}/admin/quizzes`)).status).toBe(403);
    expect((await host.agent.get(`${API_BASE_PATH}/admin/metrics`)).status).toBe(403);

    // Admin metrics from registry
    const metricsRes = await admin.agent.get(`${API_BASE_PATH}/admin/metrics`);
    expect(metricsRes.status).toBe(200);
    expect(metricsRes.body.data).toEqual({
      liveGames: 2,
      playersOnline: 45,
      asOf: '2026-12-09T12:00:00.000Z',
    });

    // Sanitized user list excludes passwordHash
    const usersRes = await admin.agent.get(`${API_BASE_PATH}/admin/users`);
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.data.items).toHaveLength(2);
    expect(JSON.stringify(usersRes.body.data.items)).not.toContain('passwordHash');

    // Admin cannot deactivate themselves
    const selfDeactivate = await admin.agent
      .patch(`${API_BASE_PATH}/admin/users/${admin.userId}`)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(409);
    expect(selfDeactivate.body.error.code).toBe(ErrorCode.CONFLICT);

    // Deactivating host revokes active sessions immediately
    const deactivateHost = await admin.agent
      .patch(`${API_BASE_PATH}/admin/users/${host.userId}`)
      .send({ isActive: false });
    expect(deactivateHost.status).toBe(200);
    expect(deactivateHost.body.data.isActive).toBe(false);

    const hostMeAfter = await host.agent.get(`${API_BASE_PATH}/auth/me`);
    expect(hostMeAfter.status).toBe(401);

    // Reactivate host
    const reactivate = await admin.agent
      .patch(`${API_BASE_PATH}/admin/users/${host.userId}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.data.isActive).toBe(true);
  });

  it('moderates public quizzes and serves sanitized library previews without answer keys', async () => {
    const author = await registerUser('author@example.com', 'HOST');
    const browser = await registerUser('browser@example.com', 'HOST');
    const admin = await registerUser('mod@example.com', 'ADMIN');

    const created = await author.agent.post(`${API_BASE_PATH}/quizzes`).send({
      title: 'Public Networking Quiz',
      subject: 'Networking',
      visibility: 'PUBLIC',
      questions: [
        {
          id: 'q1',
          type: 'MCQ',
          text: 'Default HTTPS port?',
          options: [
            { id: 'a', text: '443', isCorrect: true },
            { id: 'b', text: '80', isCorrect: false },
          ],
          timeLimitSec: 20,
          multiplier: 1,
          order: 0,
        },
        {
          id: 'q2',
          type: 'TYPED_ANSWER',
          text: 'Protocol for domain resolution?',
          acceptedAnswers: ['DNS'],
          timeLimitSec: 20,
          multiplier: 1,
          order: 1,
        },
      ],
    });
    expect(created.status).toBe(201);
    const quizId = created.body.data.id as string;

    // Pending public quiz does NOT appear in /library yet
    const beforeMod = await browser.agent.get(`${API_BASE_PATH}/library`);
    expect(beforeMod.status).toBe(200);
    expect(beforeMod.body.data.items).toHaveLength(0);
    expect((await browser.agent.get(`${API_BASE_PATH}/library/${quizId}`)).status).toBe(404);

    // Admin sees pending queue and approves
    const queueRes = await admin.agent.get(`${API_BASE_PATH}/admin/quizzes?status=PENDING`);
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.data.items).toHaveLength(1);

    const approveRes = await admin.agent
      .patch(`${API_BASE_PATH}/admin/quizzes/${quizId}`)
      .send({ moderationStatus: 'APPROVED' });
    expect(approveRes.status).toBe(200);

    // Now searchable by subject & query in /library
    const libRes = await browser.agent.get(
      `${API_BASE_PATH}/library?subject=Networking&search=HTTPS`,
    );
    expect(libRes.status).toBe(200);
    expect(libRes.body.data.items).toHaveLength(0);
    const libFound = await browser.agent.get(
      `${API_BASE_PATH}/library?subject=Networking&search=Network`,
    );
    expect(libFound.status).toBe(200);
    expect(libFound.body.data.items).toHaveLength(1);

    // Preview omits answer keys (isCorrect, acceptedAnswers)
    const previewRes = await browser.agent.get(`${API_BASE_PATH}/library/${quizId}`);
    expect(previewRes.status).toBe(200);
    expect(JSON.stringify(previewRes.body.data)).not.toContain('isCorrect');
    expect(JSON.stringify(previewRes.body.data)).not.toContain('acceptedAnswers');

    // Host can copy approved public quiz into private quizzes
    const copyRes = await browser.agent
      .post(`${API_BASE_PATH}/quizzes/${quizId}/duplicate`)
      .send({});
    expect(copyRes.status).toBe(201);
    expect(copyRes.body.data.visibility).toBe('PRIVATE');
    expect(copyRes.body.data.ownerId).toBe(browser.userId);

    // Reject removes it from library
    const rejectRes = await admin.agent
      .patch(`${API_BASE_PATH}/admin/quizzes/${quizId}`)
      .send({ moderationStatus: 'REJECTED', reason: 'Needs clearer wording' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.moderationReason).toBe('Needs clearer wording');

    const afterReject = await browser.agent.get(`${API_BASE_PATH}/library`);
    expect(afterReject.body.data.items).toHaveLength(0);
  });
});

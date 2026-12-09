import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH, ErrorCode } from '@ps04/contracts';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { AuthSessionModel } from '../src/models/auth-session.js';
import { UserModel } from '../src/models/user.js';

describe('Phase 1 auth routes and session boundaries', () => {
  let mongoServer: MongoMemoryServer;
  const config = loadConfig({ NODE_ENV: 'test' });
  const app = createApp({ config, serveClient: false, enableRateLimit: false });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([UserModel.syncIndexes(), AuthSessionModel.syncIndexes()]);
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([UserModel.deleteMany({}), AuthSessionModel.deleteMany({})]);
  });

  it('registers a HOST user, sets HttpOnly cookie, and prevents duplicate email', async () => {
    const res = await request(app).post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Alice Host',
      email: 'Alice@Example.com',
      password: 'Password123!',
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user).toMatchObject({
      name: 'Alice Host',
      email: 'alice@example.com',
      role: 'HOST',
    });
    expect(res.headers['set-cookie']?.[0]).toContain('HttpOnly');

    const dup = await request(app).post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Alice Two',
      email: 'alice@example.com',
      password: 'Password123!',
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe(ErrorCode.CONFLICT);
  });

  it('logs in, fetches /auth/me, and revokes session on logout', async () => {
    const agent = request.agent(app);

    await agent.post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Bob Host',
      email: 'bob@example.com',
      password: 'Password123!',
    });

    const meBefore = await agent.get(`${API_BASE_PATH}/auth/me`);
    expect(meBefore.status).toBe(200);
    expect(meBefore.body.data.user.email).toBe('bob@example.com');

    const logoutRes = await agent.post(`${API_BASE_PATH}/auth/logout`);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.data).toEqual({ loggedOut: true });

    const meAfter = await agent.get(`${API_BASE_PATH}/auth/me`);
    expect(meAfter.status).toBe(401);
    expect(meAfter.body.error.code).toBe(ErrorCode.UNAUTHENTICATED);
  });

  it('rejects invalid credentials, deactivated accounts, and mismatched origins', async () => {
    const reg = await request(app).post(`${API_BASE_PATH}/auth/register`).send({
      name: 'Carol Host',
      email: 'carol@example.com',
      password: 'Password123!',
    });

    const wrongPass = await request(app).post(`${API_BASE_PATH}/auth/login`).send({
      email: 'carol@example.com',
      password: 'WrongPassword!',
    });
    expect(wrongPass.status).toBe(401);

    await UserModel.updateOne({ _id: reg.body.data.user.id }, { $set: { isActive: false } });
    const inactiveLogin = await request(app).post(`${API_BASE_PATH}/auth/login`).send({
      email: 'carol@example.com',
      password: 'Password123!',
    });
    expect(inactiveLogin.status).toBe(403);
    expect(inactiveLogin.body.error.code).toBe(ErrorCode.FORBIDDEN);

    const crossOrigin = await request(app)
      .post(`${API_BASE_PATH}/auth/login`)
      .set('Origin', 'https://evil.example.com')
      .send({ email: 'carol@example.com', password: 'Password123!' });
    expect(crossOrigin.status).toBe(403);
  });
});

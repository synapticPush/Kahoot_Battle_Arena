import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedDemoData } from '../scripts/seed.js';
import { GameModel } from '../src/models/game.js';
import { PlayerModel } from '../src/models/player.js';
import { QuizModel } from '../src/models/quiz.js';
import { UserModel } from '../src/models/user.js';

describe('Phase 5 demo seed script', () => {
  let mongoServer: MongoMemoryServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    await mongoose.connect(mongoServer.getUri());
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      QuizModel.deleteMany({}),
      GameModel.deleteMany({}),
      PlayerModel.deleteMany({}),
    ]);
  });

  it('seeds 2 hosts, 1 admin, 6 quizzes, and 3 finished games idempotently', async () => {
    const first = await seedDemoData();
    expect(first).toEqual({
      users: 3,
      quizzes: 6,
      games: 3,
      players: 10,
    });

    // Re-running seedDemoData must not duplicate records
    const second = await seedDemoData();
    expect(second).toEqual({
      users: 3,
      quizzes: 6,
      games: 3,
      players: 10,
    });

    const admins = await UserModel.countDocuments({ role: 'ADMIN' });
    const hosts = await UserModel.countDocuments({ role: 'HOST' });
    expect(admins).toBe(1);
    expect(hosts).toBe(2);
  });
});

import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import type { Question } from '@ps04/contracts';
import { loadConfig } from '../src/config.js';
import { connectDb, disconnectDb } from '../src/db.js';
import { AiJobModel } from '../src/models/ai-job.js';
import { AuthSessionModel } from '../src/models/auth-session.js';
import { GameModel } from '../src/models/game.js';
import { PlayerModel } from '../src/models/player.js';
import { QuizModel } from '../src/models/quiz.js';
import { UserModel } from '../src/models/user.js';

export interface SeedSummary {
  users: number;
  quizzes: number;
  games: number;
  players: number;
}

async function upsertUser(params: {
  name: string;
  email: string;
  password: string;
  role: 'HOST' | 'ADMIN';
}) {
  const email = params.email.trim().toLowerCase();
  const existing = await UserModel.findOne({ email }).lean();
  if (existing) {
    return existing;
  }
  const passwordHash = await bcrypt.hash(params.password, 10);
  const created = await UserModel.create({
    name: params.name,
    email,
    passwordHash,
    role: params.role,
    isActive: true,
  });
  return created.toObject();
}

async function upsertQuiz(params: {
  ownerId: mongoose.Types.ObjectId;
  title: string;
  description: string;
  subject: string;
  visibility: 'PRIVATE' | 'PUBLIC';
  moderationStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  questions: Question[];
  timesPlayed: number;
}) {
  const existing = await QuizModel.findOne({
    ownerId: params.ownerId,
    title: params.title,
  }).lean();
  if (existing) {
    return existing;
  }
  const created = await QuizModel.create({
    ownerId: params.ownerId,
    title: params.title,
    description: params.description,
    subject: params.subject,
    coverUrl: '',
    visibility: params.visibility,
    moderationStatus: params.moderationStatus,
    questions: params.questions,
    revision: 1,
    timesPlayed: params.timesPlayed,
    lastPlayedAt: params.timesPlayed > 0 ? new Date('2026-12-08T10:00:00.000Z') : null,
  });
  return created.toObject();
}

function buildSeedQuizzes(host1Id: mongoose.Types.ObjectId, host2Id: mongoose.Types.ObjectId) {
  return [
    {
      ownerId: host1Id,
      title: 'Web Protocols & HTTP Essentials',
      description: 'Covers HTTP status codes, TLS, REST methods, and live WebSockets.',
      subject: 'Web Engineering',
      visibility: 'PUBLIC' as const,
      moderationStatus: 'APPROVED' as const,
      timesPlayed: 2,
      questions: [
        {
          id: 'wp_q1',
          type: 'MCQ' as const,
          text: 'Which HTTP status code indicates an optimistic concurrency conflict?',
          imageUrl: '',
          options: [
            { id: 'a', text: '409 Conflict', isCorrect: true },
            { id: 'b', text: '201 Created', isCorrect: false },
            { id: 'c', text: '404 Not Found', isCorrect: false },
            { id: 'd', text: '429 Too Many Requests', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 20,
          multiplier: 1 as const,
          order: 0,
        },
        {
          id: 'wp_q2',
          type: 'TRUE_FALSE' as const,
          text: 'Browser countdown timers should never have authority over answer acceptance.',
          imageUrl: '',
          options: [
            { id: 't', text: 'True', isCorrect: true },
            { id: 'f', text: 'False', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 15,
          multiplier: 1 as const,
          order: 1,
        },
        {
          id: 'wp_q3',
          type: 'MULTI_SELECT' as const,
          text: 'Select all idempotent HTTP methods.',
          imageUrl: '',
          options: [
            { id: 'm1', text: 'GET', isCorrect: true },
            { id: 'm2', text: 'PUT', isCorrect: true },
            { id: 'm3', text: 'POST', isCorrect: false },
            { id: 'm4', text: 'DELETE', isCorrect: true },
          ],
          acceptedAnswers: [],
          timeLimitSec: 30,
          multiplier: 2 as const,
          order: 2,
        },
        {
          id: 'wp_q4',
          type: 'TYPED_ANSWER' as const,
          text: 'What port does HTTPS use by default?',
          imageUrl: '',
          options: [],
          acceptedAnswers: ['443'],
          timeLimitSec: 20,
          multiplier: 1 as const,
          order: 3,
        },
        {
          id: 'wp_q5',
          type: 'POLL' as const,
          text: 'Which backend topic would you like to review next?',
          imageUrl: '',
          options: [
            { id: 'p1', text: 'MongoDB Transactions', isCorrect: false },
            { id: 'p2', text: 'Socket.IO Scaling', isCorrect: false },
            { id: 'p3', text: 'Rate Limiting & Security', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 20,
          multiplier: 0 as const,
          order: 4,
        },
      ],
    },
    {
      ownerId: host1Id,
      title: 'Data Structures & Algorithms',
      description: 'Quick classroom sprint on trees, hashing, and complexity.',
      subject: 'Computer Science',
      visibility: 'PUBLIC' as const,
      moderationStatus: 'APPROVED' as const,
      timesPlayed: 1,
      questions: [
        {
          id: 'dsa_q1',
          type: 'MCQ' as const,
          text: 'Average-case lookup complexity in a hash table is:',
          imageUrl: '',
          options: [
            { id: 'a', text: 'O(1)', isCorrect: true },
            { id: 'b', text: 'O(n log n)', isCorrect: false },
            { id: 'c', text: 'O(n^2)', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 20,
          multiplier: 1 as const,
          order: 0,
        },
        {
          id: 'dsa_q2',
          type: 'TYPED_ANSWER' as const,
          text: 'Name the traversal that visits left subtree, root, then right subtree.',
          imageUrl: '',
          options: [],
          acceptedAnswers: ['inorder', 'in-order'],
          timeLimitSec: 25,
          multiplier: 1 as const,
          order: 1,
        },
      ],
    },
    {
      ownerId: host1Id,
      title: 'Database Indexing & Transactions',
      description: 'MongoDB partial indexes, TTL indexes, and atomic round checkpoints.',
      subject: 'Databases',
      visibility: 'PRIVATE' as const,
      moderationStatus: 'PENDING' as const,
      timesPlayed: 0,
      questions: [
        {
          id: 'db_q1',
          type: 'MCQ' as const,
          text: 'Which MongoDB index enforces unique active PINs while keeping historical PINs?',
          imageUrl: '',
          options: [
            { id: 'a', text: 'Partial unique index', isCorrect: true },
            { id: 'b', text: 'TTL index', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 20,
          multiplier: 1 as const,
          order: 0,
        },
        {
          id: 'db_q2',
          type: 'TRUE_FALSE' as const,
          text: 'Multi-document ACID transactions in MongoDB require a replica set.',
          imageUrl: '',
          options: [
            { id: 't', text: 'True', isCorrect: true },
            { id: 'f', text: 'False', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 15,
          multiplier: 1 as const,
          order: 1,
        },
      ],
    },
    {
      ownerId: host2Id,
      title: 'Operating Systems & Concurrency',
      description: 'Processes, threads, deadlocks, and monotonic clocks.',
      subject: 'Operating Systems',
      visibility: 'PUBLIC' as const,
      moderationStatus: 'APPROVED' as const,
      timesPlayed: 1,
      questions: [
        {
          id: 'os_q1',
          type: 'MCQ' as const,
          text: 'Why should server deadlines use a monotonic clock instead of wall-clock time?',
          imageUrl: '',
          options: [
            { id: 'a', text: 'Immune to NTP clock jumps', isCorrect: true },
            { id: 'b', text: 'Uses less RAM', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 20,
          multiplier: 1 as const,
          order: 0,
        },
        {
          id: 'os_q2',
          type: 'POLL' as const,
          text: 'Preferred debugging tool in OS labs?',
          imageUrl: '',
          options: [
            { id: 'p1', text: 'gdb / lldb', isCorrect: false },
            { id: 'p2', text: 'strace / perf', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 20,
          multiplier: 0 as const,
          order: 1,
        },
      ],
    },
    {
      ownerId: host2Id,
      title: 'Cloud & Security Basics',
      description: 'Pending moderation quiz covering OWASP and JWT cookies.',
      subject: 'Security',
      visibility: 'PUBLIC' as const,
      moderationStatus: 'PENDING' as const,
      timesPlayed: 0,
      questions: [
        {
          id: 'sec_q1',
          type: 'MULTI_SELECT' as const,
          text: 'Select recommended flags for session cookies in production.',
          imageUrl: '',
          options: [
            { id: 's1', text: 'HttpOnly', isCorrect: true },
            { id: 's2', text: 'Secure', isCorrect: true },
            { id: 's3', text: 'SameSite=Lax', isCorrect: true },
            { id: 's4', text: 'Expose in URL query', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 25,
          multiplier: 2 as const,
          order: 0,
        },
      ],
    },
    {
      ownerId: host2Id,
      title: 'Classroom Warmup Icebreaker',
      description: 'Short warm-up with poll, true/false, and MCQ.',
      subject: 'General',
      visibility: 'PRIVATE' as const,
      moderationStatus: 'PENDING' as const,
      timesPlayed: 0,
      questions: [
        {
          id: 'warm_q1',
          type: 'POLL' as const,
          text: 'How ready do you feel for today’s live quiz?',
          imageUrl: '',
          options: [
            { id: 'w1', text: 'Ready!', isCorrect: false },
            { id: 'w2', text: 'Need coffee first', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 15,
          multiplier: 0 as const,
          order: 0,
        },
        {
          id: 'warm_q2',
          type: 'TRUE_FALSE' as const,
          text: 'Polls award streak-neutral 0 points.',
          imageUrl: '',
          options: [
            { id: 't', text: 'True', isCorrect: true },
            { id: 'f', text: 'False', isCorrect: false },
          ],
          acceptedAnswers: [],
          timeLimitSec: 15,
          multiplier: 1 as const,
          order: 1,
        },
      ],
    },
  ];
}

async function upsertFinishedGame(params: {
  pin: string;
  quiz: {
    _id: mongoose.Types.ObjectId;
    title: string;
    description?: string;
    subject?: string;
    coverUrl?: string;
    revision: number;
    questions: Question[];
  };
  hostId: mongoose.Types.ObjectId;
  status: 'ENDED' | 'INTERRUPTED';
  endReason: string;
  completedRounds: unknown[];
  players: Array<{
    nickname: string;
    score: number;
    streak: number;
    totalResponseMs: number;
    answers: unknown[];
  }>;
}) {
  const existing = await GameModel.findOne({ pin: params.pin, active: false });
  if (existing) {
    return existing;
  }

  const startedAt = new Date('2026-12-08T09:50:00.000Z');
  const endedAt = new Date('2026-12-08T09:56:00.000Z');

  const game = await GameModel.create({
    quizId: params.quiz._id,
    hostId: params.hostId,
    pin: params.pin,
    active: false,
    locked: true,
    status: params.status,
    phase: 'ENDED',
    currentIndex: Math.max(0, params.completedRounds.length - 1),
    quizSnapshot: {
      quizId: String(params.quiz._id),
      title: params.quiz.title,
      description: params.quiz.description ?? '',
      subject: params.quiz.subject ?? 'General',
      coverUrl: params.quiz.coverUrl ?? '',
      revision: params.quiz.revision,
      questions: params.quiz.questions,
    },
    completedRounds: params.completedRounds,
    startedAt,
    endedAt,
    endReason: params.endReason,
  });

  for (const p of params.players) {
    const tokenHash = crypto
      .createHash('sha256')
      .update(`seed-${params.pin}-${p.nickname}`)
      .digest('hex');

    await PlayerModel.create({
      gameId: game._id,
      nickname: p.nickname,
      nicknameKey: p.nickname.trim().toLowerCase(),
      tokenHash,
      joinedAt: startedAt,
      connected: false,
      kicked: false,
      score: p.score,
      streak: p.streak,
      totalResponseMs: p.totalResponseMs,
      answers: p.answers,
    });
  }

  return game;
}

export async function seedDemoData(env: NodeJS.ProcessEnv = process.env): Promise<SeedSummary> {
  await Promise.all([
    UserModel.syncIndexes(),
    AuthSessionModel.syncIndexes(),
    QuizModel.syncIndexes(),
    GameModel.syncIndexes(),
    PlayerModel.syncIndexes(),
    AiJobModel.syncIndexes(),
  ]);

  const hostPassword = env.SEED_HOST_PASSWORD?.trim() || 'HostPass123!';
  const adminPassword = env.SEED_ADMIN_PASSWORD?.trim() || 'AdminPass123!';

  const [host1, host2, _admin] = await Promise.all([
    upsertUser({
      name: 'Maya Patel',
      email: 'host1@ps04.demo',
      password: hostPassword,
      role: 'HOST',
    }),
    upsertUser({
      name: 'Rohan Verma',
      email: 'host2@ps04.demo',
      password: hostPassword,
      role: 'HOST',
    }),
    upsertUser({
      name: 'System Admin',
      email: 'admin@ps04.demo',
      password: adminPassword,
      role: 'ADMIN',
    }),
  ]);

  const quizSpecs = buildSeedQuizzes(host1._id, host2._id);
  const quizzes = [];
  for (const spec of quizSpecs) {
    quizzes.push(await upsertQuiz(spec));
  }

  const webQuiz = quizzes[0]!;
  const dsaQuiz = quizzes[1]!;
  const osQuiz = quizzes[3]!;

  // Game 1: Full completed report (Web Protocols)
  await upsertFinishedGame({
    pin: '900101',
    quiz: {
      _id: webQuiz._id,
      title: webQuiz.title,
      description: webQuiz.description,
      subject: webQuiz.subject,
      coverUrl: webQuiz.coverUrl,
      revision: webQuiz.revision,
      questions: webQuiz.questions as unknown as Question[],
    },
    hostId: host1._id,
    status: 'ENDED',
    endReason: 'COMPLETED',
    completedRounds: [
      {
        questionIndex: 0,
        questionId: 'wp_q1',
        type: 'MCQ',
        eligibleCount: 4,
        answeredCount: 4,
        correctCount: 3,
        distribution: [
          { optionId: 'a', text: '409 Conflict', count: 3, isCorrect: true },
          { optionId: 'b', text: '201 Created', count: 1, isCorrect: false },
          { optionId: 'c', text: '404 Not Found', count: 0, isCorrect: false },
          { optionId: 'd', text: '429 Too Many Requests', count: 0, isCorrect: false },
        ],
        closedAt: '2026-12-08T09:51:00.000Z',
      },
      {
        questionIndex: 1,
        questionId: 'wp_q2',
        type: 'TRUE_FALSE',
        eligibleCount: 4,
        answeredCount: 4,
        correctCount: 4,
        distribution: [
          { optionId: 't', text: 'True', count: 4, isCorrect: true },
          { optionId: 'f', text: 'False', count: 0, isCorrect: false },
        ],
        closedAt: '2026-12-08T09:52:00.000Z',
      },
      {
        questionIndex: 2,
        questionId: 'wp_q3',
        type: 'MULTI_SELECT',
        eligibleCount: 4,
        answeredCount: 4,
        correctCount: 2,
        distribution: [
          { optionId: 'm1', text: 'GET', count: 4, isCorrect: true },
          { optionId: 'm2', text: 'PUT', count: 3, isCorrect: true },
          { optionId: 'm3', text: 'POST', count: 1, isCorrect: false },
          { optionId: 'm4', text: 'DELETE', count: 3, isCorrect: true },
        ],
        closedAt: '2026-12-08T09:53:00.000Z',
      },
      {
        questionIndex: 3,
        questionId: 'wp_q4',
        type: 'TYPED_ANSWER',
        eligibleCount: 4,
        answeredCount: 3,
        correctCount: 2,
        distribution: [],
        closedAt: '2026-12-08T09:54:00.000Z',
      },
      {
        questionIndex: 4,
        questionId: 'wp_q5',
        type: 'POLL',
        eligibleCount: 4,
        answeredCount: 4,
        correctCount: 0,
        distribution: [
          { optionId: 'p1', text: 'MongoDB Transactions', count: 2, isCorrect: false },
          { optionId: 'p2', text: 'Socket.IO Scaling', count: 1, isCorrect: false },
          { optionId: 'p3', text: 'Rate Limiting & Security', count: 1, isCorrect: false },
        ],
        closedAt: '2026-12-08T09:55:00.000Z',
      },
    ],
    players: [
      {
        nickname: 'Aarav',
        score: 4820,
        streak: 4,
        totalResponseMs: 14200,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 920,
            basePoints: 920,
            streakBonus: 0,
            responseMs: 3200,
          },
          {
            questionIndex: 1,
            optionIds: ['t'],
            text: null,
            correct: true,
            points: 1000,
            basePoints: 900,
            streakBonus: 100,
            responseMs: 3000,
          },
          {
            questionIndex: 2,
            optionIds: ['m1', 'm2', 'm4'],
            text: null,
            correct: true,
            points: 1950,
            basePoints: 1750,
            streakBonus: 200,
            responseMs: 3750,
          },
          {
            questionIndex: 3,
            optionIds: [],
            text: '443',
            correct: true,
            points: 950,
            basePoints: 650,
            streakBonus: 300,
            responseMs: 2250,
          },
          {
            questionIndex: 4,
            optionIds: ['p1'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 2000,
          },
        ],
      },
      {
        nickname: 'Diya',
        score: 3640,
        streak: 1,
        totalResponseMs: 18500,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 895,
            basePoints: 895,
            streakBonus: 0,
            responseMs: 4200,
          },
          {
            questionIndex: 1,
            optionIds: ['t'],
            text: null,
            correct: true,
            points: 950,
            basePoints: 850,
            streakBonus: 100,
            responseMs: 4500,
          },
          {
            questionIndex: 2,
            optionIds: ['m1', 'm2', 'm4'],
            text: null,
            correct: true,
            points: 1795,
            basePoints: 1595,
            streakBonus: 200,
            responseMs: 6000,
          },
          {
            questionIndex: 3,
            optionIds: [],
            text: '80',
            correct: false,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 2500,
          },
          {
            questionIndex: 4,
            optionIds: ['p2'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 1300,
          },
        ],
      },
      {
        nickname: 'Kabir',
        score: 2150,
        streak: 1,
        totalResponseMs: 22100,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 700,
            basePoints: 700,
            streakBonus: 0,
            responseMs: 12000,
          },
          {
            questionIndex: 1,
            optionIds: ['t'],
            text: null,
            correct: true,
            points: 850,
            basePoints: 750,
            streakBonus: 100,
            responseMs: 7500,
          },
          {
            questionIndex: 2,
            optionIds: ['m1', 'm2'],
            text: null,
            correct: false,
            points: 600,
            basePoints: 600,
            streakBonus: 0,
            responseMs: 1500,
          },
          {
            questionIndex: 4,
            optionIds: ['p1'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 1100,
          },
        ],
      },
      {
        nickname: 'Meera',
        score: 1620,
        streak: 1,
        totalResponseMs: 19400,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['b'],
            text: null,
            correct: false,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 5000,
          },
          {
            questionIndex: 1,
            optionIds: ['t'],
            text: null,
            correct: true,
            points: 820,
            basePoints: 820,
            streakBonus: 0,
            responseMs: 5400,
          },
          {
            questionIndex: 2,
            optionIds: ['m1', 'm3'],
            text: null,
            correct: false,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 4000,
          },
          {
            questionIndex: 3,
            optionIds: [],
            text: '443',
            correct: true,
            points: 800,
            basePoints: 800,
            streakBonus: 0,
            responseMs: 3000,
          },
          {
            questionIndex: 4,
            optionIds: ['p3'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 2000,
          },
        ],
      },
    ],
  });

  // Game 2: Partial report (DSA ended early after Q1)
  await upsertFinishedGame({
    pin: '900102',
    quiz: {
      _id: dsaQuiz._id,
      title: dsaQuiz.title,
      description: dsaQuiz.description,
      subject: dsaQuiz.subject,
      coverUrl: dsaQuiz.coverUrl,
      revision: dsaQuiz.revision,
      questions: dsaQuiz.questions as unknown as Question[],
    },
    hostId: host1._id,
    status: 'ENDED',
    endReason: 'HOST_ENDED_EARLY',
    completedRounds: [
      {
        questionIndex: 0,
        questionId: 'dsa_q1',
        type: 'MCQ',
        eligibleCount: 3,
        answeredCount: 3,
        correctCount: 2,
        distribution: [
          { optionId: 'a', text: 'O(1)', count: 2, isCorrect: true },
          { optionId: 'b', text: 'O(n log n)', count: 1, isCorrect: false },
          { optionId: 'c', text: 'O(n^2)', count: 0, isCorrect: false },
        ],
        closedAt: '2026-12-08T09:51:00.000Z',
      },
    ],
    players: [
      {
        nickname: 'Neha',
        score: 895,
        streak: 1,
        totalResponseMs: 4200,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 895,
            basePoints: 895,
            streakBonus: 0,
            responseMs: 4200,
          },
        ],
      },
      {
        nickname: 'Vikram',
        score: 700,
        streak: 1,
        totalResponseMs: 12000,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 700,
            basePoints: 700,
            streakBonus: 0,
            responseMs: 12000,
          },
        ],
      },
      {
        nickname: 'Tara',
        score: 0,
        streak: 0,
        totalResponseMs: 8000,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['b'],
            text: null,
            correct: false,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 8000,
          },
        ],
      },
    ],
  });

  // Game 3: Host 2 completed game (OS)
  await upsertFinishedGame({
    pin: '900103',
    quiz: {
      _id: osQuiz._id,
      title: osQuiz.title,
      description: osQuiz.description,
      subject: osQuiz.subject,
      coverUrl: osQuiz.coverUrl,
      revision: osQuiz.revision,
      questions: osQuiz.questions as unknown as Question[],
    },
    hostId: host2._id,
    status: 'ENDED',
    endReason: 'COMPLETED',
    completedRounds: [
      {
        questionIndex: 0,
        questionId: 'os_q1',
        type: 'MCQ',
        eligibleCount: 3,
        answeredCount: 3,
        correctCount: 2,
        distribution: [
          { optionId: 'a', text: 'Immune to NTP clock jumps', count: 2, isCorrect: true },
          { optionId: 'b', text: 'Uses less RAM', count: 1, isCorrect: false },
        ],
        closedAt: '2026-12-08T09:51:00.000Z',
      },
      {
        questionIndex: 1,
        questionId: 'os_q2',
        type: 'POLL',
        eligibleCount: 3,
        answeredCount: 3,
        correctCount: 0,
        distribution: [
          { optionId: 'p1', text: 'gdb / lldb', count: 2, isCorrect: false },
          { optionId: 'p2', text: 'strace / perf', count: 1, isCorrect: false },
        ],
        closedAt: '2026-12-08T09:52:00.000Z',
      },
    ],
    players: [
      {
        nickname: 'Ishaan',
        score: 910,
        streak: 1,
        totalResponseMs: 5600,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 910,
            basePoints: 910,
            streakBonus: 0,
            responseMs: 3600,
          },
          {
            questionIndex: 1,
            optionIds: ['p1'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 2000,
          },
        ],
      },
      {
        nickname: 'Zoya',
        score: 840,
        streak: 1,
        totalResponseMs: 8200,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['a'],
            text: null,
            correct: true,
            points: 840,
            basePoints: 840,
            streakBonus: 0,
            responseMs: 6400,
          },
          {
            questionIndex: 1,
            optionIds: ['p2'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 1800,
          },
        ],
      },
      {
        nickname: 'Dev',
        score: 0,
        streak: 0,
        totalResponseMs: 7000,
        answers: [
          {
            questionIndex: 0,
            optionIds: ['b'],
            text: null,
            correct: false,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 4500,
          },
          {
            questionIndex: 1,
            optionIds: ['p1'],
            text: null,
            correct: null,
            points: 0,
            basePoints: 0,
            streakBonus: 0,
            responseMs: 2500,
          },
        ],
      },
    ],
  });

  const [users, quizzesCount, games, players] = await Promise.all([
    UserModel.countDocuments({}),
    QuizModel.countDocuments({}),
    GameModel.countDocuments({}),
    PlayerModel.countDocuments({}),
  ]);

  return { users, quizzes: quizzesCount, games, players };
}

async function runCli(): Promise<void> {
  const config = loadConfig();
  await connectDb(config.mongodbUri);
  try {
    const summary = await seedDemoData();
    console.info(
      `[seed] demo data ready: users=${summary.users}, quizzes=${summary.quizzes}, games=${summary.games}, players=${summary.players}`,
    );
  } finally {
    await disconnectDb();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void runCli().catch((err: unknown) => {
    console.error('[seed] failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}

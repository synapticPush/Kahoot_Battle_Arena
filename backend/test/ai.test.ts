import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_BASE_PATH, ErrorCode, MAX_IMAGE_BYTES, MAX_PDF_BYTES } from '@ps04/contracts';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { AuthSessionModel } from '../src/models/auth-session.js';
import { AiJobModel } from '../src/models/ai-job.js';
import { UserModel } from '../src/models/user.js';
import {
  MAX_AI_PROMPT_CHARS,
  buildAiUserPrompt,
  shuffleQuestionOptionsFisherYates,
  withTransientRetry,
  type AiProvider,
} from '../src/services/ai.js';
import type { ImageUploader } from '../src/services/media.js';
import { extractPdfText, MAX_PDF_EXTRACT_CHARS } from '../src/services/pdf.js';

function buildMinimalTextPdf(text: string): Buffer {
  const safeText = text.replace(/[()\\]/g, ' ');
  const lines: string[] = [];
  for (let i = 0; i < safeText.length; i += 80) {
    lines.push(safeText.slice(i, i + 80));
  }
  if (lines.length === 0) lines.push('');
  const ops = lines
    .map((line, idx) => `BT /F1 12 Tf 72 ${720 - (idx % 40) * 14} Td (${line}) Tj ET`)
    .join('\n');
  const streamBody = ops;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${Buffer.byteLength(streamBody, 'utf8')} >> stream\n${streamBody}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

describe('Phase 3 AI generation, PDF parsing, and media upload', () => {
  let mongoServer: MongoMemoryServer;
  const config = loadConfig({ NODE_ENV: 'test', AI_REQUEST_TIMEOUT_MS: '1000' });

  let mode: 'valid' | 'malformed' | 'timeout' = 'valid';
  let lastPromptSeen = '';

  const mockAiProvider: AiProvider = {
    async generateQuestions({ userPrompt, signal }) {
      lastPromptSeen = userPrompt;
      if (mode === 'timeout') {
        await new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
        });
      }
      if (mode === 'malformed') {
        return {
          rawText: JSON.stringify({
            questions: [
              {
                type: 'MCQ',
                text: 'Broken MCQ',
                options: [{ text: 'Only one option', isCorrect: true }],
                acceptedAnswers: [],
                timeLimitSec: 20,
                multiplier: 1,
              },
            ],
          }),
          tokensUsed: 42,
        };
      }
      return {
        rawText: JSON.stringify({
          questions: [
            {
              type: 'MCQ',
              text: 'Which organelle performs photosynthesis?',
              options: [
                { text: 'Chloroplast', isCorrect: true },
                { text: 'Ribosome', isCorrect: false },
                { text: 'Golgi body', isCorrect: false },
              ],
              acceptedAnswers: [],
              timeLimitSec: 20,
              multiplier: 1,
            },
          ],
        }),
        tokensUsed: 150,
      };
    },
  };

  const mockUploader: ImageUploader = {
    async upload(_buffer, mimeType) {
      return {
        assetId: 'ps04-quiz-arena/sample-asset',
        url: `https://res.cloudinary.com/demo/image/upload/sample.${mimeType.split('/')[1]}`,
        width: 800,
        height: 600,
      };
    },
  };

  const app = createApp({
    config,
    serveClient: false,
    enableRateLimit: false,
    aiProvider: mockAiProvider,
    imageUploader: mockUploader,
  });

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      UserModel.syncIndexes(),
      AuthSessionModel.syncIndexes(),
      AiJobModel.syncIndexes(),
    ]);
  }, 120000);

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    mode = 'valid';
    lastPromptSeen = '';
    await Promise.all([
      UserModel.deleteMany({}),
      AuthSessionModel.deleteMany({}),
      AiJobModel.deleteMany({}),
    ]);
  });

  async function registerHost(email: string) {
    const agent = request.agent(app);
    const res = await agent.post(`${API_BASE_PATH}/auth/register`).send({
      name: 'AI Host',
      email,
      password: 'Password123!',
    });
    expect(res.status).toBe(201);
    return agent;
  }

  it('generates validated drafts from topic & text PDF, enforces job ownership', async () => {
    const hostA = await registerHost('hosta@example.com');
    const hostB = await registerHost('hostb@example.com');

    const topicRes = await hostA
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('topic', 'Cellular Biology')
      .field('count', '1')
      .field('types', 'MCQ')
      .field('difficulty', 'MEDIUM');

    expect(topicRes.status).toBe(201);
    expect(topicRes.body.data.status).toBe('READY_FOR_REVIEW');
    expect(topicRes.body.data.draftQuestions).toHaveLength(1);

    const jobId = topicRes.body.data.jobId as string;
    const ownerJob = await hostA.get(`${API_BASE_PATH}/ai/jobs/${jobId}`);
    expect(ownerJob.status).toBe(200);
    expect(ownerJob.body.data.source).toBe('TOPIC');

    const forbiddenJob = await hostB.get(`${API_BASE_PATH}/ai/jobs/${jobId}`);
    expect(forbiddenJob.status).toBe(403);

    // Text-based PDF input
    const validPdf = buildMinimalTextPdf(
      'Photosynthesis converts light energy into chemical energy inside plant chloroplasts.',
    );
    const pdfRes = await hostA
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('count', '1')
      .field('types', 'MCQ')
      .field('difficulty', 'EASY')
      .attach('pdf', validPdf, { filename: 'notes.pdf', contentType: 'application/pdf' });

    expect(pdfRes.status).toBe(201);
    expect(lastPromptSeen).toContain('Photosynthesis converts light energy');
  });

  it('rejects missing/both sources, scanned/invalid/oversized PDFs, malformed AI output, and timeouts', async () => {
    const host = await registerHost('edge@example.com');

    // Neither source
    const neither = await host.post(`${API_BASE_PATH}/ai/generate`).field('count', '2');
    expect(neither.status).toBe(400);

    // Both topic and PDF
    const validPdf = buildMinimalTextPdf(
      'Photosynthesis converts light energy into chemical energy inside plant chloroplasts.',
    );
    const both = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('topic', 'Biology')
      .attach('pdf', validPdf, { filename: 'notes.pdf', contentType: 'application/pdf' });
    expect(both.status).toBe(400);

    // Scanned / empty-text PDF
    const scannedPdf = buildMinimalTextPdf('   ');
    const scannedRes = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .attach('pdf', scannedPdf, { filename: 'scan.pdf', contentType: 'application/pdf' });
    expect(scannedRes.status).toBe(400);

    // Non-PDF file disguised as .pdf
    const fakePdf = Buffer.from('Not actually a PDF document at all');
    const fakeRes = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .attach('pdf', fakePdf, { filename: 'fake.pdf', contentType: 'application/pdf' });
    expect(fakeRes.status).toBe(415);

    // Oversized PDF (> 10 MB)
    const oversizedPdf = Buffer.alloc(MAX_PDF_BYTES + 1024, 0x20);
    const oversizedRes = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .attach('pdf', oversizedPdf, { filename: 'huge.pdf', contentType: 'application/pdf' });
    expect(oversizedRes.status).toBe(413);
    expect(oversizedRes.body.error.code).toBe(ErrorCode.PAYLOAD_TOO_LARGE);

    // Truncation check at 12,000 characters
    const longPdf = buildMinimalTextPdf('A'.repeat(15_000));
    const extracted = await extractPdfText(longPdf);
    expect(extracted.truncated).toBe(true);
    expect(extracted.text.length).toBe(MAX_PDF_EXTRACT_CHARS);

    // Malformed AI output -> 502
    mode = 'malformed';
    const malformedRes = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('topic', 'Algebra')
      .field('count', '1');
    expect(malformedRes.status).toBe(502);

    // Timeout -> 504
    mode = 'timeout';
    const timeoutRes = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('topic', 'Physics')
      .field('count', '1');
    expect(timeoutRes.status).toBe(504);
  });

  it('returns 503 SERVICE_UNAVAILABLE with clear instructions when GEMINI_API_KEY is missing', async () => {
    const unconfiguredApp = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      serveClient: false,
      enableRateLimit: false,
    });
    const host = request.agent(unconfiguredApp);
    const regRes = await host.post(`${API_BASE_PATH}/auth/register`).send({
      name: 'AI Host Missing Key',
      email: 'nokey@example.com',
      password: 'Password123!',
    });
    expect(regRes.status).toBe(201);

    const res = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('topic', 'World History')
      .field('count', '2');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
    expect(res.body.error.message).toContain('GEMINI_API_KEY');
  });

  it('caps AI PDF prompt input at 10,000 characters and retries once on transient 429/503', async () => {
    const host = await registerHost('cap-retry@example.com');
    const longPdf = buildMinimalTextPdf('B'.repeat(15_000));
    const res = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('count', '1')
      .attach('pdf', longPdf, { filename: 'long.pdf', contentType: 'application/pdf' });
    expect(res.status).toBe(201);
    const bodyPrefix =
      'Generate quiz questions strictly based on the following extracted document text:\n---\n';
    const bodySuffix = '\n---';
    expect(lastPromptSeen.length).toBe(bodyPrefix.length + MAX_AI_PROMPT_CHARS + bodySuffix.length);

    let attempts = 0;
    const controller = new AbortController();
    const retried = await withTransientRetry(
      async () => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error('Rate limited'), { status: 429 });
        }
        return 'ok';
      },
      controller.signal,
      10,
    );
    expect(retried).toBe('ok');
    expect(attempts).toBe(2);
  });

  it('validates image signatures and size limits on /api/v1/media/images', async () => {
    const host = await registerHost('media@example.com');

    // Valid PNG magic header
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    const okRes = await host
      .post(`${API_BASE_PATH}/media/images`)
      .attach('image', validPng, { filename: 'cover.png', contentType: 'image/png' });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.url).toContain('https://res.cloudinary.com/');

    // Invalid signature
    const badImg = Buffer.from('not-an-image-file-1234');
    const badRes = await host
      .post(`${API_BASE_PATH}/media/images`)
      .attach('image', badImg, { filename: 'evil.png', contentType: 'image/png' });
    expect(badRes.status).toBe(415);

    // Oversized image (> 5 MB)
    const hugeImg = Buffer.alloc(MAX_IMAGE_BYTES + 1024, 0);
    const hugeRes = await host
      .post(`${API_BASE_PATH}/media/images`)
      .attach('image', hugeImg, { filename: 'huge.png', contentType: 'image/png' });
    expect(hugeRes.status).toBe(413);
  });

  it('forwards custom AI specifications to prompt builder and preserves correctness when shuffling options', async () => {
    const promptWithSpecs = buildAiUserPrompt({
      source: 'TOPIC',
      sourceText: 'Async JavaScript',
      specifications: 'Include short Promise/async-await snippets and edge cases',
    });
    expect(promptWithSpecs).toContain('Async JavaScript');
    expect(promptWithSpecs).toContain('Include short Promise/async-await snippets and edge cases');

    const host = await registerHost('specs-ai@example.com');
    const res = await host
      .post(`${API_BASE_PATH}/ai/generate`)
      .field('topic', 'Node.js Event Loop')
      .field('count', '1')
      .field('specifications', 'Focus on microtask queue vs macrotask queue')
      .field('types', 'MCQ');
    expect(res.status).toBe(201);
    expect(lastPromptSeen).toContain('Focus on microtask queue vs macrotask queue');

    // Deterministic Fisher-Yates shuffle moves option 0 (correct) cleanly while preserving IDs & isCorrect
    const sampleMcq = {
      id: 'q-shuffle',
      type: 'MCQ' as const,
      text: 'Which runs first?',
      imageUrl: '',
      options: [
        { id: 'opt-a', text: 'Promise.then', isCorrect: true },
        { id: 'opt-b', text: 'setTimeout', isCorrect: false },
        { id: 'opt-c', text: 'setImmediate', isCorrect: false },
        { id: 'opt-d', text: 'fs.readFile', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 20,
      multiplier: 1 as const,
      order: 0,
    };

    // Deterministic RNG picking index 0 on first swap puts opt-a at the last slot (index 3)
    const shuffled = shuffleQuestionOptionsFisherYates(sampleMcq, () => 0);
    expect(shuffled.options).toHaveLength(4);
    expect(shuffled.options[3]).toEqual({
      id: 'opt-a',
      text: 'Promise.then',
      isCorrect: true,
    });
    expect(shuffled.options.filter((o) => o.isCorrect)).toHaveLength(1);

    // TRUE_FALSE order remains untouched
    const tf = {
      id: 'q-tf',
      type: 'TRUE_FALSE' as const,
      text: 'JS is single-threaded?',
      imageUrl: '',
      options: [
        { id: 't', text: 'True', isCorrect: true },
        { id: 'f', text: 'False', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 15,
      multiplier: 1 as const,
      order: 1,
    };
    expect(shuffleQuestionOptionsFisherYates(tf, () => 0).options.map((o) => o.id)).toEqual([
      't',
      'f',
    ]);
  });
});

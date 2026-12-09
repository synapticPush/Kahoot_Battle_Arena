import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { API_BASE_PATH, ErrorCode } from '@ps04/contracts';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { validateRequest } from '../src/middleware/validate.js';

describe('Phase 0 server scaffold', () => {
  it('returns 200 on /api/v1/health/live', async () => {
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      serveClient: false,
    });

    const response = await request(app).get(`${API_BASE_PATH}/health/live`);

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toBeTruthy();
    expect(response.body.success).toBe(true);
    expect(response.body.data.status).toBe('ok');
    expect(typeof response.body.data.uptimeSeconds).toBe('number');
    expect(typeof response.body.data.timestamp).toBe('string');
  });

  it('returns 200 on /api/v1/health/ready when Mongo and admission are ready', async () => {
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      getReadiness: () => ({ mongo: 'connected', admission: 'ready' }),
      serveClient: false,
    });

    const response = await request(app).get(`${API_BASE_PATH}/health/ready`);

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      data: {
        status: 'ready',
        checks: {
          mongo: 'connected',
          admission: 'ready',
        },
      },
    });
  });

  it('returns 503 on /api/v1/health/ready when Mongo is unavailable', async () => {
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      getReadiness: () => ({ mongo: 'disconnected', admission: 'ready' }),
      serveClient: false,
    });

    const response = await request(app).get(`${API_BASE_PATH}/health/ready`);

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      success: false,
      error: {
        code: ErrorCode.SERVICE_UNAVAILABLE,
        message: 'Service dependencies are not ready',
        details: {
          mongo: 'disconnected',
          admission: 'ready',
        },
      },
    });
  });

  it('returns structured JSON 404 for unknown API routes', async () => {
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      serveClient: false,
    });

    const response = await request(app).get(`${API_BASE_PATH}/unknown-route`);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      success: false,
      error: {
        code: ErrorCode.NOT_FOUND,
      },
    });
  });

  it('maps Zod validation failures via validateRequest middleware', async () => {
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      serveClient: false,
    });

    app.post(
      '/test-validate',
      validateRequest({
        body: z.object({ pin: z.string().regex(/^\d{6}$/) }),
      }),
      (_req, res) => {
        res.status(200).json({ success: true, data: { ok: true } });
      },
    );

    const middleware = validateRequest({
      body: z.object({ pin: z.string().regex(/^\d{6}$/) }),
    });
    const nextErrors: unknown[] = [];
    middleware(
      { body: { pin: 'bad' }, query: {}, params: {} } as never,
      { locals: {} } as never,
      (err?: unknown) => {
        if (err) nextErrors.push(err);
      },
    );

    expect(nextErrors).toHaveLength(1);
    expect(nextErrors[0]).toMatchObject({
      statusCode: 400,
      code: ErrorCode.VALIDATION_ERROR,
    });
  });

  it('validates environment configuration and enforces MONGODB_URI in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/MONGODB_URI/);
    expect(() => loadConfig({ NODE_ENV: 'test', PORT: 'not-a-port' })).toThrow(/PORT/);

    const valid = loadConfig({
      NODE_ENV: 'production',
      PORT: '4000',
      MONGODB_URI: 'mongodb://mongo:27017/ps04',
      CLIENT_ORIGIN: 'https://quiz.example.com',
      JWT_SECRET: 'production-secret-at-least-32-characters-long',
    });
    expect(valid.port).toBe(4000);
    expect(valid.mongodbUri).toBe('mongodb://mongo:27017/ps04');

    const multiCors = loadConfig({
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb://mongo:27017/ps04',
      JWT_SECRET: 'production-secret-at-least-32-characters-long',
      CORS_ORIGIN: 'http://localhost:5173, https://quizpulse.vercel.app',
    });
    expect(multiCors.allowedOrigins).toEqual([
      'http://localhost:5173',
      'https://quizpulse.vercel.app',
    ]);
    expect(multiCors.trustProxy).toBe(1);
  });

  it('returns 200 on Render healthCheckPath /api/health', async () => {
    const app = createApp({
      config: loadConfig({ NODE_ENV: 'test' }),
      serveClient: false,
    });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, status: 'ok' });
  });
});

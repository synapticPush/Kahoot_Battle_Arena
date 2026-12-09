# QuizPulse — Live Arcade Quiz Arena

Authoritative real-time classroom quiz platform built with TypeScript, React, Express, Socket.IO, and MongoDB.

## Planning & Contracts (Single Source of Truth)

- [SPEC.md](SPEC.md) — Product scope, priorities, and architectural decisions
- [Architecture](docs/planning/ARCHITECTURE.md) — Tech stack, data model, and file layout
- [Contracts](docs/planning/CONTRACTS.md) — REST, Socket.IO, scoring, and security contracts
- [Roadmap](docs/planning/ROADMAP.md) — Phase ownership and acceptance criteria
- [Socket Events](docs/socket-events.md) — Canonical Socket.IO event & acknowledgement table
- [Postman Collection](docs/postman.collection.json) — Importable REST v1 API collection
- [Load Test Results](docs/load-results.md) — 300-player live benchmark measurements

> **Notice:** `docs/PS04_Kahoot_Battle_Live_Quiz_Arena.pdf` is marked for examination use only. Respect its redistribution restriction when sharing repository access or publishing.

## Workspace Structure

- `packages/contracts` — Shared Zod schemas and TypeScript contracts (`@ps04/contracts`)
- `backend` — Express REST API, Socket.IO authoritative game engine, MongoDB models, AI/PDF/media services, and `scripts/seed.ts`
- `frontend` — React + Vite frontend (Host projector, mobile Player, Quiz Builder + AI Drawer, Reports, Public Library, Admin Console)
- `loadtest` — 300-player Socket.IO + HTTP burst harness (`join-and-answer.ts`, `metrics.ts`)
- `e2e` — Playwright release smoke suite (`release-smoke.spec.ts`)

## Prerequisites

- **Node.js 24 LTS** (or newer) and npm
- **MongoDB Replica Set** (recommended for round-checkpoint ACID transactions; standalone dev MongoDB also supported via graceful fallback)
- Optional for live AI/media staging: **Gemini API key** and **Cloudinary** credentials

## Local Setup & Demo Seed

1. Install dependencies:
   ```bash
   npm ci
   ```
2. Configure environment variables:
   ```powershell
   Copy-Item backend/.env.example backend/.env
   ```
   Set `MONGODB_URI` (and optional `GEMINI_API_KEY`, `CLOUDINARY_*`) in `backend/.env`.
3. Seed the demo database (idempotent — safe to run repeatedly):
   ```bash
   npm run seed
   ```
   This creates **2 hosts**, **1 admin**, **6 quizzes** across all 5 question types (`MCQ`, `TRUE_FALSE`, `MULTI_SELECT`, `TYPED_ANSWER`, `POLL`), and **3 finished games** with reports (`PINs 900101, 900102, 900103`).
4. Start development servers (API on `:3001`, Vite frontend + proxy on `:5173`):
   ```bash
   npm run dev
   ```

## Demo Credentials

| Role   | Email             | Default Password | Notes                                                               |
| ------ | ----------------- | ---------------- | ------------------------------------------------------------------- |
| Host 1 | `host1@ps04.demo` | `HostPass123!`   | Owns 3 quizzes & 2 finished reports (`900101`, `900102` partial)    |
| Host 2 | `host2@ps04.demo` | `HostPass123!`   | Owns 3 quizzes (including pending public quiz) & report `900103`    |
| Admin  | `admin@ps04.demo` | `AdminPass123!`  | Accesses `/admin` moderation queue, user activation, & live metrics |

Override default seed passwords via `SEED_HOST_PASSWORD` and `SEED_ADMIN_PASSWORD` in `backend/.env`.

## Environment Variables (`backend/.env.example`)

| Variable                | Required   | Default                 | Description                                          |
| ----------------------- | ---------- | ----------------------- | ---------------------------------------------------- |
| `NODE_ENV`              | No         | `development`           | `development`, `test`, or `production`               |
| `PORT`                  | No         | `3001`                  | HTTP + Socket.IO server listen port                  |
| `TRUST_PROXY`           | Prod       | `0` (`1` in prod)       | Express proxy hop count behind TLS reverse proxy     |
| `MONGODB_URI`           | Prod       | Local `rs0` URI         | MongoDB connection string (replica set recommended)  |
| `CLIENT_ORIGIN`         | No         | `http://localhost:5173` | Primary allowed browser origin                       |
| `CORS_ORIGIN`           | No         | —                       | Comma-separated allowed origins for CORS & Socket.IO |
| `JWT_SECRET`            | Prod       | Dev fallback            | Signing secret (minimum 32 characters in production) |
| `JWT_ISSUER`            | No         | `ps04-live-quiz-arena`  | JWT `iss` claim                                      |
| `JWT_AUDIENCE`          | No         | `ps04-clients`          | JWT `aud` claim                                      |
| `SESSION_TTL_HOURS`     | No         | `24`                    | Host/admin cookie session TTL in hours               |
| `COOKIE_NAME`           | No         | `ps04_session`          | HttpOnly session cookie name                         |
| `MAX_PLAYERS_PER_GAME`  | No         | `300`                   | Maximum admitted players per game room (max 300)     |
| `GEMINI_API_KEY`        | AI only    | —                       | Server-side Gemini API key (`503` if unset)          |
| `GEMINI_MODEL`          | No         | `gemini-2.5-flash`      | Gemini model ID                                      |
| `AI_REQUEST_TIMEOUT_MS` | No         | `45000`                 | Upstream AI request timeout (`504` on expiry)        |
| `CLOUDINARY_CLOUD_NAME` | Media only | —                       | Cloudinary cloud name (`503` if unset)               |
| `CLOUDINARY_API_KEY`    | Media only | —                       | Cloudinary API key                                   |
| `CLOUDINARY_API_SECRET` | Media only | —                       | Cloudinary API secret                                |
| `SEED_HOST_PASSWORD`    | Seed only  | `HostPass123!`          | Password for seeded demo hosts                       |
| `SEED_ADMIN_PASSWORD`   | Seed only  | `AdminPass123!`         | Password for seeded demo admin                       |
| `LOG_LEVEL`             | No         | `info`                  | `debug`, `info`, `warn`, or `error`                  |

## Verification Commands

```bash
npm run format:check   # Prettier check across workspace
npm run lint           # ESLint across contracts, backend, frontend, loadtest, e2e
npm run typecheck      # Build contracts + strict tsc --noEmit on backend & frontend
npm test               # Vitest suites (backend uses isolated MongoMemoryServer/ReplSet 7.0.14)
npm run build          # Production build (contracts + backend dist + frontend dist)
npm run loadtest       # Embedded 300-player burst & latency benchmark
```

To run Playwright smoke tests against a running seeded app (`npm run build && NODE_ENV=production node backend/dist/index.js` or `npm run dev`):

```bash
npx playwright install chromium
npm run test:e2e
```

## Production Deployment (Render + Vercel)

- **Backend on Render (`render.yaml`)**: Blueprint builds `@ps04/contracts` then `backend`, runs `npm start --workspace=backend` (`node backend/dist/index.js`), checks `/api/health`, sets `TRUST_PROXY=1`, and allows comma-separated `CORS_ORIGIN` values (e.g. `http://localhost:5173,https://quizpulse.vercel.app`).
- **Frontend on Vercel (`frontend/vercel.json`)**: Root directory `frontend`, build command `npm run build --workspace=packages/contracts && npm run build --workspace=frontend` (or `npm run build` from repo root), output directory `dist`, SPA rewrites configured via `frontend/vercel.json`, and runtime env vars `VITE_API_URL` + `VITE_SOCKET_URL` (documented in `frontend/.env.example`).
- **Single-origin deployment**: `npm run build` outputs `frontend/dist`, served directly on the same origin alongside `/api/v1` and `/socket.io` by `node backend/dist/index.js`.
- **Readiness & restarts**: `GET /api/health` and `GET /api/v1/health/live` report process liveness (`200`); `GET /api/v1/health/ready` returns `503` if MongoDB is disconnected or the server is draining. On restart, `closeStaleActiveGamesOnStartup()` marks any leftover active games `INTERRUPTED` and releases active PINs while preserving `completedRounds` for partial reports.
- **Database backups & rollback**: Schedule deployments between live games, take periodic `mongodump --archive` snapshots (verifying `mongorestore` onto staging), and keep the previous known-good build artifact ready for instant rollback.

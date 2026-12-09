# Architecture and repository layout

## Technology and boundaries

Use npm workspaces for `client`, `server`, and `packages/contracts`. Use Node.js 24 LTS and TypeScript. Pin dependencies and commit the workspace lockfile.

| Area | Decision |
|---|---|
| Frontend | React, Vite, React Router, TanStack Query for REST, and a reducer for live state. Use dnd-kit for keyboard-accessible reorder, Recharts for charts, and a QR library. Build distinct projector, phone, and authoring views. |
| Backend | Express with app construction separate from listening, Socket.IO, Mongoose, and Zod. Share request, response, event, and question schemas. Validate environment on boot. |
| Data | Use a MongoDB replica set in dev/test/staging where round-checkpoint transactions are exercised. The active game registry owns in-memory state. Store user, quiz, admission records, immutable snapshots, completed round outcomes, and AI jobs in MongoDB. |
| AI and media | Server-side Gemini API adapter with structured output, validated by the manual question schema. Use a maintained PDF parser, bounded multipart uploads, and server-signed Cloudinary uploads for images. Configure the provider model by environment. |
| Verification | Vitest, Supertest, Socket.IO client integration tests, Playwright, and a Node load script. CI runs lint, type checks, tests, and production build. |
| Serving | One long-running Node process serves the built React app, REST, and Socket.IO on the same HTTPS origin. Vite proxies API and socket paths in development. |

[Node.js releases](https://nodejs.org/en/about/previous-releases) · [Socket.IO delivery guarantees](https://socket.io/docs/v4/delivery-guarantees/) · [Gemini structured output](https://ai.google.dev/gemini-api/docs/get-started) · [Cloudinary server uploads](https://cloudinary.com/documentation/node_image_and_video_upload)

REST handles CRUD, admissions and historical reads. Socket handlers validate and authorize, then delegate to a framework-independent engine with an injected clock and event sink. The engine serializes commands per game and uses one authoritative timer. Projections explicitly define what belongs in a host, room, or private player payload. Browser countdowns display deadlines. They have no authority over acceptance or scores.

Batch the round's results at reveal. Keep point calculation pure and compute ranks at reveal and podium. Acknowledge valid answers from memory under load. On process restart, close stale active games as interrupted, release PINs, and make completed rounds available in partial reports. Schedule releases between games. If scaling later, introduce one authoritative worker per game with shared state and recovery. A Socket.IO adapter handles fan-out while game ownership and timers still need coordination.

## Data model

Use timestamps, explicit indexes, bounded arrays, and allowlisted response projections.

| Collection | Fields and relationships | Indexes |
|---|---|---|
| users | name, normalized email, passwordHash, role HOST or ADMIN, isActive | Unique email |
| authsessions | userId → users, sessionId, expiresAt, revokedAt | Unique sessionId, TTL on expiresAt. Also check expiry in app. |
| quizzes | ownerId → users, title, description, subject, coverUrl, visibility, moderationStatus, ordered questions, revision, timesPlayed, lastPlayedAt, archivedAt | ownerId and update time, public visibility and moderation status and subject |
| games | quizId → quizzes, hostId → users, pin, active, status, phase, currentIndex, quizSnapshot, completed-round summaries, startedAt, endedAt, endReason | Unique partial index on pin where active=true. hostId and createdAt. |
| players | gameId → games, nickname, nicknameKey, tokenHash, joinedAt, connected, kicked, score, streak, totalResponseMs, answers | Unique gameId+nicknameKey and gameId+tokenHash. gameId and descending score. |
| aijobs | hostId → users, source TOPIC or PDF, status, count/types/difficulty, draftQuestions, errorCode, tokensUsed | hostId and createdAt |

Each question has a stable ID, type, text, optional image URL, ordered options with IDs/text/correct flags, optional accepted variants, time limit 5–120 seconds, multiplier 0/1/2, and order. MCQ has 2–4 options and one correct option. True/false has two fixed options and one correct. Multi-select has at least two correct choices. Typed answers require at least one accepted variant. Polls have selectable options, no correct answer, and zero points. Start with at most 50 questions per quiz and verify representative payload sizes.

Player answers store question index, normalized choices or text, grading outcome, points, and response time. Persist absolute player totals and round data transactionally using game ID plus question index as the checkpoint identity. A retry must preserve points. Archive deleted quizzes so game history references remain valid.

[MongoDB partial indexes](https://www.mongodb.com/docs/manual/core/index-partial/) · [MongoDB transactions](https://www.mongodb.com/docs/manual/core/transactions/)

## Proposed file tree

Brace groups enumerate individual files. Phase ownership is in the [roadmap](ROADMAP.md).

```text
SPEC.md  README.md  PROMPTS.md
package.json  package-lock.json  tsconfig.base.json
.gitignore  .editorconfig  eslint.config.mjs  .prettierrc
.github/workflows/ci.yml
docs/
  PS04_Kahoot_Battle_Live_Quiz_Arena.pdf
  planning/{ARCHITECTURE,CONTRACTS,ROADMAP}.md
  socket-events.md  postman.collection.json  load-results.md
packages/contracts/
  package.json  tsconfig.json
  src/{index,auth,question,quiz,game,socket,ai,report,admin}.ts
server/
  package.json  tsconfig.json  .env.example
  src/
    {app,index,config,db}.ts
    middleware/{auth,validate,error,rate-limit,upload}.ts
    models/{user,auth-session,quiz,game,player,ai-job}.ts
    routes/{health,auth,quizzes,games,media,ai,reports,library,admin}.ts
    services/{auth,quizzes,admission,media,scoring,checkpoints,ai,pdf,reports,admin}.ts
    realtime/{engine,registry,clock,projections,socket,host-handlers,player-handlers}.ts
  scripts/seed.ts
  test/{auth,quizzes,admission,engine,scoring,socket,checkpoints,ai,reports,admin}.test.ts
client/
  package.json  tsconfig.json  vite.config.ts  index.html
  src/
    {main,router}.tsx  styles.css
    lib/{api,auth,socket,player-session,game-state}.ts
    pages/{Landing,Join,Login,Register,MyQuizzes,Builder,HostGame,Play,Report,Library,Admin}.tsx
    components/{RouteGuard,RequestState,QuizCard,QuestionList,QuestionEditor,AiDrawer,
                AnswerButton,TimerRing,Lobby,HostControls,RevealChart,Leaderboard,Podium,
                ReportTable}.tsx
loadtest/{join-and-answer,metrics}.ts
e2e/{live-game,quiz-authoring,release-smoke}.spec.ts
playwright.config.ts
```

## UI components and routes

| Route | Implementation |
|---|---|
| `/`, `/join/:pin`, `/login`, `/register` | PIN entry, nickname form, host access. Show clear errors and restore a known player session when available. |
| `/play` | Reducer drives waiting, question, pending, answer-locked, result, pause, reconnect, and final rank. Shape plus color for answers, minimum 64 px touch targets, typed input where needed. Only acknowledge a lock when confirmed by server ack or snapshot. |
| `/host/quizzes`, `/host/quizzes/:id/edit` | Quiz summaries, host/edit/copy/archive actions, ordered question list, editor, settings, and AI drawer. Debounce valid autosave, use revision checks, preserve edits on failures, support keyboard reorder. |
| `/host/game/:pin` | PIN, QR, roster and moderation, question and image, large timer, throttled counters, reveal chart, top five, and podium. Host controls visible by phase and ownership. Design for 1080p at classroom distance. Allow reduced motion and optional sound. |
| `/host/reports/:gameId` | Summary cards, accuracy chart, hardest three, player table, CSV action, and partial-game label where relevant. |
| `/library`, `/admin` | Public quiz search, subject filter, preview/copy. Admin sees users, moderation, live games, and connected player metrics. |

All data-driven screens have loading, empty, error, and success states. Verify 360 px mobile, tablet and desktop widths.

# Roadmap, acceptance, and handoff

Pair the folder paths below with the complete tree in [ARCHITECTURE.md](ARCHITECTURE.md). Assign actual names before starting.

| Member | Primary ownership | Review partner |
|---|---|---|
| A | Engine, timer, Socket.IO, reconnect | B |
| B | Accounts, API, MongoDB, admission, scoring persistence, admin | A |
| C | Host and player screens, auth/join UI, responsive UX | D |
| D | Quiz builder, AI, PDF, image upload | C |
| E | Reports, QA, load evidence, deployment, submission | A for scale, B for report data |

## Phase 0 · Contracts and scaffold · about 5%

- **Files** — E owns root workspace/config files, .github/workflows/ci.yml, README.md, PROMPTS.md. A and B own SPEC.md, docs/socket-events.md, packages/contracts, server package files, server/src/{app,index,config,db}.ts, routes/health.ts and middleware/{validate,error}.ts. C owns client package files, index.html, vite.config.ts, client/src/{main,router}.tsx, styles.css and lib/api.ts. Add contract modules by feature as later phases need them.
- **Prerequisites and implementation** — One GitHub repo, all five collaborators, agreed contracts, Node, and a test DB. Validate env, connect Mongo, start an HTTP server and expose readiness. Vite proxies REST and socket traffic. Start CI with lint, type check and build.
- **Output and verification** — Buildable scaffold from a fresh npm ci. Verify API health through the browser and DB failure readiness behavior.

## Phase 1 · Accounts, authoring, and admission · about 15%

- **Files** — B creates server/src/models/{user,auth-session,quiz,game,player}.ts, routes/{auth,quizzes,games}.ts, services/{auth,quizzes,admission}.ts, middleware/{auth,rate-limit}.ts, and server/test/{auth,quizzes,admission}.test.ts. C creates pages/{Landing,Join,Login,Register,MyQuizzes}.tsx, components/{RouteGuard,RequestState,QuizCard}.tsx, and lib/{auth,player-session}.ts. D creates pages/Builder.tsx and components/{QuestionList,QuestionEditor}.tsx. Add auth, question, quiz and game contract modules.
- **Prerequisites and implementation** — Phase 0 plus indexes and agreed question schemas. Implement role and owner-scoped CRUD, optimistic revision and debounced edit saves, keyboard and drag reorder, PIN reservation, game snapshot, private player tokens, and unique nickname admission.
- **Output and verification** — Host creates and launches a quiz. Three phones get distinct player sessions. Test role boundaries, stale revisions, concurrent PIN reservation and nickname collision, full/locked lobby and invalid quiz launch. Verify authoring at 360 px.

## Phase 2 · Complete live game · about 35%

- **Files** — A owns server/src/realtime/{engine,registry,clock,projections,socket,host-handlers,player-handlers}.ts and the socket contract. B owns services/{scoring,checkpoints}.ts and game route/model integration. C owns pages/{HostGame,Play}.tsx, lib/{socket,game-state}.ts and components/{AnswerButton,TimerRing,Lobby,HostControls,RevealChart,Leaderboard,Podium}.tsx. E owns e2e/live-game.spec.ts. Add server/test/{engine,scoring,socket,checkpoints}.test.ts.
- **Prerequisites and implementation** — Real identities and admission, approved event table, and replica-set test DB for checkpoints. Test plain engine with fake time, then add handlers and UI. Implement phase machine, immutable scoring inputs, early reveal, timer/grace pause, kickoff and lobby controls, score batching, private result and reconnect snapshots. Put timer and content on projector, answer controls and feedback on phones.
- **Output and verification** — Three real phones complete a game through podium. Cover all five question types, timeout/skip/end, wrong and duplicate submissions, one phone refreshing and losing network, host pause/resume and checkpoint retry. Inspect player frames for answer-key isolation.

## Phase 3 · AI, images, and reports · about 20%

- **Files** — D creates server/src/models/ai-job.ts, routes/{ai,media}.ts, services/{ai,pdf,media}.ts, middleware/upload.ts, client/src/components/AiDrawer.tsx and server/test/ai.test.ts. E creates server/src/routes/reports.ts, services/reports.ts, report contract, server/test/reports.test.ts, client/src/pages/Report.tsx, components/ReportTable.tsx and e2e/quiz-authoring.spec.ts. Add AI contract and update Builder and HostGame links.
- **Prerequisites and implementation** — Editable builder, shared validators, checkpoints, and provider accounts. Generate editable AI drafts from real topic and PDF input, validate output and require host review before insertion. Implement cover/question image upload, canonical report projection, chart, hardest three, player table and CSV.
- **Output and verification** — Reviewed draft can be played and exported. CI mocks the provider, staging smoke uses real provider and image storage. Cover invalid/oversized/scanned PDFs, malformed AI output and timeouts, report ownership, CSV formula safety, and unchanged historical report after source quiz edits.

## Phase 4 · Rubric features, load, and device polish · about 15%

- **Files** — B owns server/src/routes/{library,admin}.ts, services/admin.ts, admin contract and server/test/admin.test.ts. C owns client/src/pages/{Library,Admin}.tsx plus focused changes to HostGame, Play, reveal and podium. A owns realtime performance fixes. E owns loadtest/{join-and-answer,metrics}.ts and docs/load-results.md.
- **Prerequisites and implementation** — Stable timed loop and report batching. Add searchable public library, copy/preview, moderation, account activation and activity metrics. Simulate sustained connections, classroom join bursts, last-second answers, and reconnects. Capture raw counts and p50/p95/maximum measurements.
- **Output and verification** — 300 players in one game, join latency under 2 seconds using p95 as the project convention while reporting max, acknowledgement under 200 ms p95, and no dropped valid answers. Record environment, transport, sample counts, and observed errors. Verify keyboard operation, 360 px layouts, contrast, and 1080p projector readability.

## Phase 5 · Deploy, rehearse, submit · about 10%

- **Files** — E owns server/scripts/seed.ts, server/.env.example, README.md, docs/postman.collection.json, playwright.config.ts and e2e/release-smoke.spec.ts. A and B review shutdown/readiness. C and D review demo flows. Everyone updates PROMPTS.md and rehearses the viva.
- **Prerequisites and implementation** — All required gates pass. Verify provider credentials, TLS and socket upgrade behind the public proxy, Mongo indexes and backup/restore plan, startup validation, rate limits, log redaction, and timing metrics. Document every variable read by the app and omit real secrets. Use a dedicated demo database. Seed two hosts, one admin, six quizzes across question types, and three finished games with reports. Deploy between games and keep a known-good rollback build.
- **Output and verification** — Run deployed and fresh-clone local smoke tests. Provide evaluator access, live links, local fallback, test credentials, API collection, socket table, load results and screenshot, and a 3–5 minute narrated video. Rehearse the PDF walkthrough with PDF draft edits, lobby lock, timed scoring/streak, three physical phones, an actual reconnect, podium, and CSV. Keep 10–20 key prompts with outcomes in PROMPTS.md.

## Acceptance checks

- **Scoring and deadlines** — Reproduce 895 and 700 from the 20-second examples when measured response times are 4.2 s and 12 s. Cover exact grace boundaries, server-timed RTT compensation, pause/resume, multiplier, streak cap, typed normalization, multi-select partial credit, poll neutrality, and deterministic ties.
- **Reliability and isolation** — Verify unauthenticated and cross-owner denials, kick prevents token rejoin, stale sockets cannot clear new presence, duplicate commands/answers are safe, no unrevealed answer keys appear in player frames, and a failed batch can retry without duplicate scoring.
- **Working demo** — Browser path from registration through quiz edit, real game, report, and CSV. Repeat with real AI topic/PDF output and image upload in staging. Inspect join, typing, reconnect and error states on physical phones.
- **Release** — Verify production build and proxy, smoke test seed credentials, exercise readiness and documented interruption behavior, preserve evidence and individual Git attribution. Respect the PDF's exam-only redistribution restriction.

## Commit and collaboration plan

Aim for roughly 6–10 substantive commits per person or 30–50 across the team as a planning estimate. The exam checks meaningful history and all five contributors. Use each member's own GitHub account, feature branches and reviewed PRs. Preserve authored commits when merging. A commit should implement one coherent outcome, include relevant verification and leave the branch usable.

| Owner | Example commit slices |
|---|---|
| A | feat(engine): enforce phase transitions · feat(realtime): restore role-scoped snapshots · fix(engine): freeze deadlines on disconnect |
| B | feat(auth): issue revocable host sessions · feat(games): reserve active PINs atomically · feat(scoring): persist rounds idempotently |
| C | feat(player): build PIN join and answer locking · feat(host): build projector game phases · feat(player): restore game state after refresh |
| D | feat(builder): reorder and validate questions · feat(ai): generate validated topic drafts · feat(ai): review questions extracted from PDFs |
| E | feat(reports): compute accuracy from game snapshots · test(load): measure a 300-player game · docs(release): record evaluator setup |

For each Gemini request, name one slice, its owned files, contract, failure cases, and acceptance test. The owner reviews the diff, runs it through the normal entry point, records the result in the PR, and commits. Coordinate shared contracts before merging dependent branches. Keep main demonstrable at each milestone. Each member should explain their work and one boundary with a teammate's code.

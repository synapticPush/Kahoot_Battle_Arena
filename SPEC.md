# PS04 Live Quiz Arena

This is the canonical entry point for the five-person team and Gemini Pro. The project started as a greenfield repository containing only the assignment PDF. Treat the architecture and file paths below as the implementation baseline. Inspect the current tree before each task because teammates may already have implemented part of the plan.

## Read in this order

1. [This specification](SPEC.md) for scope, priorities, and decisions.
2. [Architecture](docs/planning/ARCHITECTURE.md) for technology, schema, component boundaries, and file tree.
3. [REST and realtime contracts](docs/planning/CONTRACTS.md) for payloads, lifecycle, scoring, validation, and security.
4. [Implementation roadmap](docs/planning/ROADMAP.md) for phase dependencies, exact file ownership, acceptance gates, and submission.
5. [PS04 assignment](docs/PS04_Kahoot_Battle_Live_Quiz_Arena.pdf) for the official wording and rubric. The PDF is marked for examination use only. Respect its redistribution restriction when granting repository access or publishing the project.

## Product and priorities

A registered host creates a quiz, launches a six-digit PIN and QR lobby, then controls a live game from a projector. Anonymous players answer from phones. The server owns timing, scoring, transitions, and reconnect state. The host gets a report from an immutable game snapshot. Use an original product name and identity.

| Scope | Deliverables |
|---|---|
| P0 | AUTH-1 host signup/login/logout with JWT, seeded admin, anonymous players. QZ-1/2 builder with cover and question images, validation, reordering, timers, multipliers, MCQ, true/false, typed answers, and polls. AI-1 topic and text-PDF generation with validated drafts and review. GAME-1/2/3/4/6 PIN/QR, lobby lock and kick, phases and controls, dedicated host/player screens, server timing/scoring, reliable reconnect. REP-1 report summary, accuracy chart, hardest questions, player table, CSV. |
| Include for rubric and high marks | Multi-select is in the glossary and formulas and the rubric checks all types. Implement with the core builder and scoring. Host disconnect pause/resume is explicitly graded. Implement P1 early reveal, nickname rules/rename, public library search/preview/copy, admin moderation/activity, and the 300-player load test. |
| P2 after release gates | Team mode, self-paced assignments, sliders, OCR, advanced AI controls, and Redis-based scaling. |

Game engine/phases (18), scoring/fairness (15), and reconnect/scale (12) account for 45 of 100 marks. First integrate a complete three-phone game, then prove a 300-player room. Real end-to-end behavior, individual Git history and explainable code are the delivery priorities. The PDF gives no numerical commit quota.

## Decisions and assumptions

- Deploy one authoritative, long-running Node process initially. Limit a game to 300 players. New admissions are lobby-only. Known players can reconnect to a locked lobby or active game. Start requires at least one connected eligible player.
- Snapshot the quiz on game creation. Host reconnection within 60 seconds enables explicit resume. A longer absence ends with a labeled partial report. Completed round checkpoints survive a server-process restart. The current uncommitted question may be lost on a restart.
- Reports are game-owner only and use eligible players at question release as the accuracy denominator. Show answered count separately. Zero-point questions and polls are streak-neutral.
- Store reusable cover/question images in Cloudinary. Process source PDFs transiently and keep drafts and job metadata. If evaluation requires PDF storage, confirm before using private temporary storage.
- Follow the PDF for grading and use documented decisions where it is ambiguous. Confirm the real deadline, hosting account, cloud credentials, and evaluator access before fixing calendar dates.

## Paste into Gemini Pro

> Read SPEC.md and all files under docs/planning/ before making changes. Use the PDF to resolve official exam wording. Inspect the current tree and git status. Work only on the phase, owner, and feature slice I name. Reuse any existing implementation and preserve working behavior. Before editing, identify the exact files, prerequisites, shared contracts, and acceptance tests for this slice. Implement it through its normal entry point, run the checks, review your diff, and report which acceptance criteria passed and any remaining blocker. Keep shared contract changes explicit and coordinated. Leave committing, pushing, and publishing to the team unless I request those actions.

Example assignment to append to that prompt

> Phase 0, scaffold slice. Set up the npm workspace, server readiness endpoint, Vite proxy, and CI checks according to the roadmap. Stop once the scaffold can be verified. Leave auth, quiz CRUD, and live gameplay to their assigned slices.

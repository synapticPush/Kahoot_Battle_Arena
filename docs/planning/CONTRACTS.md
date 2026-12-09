# REST, realtime, and security contracts

## REST API

Base path `/api/v1`. Success uses `{success:true,data,message?}`. Errors use `{success:false,error:{code,message,details?}}`. List responses contain `{items,page,limit,total,totalPages}`; defaults are page 1 and limit 20. Allowlist sort and filters. IDs are strings, HTTP dates are ISO 8601, and PINs are six digit strings. Use multipart for uploads and an attachment response for CSV.

| Method and path | Access | Request and response data |
|---|---|---|
| `POST /auth/register` | Public | `{name,email,password}` → 201 `{user:{id,name,email,role}}` and session cookie |
| `POST /auth/login` | Public | `{email,password}` → 200 `{user}` and session cookie |
| `GET /auth/me` | Session | → 200 `{user}` |
| `POST /auth/logout` | Session | → 200 `{loggedOut:true}`, revoke session and clear cookie |
| `GET /quizzes` | Host | page, limit, sort, search → paginated QuizSummary with title, cover, visibility, question count, and last played |
| `POST /quizzes` | Host | `{title,description?,subject?,coverUrl?,visibility?,questions?}` → 201 QuizDetail; empty drafts allowed |
| `GET /quizzes/:id` | Owner | → 200 QuizDetail with questions, answer keys, and revision |
| `PATCH /quizzes/:id` | Owner | `{revision,...editableFields}` → 200 updated QuizDetail; questions replaces ordered array; stale revision → 409 STALE_REVISION |
| `DELETE /quizzes/:id` | Owner | → 200 `{id,archived:true}` |
| `POST /quizzes/:id/duplicate` | Host | Optional `{title}` → 201 QuizDetail, a private copy of an owned or approved public quiz |
| `POST /media/images` | Host | Multipart image → 201 `{assetId,url,width,height}` |
| `POST /ai/generate` | Host | Multipart `{topic? or pdf?,count,types,difficulty}`, exactly one source → 201 `{jobId,status:"READY_FOR_REVIEW",draftQuestions}` |
| `GET /ai/jobs/:id` | Job owner | → `{id,source,status,draftQuestions?,errorCode?,createdAt}`; save reviewed questions through quiz CRUD |
| `POST /games` | Host | `{quizId}` for an owned playable quiz → 201 `{gameId,pin,joinUrl}` |
| `POST /games/:pin/join` | Public | `{nickname}` → 201 `{gameId,playerId,nickname,playerToken}`. Locked, full, and collision cases return clear conflicts. |
| `GET /games/:id/report` | Game owner | → 200 `{game,summary,questions,hardestQuestions,players}`; active game → 409 REPORT_NOT_READY |
| `GET /games/:id/report.csv` | Game owner | → 200 text/csv, one row per player-question outcome, with valid quoting and formula-safe cells |
| `GET /library` | Host | search, subject, page, limit, sort → paginated public quiz summaries |
| `GET /library/:id` | Host | → 200 sanitized preview with questions and choices but no answer keys |
| `GET /admin/users`, `PATCH /admin/users/:id` | Admin | Paginated sanitized users; PATCH `{isActive}` → sanitized user. Protect seeded admin from self-deactivation. |
| `GET /admin/quizzes`, `PATCH /admin/quizzes/:id` | Admin | Paginated public moderation items; PATCH `{moderationStatus,reason?}` → updated moderation item |
| `GET /admin/metrics` | Admin | → `{liveGames,playersOnline,asOf}` from the live registry |
| `GET /health/live`, `GET /health/ready` | Infrastructure | → minimal health state; readiness checks Mongo and admission state, returns 503 when unavailable |

Report per-question rows contain type, eligible count, answered count, fully correct count, accuracy, and choice distribution. Hardest questions are the three lowest-accuracy scored questions with eligible players, using quiz order as the tie-break. Polls are excluded from correctness metrics. Player rows contain rank, nickname, total, and per-question outcomes. Use the game snapshot for historical reports.

## Socket.IO

Use gameId, serverNow, and stateVersion on phase events and snapshots. Apply the newest phase state and request a fresh snapshot on reconnect. Counters carry the question index and stale counters are discarded. Command responses use `{ok:true,data?}` or `{ok:false,error:{code,message}}`.

| Direction | Event | Payload and behavior |
|---|---|---|
| Client → server | host:connect, player:connect | Host `{pin}` with cookie, player `{pin,playerToken}`. Validate before joining the room. Return role-filtered snapshot with phase, deadline, pause/lock, allowed question and personal lock/result. |
| Host → server | host:start, host:next, host:skip, host:end, host:resume | `{expectedVersion}`. Reject illegal or stale commands. |
| Host → server | host:lock, host:kick, host:rename | `{expectedVersion,locked}` or `{expectedVersion,playerId,nickname?}` |
| Server → host | lobby:players, answer:count | Roster batched at most every 500 ms. `{questionIndex,answered,total}` at most every 250 ms, plus final count. |
| Server → room | question:show | `{index,total,type,text,image,options:[{id,text}],timeLimit,releasedAt,deadlineAt}` and common metadata. Explicit projection excludes answer keys and future questions. |
| Player → server | answer:submit | `{questionIndex,optionIds? or text?,clientElapsedMs?}`. Client elapsed is diagnostics only. |
| Server → player | answer:ack, player:result | Ack `{accepted:true,duplicate?:true}` or `{accepted:false,code}`. After reveal send private `{questionIndex,correct,points,streak,rank,score}`. |
| Server → room | question:reveal, leaderboard, game:podium | Correct IDs and distribution, top five with rank deltas, top three. Send each player's final rank privately. |
| Server → room or player | game:paused, game:resumed, game:ended, player:kicked | Reason, remaining time, or report availability. Kick is private and revokes membership. |

## Timing, scoring, and persistence

1. Flow is LOBBY → QUESTION → REVEAL → LEADERBOARD → QUESTION. Final REVEAL → PODIUM → ENDED. Advance a non-final reveal on host next or after five seconds. Host advances final reveal. Skip scores accepted answers and closes the active question. Early end labels completed-round results incomplete.
2. Record receipt time at server event ingress. Enforce deadlines with a monotonic clock and use server epoch timestamps for browser display. Accept through the configured deadline plus 500 ms inclusive. Pause countdown and grace when the controlling host disconnects. Cancel or invalidate stale callbacks. Resume explicitly after authenticated host reconnect within 60 seconds, otherwise finish as interrupted.
3. Estimate RTT from recent server-timed probe samples, use their median, and cap deducted half-RTT at 250 ms. responseMs = clamp(serverElapsedMs − RTT/2, 0, timeLimitMs), excluding paused time. Correct answers earn round(1000 × multiplier × (1 − responseMs / (2 × timeLimitMs))). Wrong answers give zero. Add min(100 × (streak − 1), 500) starting on the second consecutive correct scored answer.
4. For multi-select, multiply speed-scaled points by max(0, (correctChosen − wrongChosen) / totalCorrect) and round. Full match maintains streak. Trim typed answers, lowercase and collapse whitespace. Wrong/missed scored items reset streaks. Polls and zero-point items are streak-neutral. Rank by score descending, total response time ascending, and join order.
5. First accepted answer wins. An identical retry gets an accepted duplicate acknowledgement even after close. A different second payload gives ALREADY_ANSWERED. Q index and phase guard submissions. Early reveal requires at least one connected eligible player and every currently connected eligible player to have answered.
6. Close intake before checkpointing. Batch and persist closed-round results. Retry failed checkpoints idempotently while blocking advancement and showing the host a saving/error state. Replacing a socket for the same identity must not let the old socket's disconnect erase presence. Socket reconnection gets a snapshot, including when packets were missed.

## Authorization and error strategy

- Register HOST by default, seed ADMIN. Use bcrypt and signed JWT cookies with HttpOnly, production Secure, and SameSite=Lax. Verify issuer, audience, expiry, active user and session. Revoke and disconnect sockets on logout/deactivation. Check host ownership on API and every host command. Admin access takes explicit route authorization.
- Issue cryptographically random player tokens scoped to the game. Store only a hash server-side and persist client token by immutable game ID for refresh. Revoke kicked tokens and constrain late admissions. An anonymous person may attempt to return under a new identity in an open lobby, so lock and moderation remain available. Keep tokens out of URLs and logs.
- Apply Helmet, same-origin checks for unsafe requests and socket handshakes, explicit CORS where needed, and strict Zod validators. Add auth/join/answer limits. Permit classroom traffic from shared IPs while throttling repeated failed PIN attempts. Normalize and reserve nicknames, require 2–15 characters, filter profanity, and render user text as text.
- Verify uploaded file signatures and size, and bound parser and provider work. Text-based PDFs are at most 10 MB. Send up to about 12,000 extracted characters to the provider. Reject scanned, encrypted, malformed, and empty PDFs clearly. Treat source content as data. Validate generated questions using the manual schema and require a host review.
- Use centralized error mapping and request IDs. Invalid input 400, unauthenticated 401, forbidden 403, missing 404, conflicts 409, upload size 413, unsupported media 415, rate limits 429, upstream failures 502/503/504 and unexpected 500. Keep internal stack traces, credential details, and document contents out of client responses. Preserve draft edits and translate server/socket errors to actionable UI messages.

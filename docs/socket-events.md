# Socket.IO Events Specification

Canonical Socket.IO contract implemented by `packages/contracts/src/socket.ts`, `backend/src/realtime/`, and `frontend/src/lib/socket.ts`.

All phase events and snapshots include `gameId`, `serverNow`, and a monotonically increasing `stateVersion`. Clients ignore stale payloads with lower `stateVersion` and reconcile missed frames from snapshots on reconnect.

## Connection & Acknowledgements

- Command acknowledgements use `{ ok: true, data? }` or `{ ok: false, error: { code, message } }`.
- Answer acknowledgements use `{ questionIndex, accepted: true, duplicate?: true }` or `{ questionIndex, accepted: false, code, message? }`.
- Handshakes enforce same-origin checks when `Origin` / `Referer` headers are present.

| Direction       | Event                   | Payload & Behavior                                                                                                                       |
| --------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Client → Server | `host:connect`          | `{ pin }` with authenticated session cookie. Verifies host ownership and returns `HostSnapshot`.                                         |
| Client → Server | `player:connect`        | `{ pin, playerToken }`. Validates token hash, rejects kicked players (`PLAYER_KICKED`), returns `PlayerSnapshot`.                        |
| Host → Server   | `host:start`            | `{ expectedVersion }`. Starts question 0 from `LOBBY` (requires `>= 1` connected eligible player).                                       |
| Host → Server   | `host:next`             | `{ expectedVersion }`. Advances `REVEAL` → `LEADERBOARD` (or `PODIUM` on final question), or `LEADERBOARD` → next `QUESTION`.            |
| Host → Server   | `host:skip`             | `{ expectedVersion }`. Closes active `QUESTION` early, grades accepted answers, checkpoints, and transitions to `REVEAL`.                |
| Host → Server   | `host:end`              | `{ expectedVersion }`. Ends active game early, marks `partialReport` if incomplete, checkpoints/finalizes, emits `game:ended`.           |
| Host → Server   | `host:resume`           | `{ expectedVersion }`. Resumes a paused game after host reconnect within the 60-second grace window.                                     |
| Host → Server   | `host:retry_checkpoint` | `{ expectedVersion }`. Retries a failed round checkpoint idempotently when `checkpointStatus` is `ERROR`.                                |
| Host → Server   | `host:lock`             | `{ expectedVersion, locked }`. Locks or unlocks lobby admissions.                                                                        |
| Host → Server   | `host:kick`             | `{ expectedVersion, playerId }`. Revokes membership (`kicked: true`), emits private `player:kicked`, disconnects socket.                 |
| Host → Server   | `host:rename`           | `{ expectedVersion, playerId, nickname }`. Validates/normalizes nickname uniqueness and emits `player:renamed`.                          |
| Player → Server | `answer:submit`         | `{ questionIndex, optionIds?, text?, clientElapsedMs? }`. Enforces server monotonic deadline + 500 ms grace; first accepted answer wins. |
| Server → Client | `rtt:ping`              | `{ probeId, serverSentMs }`. Periodic server-timed RTT probe.                                                                            |
| Client → Server | `rtt:pong`              | `{ probeId }`. Server records RTT sample (`min(medianRtt / 2, 250)` ms deducted).                                                        |

## Server Broadcasts & Private Events

| Scope  | Event                    | Payload & Behavior                                                                                                                                                         |
| ------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host   | `lobby:players`          | `{ gameId, serverNow, stateVersion, players, totalCount, connectedCount }` batched at most every 500 ms.                                                                   |
| Host   | `answer:count`           | `{ gameId, serverNow, questionIndex, answered, total }` batched at most every 250 ms plus final count at close.                                                            |
| Host   | `game:checkpoint_status` | `{ gameId, serverNow, stateVersion, questionIndex, status: 'SAVING' \| 'SAVED' \| 'ERROR', errorMessage? }`.                                                               |
| Room   | `question:show`          | `{ gameId, serverNow, stateVersion, index, total, type, text, imageUrl, options: [{ id, text }], timeLimitSec, multiplier, releasedAt, deadlineAt }`. Answer keys omitted. |
| Player | `answer:ack`             | `{ questionIndex, accepted, duplicate?, code?, message? }`.                                                                                                                |
| Room   | `question:reveal`        | `{ gameId, serverNow, stateVersion, questionIndex, type, correctOptionIds, acceptedAnswers, distribution, totalEligible, totalAnswered, correctCount, autoAdvanceAt }`.    |
| Player | `player:result`          | `{ gameId, serverNow, stateVersion, questionIndex, correct, points, basePoints, streakBonus, streak, rank, score, totalPlayers }`.                                         |
| Room   | `leaderboard`            | `{ gameId, serverNow, stateVersion, questionIndex, entries, totalPlayers }` (top 5 with rank deltas).                                                                      |
| Room   | `game:podium`            | `{ gameId, serverNow, stateVersion, entries, totalPlayers, reportAvailable }` (top 3).                                                                                     |
| Player | `player:podium`          | `{ gameId, serverNow, stateVersion, rank, score, totalPlayers }` private final rank.                                                                                       |
| Room   | `game:paused`            | `{ gameId, serverNow, stateVersion, reason, remainingMs, resumeDeadlineAt }`.                                                                                              |
| Room   | `game:resumed`           | `{ gameId, serverNow, stateVersion, phase, deadlineAt, remainingMs }`.                                                                                                     |
| Room   | `game:ended`             | `{ gameId, serverNow, stateVersion, endReason, partialReport, reportAvailable }`.                                                                                          |
| Player | `player:kicked`          | `{ gameId, serverNow, reason }` sent privately before disconnecting socket.                                                                                                |
| Room   | `player:renamed`         | `{ gameId, serverNow, playerId, nickname }`.                                                                                                                               |

- Command acknowledgements use `{ ok: true, data? }` or `{ ok: false, error: { code, message } }`.
- Answer acknowledgements use `{ questionIndex, accepted: true, duplicate?: true }` or `{ questionIndex, accepted: false, code, message? }`.
- Handshakes enforce same-origin checks when `Origin` / `Referer` headers are present.

| Direction       | Event                   | Payload & Behavior                                                                                                                       |
| --------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Client → Server | `host:connect`          | `{ pin }` with authenticated session cookie. Verifies host ownership and returns `HostSnapshot`.                                         |
| Client → Server | `player:connect`        | `{ pin, playerToken }`. Validates token hash, rejects kicked players (`PLAYER_KICKED`), returns `PlayerSnapshot`.                        |
| Host → Server   | `host:start`            | `{ expectedVersion }`. Starts question 0 from `LOBBY` (requires `>= 1` connected eligible player).                                       |
| Host → Server   | `host:next`             | `{ expectedVersion }`. Advances `REVEAL` → `LEADERBOARD` (or `PODIUM` on final question), or `LEADERBOARD` → next `QUESTION`.            |
| Host → Server   | `host:skip`             | `{ expectedVersion }`. Closes active `QUESTION` early, grades accepted answers, checkpoints, and transitions to `REVEAL`.                |
| Host → Server   | `host:end`              | `{ expectedVersion }`. Ends active game early, marks `partialReport` if incomplete, checkpoints/finalizes, emits `game:ended`.           |
| Host → Server   | `host:resume`           | `{ expectedVersion }`. Resumes a paused game after host reconnect within the 60-second grace window.                                     |
| Host → Server   | `host:retry_checkpoint` | `{ expectedVersion }`. Retries a failed round checkpoint idempotently when `checkpointStatus` is `ERROR`.                                |
| Host → Server   | `host:lock`             | `{ expectedVersion, locked }`. Locks or unlocks lobby admissions.                                                                        |
| Host → Server   | `host:kick`             | `{ expectedVersion, playerId }`. Revokes membership (`kicked: true`), emits private `player:kicked`, disconnects socket.                 |
| Host → Server   | `host:rename`           | `{ expectedVersion, playerId, nickname }`. Validates/normalizes nickname uniqueness and emits `player:renamed`.                          |
| Player → Server | `answer:submit`         | `{ questionIndex, optionIds?, text?, clientElapsedMs? }`. Enforces server monotonic deadline + 500 ms grace; first accepted answer wins. |
| Server → Client | `rtt:ping`              | `{ probeId, serverSentMs }`. Periodic server-timed RTT probe.                                                                            |
| Client → Server | `rtt:pong`              | `{ probeId }`. Server records RTT sample (`min(medianRtt / 2, 250)` ms deducted).                                                        |

## Server Broadcasts & Private Events

| Scope  | Event                    | Payload & Behavior                                                                                                                                                         |
| ------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host   | `lobby:players`          | `{ gameId, serverNow, stateVersion, players, totalCount, connectedCount }` batched at most every 500 ms.                                                                   |
| Host   | `answer:count`           | `{ gameId, serverNow, questionIndex, answered, total }` batched at most every 250 ms plus final count at close.                                                            |
| Host   | `game:checkpoint_status` | `{ gameId, serverNow, stateVersion, questionIndex, status: 'SAVING' \| 'SAVED' \| 'ERROR', errorMessage? }`.                                                               |
| Room   | `question:show`          | `{ gameId, serverNow, stateVersion, index, total, type, text, imageUrl, options: [{ id, text }], timeLimitSec, multiplier, releasedAt, deadlineAt }`. Answer keys omitted. |
| Player | `answer:ack`             | `{ questionIndex, accepted, duplicate?, code?, message? }`.                                                                                                                |
| Room   | `question:reveal`        | `{ gameId, serverNow, stateVersion, questionIndex, type, correctOptionIds, acceptedAnswers, distribution, totalEligible, totalAnswered, correctCount, autoAdvanceAt }`.    |
| Player | `player:result`          | `{ gameId, serverNow, stateVersion, questionIndex, correct, points, basePoints, streakBonus, streak, rank, score, totalPlayers }`.                                         |
| Room   | `leaderboard`            | `{ gameId, serverNow, stateVersion, questionIndex, entries, totalPlayers }` (top 5 with rank deltas).                                                                      |
| Room   | `game:podium`            | `{ gameId, serverNow, stateVersion, entries, totalPlayers, reportAvailable }` (top 3).                                                                                     |
| Player | `player:podium`          | `{ gameId, serverNow, stateVersion, rank, score, totalPlayers }` private final rank.                                                                                       |
| Room   | `game:paused`            | `{ gameId, serverNow, stateVersion, reason, remainingMs, resumeDeadlineAt }`.                                                                                              |
| Room   | `game:resumed`           | `{ gameId, serverNow, stateVersion, phase, deadlineAt, remainingMs }`.                                                                                                     |
| Room   | `game:ended`             | `{ gameId, serverNow, stateVersion, endReason, partialReport, reportAvailable }`.                                                                                          |
| Player | `player:kicked`          | `{ gameId, serverNow, reason }` sent privately before disconnecting socket.                                                                                                |
| Room   | `player:renamed`         | `{ gameId, serverNow, playerId, nickname }`.                                                                                                                               |

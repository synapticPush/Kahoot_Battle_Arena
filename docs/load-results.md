# 300-Player Load Test Results

Results captured by executing `npm run loadtest` (`loadtest/join-and-answer.ts --players=300`) against the Express + Socket.IO server and single-node MongoDB replica set.

## Environment & Test Configuration

| Parameter | Value                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command   | `npm run loadtest` (`tsx loadtest/join-and-answer.ts --players=300`)                                                                                                      |
| Runtime   | Node.js `v26.13.0` (`win32 x64`, 4 CPUs)                                                                                                                                  |
| Transport | Socket.IO `websocket` + HTTP REST (`/api/v1/games/:pin/join`)                                                                                                             |
| Database  | `MongoMemoryReplSet` `7.0.14` (single-node replica set with checkpoint transactions)                                                                                      |
| Scenario  | 1 host + 300 players (classroom join burst in batches of 50), 20 mid-round socket reconnects, 2 rounds × 300 simultaneous answer submissions (`600` total) through Podium |

## Measured Latencies & Counts

| Metric                 | Samples | p50 (ms) | p95 (ms) | Max (ms) | Target / Gate     | Result |
| ---------------------- | ------: | -------: | -------: | -------: | ----------------- | ------ |
| Join + Socket Connect  |     300 |   371.58 |   534.12 |   545.25 | `< 2000 ms` p95   | Pass   |
| Mid-Round Reconnect    |      20 |     5.21 |     8.38 |    19.71 | Snapshot restored | Pass   |
| Answer Acknowledgement |     600 |    85.96 |   106.35 |   107.00 | `< 200 ms` p95    | Pass   |

- **Admitted & Connected Players**: `300 / 300`
- **Accepted Valid Answers**: `600 / 600`
- **Dropped Valid Answers**: `0`
- **Observed Errors**: `0` (`errors: []`)

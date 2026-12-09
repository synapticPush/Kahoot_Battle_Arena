import { describe, expect, it } from 'vitest';
import type { PlayerSnapshot, QuestionShowPayload } from '@ps04/contracts';
import {
  hostGameReducer,
  initialHostGameState,
  initialPlayerGameState,
  playerGameReducer,
} from '../src/lib/game-state';

const baseQuestion: QuestionShowPayload = {
  gameId: 'g1',
  serverNow: 1000,
  stateVersion: 2,
  index: 0,
  total: 2,
  type: 'MCQ',
  text: 'What is 2+2?',
  imageUrl: '',
  options: [
    { id: 'a', text: '4' },
    { id: 'b', text: '5' },
  ],
  timeLimitSec: 20,
  multiplier: 1,
  releasedAt: 1000,
  deadlineAt: 21000,
};

describe('Phase 2 client game-state reducers', () => {
  it('locks answer only after server answer:ack confirms acceptance', () => {
    let state = playerGameReducer(initialPlayerGameState, {
      type: 'QUESTION_SHOW',
      payload: baseQuestion,
    });
    expect(state.answerLocked).toBe(false);

    state = playerGameReducer(state, { type: 'ANSWER_PENDING', optionIds: ['a'] });
    expect(state.answerPending).toBe(true);
    expect(state.answerLocked).toBe(false);

    state = playerGameReducer(state, {
      type: 'ANSWER_ACK',
      ack: { questionIndex: 0, accepted: true },
    });
    expect(state.answerPending).toBe(false);
    expect(state.answerLocked).toBe(true);
  });

  it('ignores out-of-order lower stateVersion events and stale answer:count', () => {
    let host = hostGameReducer(initialHostGameState, {
      type: 'QUESTION_SHOW',
      payload: { ...baseQuestion, stateVersion: 5 },
    });
    expect(host.stateVersion).toBe(5);

    // Stale question:show with lower version ignored
    host = hostGameReducer(host, {
      type: 'QUESTION_SHOW',
      payload: { ...baseQuestion, stateVersion: 3, index: 1 },
    });
    expect(host.currentIndex).toBe(0);

    // Stale answer:count for wrong questionIndex ignored
    host = hostGameReducer(host, {
      type: 'ANSWER_COUNT',
      payload: { gameId: 'g1', serverNow: 2000, questionIndex: 1, answered: 99, total: 100 },
    });
    expect(host.answeredCount).toBe(0);
  });

  it('restores player state cleanly from reconnect snapshot', () => {
    const snap: PlayerSnapshot = {
      gameId: 'g1',
      pin: '123456',
      quizTitle: 'Demo',
      totalQuestions: 2,
      playerId: 'p1',
      nickname: 'Alex',
      score: 895,
      streak: 1,
      rank: 1,
      status: 'ACTIVE',
      phase: 'QUESTION',
      stateVersion: 4,
      serverNow: 5000,
      locked: false,
      autoAdvance: true,
      showCorrectOption: true,
      showLeaderboardAfterEachQuestion: true,
      paused: false,
      pauseReason: null,
      pausedRemainingMs: 0,
      currentIndex: 0,
      currentQuestion: baseQuestion,
      answerLocked: true,
      submittedOptionIds: ['a'],
      submittedText: null,
      reveal: null,
      lastResult: null,
      leaderboard: null,
      podium: null,
      finalStanding: null,
      endReason: null,
      partialReport: false,
    };

    const restored = playerGameReducer(initialPlayerGameState, {
      type: 'SNAPSHOT',
      snapshot: snap,
    });
    expect(restored.answerLocked).toBe(true);
    expect(restored.score).toBe(895);
    expect(restored.currentQuestion?.text).toBe('What is 2+2?');

    const newerQuestion = playerGameReducer(
      { ...restored, connectionState: 'reconnecting' },
      { type: 'QUESTION_SHOW', payload: { ...baseQuestion, index: 1, stateVersion: 5 } },
    );
    const lateSnapshot = playerGameReducer(newerQuestion, { type: 'SNAPSHOT', snapshot: snap });
    expect(lateSnapshot).toMatchObject({
      connectionState: 'connected',
      currentIndex: 1,
      stateVersion: 5,
      answerLocked: false,
    });
  });

  it('advances host stateVersion on lobby:players updates so commands stay in sync', () => {
    let host = hostGameReducer(initialHostGameState, {
      type: 'LOBBY_PLAYERS',
      payload: {
        gameId: 'g1',
        serverNow: 2000,
        stateVersion: 3,
        players: [
          {
            playerId: 'p1',
            nickname: 'Alex',
            connected: true,
            joinedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
        totalCount: 1,
        connectedCount: 1,
      },
    });
    expect(host.stateVersion).toBe(3);
    expect(host.connectedPlayers).toBe(1);

    // Older lobby:players payload must not roll stateVersion back
    host = hostGameReducer(host, {
      type: 'LOBBY_PLAYERS',
      payload: {
        gameId: 'g1',
        serverNow: 1500,
        stateVersion: 2,
        players: [],
        totalCount: 0,
        connectedCount: 0,
      },
    });
    expect(host.stateVersion).toBe(3);
    expect(host.connectedPlayers).toBe(1);
  });

  it('syncs autoAdvance, showCorrectOption, and showLeaderboardAfterEachQuestion on SETTINGS_UPDATED', () => {
    const updatedHost = hostGameReducer(initialHostGameState, {
      type: 'SETTINGS_UPDATED',
      payload: {
        gameId: 'g1',
        serverNow: 3000,
        stateVersion: 4,
        autoAdvance: false,
        showCorrectOption: false,
        showLeaderboardAfterEachQuestion: false,
      },
    });
    expect(updatedHost.autoAdvance).toBe(false);
    expect(updatedHost.showCorrectOption).toBe(false);
    expect(updatedHost.showLeaderboardAfterEachQuestion).toBe(false);
    expect(updatedHost.stateVersion).toBe(4);

    const updatedPlayer = playerGameReducer(initialPlayerGameState, {
      type: 'SETTINGS_UPDATED',
      payload: {
        gameId: 'g1',
        serverNow: 3000,
        stateVersion: 4,
        autoAdvance: false,
        showCorrectOption: false,
        showLeaderboardAfterEachQuestion: false,
      },
    });
    expect(updatedPlayer.autoAdvance).toBe(false);
    expect(updatedPlayer.showCorrectOption).toBe(false);
    expect(updatedPlayer.showLeaderboardAfterEachQuestion).toBe(false);
    expect(updatedPlayer.stateVersion).toBe(4);
  });
});

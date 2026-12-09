import { describe, expect, it } from 'vitest';
import type { Question } from '@ps04/contracts';
import { FakeClock } from '../src/realtime/clock.js';
import {
  ANSWER_GRACE_MS,
  GameEngine,
  HOST_DISCONNECT_GRACE_MS,
  LEADERBOARD_AUTO_ADVANCE_MS,
  REVEAL_AUTO_ADVANCE_MS,
  type EngineEventSink,
  type EnginePersistence,
} from '../src/realtime/engine.js';

function createQuestions(): Question[] {
  return [
    {
      id: 'q1',
      type: 'MCQ',
      text: 'Q1?',
      imageUrl: '',
      options: [
        { id: 'a', text: 'Yes', isCorrect: true },
        { id: 'b', text: 'No', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 20,
      multiplier: 1,
      order: 0,
    },
    {
      id: 'q2',
      type: 'TRUE_FALSE',
      text: 'Q2?',
      imageUrl: '',
      options: [
        { id: 't', text: 'True', isCorrect: true },
        { id: 'f', text: 'False', isCorrect: false },
      ],
      acceptedAnswers: [],
      timeLimitSec: 20,
      multiplier: 1,
      order: 1,
    },
  ];
}

function createHarness(
  options: { failNextSave?: boolean; persistence?: Partial<EnginePersistence> } = {},
) {
  const clock = new FakeClock(1_700_000_000_000, 0);
  const events: Array<{ scope: string; event: string; payload: unknown }> = [];
  let failSave = options.failNextSave ?? false;
  let savedRounds = 0;

  const sink: EngineEventSink = {
    emitToRoom(_g, event, payload) {
      events.push({ scope: 'room', event, payload });
    },
    emitToHost(_g, event, payload) {
      events.push({ scope: 'host', event, payload });
    },
    emitToPlayer(_g, playerId, event, payload) {
      events.push({ scope: `player:${playerId}`, event, payload });
    },
    disconnectPlayer(_g, playerId, reason) {
      events.push({ scope: `disconnect:${playerId}`, event: 'disconnect', payload: reason });
    },
  };

  const persistence: EnginePersistence = {
    async saveRound() {
      if (failSave) {
        throw new Error('Transient DB error');
      }
      savedRounds += 1;
    },
    async saveFinish() {},
    async savePhase() {},
    ...options.persistence,
  };

  const engine = new GameEngine(
    {
      gameId: 'game-1',
      pin: '123456',
      hostId: 'host-1',
      quizSnapshot: {
        quizId: 'quiz-1',
        title: 'Test Quiz',
        questions: createQuestions(),
      },
      locked: false,
      status: 'ACTIVE',
      phase: 'LOBBY',
      currentIndex: -1,
      players: [
        {
          playerId: 'p1',
          nickname: 'Alice',
          nicknameKey: 'alice',
          joinedAt: '2026-01-01T00:00:00.000Z',
          joinOrder: 0,
          connected: true,
          kicked: false,
          score: 0,
          streak: 0,
          totalResponseMs: 0,
          rttSamplesMs: [],
          answers: new Map(),
        },
        {
          playerId: 'p2',
          nickname: 'Bob',
          nicknameKey: 'bob',
          joinedAt: '2026-01-01T00:00:01.000Z',
          joinOrder: 1,
          connected: true,
          kicked: false,
          score: 0,
          streak: 0,
          totalResponseMs: 0,
          rttSamplesMs: [],
          answers: new Map(),
        },
      ],
    },
    clock,
    sink,
    persistence,
  );

  return {
    clock,
    events,
    engine,
    setFailSave: (val: boolean) => {
      failSave = val;
    },
    getSavedRounds: () => savedRounds,
  };
}

describe('Phase 2 GameEngine state machine', () => {
  it('enforces 500ms grace boundary, duplicate retries, early reveal, and auto-advance', async () => {
    const { clock, engine, events } = createHarness();
    await engine.onHostConnected();

    const startRes = await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    expect(startRes.ok).toBe(true);

    // Ensure question:show omits answer keys
    const showEvent = events.find((e) => e.event === 'question:show')?.payload as Record<
      string,
      unknown
    >;
    expect(JSON.stringify(showEvent)).not.toContain('isCorrect');

    // Submit p1 at 4200 ms -> 895 points
    clock.advanceBy(4200);
    const ack1 = await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    expect(ack1.accepted).toBe(true);
    expect(ack1.duplicate).toBeUndefined();

    // Identical retry gets accepted duplicate
    const dupAck = await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    expect(dupAck.accepted).toBe(true);
    expect(dupAck.duplicate).toBe(true);

    // Different answer gets ALREADY_ANSWERED
    const diffAck = await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['b'] });
    expect(diffAck.accepted).toBe(false);
    expect(diffAck.code).toBe('ALREADY_ANSWERED');

    // Advance to exact 20s + 500ms grace boundary for p2 -> accepted & triggers early reveal!
    clock.advanceBy(16_300); // total 20_500ms
    const ack2 = await engine.submitAnswer('p2', { questionIndex: 0, optionIds: ['b'] });
    expect(ack2.accepted).toBe(true);

    // Identical retry AFTER close still gets accepted duplicate
    const postCloseDup = await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    expect(postCloseDup.accepted).toBe(true);
    expect(postCloseDup.duplicate).toBe(true);

    expect(engine.getHostSnapshot().phase).toBe('REVEAL');
    expect(engine.getPlayerSnapshot('p1')?.score).toBe(895);

    // Auto-advance to LEADERBOARD after 5s
    clock.advanceBy(REVEAL_AUTO_ADVANCE_MS);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('LEADERBOARD');

    // Next -> Q2, test expiry past grace (20_501 ms)
    await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    expect(engine.getHostSnapshot().phase).toBe('QUESTION');
    clock.advanceBy(20_000 + ANSWER_GRACE_MS + 1);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('REVEAL');

    const lateAck = await engine.submitAnswer('p1', { questionIndex: 1, optionIds: ['t'] });
    expect(lateAck.accepted).toBe(false);
    expect(lateAck.code).toBe('ROUND_CLOSED');
  });

  it('freezes deadlines on host disconnect, resumes within 60s, and interrupts after 60s', async () => {
    const { clock, engine } = createHarness();
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);

    clock.advanceBy(5000); // 15s remaining on Q1
    await engine.onHostDisconnected();
    expect(engine.getHostSnapshot().paused).toBe(true);
    expect(engine.getHostSnapshot().pausedRemainingMs).toBe(15000);

    // Reject answers while paused
    const pausedAck = await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    expect(pausedAck.accepted).toBe(false);
    expect(pausedAck.code).toBe('GAME_PAUSED');

    // Reconnect & resume within 60s (e.g. after 20s)
    clock.advanceBy(20_000);
    const snap = await engine.onHostConnected();
    const resumeRes = await engine.handleHostResume(snap.stateVersion);
    expect(resumeRes.ok).toBe(true);
    expect(engine.getHostSnapshot().paused).toBe(false);

    // Answer 2s after resume -> paused 20s excluded, elapsed = 7s -> points = 825!
    clock.advanceBy(2000);
    await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    await engine.handleHostSkip(engine.getHostSnapshot().stateVersion);
    expect(engine.getPlayerSnapshot('p1')?.score).toBe(825);

    // Advance to Q2, disconnect host and let 60s timeout expire
    await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    expect(engine.getHostSnapshot().phase).toBe('QUESTION');

    await engine.onHostDisconnected();
    clock.advanceBy(HOST_DISCONNECT_GRACE_MS);
    await new Promise((r) => setTimeout(r, 0));

    const finalHost = engine.getHostSnapshot();
    expect(finalHost.status).toBe('INTERRUPTED');
    expect(finalHost.phase).toBe('ENDED');
    expect(finalHost.partialReport).toBe(true);
  });

  it('blocks advancement on checkpoint failure and recovers via retry without duplicate scoring', async () => {
    const { engine, setFailSave, getSavedRounds } = createHarness({ failNextSave: true });
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);

    await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    await engine.handleHostSkip(engine.getHostSnapshot().stateVersion);

    expect(engine.getHostSnapshot().checkpointStatus?.status).toBe('ERROR');
    expect(getSavedRounds()).toBe(0);
    const scored = engine.getPlayerSnapshot('p1')?.score;

    // Advancement blocked
    const blockedNext = await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    expect(blockedNext.ok).toBe(false);
    expect((await engine.handleHostEnd(engine.getHostSnapshot().stateVersion)).ok).toBe(false);
    expect((await engine.handleHostRetryCheckpoint(engine.getHostSnapshot().stateVersion)).ok).toBe(
      false,
    );
    expect(engine.getPlayerSnapshot('p1')?.score).toBe(scored);

    // Retry succeeds and unblocks
    setFailSave(false);
    const retryRes = await engine.handleHostRetryCheckpoint(engine.getHostSnapshot().stateVersion);
    expect(retryRes.ok).toBe(true);
    expect(getSavedRounds()).toBe(1);
    expect(engine.getHostSnapshot().checkpointStatus?.status).toBe('SAVED');
    expect(engine.getPlayerSnapshot('p1')?.score).toBe(scored);
    expect((await engine.handleHostRetryCheckpoint(engine.getHostSnapshot().stateVersion)).ok).toBe(
      false,
    );

    const okNext = await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    expect(okNext.ok).toBe(true);
    expect(engine.getHostSnapshot().phase).toBe('LEADERBOARD');
  });

  it('preserves only the remaining grace on reconnect, rejects stale versions and clears timers', async () => {
    const { clock, engine } = createHarness();
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    const questionVersion = engine.getHostSnapshot().stateVersion;
    clock.advanceBy(20_400);
    await engine.onHostDisconnected();
    expect(clock.pendingTimers).toBe(1);
    clock.advanceBy(30_000);
    const snapshot = await engine.onHostConnected();
    expect((await engine.handleHostResume(questionVersion)).ok).toBe(false);
    expect((await engine.handleHostResume(snapshot.stateVersion)).ok).toBe(true);
    expect(clock.pendingTimers).toBe(1);
    clock.advanceBy(100);
    expect((await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] })).accepted).toBe(
      true,
    );
    clock.advanceBy(1);
    const late = await engine.submitAnswer('p2', { questionIndex: 0, optionIds: ['a'] });
    expect(late).toMatchObject({ accepted: false, code: 'ROUND_CLOSED' });
    await engine.handleHostEnd(engine.getHostSnapshot().stateVersion);
    expect(clock.pendingTimers).toBe(0);
  });

  it('retries a failed disconnect-timeout write and leaves no engine timers', async () => {
    let attempts = 0;
    const { clock, engine } = createHarness({
      persistence: {
        async saveFinish() {
          if (++attempts === 1) throw new Error('Transient finalization failure');
        },
      },
    });
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    await engine.onHostDisconnected();
    clock.advanceBy(HOST_DISCONNECT_GRACE_MS);
    const snapshot = await engine.onHostConnected();
    expect(snapshot.paused).toBe(true);
    expect((await engine.handleHostResume(snapshot.stateVersion)).ok).toBe(false);
    expect(clock.pendingTimers).toBe(1);
    clock.advanceBy(5_000);
    expect((await engine.onHostConnected()).phase).toBe('ENDED');
    expect(attempts).toBe(2);
    expect(clock.pendingTimers).toBe(0);
  });

  it('uses the full answer window after slow phase persistence', async () => {
    const { clock, engine } = createHarness({
      persistence: {
        async savePhase() {
          clock.advanceBy(2_000);
        },
      },
    });
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    const question = engine.getHostSnapshot().currentQuestion;
    expect(question?.releasedAt).toBe(clock.nowMs());
    clock.advanceBy(20_500);
    expect((await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] })).accepted).toBe(
      true,
    );
    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('acknowledges 300 final-second answers while checkpoint persistence is blocked', async () => {
    let unblock!: () => void;
    const pendingSave = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const writes: Parameters<EnginePersistence['saveRound']>[0][] = [];
    const { clock, engine } = createHarness({
      persistence: {
        async saveRound(input) {
          writes.push(input);
          await pendingSave;
        },
      },
    });
    const playerIds = Array.from({ length: 300 }, (_, index) => `p${index + 1}`);
    try {
      for (const playerId of playerIds.slice(2)) {
        await engine.registerAdmittedPlayer({
          playerId,
          nickname: playerId,
          nicknameKey: playerId,
          joinedAt: new Date(clock.nowMs()).toISOString(),
        });
        await engine.onPlayerConnected(playerId);
      }
      await engine.onHostConnected();
      await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
      clock.advanceBy(19_500);
      const results = await Promise.all(
        playerIds.map((id) => engine.submitAnswer(id, { questionIndex: 0, optionIds: ['a'] })),
      );
      expect(results.filter((ack) => ack.accepted && !ack.duplicate)).toHaveLength(300);
      expect(writes).toHaveLength(1);
      expect(writes[0]?.roundSummary).toMatchObject({ eligibleCount: 300, answeredCount: 300 });
      expect(new Set(writes[0]?.playerUpdates.map((player) => player.playerId)).size).toBe(300);
      expect(writes[0]?.playerUpdates.every((player) => player.score === 513)).toBe(true);
    } finally {
      engine.dispose();
      unblock();
      await engine.onHostConnected();
    }
    expect(clock.pendingTimers).toBe(0);
  });

  it('supports autoAdvance ON full cycle and autoAdvance OFF manual host gating', async () => {
    const { clock, engine } = createHarness();
    await engine.onHostConnected();

    // Default autoAdvance is true -> timer expires Q1 -> REVEAL -> 5s LEADERBOARD -> 5s Q2 -> 5s PODIUM
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    clock.advanceBy(20_000 + ANSWER_GRACE_MS + 1);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('REVEAL');

    clock.advanceBy(REVEAL_AUTO_ADVANCE_MS);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('LEADERBOARD');

    clock.advanceBy(LEADERBOARD_AUTO_ADVANCE_MS);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('QUESTION');
    expect(engine.getHostSnapshot().currentIndex).toBe(1);

    // Disable autoAdvance mid-game -> Q2 still closes into REVEAL on timer, then stays paused for host
    const toggleOff = await engine.handleHostUpdateSettings(engine.getHostSnapshot().stateVersion, {
      autoAdvance: false,
    });
    expect(toggleOff.ok).toBe(true);
    expect(engine.getHostSnapshot().autoAdvance).toBe(false);

    clock.advanceBy(20_000 + ANSWER_GRACE_MS + 1);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('REVEAL');
    expect(engine.getHostSnapshot().reveal?.autoAdvanceAt).toBeNull();

    // Advancing clock must NOT leave REVEAL when autoAdvance is false
    clock.advanceBy(REVEAL_AUTO_ADVANCE_MS * 3);
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('REVEAL');

    // Host manually finishes to PODIUM
    const manualNext = await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    expect(manualNext.ok).toBe(true);
    expect(engine.getHostSnapshot().phase).toBe('PODIUM');
    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('strips player reveal answer keys and correctness when showCorrectOption is false', async () => {
    const { clock, engine, events } = createHarness();
    await engine.onHostConnected();

    const settingsRes = await engine.handleHostUpdateSettings(
      engine.getHostSnapshot().stateVersion,
      { showCorrectOption: false },
    );
    expect(settingsRes.ok).toBe(true);
    expect(engine.getHostSnapshot().showCorrectOption).toBe(false);
    expect(engine.getPlayerSnapshot('p1')?.showCorrectOption).toBe(false);

    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    clock.advanceBy(1500);
    await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    await engine.handleHostSkip(engine.getHostSnapshot().stateVersion);

    // Host snapshot retains correct answer key for projector analytics
    const hostSnap = engine.getHostSnapshot();
    expect(hostSnap.reveal?.correctOptionIds).toEqual(['a']);

    // Player snapshot & emitted player events strip correct option keys and mask correct flag
    const p1Snap = engine.getPlayerSnapshot('p1');
    expect(p1Snap?.reveal?.correctOptionIds).toEqual([]);
    expect(p1Snap?.reveal?.distribution.every((d) => d.isCorrect === false)).toBe(true);
    expect(p1Snap?.lastResult?.correct).toBeNull();

    const p1RevealEvent = events.find(
      (e) => e.scope === 'player:p1' && e.event === 'question:reveal',
    )?.payload as { correctOptionIds?: string[] } | undefined;
    expect(p1RevealEvent?.correctOptionIds).toEqual([]);

    const p1ResultEvent = events.find((e) => e.scope === 'player:p1' && e.event === 'player:result')
      ?.payload as { correct?: boolean | null } | undefined;
    expect(p1ResultEvent?.correct).toBeNull();

    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('batches answer:count broadcasts at 250ms and flushes immediately when round closes', async () => {
    const { clock, engine, events } = createHarness();
    // Add 3rd connected player so p1 + p2 answering doesn't trigger early reveal
    await engine.registerAdmittedPlayer({
      playerId: 'p3',
      nickname: 'Carol',
      nicknameKey: 'carol',
      joinedAt: '2026-01-01T00:00:02.000Z',
    });
    await engine.onPlayerConnected('p3');
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);

    const initialCountEvents = events.filter((e) => e.event === 'answer:count').length;
    expect(initialCountEvents).toBe(1);

    await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    await engine.submitAnswer('p2', { questionIndex: 0, optionIds: ['b'] });
    // Still batched until 250ms passes
    expect(events.filter((e) => e.event === 'answer:count')).toHaveLength(1);

    clock.advanceBy(250);
    expect(events.filter((e) => e.event === 'answer:count')).toHaveLength(2);
    expect(
      (events.filter((e) => e.event === 'answer:count').at(-1)?.payload as { answered: number })
        .answered,
    ).toBe(2);

    // Flush immediately on close even without waiting 250ms
    await engine.submitAnswer('p3', { questionIndex: 0, optionIds: ['a'] });
    await new Promise((r) => setTimeout(r, 0));
    const finalCount = events.filter((e) => e.event === 'answer:count').at(-1)?.payload as {
      answered: number;
    };
    expect(finalCount.answered).toBe(3);

    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('keeps answer:ack neutral and auto-reveals immediately once all connected players submit', async () => {
    const { clock, engine, events } = createHarness();
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);

    // First player submits -> ack is neutral (no correctness or answer keys leaked)
    const ack1 = await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    expect(ack1).toEqual({ questionIndex: 0, accepted: true });
    expect(engine.getHostSnapshot().phase).toBe('QUESTION');

    // Second (final) connected player submits -> triggers immediate auto-reveal without waiting 20s timer
    const ack2 = await engine.submitAnswer('p2', { questionIndex: 0, optionIds: ['b'] });
    expect(ack2).toEqual({ questionIndex: 0, accepted: true });
    await new Promise((r) => setTimeout(r, 0));

    expect(engine.getHostSnapshot().phase).toBe('REVEAL');
    expect(events.some((e) => e.event === 'question:reveal')).toBe(true);
    expect(events.filter((e) => e.event === 'player:result')).toHaveLength(2);

    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('skips intermediate LEADERBOARD when showLeaderboardAfterEachQuestion is false while preserving REVEAL', async () => {
    const { clock, engine, events } = createHarness();
    await engine.onHostConnected();

    const toggleRes = await engine.handleHostUpdateSettings(engine.getHostSnapshot().stateVersion, {
      showLeaderboardAfterEachQuestion: false,
    });
    expect(toggleRes.ok).toBe(true);
    expect(engine.getHostSnapshot().showLeaderboardAfterEachQuestion).toBe(false);
    expect(engine.getPlayerSnapshot('p1')?.showLeaderboardAfterEachQuestion).toBe(false);

    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);
    await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    await engine.submitAnswer('p2', { questionIndex: 0, optionIds: ['b'] });
    await new Promise((r) => setTimeout(r, 0));
    expect(engine.getHostSnapshot().phase).toBe('REVEAL');

    // Manual next from REVEAL advances straight to Q2 (skips LEADERBOARD)
    const nextRes = await engine.handleHostNext(engine.getHostSnapshot().stateVersion);
    expect(nextRes.ok).toBe(true);
    expect(engine.getHostSnapshot().phase).toBe('QUESTION');
    expect(engine.getHostSnapshot().currentIndex).toBe(1);
    expect(events.some((e) => e.event === 'leaderboard')).toBe(false);

    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('broadcasts full standings, accuracy metrics, quizReview, and player questionOutcomes on PODIUM', async () => {
    const { clock, engine } = createHarness();
    for (const id of ['p3', 'p4', 'p5']) {
      await engine.registerAdmittedPlayer({
        playerId: id,
        nickname: `Player_${id}`,
        nicknameKey: `player_${id}`,
        joinedAt: '2026-01-01T00:00:02.000Z',
      });
      await engine.onPlayerConnected(id);
    }
    await engine.onHostConnected();
    await engine.handleHostStart(engine.getHostSnapshot().stateVersion);

    // Q1 submissions
    await engine.submitAnswer('p1', { questionIndex: 0, optionIds: ['a'] });
    await engine.submitAnswer('p2', { questionIndex: 0, optionIds: ['b'] });
    await engine.handleHostSkip(engine.getHostSnapshot().stateVersion);
    await engine.handleHostNext(engine.getHostSnapshot().stateVersion); // LEADERBOARD
    await engine.handleHostNext(engine.getHostSnapshot().stateVersion); // Q2

    // Q2 submissions
    await engine.submitAnswer('p1', { questionIndex: 1, optionIds: ['t'] });
    await engine.handleHostSkip(engine.getHostSnapshot().stateVersion);
    await engine.handleHostNext(engine.getHostSnapshot().stateVersion); // PODIUM

    const hostSnap = engine.getHostSnapshot();
    expect(hostSnap.phase).toBe('PODIUM');
    expect(hostSnap.podium?.entries).toHaveLength(5);
    expect(hostSnap.podium?.totalPlayers).toBe(5);
    expect(hostSnap.podium?.quizTitle).toBe('Test Quiz');
    expect(hostSnap.podium?.quizReview).toHaveLength(2);
    expect(hostSnap.podium?.entries[0]?.correctCount).toBe(2);
    expect(hostSnap.podium?.entries[0]?.accuracy).toBe(100);

    const p1Snap = engine.getPlayerSnapshot('p1');
    expect(p1Snap?.podium?.entries).toHaveLength(5);
    expect(p1Snap?.finalStanding?.rank).toBe(1);
    expect(p1Snap?.finalStanding?.accuracy).toBe(100);
    expect(p1Snap?.finalStanding?.questionOutcomes).toHaveLength(2);
    expect(p1Snap?.finalStanding?.questionOutcomes?.[0]?.correct).toBe(true);

    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });

  it('releases normalized nicknames upon host kick or disconnect so players can rejoin cleanly', async () => {
    const disconnected: string[] = [];
    const { clock, engine } = createHarness({
      persistence: {
        async saveDisconnect(_g, playerId) {
          disconnected.push(playerId);
        },
      },
    });
    await engine.onHostConnected();

    expect(engine.isNicknameActive('Alice')).toBe(true);
    expect(engine.isNicknameActive('  bob  ')).toBe(true);

    // Kicking Alice releases her normalized nickname immediately
    const kickRes = await engine.handleHostKick(engine.getHostSnapshot().stateVersion, 'p1');
    expect(kickRes.ok).toBe(true);
    expect(engine.isNicknameActive('alice')).toBe(false);
    expect(engine.isNicknameActive('Bob')).toBe(true);

    // Re-admitting a new session under Alice succeeds and restores active status
    await engine.registerAdmittedPlayer({
      playerId: 'p1-rejoin',
      nickname: 'Alice',
      nicknameKey: 'alice',
      joinedAt: '2026-01-01T00:00:05.000Z',
    });
    await engine.onPlayerConnected('p1-rejoin');
    expect(engine.isNicknameActive('Alice')).toBe(true);

    // Disconnecting releases normalized nickname and triggers saveDisconnect
    await engine.onPlayerDisconnected('p1-rejoin');
    expect(disconnected).toContain('p1-rejoin');
    expect(engine.isNicknameActive('alice')).toBe(false);

    // Only Bob and non-disconnected active lobby players remain listed in lobby
    await engine.registerAdmittedPlayer({
      playerId: 'p1-rejoin-2',
      nickname: 'Alice',
      nicknameKey: 'alice',
      joinedAt: '2026-01-01T00:00:06.000Z',
    });
    expect(engine.isNicknameActive('ALICE')).toBe(true);
    const aliceEntries = engine
      .getHostSnapshot()
      .players.filter((p) => p.nickname.toLowerCase() === 'alice');
    expect(aliceEntries).toHaveLength(1);
    expect(aliceEntries[0]?.playerId).toBe('p1-rejoin-2');

    engine.dispose();
    expect(clock.pendingTimers).toBe(0);
  });
});

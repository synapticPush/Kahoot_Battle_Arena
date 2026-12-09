import confetti from 'canvas-confetti';
import { motion } from 'framer-motion';
import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ErrorCode,
  type AnswerAck,
  type GameEndedPayload,
  type GamePausedPayload,
  type GamePodiumPayload,
  type GameResumedPayload,
  type GameSettingsUpdatedPayload,
  type LeaderboardPayload,
  type PlayerKickedPayload,
  type PlayerPodiumPayload,
  type PlayerRenamedPayload,
  type PlayerResultPayload,
  type PlayerSnapshot,
  type QuestionRevealPayload,
  type QuestionShowPayload,
  type SocketCommandAck,
} from '@ps04/contracts';
import { prefersReducedMotion } from '../components/3d/webgl-support';
import { AnswerButton } from '../components/AnswerButton';
import { Leaderboard } from '../components/Leaderboard';
import { Podium } from '../components/Podium';
import { ErrorBanner, LoadingState } from '../components/RequestState';
import { TimerRing } from '../components/TimerRing';
import { initialPlayerGameState, playerGameReducer } from '../lib/game-state';
import { clearPlayerSession, getActivePlayerSession } from '../lib/player-session';
import { createArenaSocket, emitWithAck } from '../lib/socket';

export function PlayPage() {
  const [session] = useState(() => getActivePlayerSession());
  const [state, dispatch] = useReducer(playerGameReducer, initialPlayerGameState);
  const [multiSelected, setMultiSelected] = useState<string[]>([]);
  const [typedInput, setTypedInput] = useState('');
  const socketRef = useRef<ReturnType<typeof createArenaSocket> | null>(null);

  useEffect(() => {
    if (!session) return;
    const socket = createArenaSocket();
    socketRef.current = socket;

    const connectPlayer = async () => {
      try {
        const res = await emitWithAck<SocketCommandAck<PlayerSnapshot>>(socket, 'player:connect', {
          pin: session.pin,
          playerToken: session.playerToken,
        });
        if (!res.ok || !res.data) {
          if (!res.ok && res.error.code === ErrorCode.PLAYER_KICKED) {
            clearPlayerSession(session.gameId);
            dispatch({ type: 'PLAYER_KICKED', reason: res.error.message });
            return;
          }
          dispatch({
            type: 'CONNECTION_STATE',
            status: 'error',
            error: res.ok ? 'Empty player snapshot' : res.error.message,
          });
          return;
        }
        dispatch({ type: 'SNAPSHOT', snapshot: res.data });
      } catch (err) {
        dispatch({
          type: 'CONNECTION_STATE',
          status: 'error',
          error: err instanceof Error ? err.message : 'Unable to reconnect to game',
        });
      }
    };

    socket.on('connect', () => {
      void connectPlayer();
    });
    socket.on('disconnect', () => {
      dispatch({ type: 'CONNECTION_STATE', status: 'reconnecting' });
    });

    socket.on('question:show', (payload: QuestionShowPayload) => {
      setMultiSelected([]);
      setTypedInput('');
      dispatch({ type: 'QUESTION_SHOW', payload });
    });
    socket.on('answer:ack', (ack: AnswerAck) => {
      dispatch({ type: 'ANSWER_ACK', ack });
    });
    socket.on('question:reveal', (payload: QuestionRevealPayload) => {
      dispatch({ type: 'QUESTION_REVEAL', payload });
    });
    socket.on('player:result', (payload: PlayerResultPayload) => {
      if (payload.correct === true && !prefersReducedMotion()) {
        try {
          void confetti({ particleCount: 16, spread: 50, origin: { y: 0.72 } });
        } catch {
          // Ignore in headless environments
        }
      }
      dispatch({ type: 'PLAYER_RESULT', payload });
    });
    socket.on('leaderboard', (payload: LeaderboardPayload) => {
      dispatch({ type: 'LEADERBOARD', payload });
    });
    socket.on('game:podium', (payload: GamePodiumPayload) => {
      dispatch({ type: 'GAME_PODIUM', payload });
    });
    socket.on('player:podium', (payload: PlayerPodiumPayload) => {
      dispatch({ type: 'PLAYER_PODIUM', payload });
    });
    socket.on('game:paused', (payload: GamePausedPayload) => {
      dispatch({ type: 'GAME_PAUSED', payload });
    });
    socket.on('game:resumed', (payload: GameResumedPayload) => {
      dispatch({ type: 'GAME_RESUMED', payload });
    });
    socket.on('game:ended', (payload: GameEndedPayload) => {
      dispatch({ type: 'GAME_ENDED', payload });
    });
    socket.on('player:kicked', (payload: PlayerKickedPayload) => {
      clearPlayerSession(session.gameId);
      dispatch({ type: 'PLAYER_KICKED', reason: payload.reason });
    });
    socket.on('player:renamed', (payload: PlayerRenamedPayload) => {
      dispatch({ type: 'PLAYER_RENAMED', payload });
    });
    socket.on('game:settings_updated', (payload: GameSettingsUpdatedPayload) => {
      dispatch({ type: 'SETTINGS_UPDATED', payload });
    });

    socket.connect();

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [session]);

  async function submitAnswer(payload: { optionIds?: string[]; text?: string }) {
    const socket = socketRef.current;
    if (!socket || !state.currentQuestion || state.answerPending || state.answerLocked) return;

    dispatch({
      type: 'ANSWER_PENDING',
      optionIds: payload.optionIds,
      text: payload.text,
    });

    try {
      const ack = await emitWithAck<AnswerAck>(socket, 'answer:submit', {
        questionIndex: state.currentQuestion.index,
        ...payload,
      });
      dispatch({ type: 'ANSWER_ACK', ack });
    } catch (err) {
      dispatch({
        type: 'ANSWER_ACK',
        ack: {
          questionIndex: state.currentQuestion.index,
          accepted: false,
          message: err instanceof Error ? err.message : 'Submission timed out',
        },
      });
    }
  }

  function handleTypedSubmit(event: FormEvent) {
    event.preventDefault();
    if (!typedInput.trim()) return;
    void submitAnswer({ text: typedInput.trim() });
  }

  if (!session) {
    return (
      <main className="page-shell auth-shell">
        <section className="card auth-card">
          <h1 className="page-title">No Active Game Session</h1>
          <p className="page-subtitle">Enter a 6-digit PIN to join a classroom quiz.</p>
          <Link to="/join" className="btn btn-primary btn-lg">
            Join a Game
          </Link>
        </section>
      </main>
    );
  }

  if (state.kickedReason) {
    return (
      <main className="page-shell auth-shell">
        <section className="card auth-card">
          <span className="badge badge-warn">Removed</span>
          <h1 className="page-title">You Left the Lobby</h1>
          <p className="page-subtitle">{state.kickedReason}</p>
          <Link to="/join" className="btn btn-primary btn-lg">
            Join Another Game
          </Link>
        </section>
      </main>
    );
  }

  if (state.connectionState === 'connecting') {
    return (
      <main className="page-shell auth-shell">
        <LoadingState message={`Joining PIN ${session.pin} as ${session.nickname}...`} />
      </main>
    );
  }

  if (state.connectionState === 'error') {
    return (
      <main className="page-shell auth-shell">
        <ErrorBanner
          message={state.connectionError ?? 'Unable to connect to game'}
          action={
            <Link
              to="/join"
              className="btn btn-primary btn-sm"
              onClick={() => clearPlayerSession(session.gameId)}
            >
              Rejoin by PIN
            </Link>
          }
        />
      </main>
    );
  }

  return (
    <div className="page-shell player-shell">
      <header className="player-hud card">
        <div>
          <div className="player-hud-name">{state.nickname || session.nickname}</div>
          <div className="player-hud-sub">QuizPulse · PIN {state.pin || session.pin}</div>
        </div>
        <div className="player-hud-stats">
          <span className="badge">{state.score.toLocaleString()} pts</span>
          {state.rank && <span className="badge badge-muted">#{state.rank}</span>}
          {state.streak >= 2 && <span className="badge badge-streak">🔥 {state.streak}x</span>}
        </div>
      </header>

      {state.connectionState === 'reconnecting' && (
        <div className="info-banner" role="status">
          Reconnecting to server...
        </div>
      )}

      {state.paused && (
        <div className="info-banner" role="status">
          Game paused — waiting for host to reconnect and resume...
        </div>
      )}

      {state.phase === 'LOBBY' && (
        <main className="card player-center-card">
          <span className="badge badge-ok">In Lobby</span>
          <h1 className="page-title">You&apos;re in, {state.nickname}!</h1>
          <p className="page-subtitle">
            Watch the projector screen. The host will start <strong>{state.quizTitle}</strong> soon.
          </p>
        </main>
      )}

      {state.phase === 'QUESTION' && state.currentQuestion && (
        <main className="card player-question-card">
          <div className="player-q-header">
            <span className="badge">
              Q{state.currentQuestion.index + 1}/{state.currentQuestion.total}
            </span>
            <TimerRing
              deadlineAt={state.currentQuestion.deadlineAt}
              totalSec={state.currentQuestion.timeLimitSec}
              serverOffsetMs={state.serverOffsetMs}
              paused={state.paused}
              pausedRemainingMs={state.pausedRemainingMs}
              size={64}
            />
          </div>

          <h1 className="player-q-title">{state.currentQuestion.text}</h1>

          {state.answerError && <ErrorBanner message={state.answerError} />}

          {state.answerPending && (
            <div className="state-box">
              <div className="spinner" aria-hidden="true" />
              <p className="state-text">Sending answer...</p>
            </div>
          )}

          {state.answerLocked && (
            <motion.div
              className="state-box answer-locked-box answer-submitted-neutral"
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.22 }}
            >
              <span className="badge badge-submitted">Answer Submitted</span>
              <h2 className="empty-title">Answer Submitted</h2>
              <p className="state-text">Waiting for other players...</p>
              {state.currentQuestion.type === 'TYPED_ANSWER' && state.submittedText && (
                <div className="submitted-preview-pill">
                  Locked in: <strong>&ldquo;{state.submittedText}&rdquo;</strong>
                </div>
              )}
              {state.currentQuestion.type !== 'TYPED_ANSWER' &&
                state.submittedOptionIds.length > 0 && (
                  <div className="submitted-preview-pill">
                    Locked in:{' '}
                    <strong>
                      {state.currentQuestion.options
                        .filter((opt) => state.submittedOptionIds.includes(opt.id))
                        .map((opt) => opt.text)
                        .join(', ')}
                    </strong>
                  </div>
                )}
            </motion.div>
          )}

          {!state.answerPending && !state.answerLocked && (
            <>
              {state.currentQuestion.type === 'TYPED_ANSWER' ? (
                <form className="stack-form" onSubmit={handleTypedSubmit}>
                  <label className="field">
                    <span className="field-label">Your Answer</span>
                    <input
                      type="text"
                      className="input"
                      maxLength={200}
                      placeholder="Type your answer..."
                      value={typedInput}
                      disabled={state.paused}
                      onChange={(e) => setTypedInput(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    className="btn btn-primary btn-lg"
                    disabled={state.paused || !typedInput.trim()}
                  >
                    Submit Answer
                  </button>
                </form>
              ) : state.currentQuestion.type === 'MULTI_SELECT' ? (
                <div className="stack-form">
                  <p className="muted-note">Select all matching options, then submit:</p>
                  <div className="player-options-stack">
                    {state.currentQuestion.options.map((opt, idx) => {
                      const isSelected = multiSelected.includes(opt.id);
                      return (
                        <AnswerButton
                          key={opt.id}
                          index={idx}
                          text={opt.text}
                          selected={isSelected}
                          disabled={state.paused}
                          onClick={() =>
                            setMultiSelected((prev) =>
                              prev.includes(opt.id)
                                ? prev.filter((id) => id !== opt.id)
                                : [...prev, opt.id],
                            )
                          }
                        />
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-lg"
                    disabled={state.paused || multiSelected.length === 0}
                    onClick={() => void submitAnswer({ optionIds: multiSelected })}
                  >
                    Submit Selection ({multiSelected.length})
                  </button>
                </div>
              ) : (
                <div className="player-options-stack">
                  {state.currentQuestion.options.map((opt, idx) => (
                    <AnswerButton
                      key={opt.id}
                      index={idx}
                      text={opt.text}
                      disabled={state.paused}
                      onClick={() => void submitAnswer({ optionIds: [opt.id] })}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      )}

      {state.phase === 'REVEAL' && (
        <main className="card player-center-card">
          {!state.showCorrectOption ? (
            <>
              <span className="badge badge-submitted">Answer Submitted</span>
              <h1 className="page-title">Answer Submitted / Locked</h1>
              <p className="page-subtitle">
                Your response has been recorded. Waiting for the host to continue...
              </p>
            </>
          ) : state.lastResult ? (
            state.lastResult.correct === true ? (
              <motion.div
                className="reveal-celebration"
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', stiffness: 320, damping: 18 }}
              >
                <motion.div
                  className="celebration-check-ring"
                  initial={{ rotate: -18, scale: 0.5 }}
                  animate={{ rotate: 0, scale: 1 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 14 }}
                  aria-hidden="true"
                >
                  ✓
                </motion.div>
                <span className="badge badge-ok">Correct Answer!</span>
                <motion.h1
                  className="page-title celebration-points"
                  initial={{ y: 12, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.08 }}
                >
                  +{state.lastResult.points.toLocaleString()} pts
                </motion.h1>
                {state.lastResult.streak >= 2 && (
                  <span className="badge badge-streak">🔥 {state.lastResult.streak}x Streak!</span>
                )}
                {state.lastResult.streakBonus > 0 && (
                  <p className="muted-note">
                    Base {state.lastResult.basePoints} + Streak Bonus {state.lastResult.streakBonus}
                  </p>
                )}
                {state.reveal && state.reveal.type !== 'POLL' && (
                  <div className="reveal-correct-callout">
                    <strong>Correct Answer:</strong>{' '}
                    {state.reveal.type === 'TYPED_ANSWER'
                      ? state.reveal.acceptedAnswers.join(', ')
                      : (state.currentQuestion?.options
                          .filter((opt) => state.reveal!.correctOptionIds.includes(opt.id))
                          .map((opt) => opt.text)
                          .join(', ') ?? '')}
                  </div>
                )}
                <p className="page-subtitle">
                  Current Rank: <strong>#{state.lastResult.rank}</strong> of{' '}
                  {state.lastResult.totalPlayers} · Total: {state.lastResult.score.toLocaleString()}{' '}
                  pts
                </p>
              </motion.div>
            ) : (
              <motion.div
                className="reveal-supportive"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <span
                  className={`badge ${
                    state.lastResult.correct === false ? 'badge-warn' : 'badge-muted'
                  }`}
                >
                  {state.lastResult.correct === false ? 'Not Quite!' : 'Poll Recorded'}
                </span>
                <h1 className="page-title">+{state.lastResult.points.toLocaleString()} pts</h1>
                {state.reveal && state.reveal.type !== 'POLL' && (
                  <div className="reveal-correct-callout">
                    <strong>Correct Answer:</strong>{' '}
                    {state.reveal.type === 'TYPED_ANSWER'
                      ? state.reveal.acceptedAnswers.join(', ')
                      : (state.currentQuestion?.options
                          .filter((opt) => state.reveal!.correctOptionIds.includes(opt.id))
                          .map((opt) => opt.text)
                          .join(', ') ?? '')}
                  </div>
                )}
                <p className="page-subtitle">
                  Current Rank: <strong>#{state.lastResult.rank}</strong> of{' '}
                  {state.lastResult.totalPlayers} · Total: {state.lastResult.score.toLocaleString()}{' '}
                  pts
                </p>
              </motion.div>
            )
          ) : (
            <>
              <h1 className="page-title">Time&apos;s Up!</h1>
              {state.reveal && state.reveal.type !== 'POLL' && (
                <div className="reveal-correct-callout">
                  <strong>Correct Answer:</strong>{' '}
                  {state.reveal.type === 'TYPED_ANSWER'
                    ? state.reveal.acceptedAnswers.join(', ')
                    : (state.currentQuestion?.options
                        .filter((opt) => state.reveal!.correctOptionIds.includes(opt.id))
                        .map((opt) => opt.text)
                        .join(', ') ?? '')}
                </div>
              )}
              <p className="page-subtitle">Waiting for the next round...</p>
            </>
          )}
        </main>
      )}

      {state.phase === 'LEADERBOARD' && state.leaderboard && (
        <Leaderboard
          entries={state.leaderboard.entries}
          totalPlayers={state.leaderboard.totalPlayers}
        />
      )}

      {(state.phase === 'PODIUM' || state.phase === 'ENDED') && (
        <main className="stack-main">
          {state.podium ? (
            <Podium
              entries={state.podium.entries}
              totalPlayers={state.podium.totalPlayers}
              quizTitle={state.podium.quizTitle ?? state.quizTitle}
              quizReview={state.podium.quizReview}
              currentPlayerId={state.playerId}
              currentPlayerStanding={state.finalStanding}
            />
          ) : (
            <section className="card player-center-card">
              <span className="badge badge-ok">Final Standing</span>
              <h1 className="page-title">
                {state.finalStanding
                  ? `Rank #${state.finalStanding.rank} of ${state.finalStanding.totalPlayers}`
                  : state.rank
                    ? `Rank #${state.rank}`
                    : 'Game Finished'}
              </h1>
              <p className="page-subtitle">
                Final Score: <strong>{state.score.toLocaleString()} pts</strong>
              </p>
            </section>
          )}

          <section className="card player-center-card">
            {state.partialReport && (
              <p className="muted-note">
                This session ended early ({state.endReason ?? 'INTERRUPTED'}).
              </p>
            )}
            <Link
              to="/join"
              className="btn btn-primary btn-lg"
              onClick={() => clearPlayerSession(session.gameId)}
            >
              Join Another Game
            </Link>
          </section>
        </main>
      )}
    </div>
  );
}

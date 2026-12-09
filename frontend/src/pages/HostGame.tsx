import { Suspense, lazy, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  AnswerCountEvent,
  CheckpointStatusPayload,
  GameEndedPayload,
  GamePausedPayload,
  GamePodiumPayload,
  GameResumedPayload,
  GameSettingsUpdatedPayload,
  HostSnapshot,
  LeaderboardPayload,
  LobbyPlayersEvent,
  QuestionRevealPayload,
  QuestionShowPayload,
  SocketCommandAck,
} from '@ps04/contracts';
import { AnswerButton } from '../components/AnswerButton';
import { HostControls } from '../components/HostControls';
import { Leaderboard } from '../components/Leaderboard';
import { Lobby } from '../components/Lobby';
import { Podium } from '../components/Podium';
import { ErrorBanner, LoadingState } from '../components/RequestState';
import { TimerRing } from '../components/TimerRing';
import { hostGameReducer, initialHostGameState } from '../lib/game-state';
import { createArenaSocket, emitWithAck } from '../lib/socket';

const LazyRevealChart = lazy(() =>
  import('../components/RevealChart').then((m) => ({ default: m.RevealChart })),
);

function playTone(frequency: number, enabled: boolean): void {
  if (!enabled) return;
  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = frequency;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // Ignore audio errors when autoplay is blocked
  }
}

export function HostGamePage() {
  const { pin = '' } = useParams<{ pin: string }>();
  const [state, dispatch] = useReducer(hostGameReducer, initialHostGameState);
  const [commandError, setCommandError] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const socketRef = useRef<ReturnType<typeof createArenaSocket> | null>(null);
  const soundRef = useRef(soundEnabled);

  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const socket = createArenaSocket();
    socketRef.current = socket;

    const connectHost = async () => {
      try {
        const res = await emitWithAck<SocketCommandAck<HostSnapshot>>(socket, 'host:connect', {
          pin,
        });
        if (!res.ok || !res.data) {
          dispatch({
            type: 'CONNECTION_STATE',
            status: 'error',
            error: res.ok ? 'Empty host snapshot' : res.error.message,
          });
          return;
        }
        dispatch({ type: 'SNAPSHOT', snapshot: res.data });
      } catch (err) {
        dispatch({
          type: 'CONNECTION_STATE',
          status: 'error',
          error: err instanceof Error ? err.message : 'Unable to connect host session',
        });
      }
    };

    socket.on('connect', () => {
      void connectHost();
    });

    socket.on('disconnect', () => {
      dispatch({ type: 'CONNECTION_STATE', status: 'reconnecting' });
    });

    socket.on('lobby:players', (payload: LobbyPlayersEvent) => {
      dispatch({ type: 'LOBBY_PLAYERS', payload });
    });
    socket.on('answer:count', (payload: AnswerCountEvent) => {
      dispatch({ type: 'ANSWER_COUNT', payload });
    });
    socket.on('question:show', (payload: QuestionShowPayload) => {
      playTone(520, soundRef.current);
      dispatch({ type: 'QUESTION_SHOW', payload });
    });
    socket.on('question:reveal', (payload: QuestionRevealPayload) => {
      playTone(680, soundRef.current);
      dispatch({ type: 'QUESTION_REVEAL', payload });
    });
    socket.on('leaderboard', (payload: LeaderboardPayload) => {
      dispatch({ type: 'LEADERBOARD', payload });
    });
    socket.on('game:podium', (payload: GamePodiumPayload) => {
      playTone(880, soundRef.current);
      dispatch({ type: 'GAME_PODIUM', payload });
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
    socket.on('game:checkpoint_status', (payload: CheckpointStatusPayload) => {
      dispatch({ type: 'CHECKPOINT_STATUS', payload });
    });
    socket.on('game:settings_updated', (payload: GameSettingsUpdatedPayload) => {
      dispatch({ type: 'SETTINGS_UPDATED', payload });
    });

    socket.connect();

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [pin]);

  const sendCommand = useCallback(
    async (event: string, payload: Record<string, unknown> = {}) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        setCommandError('Host connection is reconnecting. Please wait a moment and retry.');
        return;
      }
      setIsBusy(true);
      setCommandError('');
      try {
        const ack = await emitWithAck<SocketCommandAck>(socket, event, {
          expectedVersion: state.stateVersion,
          ...payload,
        });
        if (!ack.ok) {
          setCommandError(ack.error.message);
        } else if (event === 'host:lock' && ack.data) {
          dispatch({
            type: 'LOCK_UPDATED',
            locked: Boolean(ack.data.locked),
            stateVersion: Number(ack.data.stateVersion ?? state.stateVersion),
          });
        }
      } catch (err) {
        setCommandError(err instanceof Error ? err.message : 'Command failed');
      } finally {
        setIsBusy(false);
      }
    },
    [state.stateVersion],
  );

  if (state.connectionState === 'connecting') {
    return (
      <main className="page-shell">
        <LoadingState message={`Connecting host projector to PIN ${pin}...`} />
      </main>
    );
  }

  if (state.connectionState === 'error') {
    return (
      <main className="page-shell">
        <ErrorBanner
          message={state.connectionError ?? 'Unable to connect to live game'}
          action={
            <Link to="/host/quizzes" className="btn btn-primary btn-sm">
              Back to My Quizzes
            </Link>
          }
        />
      </main>
    );
  }

  return (
    <div className={`page-shell projector-shell ${reducedMotion ? 'reduced-motion' : ''}`}>
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/" className="brand">
            QuizPulse
          </Link>
          <Link to="/host/quizzes" className="btn btn-secondary btn-sm">
            ← My Quizzes
          </Link>
          <span className="user-pill">PIN: {state.pin}</span>
          <span className="badge badge-muted">Phase: {state.phase}</span>
        </div>
        <div className="topbar-actions">
          {state.connectionState === 'reconnecting' && (
            <span className="badge badge-warn">Reconnecting...</span>
          )}
          {state.checkpointStatus?.status === 'SAVING' && (
            <span className="badge">Saving round...</span>
          )}
        </div>
      </header>

      <HostControls
        phase={state.phase}
        paused={state.paused}
        locked={state.locked}
        autoAdvance={state.autoAdvance}
        showCorrectOption={state.showCorrectOption}
        showLeaderboardAfterEachQuestion={state.showLeaderboardAfterEachQuestion}
        connectedPlayers={state.connectedPlayers}
        currentIndex={state.currentIndex}
        totalQuestions={state.totalQuestions}
        checkpointStatus={state.checkpointStatus}
        soundEnabled={soundEnabled}
        reducedMotion={reducedMotion}
        isBusy={isBusy}
        onStart={() => void sendCommand('host:start')}
        onSkip={() => void sendCommand('host:skip')}
        onNext={() => void sendCommand('host:next')}
        onResume={() => void sendCommand('host:resume')}
        onRetryCheckpoint={() => void sendCommand('host:retry_checkpoint')}
        onToggleLock={() => void sendCommand('host:lock', { locked: !state.locked })}
        onToggleAutoAdvance={() =>
          void sendCommand('host:update_settings', { autoAdvance: !state.autoAdvance })
        }
        onToggleShowCorrectOption={() =>
          void sendCommand('host:update_settings', {
            showCorrectOption: !state.showCorrectOption,
          })
        }
        onToggleShowLeaderboard={() =>
          void sendCommand('host:update_settings', {
            showLeaderboardAfterEachQuestion: !state.showLeaderboardAfterEachQuestion,
          })
        }
        onEnd={() => void sendCommand('host:end')}
        onToggleSound={() => setSoundEnabled((v) => !v)}
        onToggleReducedMotion={() => setReducedMotion((v) => !v)}
      />

      {commandError && <ErrorBanner message={commandError} />}

      {state.checkpointStatus?.status === 'ERROR' && (
        <ErrorBanner
          message={`Round checkpoint save failed: ${state.checkpointStatus.errorMessage ?? 'Database error'}`}
          action={
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isBusy}
              onClick={() => void sendCommand('host:retry_checkpoint')}
            >
              Retry Save
            </button>
          }
        />
      )}

      {state.paused && (
        <div className="info-banner" role="status">
          <div>
            <strong>Game Paused</strong> ({state.pauseReason ?? 'HOST_DISCONNECTED'}) — Remaining:{' '}
            {Math.ceil(state.pausedRemainingMs / 1000)}s. Click <strong>Resume Game</strong> to
            continue.
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isBusy}
            onClick={() => void sendCommand('host:resume')}
          >
            Resume Game
          </button>
        </div>
      )}

      {state.phase === 'LOBBY' && (
        <Lobby
          pin={state.pin}
          quizTitle={state.quizTitle}
          totalQuestions={state.totalQuestions}
          locked={state.locked}
          autoAdvance={state.autoAdvance}
          showCorrectOption={state.showCorrectOption}
          showLeaderboardAfterEachQuestion={state.showLeaderboardAfterEachQuestion}
          players={state.players}
          connectedCount={state.connectedPlayers}
          isBusy={isBusy}
          onStart={() => void sendCommand('host:start')}
          onToggleLock={() => void sendCommand('host:lock', { locked: !state.locked })}
          onToggleAutoAdvance={() =>
            void sendCommand('host:update_settings', { autoAdvance: !state.autoAdvance })
          }
          onToggleShowCorrectOption={() =>
            void sendCommand('host:update_settings', {
              showCorrectOption: !state.showCorrectOption,
            })
          }
          onToggleShowLeaderboard={() =>
            void sendCommand('host:update_settings', {
              showLeaderboardAfterEachQuestion: !state.showLeaderboardAfterEachQuestion,
            })
          }
          onKick={(playerId) => void sendCommand('host:kick', { playerId })}
          onRename={(playerId, nickname) => void sendCommand('host:rename', { playerId, nickname })}
        />
      )}

      {state.phase === 'QUESTION' && state.currentQuestion && (
        <main className="projector-question card">
          <div className="projector-q-top">
            <div>
              <span className="badge">
                Question {state.currentQuestion.index + 1} of {state.currentQuestion.total}
              </span>
              {state.currentQuestion.multiplier === 2 && (
                <span className="badge badge-warn">2x Double Points</span>
              )}
              {state.currentQuestion.type === 'POLL' && (
                <span className="badge badge-muted">Poll · 0 pts</span>
              )}
            </div>

            <TimerRing
              deadlineAt={state.currentQuestion.deadlineAt}
              totalSec={state.currentQuestion.timeLimitSec}
              serverOffsetMs={state.serverOffsetMs}
              paused={state.paused}
              pausedRemainingMs={state.pausedRemainingMs}
              size={96}
            />

            <div className="answer-counter-pill" aria-label="Answers submitted">
              <span>Answers In</span>
              <strong>
                {state.answeredCount}/{state.eligibleCount}
              </strong>
            </div>
          </div>

          <h1 className="projector-question-text">{state.currentQuestion.text}</h1>

          {state.currentQuestion.imageUrl && (
            <div className="projector-image-wrap">
              <img
                className="projector-image"
                src={state.currentQuestion.imageUrl}
                alt="Question illustration"
              />
            </div>
          )}

          {state.currentQuestion.type === 'TYPED_ANSWER' ? (
            <p className="typed-prompt-banner">
              Players are typing their answers on their devices...
            </p>
          ) : (
            <div className="options-grid-2col">
              {state.currentQuestion.options.map((opt, idx) => (
                <AnswerButton
                  key={opt.id}
                  index={idx}
                  text={opt.text}
                  disabled
                  onClick={() => {}}
                />
              ))}
            </div>
          )}
        </main>
      )}

      {state.phase === 'REVEAL' && state.reveal && (
        <main className="stack-main">
          {state.currentQuestion && (
            <div className="card">
              <span className="badge">
                Question {state.currentQuestion.index + 1} of {state.currentQuestion.total}
              </span>
              <h1 className="projector-question-text">{state.currentQuestion.text}</h1>
            </div>
          )}
          <Suspense fallback={<LoadingState message="Loading response chart..." />}>
            <LazyRevealChart reveal={state.reveal} />
          </Suspense>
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
          {state.podium && (
            <Podium
              entries={state.podium.entries}
              totalPlayers={state.podium.totalPlayers}
              quizTitle={state.podium.quizTitle ?? state.quizTitle}
              quizReview={state.podium.quizReview}
            />
          )}
          <section className="card">
            <h1 className="page-title">
              {state.phase === 'PODIUM' ? 'Game Complete!' : 'Game Ended'}
            </h1>
            <p className="page-subtitle">
              {state.partialReport
                ? `Ended early (${state.endReason ?? 'INTERRUPTED'}) — completed rounds saved for partial report.`
                : 'All completed round results are saved.'}
            </p>
            <div className="button-row">
              <Link to="/host/quizzes" className="btn btn-primary">
                Back to My Quizzes
              </Link>
              {state.gameId && (
                <Link to={`/host/reports/${state.gameId}`} className="btn btn-secondary">
                  View Report
                </Link>
              )}
            </div>
          </section>
        </main>
      )}
    </div>
  );
}

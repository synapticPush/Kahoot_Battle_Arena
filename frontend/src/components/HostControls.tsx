import { useState } from 'react';
import type { CheckpointStatusPayload, GamePhase } from '@ps04/contracts';

interface HostControlsProps {
  phase: GamePhase;
  paused: boolean;
  locked: boolean;
  autoAdvance: boolean;
  showCorrectOption: boolean;
  showLeaderboardAfterEachQuestion: boolean;
  connectedPlayers: number;
  currentIndex: number;
  totalQuestions: number;
  checkpointStatus: CheckpointStatusPayload | null;
  soundEnabled: boolean;
  reducedMotion: boolean;
  isBusy: boolean;
  onStart: () => void;
  onSkip: () => void;
  onNext: () => void;
  onResume: () => void;
  onRetryCheckpoint: () => void;
  onToggleLock: () => void;
  onToggleAutoAdvance: () => void;
  onToggleShowCorrectOption: () => void;
  onToggleShowLeaderboard: () => void;
  onEnd: () => void;
  onToggleSound: () => void;
  onToggleReducedMotion: () => void;
}

export function HostControls({
  phase,
  paused,
  locked,
  autoAdvance,
  showCorrectOption,
  showLeaderboardAfterEachQuestion,
  connectedPlayers,
  currentIndex,
  totalQuestions,
  checkpointStatus,
  soundEnabled,
  reducedMotion,
  isBusy,
  onStart,
  onSkip,
  onNext,
  onResume,
  onRetryCheckpoint,
  onToggleLock,
  onToggleAutoAdvance,
  onToggleShowCorrectOption,
  onToggleShowLeaderboard,
  onEnd,
  onToggleSound,
  onToggleReducedMotion,
}: HostControlsProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const checkpointBlocked =
    checkpointStatus?.status === 'ERROR' || checkpointStatus?.status === 'SAVING';
  const isLastQuestion = currentIndex >= totalQuestions - 1;

  return (
    <div className="host-controls-bar card" role="toolbar" aria-label="Host game controls">
      <div className="host-controls-primary">
        {phase === 'LOBBY' && (
          <button
            type="button"
            className="btn btn-arcade-green btn-sm"
            disabled={connectedPlayers < 1 || isBusy}
            title={
              connectedPlayers < 1 ? 'At least 1 connected player is required to start' : undefined
            }
            onClick={onStart}
          >
            Start Game
          </button>
        )}

        {paused && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isBusy}
            onClick={onResume}
          >
            Resume Game
          </button>
        )}

        {phase === 'QUESTION' && !paused && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={onSkip}
          >
            Skip Question
          </button>
        )}

        {(phase === 'REVEAL' || phase === 'LEADERBOARD' || phase === 'PODIUM') && !paused && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={isBusy || checkpointBlocked}
            onClick={onNext}
          >
            {phase === 'REVEAL'
              ? isLastQuestion
                ? 'Show Podium'
                : showLeaderboardAfterEachQuestion
                  ? 'Show Leaderboard'
                  : 'Next Question'
              : phase === 'LEADERBOARD'
                ? 'Next Question'
                : 'Finish Game'}
          </button>
        )}

        {checkpointStatus?.status === 'ERROR' && (
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={isBusy}
            onClick={onRetryCheckpoint}
          >
            Retry Save
          </button>
        )}

        {phase !== 'ENDED' && phase !== 'PODIUM' && (
          <button type="button" className="btn btn-danger btn-sm" disabled={isBusy} onClick={onEnd}>
            End Game
          </button>
        )}

        {phase !== 'LOBBY' && phase !== 'ENDED' && phase !== 'PODIUM' && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((prev) => !prev)}
          >
            {settingsOpen ? 'Hide Quiz Settings' : 'Show Quiz Settings'}
          </button>
        )}
      </div>

      {settingsOpen && phase !== 'LOBBY' && phase !== 'ENDED' && phase !== 'PODIUM' && (
        <div className="host-settings-vertical-drawer" aria-label="Quiz Settings">
          <div className="q-list-header">
            <span className="host-settings-label">Quiz Settings</span>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => setSettingsOpen(false)}
            >
              Hide
            </button>
          </div>
          <div className="quiz-settings-vertical">
            <button
              type="button"
              className={`toggle-switch-btn toggle-row-btn ${autoAdvance ? 'toggle-on' : 'toggle-off'}`}
              aria-pressed={autoAdvance}
              disabled={isBusy}
              onClick={onToggleAutoAdvance}
            >
              <span>Auto-Advance Questions</span>
              <strong>{autoAdvance ? 'ON' : 'OFF'}</strong>
            </button>
            <button
              type="button"
              className={`toggle-switch-btn toggle-row-btn ${showCorrectOption ? 'toggle-on' : 'toggle-off'}`}
              aria-pressed={showCorrectOption}
              disabled={isBusy}
              onClick={onToggleShowCorrectOption}
            >
              <span>Show Correct Answer to Players</span>
              <strong>{showCorrectOption ? 'ON' : 'OFF'}</strong>
            </button>
            <button
              type="button"
              className={`toggle-switch-btn toggle-row-btn ${showLeaderboardAfterEachQuestion ? 'toggle-on' : 'toggle-off'}`}
              aria-pressed={showLeaderboardAfterEachQuestion}
              disabled={isBusy}
              onClick={onToggleShowLeaderboard}
            >
              <span>Show Leaderboard After Question</span>
              <strong>{showLeaderboardAfterEachQuestion ? 'ON' : 'OFF'}</strong>
            </button>
            <button
              type="button"
              className={`toggle-switch-btn toggle-row-btn ${!locked ? 'toggle-on' : 'toggle-off'}`}
              aria-pressed={!locked}
              disabled={isBusy}
              onClick={onToggleLock}
            >
              <span>Allow Late Join / Lobby Access</span>
              <strong>{locked ? 'LOCKED' : 'OPEN'}</strong>
            </button>
          </div>
        </div>
      )}

      <div className="host-controls-prefs">
        <button type="button" className="btn btn-secondary btn-xs" onClick={onToggleSound}>
          Sound: {soundEnabled ? 'On' : 'Off'}
        </button>
        <button type="button" className="btn btn-secondary btn-xs" onClick={onToggleReducedMotion}>
          Motion: {reducedMotion ? 'Reduced' : 'Normal'}
        </button>
      </div>
    </div>
  );
}

import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import type { LobbyPlayerSummary } from '@ps04/contracts';

interface LobbyProps {
  pin: string;
  quizTitle: string;
  totalQuestions: number;
  locked: boolean;
  autoAdvance: boolean;
  showCorrectOption: boolean;
  showLeaderboardAfterEachQuestion: boolean;
  players: LobbyPlayerSummary[];
  connectedCount: number;
  onStart: () => void;
  onToggleLock: () => void;
  onToggleAutoAdvance: () => void;
  onToggleShowCorrectOption: () => void;
  onToggleShowLeaderboard: () => void;
  onKick: (playerId: string) => void;
  onRename: (playerId: string, nickname: string) => void;
  isBusy?: boolean;
}

const AVATAR_STYLES = [
  { bg: '#e21b3c', emoji: '🦊' },
  { bg: '#1368ce', emoji: '🚀' },
  { bg: '#d89e00', emoji: '⚡' },
  { bg: '#26890c', emoji: '🐉' },
  { bg: '#7c3aed', emoji: '👾' },
  { bg: '#db2777', emoji: '🔥' },
  { bg: '#0891b2', emoji: '🦈' },
  { bg: '#ea580c', emoji: '🐯' },
];

function getAvatarForNickname(nickname: string) {
  let hash = 0;
  for (let i = 0; i < nickname.length; i += 1) {
    hash = (hash * 31 + nickname.charCodeAt(i)) >>> 0;
  }
  return AVATAR_STYLES[hash % AVATAR_STYLES.length]!;
}

export function Lobby({
  pin,
  quizTitle,
  totalQuestions,
  locked,
  autoAdvance,
  showCorrectOption,
  showLeaderboardAfterEachQuestion,
  players,
  connectedCount,
  onStart,
  onToggleLock,
  onToggleAutoAdvance,
  onToggleShowCorrectOption,
  onToggleShowLeaderboard,
  onKick,
  onRename,
  isBusy = false,
}: LobbyProps) {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [copiedPin, setCopiedPin] = useState(false);

  const joinUrl = `${window.location.origin}/join/${pin}`;

  async function handleCopyPin() {
    try {
      await navigator.clipboard.writeText(pin);
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted browser contexts.
    }
  }

  return (
    <section className="projector-lobby">
      <div className="lobby-hero-grid card">
        <div className="lobby-join-info">
          <span className="badge">{totalQuestions} Questions</span>
          <h1 className="projector-title">{quizTitle}</h1>
          <p className="page-subtitle">
            Join at <code>{joinUrl}</code> with PIN:
          </p>
          <div className="stadium-pin-banner">
            <div className="projector-pin" aria-label={`Game PIN ${pin}`}>
              {pin}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleCopyPin()}
            >
              {copiedPin ? 'Copied!' : 'Copy PIN'}
            </button>
          </div>

          <div className="button-row">
            <button
              type="button"
              className="btn btn-arcade-green btn-lg"
              disabled={connectedCount < 1 || isBusy}
              title={
                connectedCount < 1 ? 'At least 1 connected player is required to start' : undefined
              }
              onClick={onStart}
            >
              Start Game ({connectedCount} Ready)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-lg"
              disabled={isBusy}
              onClick={onToggleLock}
            >
              {locked ? 'Unlock Lobby' : 'Lock Lobby'}
            </button>
          </div>
          {connectedCount < 1 && (
            <p className="muted-note" style={{ marginTop: '0.55rem' }}>
              Waiting for at least 1 connected player to join with PIN {pin} before starting.
            </p>
          )}
        </div>

        <div className="qr-box projector-qr">
          <QRCodeSVG value={joinUrl} size={184} />
        </div>
      </div>

      <section className="card host-settings-card" aria-label="Host Game Controls">
        <div className="q-list-header">
          <div>
            <h2 className="section-heading">Host Game Controls</h2>
            <p className="muted-note">
              Configure round pacing and whether players see correct answers after each question.
            </p>
          </div>
        </div>
        <div className="host-settings-grid">
          <button
            type="button"
            className={`toggle-switch-btn ${autoAdvance ? 'toggle-on' : 'toggle-off'}`}
            aria-pressed={autoAdvance}
            disabled={isBusy}
            onClick={onToggleAutoAdvance}
          >
            Auto-Advance Questions: <strong>{autoAdvance ? 'ON' : 'OFF'}</strong>
          </button>
          <button
            type="button"
            className={`toggle-switch-btn ${showCorrectOption ? 'toggle-on' : 'toggle-off'}`}
            aria-pressed={showCorrectOption}
            disabled={isBusy}
            onClick={onToggleShowCorrectOption}
          >
            Show Correct Answer to Players: <strong>{showCorrectOption ? 'ON' : 'OFF'}</strong>
          </button>
          <button
            type="button"
            className={`toggle-switch-btn ${showLeaderboardAfterEachQuestion ? 'toggle-on' : 'toggle-off'}`}
            aria-pressed={showLeaderboardAfterEachQuestion}
            disabled={isBusy}
            onClick={onToggleShowLeaderboard}
          >
            Show Leaderboard After Question:{' '}
            <strong>{showLeaderboardAfterEachQuestion ? 'ON' : 'OFF'}</strong>
          </button>
          <button
            type="button"
            className={`toggle-switch-btn ${locked ? 'toggle-on' : 'toggle-off'}`}
            aria-pressed={locked}
            disabled={isBusy}
            onClick={onToggleLock}
          >
            Lobby Lock: <strong>{locked ? 'ON' : 'OFF'}</strong>
          </button>
        </div>
      </section>

      <section className="card">
        <div className="q-list-header">
          <h2 className="section-heading">
            Lobby Players ({connectedCount} connected / {players.length} admitted)
          </h2>
          {locked && <span className="badge badge-warn">Lobby Locked</span>}
        </div>

        {players.length === 0 ? (
          <p className="muted-note">Waiting for players to join with PIN {pin}...</p>
        ) : (
          <ul className="roster-grid">
            {players.map((player) => {
              const avatar = getAvatarForNickname(player.nickname);
              return (
                <motion.li
                  key={player.playerId}
                  layout
                  initial={{ scale: 0.84, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                  className={`roster-chip ${renamingId === player.playerId ? 'roster-chip-editing' : ''}`}
                >
                  <div className="roster-chip-main">
                    <span
                      className="player-avatar"
                      style={{ backgroundColor: avatar.bg }}
                      aria-hidden="true"
                    >
                      {avatar.emoji}
                    </span>
                    <span
                      className={`presence-dot ${player.connected ? 'presence-on' : 'presence-off'}`}
                      title={player.connected ? 'Connected' : 'Disconnected'}
                    />
                    {renamingId === player.playerId ? (
                      <form
                        className="rename-inline"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (draftName.trim().length >= 2) {
                            onRename(player.playerId, draftName.trim());
                            setRenamingId(null);
                          }
                        }}
                      >
                        <input
                          type="text"
                          className="input rename-inline-input"
                          maxLength={15}
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          aria-label="New nickname"
                        />
                        <div className="rename-inline-actions">
                          <button type="submit" className="btn btn-primary btn-xs">
                            Save
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => setRenamingId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <strong>{player.nickname}</strong>
                    )}
                  </div>

                  {renamingId !== player.playerId && (
                    <div className="roster-chip-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        onClick={() => {
                          setRenamingId(player.playerId);
                          setDraftName(player.nickname);
                        }}
                      >
                        Rename
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-xs"
                        onClick={() => onKick(player.playerId)}
                      >
                        Kick
                      </button>
                    </div>
                  )}
                </motion.li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}

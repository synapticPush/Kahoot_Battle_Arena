import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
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
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const baseJoinUrl = `${origin}/join`;
  const joinUrl = `${origin}/join/${pin}`;

  useEffect(() => {
    if (!qrModalOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setQrModalOpen(false);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [qrModalOpen]);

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
          <div className="lobby-public-badges">
            <span className="badge">{totalQuestions} Questions</span>
            <span className="badge badge-muted">
              {connectedCount} connected · {players.length} joined
            </span>
            {locked && <span className="badge badge-warn">Lobby Locked</span>}
          </div>
          <h1 className="projector-title">{quizTitle}</h1>
          <p className="page-subtitle">
            Join at <code>{baseJoinUrl}</code> with Game PIN:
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
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((prev) => !prev)}
            >
              {settingsOpen ? 'Hide Quiz Settings' : 'Show Quiz Settings'}
            </button>
          </div>
          {connectedCount < 1 && (
            <p className="muted-note" style={{ marginTop: '0.55rem' }}>
              Waiting for at least 1 connected player to join with PIN {pin} before starting.
            </p>
          )}
        </div>

        <div className="lobby-qr-column">
          <div className="qr-box projector-qr">
            <QRCodeSVG value={joinUrl} size={184} />
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm qr-expand-btn"
            onClick={() => setQrModalOpen(true)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 3h6v6" />
              <path d="M9 21H3v-6" />
              <path d="M21 3l-7 7" />
              <path d="M3 21l7-7" />
            </svg>
            Expand QR / Projector View
          </button>
        </div>
      </div>

      {settingsOpen && (
        <section className="card quiz-settings-drawer" aria-label="Quiz Settings">
          <div className="q-list-header">
            <div>
              <h2 className="section-heading">Quiz Settings</h2>
              <p className="muted-note">
                Projector-private controls: pacing, answer visibility, late-join access, and player
                management.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => setSettingsOpen(false)}
            >
              Hide Settings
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
              <span>Show Leaderboard After Each Question</span>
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

          <div className="settings-manage-players">
            <h3 className="section-heading" style={{ fontSize: '1rem' }}>
              Kick / Manage Players ({players.length})
            </h3>
            {players.length === 0 ? (
              <p className="muted-note">No players have joined yet.</p>
            ) : (
              <ul className="settings-player-manage-list">
                {players.map((player) => (
                  <li key={player.playerId} className="settings-manage-row">
                    <div className="settings-manage-identity">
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
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      <section className="card">
        <div className="q-list-header">
          <h2 className="section-heading">
            Joined Players ({connectedCount} connected / {players.length} joined)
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
                  className="roster-chip"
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
                    <strong>{player.nickname}</strong>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        )}
      </section>

      {qrModalOpen && (
        <div
          className="qr-projector-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Projector QR Join Modal"
          onClick={() => setQrModalOpen(false)}
        >
          <div className="card qr-projector-modal" onClick={(e) => e.stopPropagation()}>
            <div className="q-list-header" style={{ width: '100%' }}>
              <span className="badge badge-ok">{connectedCount} Joined Live</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setQrModalOpen(false)}
              >
                Close (Esc)
              </button>
            </div>

            <div className="qr-quiet-zone">
              <QRCodeSVG value={joinUrl} size={352} />
            </div>

            <div className="qr-projector-meta">
              <div className="qr-projector-pin-label">GAME PIN</div>
              <div className="projector-pin qr-projector-pin">{pin}</div>
              <p className="page-subtitle" style={{ margin: '0.25rem 0 0' }}>
                Scan QR or go to <strong>{baseJoinUrl}</strong>
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

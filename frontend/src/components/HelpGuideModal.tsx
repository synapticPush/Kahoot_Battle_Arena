import { useEffect, useMemo, useState } from 'react';

interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
}

type GuideTab = 'scoring' | 'host' | 'player' | 'shortcuts';

const GUIDE_TABS: ReadonlyArray<{ id: GuideTab; label: string }> = [
  { id: 'scoring', label: 'How Scoring Works' },
  { id: 'host', label: 'Host Controls Guide' },
  { id: 'player', label: 'Player Tips & Reconnect' },
  { id: 'shortcuts', label: 'Keyboard Shortcuts' },
];

const KEYBOARD_SHORTCUTS: ReadonlyArray<{
  keys: string[];
  context: string;
  action: string;
}> = [
  {
    keys: ['1', '2', '3', '4'],
    context: 'Player View',
    action: 'Highlight or quickly select option tiles A–D when focused on answer grid',
  },
  {
    keys: ['Enter'],
    context: 'Join / Short Answer',
    action: 'Submit 6-digit Game PIN, nickname, or typed answer response',
  },
  {
    keys: ['Tab'],
    context: 'All Screens',
    action: 'Move crisp high-contrast yellow focus ring across interactive buttons',
  },
  {
    keys: ['Shift', 'Tab'],
    context: 'All Screens',
    action: 'Step backward through controls, form inputs, and drawer toggles',
  },
  {
    keys: ['Space'],
    context: 'Host / Builder',
    action: 'Toggle ON/OFF Host Game Control switches and question checkboxes',
  },
  {
    keys: ['Esc'],
    context: 'Modals',
    action: 'Close Starter Templates or Arena Guide modal immediately',
  },
];

function computePreviewPoints(params: {
  responseSec: number;
  timeLimitSec: number;
  streak: number;
  multiplier: 0 | 1 | 2;
}): { basePoints: number; streakBonus: number; total: number } {
  if (params.multiplier === 0) {
    return { basePoints: 0, streakBonus: 0, total: 0 };
  }
  const responseMs = Math.min(params.timeLimitSec * 1000, Math.max(0, params.responseSec * 1000));
  const limitMs = params.timeLimitSec * 1000;
  const rawBase = Math.round(1000 * (1 - responseMs / (limitMs * 2)));
  const clampedBase = Math.max(500, Math.min(1000, rawBase));
  const basePoints = clampedBase * params.multiplier;
  const streakBonus = params.streak >= 2 ? Math.min((params.streak - 1) * 100, 500) : 0;
  return {
    basePoints,
    streakBonus,
    total: basePoints + streakBonus,
  };
}

export function HelpGuideModal({ open, onClose }: HelpGuideModalProps) {
  const [activeTab, setActiveTab] = useState<GuideTab>('scoring');
  const [responseSec, setResponseSec] = useState(4.2);
  const [streak, setStreak] = useState(3);
  const [multiplier, setMultiplier] = useState<0 | 1 | 2>(1);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const previewScore = useMemo(
    () =>
      computePreviewPoints({
        responseSec,
        timeLimitSec: 20,
        streak,
        multiplier,
      }),
    [responseSec, streak, multiplier],
  );

  if (!open) return null;

  return (
    <div
      className="template-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="QuizPulse Arena Guide"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="guide-modal-panel card">
        <div className="q-list-header">
          <div>
            <span className="badge">QuizPulse Handbook</span>
            <h2 className="page-title">Arena Guide &amp; Shortcuts</h2>
            <p className="muted-note">
              Scoring mechanics, live host switches, reconnect resilience, and quick keys.
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="guide-tabs" role="tablist" aria-label="Guide sections">
          {GUIDE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`btn btn-sm ${activeTab === tab.id ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'scoring' && (
          <div className="guide-section-stack">
            <div className="score-simulator-card">
              <div className="q-list-header">
                <div>
                  <h3 className="section-heading">Interactive Score Simulator (20s Round)</h3>
                  <p className="muted-note">
                    Fast answers earn up to 1,000 base points plus up to 500 streak bonus.
                  </p>
                </div>
                <span className="badge badge-streak">+{previewScore.total} pts</span>
              </div>

              <div className="score-sim-controls">
                <label className="field">
                  <span className="field-label">
                    Answer Speed: <strong>{responseSec.toFixed(1)}s</strong> / 20s
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={0.2}
                    value={responseSec}
                    onChange={(e) => setResponseSec(Number(e.target.value))}
                  />
                </label>

                <label className="field">
                  <span className="field-label">
                    Consecutive Correct Streak: <strong>{streak}x</strong>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={7}
                    step={1}
                    value={streak}
                    onChange={(e) => setStreak(Number(e.target.value))}
                  />
                </label>

                <div className="field">
                  <span className="field-label">Point Mode</span>
                  <div className="button-row">
                    <button
                      type="button"
                      className={`btn btn-xs ${multiplier === 1 ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setMultiplier(1)}
                    >
                      1x Standard
                    </button>
                    <button
                      type="button"
                      className={`btn btn-xs ${multiplier === 2 ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setMultiplier(2)}
                    >
                      2x Double
                    </button>
                    <button
                      type="button"
                      className={`btn btn-xs ${multiplier === 0 ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => setMultiplier(0)}
                    >
                      Poll (0x)
                    </button>
                  </div>
                </div>
              </div>

              <div className="summary-grid">
                <div className="summary-stat">
                  <span className="field-label">Base Points</span>
                  <strong className="summary-value">{previewScore.basePoints}</strong>
                </div>
                <div className="summary-stat">
                  <span className="field-label">Streak Bonus</span>
                  <strong className="summary-value">+{previewScore.streakBonus}</strong>
                </div>
                <div className="summary-stat">
                  <span className="field-label">Round Total</span>
                  <strong className="summary-value">{previewScore.total}</strong>
                </div>
              </div>
            </div>

            <div className="guide-cards-grid">
              <article className="guide-info-card">
                <span className="badge">RTT Fairness</span>
                <h4>Network Latency Deduction</h4>
                <p>
                  QuizPulse measures median WebSocket ping per player and deducts half-RTT (capped
                  at 250ms) plus a 500ms server grace buffer.
                </p>
              </article>
              <article className="guide-info-card">
                <span className="badge badge-ok">Multi-Select</span>
                <h4>Partial Credit Rules</h4>
                <p>
                  Selecting a subset of correct options without wrong picks earns proportional
                  points; selecting any wrong option awards 0.
                </p>
              </article>
              <article className="guide-info-card">
                <span className="badge badge-muted">Polls</span>
                <h4>Streak-Neutral Surveys</h4>
                <p>
                  Opinion polls record live distribution bars on the host screen without resetting
                  player streaks or awarding points.
                </p>
              </article>
            </div>
          </div>
        )}

        {activeTab === 'host' && (
          <div className="guide-cards-grid">
            <article className="guide-info-card">
              <span className="badge">Step 1 · Lobby</span>
              <h4>PIN, QR Code &amp; Roster</h4>
              <p>
                Project the 6-digit PIN banner or QR code. Rename inappropriate nicknames or kick
                disruptive players before clicking <strong>Start Game</strong>.
              </p>
            </article>
            <article className="guide-info-card">
              <span className="badge badge-ok">Auto-Advance</span>
              <h4>Hands-Free vs Manual Pacing</h4>
              <p>
                Turn <strong>Auto-Advance ON</strong> for automatic 5-second transitions after
                Reveal and Leaderboard, or <strong>OFF</strong> to pause for class discussion.
              </p>
            </article>
            <article className="guide-info-card">
              <span className="badge badge-warn">Show Correct Answer</span>
              <h4>Exam vs Arcade Reveal</h4>
              <p>
                Disable <strong>Show Correct Answer to Players</strong> when running graded checks
                so student screens only show <em>Answer Submitted / Locked</em>.
              </p>
            </article>
            <article className="guide-info-card">
              <span className="badge badge-muted">Recovery</span>
              <h4>60s Disconnect Protection</h4>
              <p>
                If the host tab drops mid-question, the timer freezes for up to 60 seconds and
                resumes cleanly once the host reconnects.
              </p>
            </article>
          </div>
        )}

        {activeTab === 'player' && (
          <div className="guide-cards-grid">
            <article className="guide-info-card">
              <span className="badge">Zero Account Join</span>
              <h4>Join with PIN or QR</h4>
              <p>
                Players enter the 6-digit PIN and a 2–15 character nickname—no login or password
                needed. Duplicate nicknames are blocked atomically.
              </p>
            </article>
            <article className="guide-info-card">
              <span className="badge badge-ok">Auto Reconnect</span>
              <h4>Browser Refresh Recovery</h4>
              <p>
                Your hashed player session is saved per Game ID in <code>localStorage</code>.
                Reloading mid-round restores your score, streak, and locked answer.
              </p>
            </article>
            <article className="guide-info-card">
              <span className="badge badge-streak">Duplicate Safe</span>
              <h4>First Submission Locks</h4>
              <p>
                Answers lock once acknowledged by the server; identical network retries are treated
                idempotently without overwriting scores.
              </p>
            </article>
            <article className="guide-info-card">
              <span className="badge badge-muted">Mobile Ergonomics</span>
              <h4>Color + Shape Accessibility</h4>
              <p>
                Every answer tile pairs distinct high-contrast hues with geometric shapes (Triangle,
                Diamond, Circle, Square) sized for 360px phones.
              </p>
            </article>
          </div>
        )}

        {activeTab === 'shortcuts' && (
          <div className="shortcut-grid" role="list" aria-label="Keyboard shortcuts">
            {KEYBOARD_SHORTCUTS.map((item) => (
              <div key={item.action} className="shortcut-row" role="listitem">
                <div className="shortcut-keys">
                  {item.keys.map((k) => (
                    <kbd key={k} className="kbd-chip">
                      {k}
                    </kbd>
                  ))}
                </div>
                <div className="shortcut-meta">
                  <span className="badge badge-muted">{item.context}</span>
                  <p className="shortcut-action">{item.action}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

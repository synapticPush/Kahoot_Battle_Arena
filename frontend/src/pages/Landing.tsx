import { useQuery } from '@tanstack/react-query';
import { Suspense, lazy, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GAME_PIN_REGEX } from '@ps04/contracts';
import { fetchHealthLive, fetchHealthReady } from '../lib/api';
import { useAuth, useLogoutMutation } from '../lib/auth';

const LazyHelpGuideModal = lazy(() =>
  import('../components/HelpGuideModal').then((m) => ({ default: m.HelpGuideModal })),
);
const LazyArenaBackdrop = lazy(() =>
  import('../components/3d/ArenaBackdrop').then((m) => ({ default: m.ArenaBackdrop })),
);

export function LandingPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const logout = useLogoutMutation();
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);

  const liveQuery = useQuery({
    queryKey: ['health', 'live'],
    queryFn: fetchHealthLive,
    retry: false,
  });

  const readyQuery = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: fetchHealthReady,
    retry: false,
  });

  function handlePinSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = pin.trim();
    if (!GAME_PIN_REGEX.test(trimmed)) {
      setPinError('Enter a valid 6-digit game PIN');
      return;
    }
    setPinError('');
    navigate(`/join/${trimmed}`);
  }

  return (
    <>
      <Suspense fallback={null}>
        <LazyArenaBackdrop />
      </Suspense>
      <div className="page-shell">
        <header className="topbar">
          <Link to="/" className="brand">
            QuizPulse
          </Link>
          <nav className="topbar-actions" aria-label="Host navigation">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setGuideOpen(true)}
            >
              Arena Guide
            </button>
            {user ? (
              <>
                <Link to="/host/quizzes" className="btn btn-primary btn-sm">
                  My Quizzes
                </Link>
                <Link to="/library" className="btn btn-secondary btn-sm">
                  Public Library
                </Link>
                {user.role === 'ADMIN' && (
                  <Link to="/admin" className="btn btn-secondary btn-sm">
                    Admin
                  </Link>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={logout.isPending}
                  onClick={() => logout.mutate()}
                >
                  Logout
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn btn-secondary btn-sm">
                  Host Login
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  Sign Up
                </Link>
              </>
            )}
          </nav>
        </header>

        <main className="landing-stage">
          <section className="card landing-hero-banner">
            <span className="hero-eyebrow">⚡ Live Arcade Quiz Arena</span>
            <h1 className="page-title">ENTER GAME PIN</h1>
            <p className="page-subtitle">
              Type the 6-digit arena code from your host&apos;s screen and jump straight in.
            </p>

            <form className="pin-form" onSubmit={handlePinSubmit} noValidate>
              <label className="field">
                <span className="field-label">6-Digit Game PIN</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  className="input input-pin"
                  placeholder="123456"
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </label>
              {pinError && (
                <p className="field-error" role="alert">
                  {pinError}
                </p>
              )}
              <button type="submit" className="btn btn-arcade-green btn-lg">
                PLAY!
              </button>
            </form>

            <div className="health-strip" aria-label="Backend status">
              <span className={`badge ${liveQuery.isSuccess ? 'badge-ok' : 'badge-muted'}`}>
                API: {liveQuery.isSuccess ? 'Live' : liveQuery.isPending ? 'Checking' : 'Offline'}
              </span>
              <span className={`badge ${readyQuery.isSuccess ? 'badge-ok' : 'badge-warn'}`}>
                DB:{' '}
                {readyQuery.isSuccess
                  ? 'Ready'
                  : readyQuery.isPending
                    ? 'Checking'
                    : 'Unavailable (503)'}
              </span>
            </div>
          </section>

          <section className="landing-modes-grid" aria-label="Arena game modes">
            <article className="card mode-card mode-card-host">
              <span className="mode-card-icon" aria-hidden="true">
                🎤
              </span>
              <h2 className="section-heading">Host a Quiz</h2>
              <p className="page-subtitle">
                Launch live PIN &amp; QR lobbies, control pacing, and reveal instant 3D podiums.
              </p>
              <div className="mode-card-cta">
                {user ? (
                  <Link to="/host/quizzes" className="btn btn-primary btn-sm">
                    Open Dashboard
                  </Link>
                ) : (
                  <Link to="/login" className="btn btn-primary btn-sm">
                    Host Sign In
                  </Link>
                )}
              </div>
            </article>

            <article className="card mode-card mode-card-library">
              <span className="mode-card-icon" aria-hidden="true">
                📚
              </span>
              <h2 className="section-heading">Public Arena Library</h2>
              <p className="page-subtitle">
                Browse approved community quizzes, preview every question, and clone in 1 click.
              </p>
              <div className="mode-card-cta">
                <Link to="/library" className="btn btn-secondary btn-sm">
                  Explore Library
                </Link>
              </div>
            </article>

            <article className="card mode-card mode-card-ai">
              <span className="mode-card-icon" aria-hidden="true">
                ✨
              </span>
              <h2 className="section-heading">AI Quiz Forge</h2>
              <p className="page-subtitle">
                Generate timed 5-format quiz battles from any topic or syllabus in seconds.
              </p>
              <div className="mode-card-cta">
                <Link
                  to={user ? '/host/quizzes' : '/register'}
                  className="btn btn-secondary btn-sm"
                >
                  {user ? 'Open AI Forge' : 'Create Free Account'}
                </Link>
              </div>
            </article>
          </section>
        </main>
      </div>
      {guideOpen && (
        <Suspense fallback={null}>
          <LazyHelpGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

import confetti from 'canvas-confetti';
import { Suspense, lazy, useEffect } from 'react';
import type { LeaderboardEntry } from '@ps04/contracts';

const LazyPodium3D = lazy(() => import('./3d/Podium3D').then((m) => ({ default: m.Podium3D })));

function fireDoubleConfetti() {
  try {
    void confetti({
      particleCount: 55,
      angle: 60,
      spread: 65,
      origin: { x: 0.12, y: 0.65 },
      colors: ['#f59e0b', '#e21b3c', '#1368ce', '#26890c', '#fde047'],
    });
    void confetti({
      particleCount: 55,
      angle: 120,
      spread: 65,
      origin: { x: 0.88, y: 0.65 },
      colors: ['#f59e0b', '#e21b3c', '#1368ce', '#26890c', '#fde047'],
    });
  } catch {
    // Ignore confetti failures in headless environments.
  }
}

function ClassicPodium({ entries }: { entries: LeaderboardEntry[] }) {
  const first = entries.find((e) => e.rank === 1);
  const second = entries.find((e) => e.rank === 2);
  const third = entries.find((e) => e.rank === 3);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      entries.length > 0
    ) {
      fireDoubleConfetti();
    }
  }, [entries.length]);

  return (
    <div className="podium-grid">
      {second && (
        <div className="podium-step podium-second">
          <span className="podium-place">2nd 🥈</span>
          <strong className="podium-name">{second.nickname}</strong>
          <span className="podium-score">{second.score.toLocaleString()} pts</span>
        </div>
      )}
      {first && (
        <div className="podium-step podium-first">
          <span className="podium-place">1st 👑</span>
          <strong className="podium-name">{first.nickname}</strong>
          <span className="podium-score">{first.score.toLocaleString()} pts</span>
        </div>
      )}
      {third && (
        <div className="podium-step podium-third">
          <span className="podium-place">3rd 🥉</span>
          <strong className="podium-name">{third.nickname}</strong>
          <span className="podium-score">{third.score.toLocaleString()} pts</span>
        </div>
      )}
    </div>
  );
}

export function Podium({
  entries,
  totalPlayers,
}: {
  entries: LeaderboardEntry[];
  totalPlayers: number;
}) {
  const fallback = <ClassicPodium entries={entries} />;

  return (
    <section className="card podium-card">
      <div className="q-list-header">
        <h2 className="section-heading">Final Podium</h2>
        <span className="badge badge-muted">{totalPlayers} Players</span>
      </div>

      <Suspense fallback={fallback}>
        <LazyPodium3D entries={entries} fallback={fallback} />
      </Suspense>
    </section>
  );
}

import { motion } from 'framer-motion';
import type { LeaderboardEntry } from '@ps04/contracts';

export function Leaderboard({
  entries,
  totalPlayers,
}: {
  entries: LeaderboardEntry[];
  totalPlayers: number;
}) {
  const maxScore = Math.max(1, ...entries.map((entry) => entry.score));

  return (
    <section className="card leaderboard-card">
      <div className="q-list-header">
        <h2 className="section-heading">Top Leaderboard</h2>
        <span className="badge badge-muted">{totalPlayers} Players</span>
      </div>

      {entries.length === 0 ? (
        <p className="muted-note">No ranked players yet.</p>
      ) : (
        <ol className="leaderboard-list">
          {entries.map((entry) => {
            const widthPct = Math.max(12, Math.round((entry.score / maxScore) * 100));
            const crown =
              entry.rank === 1
                ? '👑'
                : entry.rank === 2
                  ? '🥈'
                  : entry.rank === 3
                    ? '🥉'
                    : `#${entry.rank}`;
            return (
              <motion.li
                key={entry.playerId}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 360, damping: 30 }}
                className={`leaderboard-row ${entry.rank <= 3 ? `leaderboard-rank-${entry.rank}` : ''}`}
              >
                <motion.div
                  className="leaderboard-bar-fill"
                  initial={{ width: '0%' }}
                  animate={{ width: `${widthPct}%` }}
                  transition={{ type: 'spring', stiffness: 180, damping: 24 }}
                />
                <div className="leaderboard-row-content">
                  <span className="lb-rank">{crown}</span>
                  <span className="lb-name">{entry.nickname}</span>
                  <span
                    className={`lb-delta ${
                      entry.rankDelta > 0
                        ? 'lb-delta-up'
                        : entry.rankDelta < 0
                          ? 'lb-delta-down'
                          : ''
                    }`}
                  >
                    {entry.rankDelta > 0
                      ? `▲${entry.rankDelta}`
                      : entry.rankDelta < 0
                        ? `▼${Math.abs(entry.rankDelta)}`
                        : '—'}
                  </span>
                  {entry.streak >= 2 && (
                    <span className="badge badge-streak">🔥 {entry.streak}x</span>
                  )}
                  <strong className="lb-score">{entry.score.toLocaleString()}</strong>
                </div>
              </motion.li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

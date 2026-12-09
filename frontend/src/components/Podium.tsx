import confetti from 'canvas-confetti';
import { motion } from 'framer-motion';
import { Suspense, lazy, useEffect, useState } from 'react';
import type { LeaderboardEntry, PlayerPodiumPayload, QuizReviewQuestion } from '@ps04/contracts';
import { STANDINGS_PAGE_SIZE, paginateStandings } from '../lib/game-state';
import {
  buildQuizAnswersPdfData,
  buildResultScorecardPdfData,
  downloadQuizWithAnswersPdf,
  downloadResultScorecardPdf,
} from '../lib/pdf-export';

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
        <motion.div
          className="podium-step podium-second"
          initial={{ y: 24, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.12, type: 'spring', stiffness: 280, damping: 22 }}
        >
          <span className="podium-place">2nd 🥈</span>
          <strong className="podium-name">{second.nickname}</strong>
          <span className="podium-score">{second.score.toLocaleString()} pts</span>
        </motion.div>
      )}
      {first && (
        <motion.div
          className="podium-step podium-first"
          initial={{ y: 28, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 280, damping: 20 }}
        >
          <span className="podium-place">1st 👑</span>
          <strong className="podium-name">{first.nickname}</strong>
          <span className="podium-score">{first.score.toLocaleString()} pts</span>
        </motion.div>
      )}
      {third && (
        <motion.div
          className="podium-step podium-third"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2, type: 'spring', stiffness: 280, damping: 22 }}
        >
          <span className="podium-place">3rd 🥉</span>
          <strong className="podium-name">{third.nickname}</strong>
          <span className="podium-score">{third.score.toLocaleString()} pts</span>
        </motion.div>
      )}
    </div>
  );
}

interface PodiumProps {
  entries: LeaderboardEntry[];
  totalPlayers: number;
  quizTitle?: string;
  quizReview?: QuizReviewQuestion[];
  currentPlayerId?: string;
  currentPlayerName?: string;
  currentPlayerStanding?: PlayerPodiumPayload | null;
}

export function Podium({
  entries,
  totalPlayers,
  quizTitle = 'QuizPulse Live Arena',
  quizReview = [],
  currentPlayerId,
  currentPlayerName,
  currentPlayerStanding,
}: PodiumProps) {
  const [page, setPage] = useState(1);
  const topThree = entries.filter((e) => e.rank >= 1 && e.rank <= 3);
  const first = entries.find((e) => e.rank === 1);
  const second = entries.find((e) => e.rank === 2);
  const third = entries.find((e) => e.rank === 3);

  const fallback = <ClassicPodium entries={topThree} />;

  const myIndex = currentPlayerId
    ? entries.findIndex((entry) => entry.playerId === currentPlayerId)
    : -1;
  const myEntry = myIndex >= 0 ? entries[myIndex] : undefined;
  const myRank = currentPlayerStanding?.rank ?? myEntry?.rank ?? null;
  const myScore = currentPlayerStanding?.score ?? myEntry?.score ?? 0;
  const myAccuracy = currentPlayerStanding?.accuracy ?? myEntry?.accuracy;
  const myCorrect = currentPlayerStanding?.correctCount ?? myEntry?.correctCount;

  const {
    page: currentPage,
    totalPages,
    pageEntries,
  } = paginateStandings(entries, page, STANDINGS_PAGE_SIZE);

  const myPage = myIndex >= 0 ? Math.floor(myIndex / STANDINGS_PAGE_SIZE) + 1 : 1;

  function handleDownloadQuizPdf() {
    const data = buildQuizAnswersPdfData({
      quizTitle,
      quizReview,
    });
    downloadQuizWithAnswersPdf(data);
  }

  function handleDownloadResultPdf() {
    const isPlayer = Boolean(currentPlayerId);
    const subjectEntry = isPlayer ? myEntry : first;
    const data = buildResultScorecardPdfData({
      quizTitle,
      playerName: isPlayer
        ? (currentPlayerName ?? myEntry?.nickname ?? 'Participant')
        : subjectEntry
          ? `${subjectEntry.nickname} (Winner Summary)`
          : 'Arena Summary',
      rank: isPlayer ? myRank : (subjectEntry?.rank ?? null),
      totalPlayers: Math.max(totalPlayers, entries.length),
      score: isPlayer ? myScore : (subjectEntry?.score ?? 0),
      accuracy: isPlayer ? myAccuracy : subjectEntry?.accuracy,
      correctCount: isPlayer ? myCorrect : subjectEntry?.correctCount,
      averageResponseMs: isPlayer
        ? currentPlayerStanding?.averageResponseMs
        : subjectEntry?.averageResponseMs,
      podiumEntries: entries,
      quizReview,
      questionOutcomes: currentPlayerStanding?.questionOutcomes ?? [],
    });
    downloadResultScorecardPdf(data);
  }

  const canExportQuizPdf = quizReview.length > 0;
  const canExportResultPdf = entries.length > 0 || quizReview.length > 0;

  return (
    <div className="podium-dashboard-stack">
      <section className="card podium-card">
        <div className="q-list-header">
          <div>
            <h2 className="section-heading">Final Podium</h2>
            <p className="muted-note">Top Champions &amp; Full Arena Standings</p>
          </div>
          <span className="badge badge-muted">
            {Math.max(totalPlayers, entries.length)} Players
          </span>
        </div>

        <Suspense fallback={fallback}>
          <LazyPodium3D entries={topThree} fallback={fallback} />
        </Suspense>

        {topThree.length > 0 && (
          <div className="podium-olympic-row" aria-label="Top 3 Podium Champions">
            {second && (
              <div className="olympic-card olympic-silver">
                <span className="olympic-medal">🥈 2ND PLACE</span>
                <strong className="olympic-name">{second.nickname}</strong>
                <span className="olympic-score">{second.score.toLocaleString()} pts</span>
              </div>
            )}
            {first && (
              <div className="olympic-card olympic-gold">
                <span className="olympic-medal">👑 1ST CHAMPION</span>
                <strong className="olympic-name">{first.nickname}</strong>
                <span className="olympic-score">{first.score.toLocaleString()} pts</span>
              </div>
            )}
            {third && (
              <div className="olympic-card olympic-bronze">
                <span className="olympic-medal">🥉 3RD PLACE</span>
                <strong className="olympic-name">{third.nickname}</strong>
                <span className="olympic-score">{third.score.toLocaleString()} pts</span>
              </div>
            )}
          </div>
        )}

        <div className="pdf-export-bar">
          <button
            type="button"
            className="btn btn-arcade-green btn-md"
            disabled={!canExportQuizPdf}
            onClick={handleDownloadQuizPdf}
          >
            Download Quiz &amp; Answers (PDF)
          </button>
          <button
            type="button"
            className="btn btn-primary btn-md"
            disabled={!canExportResultPdf}
            onClick={handleDownloadResultPdf}
          >
            Download Result Scorecard (PDF)
          </button>
        </div>
      </section>

      {currentPlayerId && myRank !== null && (
        <section className="card your-standing-banner" aria-label="Your Standing">
          <div className="standing-banner-main">
            <span className="badge badge-ok">Your Standing</span>
            <h3 className="standing-banner-title">
              #{myRank} of {Math.max(totalPlayers, entries.length)} &bull;{' '}
              {myScore.toLocaleString()} pts
              {myAccuracy !== undefined ? ` • ${myAccuracy}% Accuracy` : ''}
            </h3>
          </div>
          {myCorrect !== undefined && (
            <span className="standing-correct-pill">{myCorrect} Correct</span>
          )}
        </section>
      )}

      {entries.length > 0 && (
        <section className="card standings-table-card" aria-label="Full Leaderboard Standings">
          <div className="q-list-header">
            <div>
              <h3 className="section-heading">Full Leaderboard</h3>
              <p className="muted-note">
                Showing {pageEntries.length} of {entries.length} participants
              </p>
            </div>
            {currentPlayerId && myIndex >= 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPage(myPage)}
              >
                Jump to My Rank (#{myEntry?.rank})
              </button>
            )}
          </div>

          <div className="table-scroll-wrap">
            <table className="standings-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Score</th>
                  <th>Accuracy</th>
                  <th>Correct</th>
                </tr>
              </thead>
              <tbody>
                {pageEntries.map((entry) => {
                  const isCurrentUser = Boolean(
                    currentPlayerId && entry.playerId === currentPlayerId,
                  );
                  return (
                    <tr
                      key={entry.playerId}
                      className={isCurrentUser ? 'standing-row-self' : undefined}
                    >
                      <td className="standing-rank-cell">
                        {entry.rank === 1
                          ? '👑 #1'
                          : entry.rank === 2
                            ? '🥈 #2'
                            : entry.rank === 3
                              ? '🥉 #3'
                              : `#${entry.rank}`}
                      </td>
                      <td className="standing-name-cell">
                        <span>{entry.nickname}</span>
                        {isCurrentUser && <span className="badge badge-ok">YOU</span>}
                      </td>
                      <td className="standing-score-cell">{entry.score.toLocaleString()} pts</td>
                      <td>{entry.accuracy !== undefined ? `${entry.accuracy}%` : '—'}</td>
                      <td>{entry.correctCount !== undefined ? entry.correctCount : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="pagination-bar" role="navigation" aria-label="Leaderboard pages">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </button>
              <div className="pagination-pages">
                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    className={`btn btn-sm ${
                      pageNum === currentPage ? 'btn-primary' : 'btn-secondary'
                    }`}
                    aria-current={pageNum === currentPage ? 'page' : undefined}
                    onClick={() => setPage(pageNum)}
                  >
                    {pageNum}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

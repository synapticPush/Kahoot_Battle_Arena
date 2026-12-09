import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { LeaderboardEntry, QuizReviewQuestion, QuizSummary } from '@ps04/contracts';
import { apiGetGameReport, apiGetQuiz, apiListQuizResults } from '../lib/api';
import { STANDINGS_PAGE_SIZE, paginateStandings } from '../lib/game-state';
import {
  buildQuizAnswersPdfData,
  buildRankingListPdfData,
  downloadQuizWithAnswersPdf,
  downloadRankingListPdf,
} from '../lib/pdf-export';
import { EmptyState, ErrorBanner, LoadingState } from './RequestState';

interface QuizResultModalProps {
  quiz: QuizSummary | null;
  onClose: () => void;
}

function formatSessionTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function QuizResultModal({ quiz, onClose }: QuizResultModalProps) {
  const [selectedGameId, setSelectedGameId] = useState<string>(quiz?.latestGameId ?? '');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!quiz) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quiz, onClose]);

  const sessionsQuery = useQuery({
    queryKey: ['quiz-results', quiz?.id],
    queryFn: () => apiListQuizResults(quiz!.id),
    enabled: Boolean(quiz),
  });

  const activeGameId = selectedGameId || sessionsQuery.data?.[0]?.gameId || '';

  const reportQuery = useQuery({
    queryKey: ['report', activeGameId],
    queryFn: () => apiGetGameReport(activeGameId),
    enabled: Boolean(quiz && activeGameId),
  });

  const quizDetailQuery = useQuery({
    queryKey: ['quiz', quiz?.id],
    queryFn: () => apiGetQuiz(quiz!.id),
    enabled: Boolean(quiz),
  });

  if (!quiz) return null;

  const report = reportQuery.data;
  const scoredQuestionIndices = new Set(
    report?.questions.filter((q) => q.type !== 'POLL').map((q) => q.questionIndex) ?? [],
  );
  const scoredCount = scoredQuestionIndices.size;

  const rankedEntries: LeaderboardEntry[] =
    report?.players.map((p) => {
      const correctCount = p.outcomes.filter((o) => o.correct === true).length;
      const answeredOutcomes = p.outcomes.filter((o) => o.answered);
      const averageResponseMs =
        answeredOutcomes.length > 0
          ? Math.round(
              answeredOutcomes.reduce((sum, o) => sum + o.responseMs, 0) / answeredOutcomes.length,
            )
          : 0;
      const accuracy = scoredCount > 0 ? Math.round((correctCount / scoredCount) * 100) : 0;

      return {
        playerId: p.playerId,
        nickname: p.nickname,
        score: p.score,
        rank: p.rank,
        rankDelta: 0,
        streak: 0,
        correctCount,
        accuracy,
        averageResponseMs,
      };
    }) ?? [];

  const topThree = rankedEntries.filter((e) => e.rank >= 1 && e.rank <= 3);
  const first = rankedEntries.find((e) => e.rank === 1);
  const second = rankedEntries.find((e) => e.rank === 2);
  const third = rankedEntries.find((e) => e.rank === 3);

  const {
    page: currentPage,
    totalPages,
    pageEntries,
  } = paginateStandings(rankedEntries, page, STANDINGS_PAGE_SIZE);

  const quizReview: QuizReviewQuestion[] =
    quizDetailQuery.data?.questions.map((q, idx) => ({
      questionIndex: idx,
      type: q.type,
      text: q.text,
      timeLimitSec: q.timeLimitSec,
      options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
      acceptedAnswers: [...q.acceptedAnswers],
    })) ?? [];

  function handleDownloadQuizPdf() {
    if (!quizReview.length) return;
    const data = buildQuizAnswersPdfData({
      quizTitle: quiz?.title ?? report?.game.title ?? 'QuizPulse Quiz',
      quizReview,
    });
    void downloadQuizWithAnswersPdf(data);
  }

  function handleDownloadRankingPdf() {
    const data = buildRankingListPdfData({
      quizTitle: report?.game.title ?? quiz?.title ?? 'QuizPulse Quiz',
      generatedAt: report?.game.endedAt ? new Date(report.game.endedAt) : new Date(),
      entries: rankedEntries,
    });
    void downloadRankingListPdf(data);
  }

  return (
    <div
      className="template-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Result Report for ${quiz.title}`}
      onClick={onClose}
    >
      <div
        className="card template-modal-panel result-report-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="q-list-header">
          <div>
            <span className="badge">Past Game Result</span>
            <h2 className="section-heading" style={{ marginTop: '0.35rem' }}>
              {quiz.title}
            </h2>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        {sessionsQuery.isPending && <LoadingState message="Loading past game sessions..." />}

        {sessionsQuery.isError && (
          <ErrorBanner message="Unable to load past sessions for this quiz." />
        )}

        {sessionsQuery.isSuccess && sessionsQuery.data.length === 0 && (
          <EmptyState
            title="No completed sessions yet"
            description="Host a live session and finish at least one round to inspect saved results here."
          />
        )}

        {sessionsQuery.isSuccess && sessionsQuery.data.length > 0 && (
          <>
            <div className="result-session-bar">
              <label className="field" style={{ flex: 1 }}>
                <span className="field-label">Select Session ({sessionsQuery.data.length})</span>
                <select
                  className="input"
                  value={activeGameId}
                  onChange={(e) => {
                    setSelectedGameId(e.target.value);
                    setPage(1);
                  }}
                >
                  {sessionsQuery.data.map((sess) => (
                    <option key={sess.gameId} value={sess.gameId}>
                      {formatSessionTimestamp(sess.endedAt ?? sess.createdAt)} · PIN {sess.pin} ·{' '}
                      {sess.totalPlayers} players ({sess.status})
                    </option>
                  ))}
                </select>
              </label>

              <div className="button-row" style={{ alignSelf: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-arcade-green btn-sm"
                  disabled={quizReview.length === 0}
                  onClick={handleDownloadQuizPdf}
                >
                  Download Quiz &amp; Correct Answers (PDF)
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={rankedEntries.length === 0}
                  onClick={handleDownloadRankingPdf}
                >
                  Download Ranking List (PDF)
                </button>
                {activeGameId && (
                  <Link
                    to={`/host/reports/${activeGameId}`}
                    className="btn btn-secondary btn-sm"
                    onClick={onClose}
                  >
                    Full Analytics
                  </Link>
                )}
              </div>
            </div>

            {reportQuery.isPending && <LoadingState message="Loading session standings..." />}

            {reportQuery.isError && (
              <ErrorBanner message="Unable to load detailed report for this session." />
            )}

            {report && (
              <>
                <div className="summary-grid">
                  <div className="summary-stat">
                    <span className="field-label">Participants</span>
                    <strong className="summary-value">{report.summary.totalPlayers}</strong>
                  </div>
                  <div className="summary-stat">
                    <span className="field-label">Average Score</span>
                    <strong className="summary-value">
                      {report.summary.averageScore.toLocaleString()}
                    </strong>
                  </div>
                  <div className="summary-stat">
                    <span className="field-label">Overall Accuracy</span>
                    <strong className="summary-value">{report.summary.overallAccuracy}%</strong>
                  </div>
                  <div className="summary-stat">
                    <span className="field-label">Session Date</span>
                    <strong>
                      {formatSessionTimestamp(report.game.endedAt ?? report.game.startedAt)}
                    </strong>
                  </div>
                </div>

                {topThree.length > 0 && (
                  <div className="podium-olympic-row" aria-label="Session Top 3 Podium">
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

                {rankedEntries.length > 0 ? (
                  <div className="standings-table-card" style={{ marginTop: '0.5rem' }}>
                    <h3 className="section-heading" style={{ fontSize: '1.05rem' }}>
                      Player Standings ({rankedEntries.length})
                    </h3>
                    <div className="table-scroll-wrap">
                      <table className="standings-table">
                        <thead>
                          <tr>
                            <th>Rank</th>
                            <th>Player</th>
                            <th>Score</th>
                            <th>Correct</th>
                            <th>Accuracy</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pageEntries.map((entry) => (
                            <tr key={entry.playerId}>
                              <td className="standing-rank-cell">
                                {entry.rank === 1
                                  ? '👑 #1'
                                  : entry.rank === 2
                                    ? '🥈 #2'
                                    : entry.rank === 3
                                      ? '🥉 #3'
                                      : `#${entry.rank}`}
                              </td>
                              <td className="standing-name-cell">{entry.nickname}</td>
                              <td className="standing-score-cell">
                                {entry.score.toLocaleString()} pts
                              </td>
                              <td>{entry.correctCount ?? 0}</td>
                              <td>{entry.accuracy ?? 0}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {totalPages > 1 && (
                      <div className="pagination-bar">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={currentPage <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                        >
                          Previous
                        </button>
                        <div className="pagination-pages">
                          {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((num) => (
                            <button
                              key={num}
                              type="button"
                              className={`btn btn-sm ${
                                num === currentPage ? 'btn-primary' : 'btn-secondary'
                              }`}
                              onClick={() => setPage(num)}
                            >
                              {num}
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
                  </div>
                ) : (
                  <p className="muted-note">No participants recorded for this session.</p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

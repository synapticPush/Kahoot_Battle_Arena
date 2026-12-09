import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ErrorBanner, LoadingState } from '../components/RequestState';
import { ReportTable } from '../components/ReportTable';
import { ApiClientError, apiGetGameReport, getGameReportCsvUrl } from '../lib/api';

export function ReportPage() {
  const { gameId = '' } = useParams<{ gameId: string }>();

  const reportQuery = useQuery({
    queryKey: ['report', gameId],
    queryFn: () => apiGetGameReport(gameId),
    enabled: Boolean(gameId),
    retry: false,
  });

  if (reportQuery.isPending) {
    return (
      <main className="page-shell">
        <LoadingState message="Loading game report..." />
      </main>
    );
  }

  if (reportQuery.isError) {
    return (
      <main className="page-shell">
        <header className="topbar">
          <Link to="/host/quizzes" className="btn btn-secondary btn-sm">
            ← My Quizzes
          </Link>
        </header>
        <ErrorBanner
          message={
            reportQuery.error instanceof ApiClientError
              ? reportQuery.error.message
              : 'Unable to load report'
          }
          onRetry={() => void reportQuery.refetch()}
        />
      </main>
    );
  }

  const report = reportQuery.data;
  const chartData = report.questions.map((q) => ({
    label: `Q${q.questionIndex + 1}`,
    accuracy: q.type === 'POLL' ? 0 : q.accuracy,
    answered: q.answeredCount,
    eligible: q.eligibleCount,
    type: q.type,
  }));

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/host/quizzes" className="btn btn-secondary btn-sm">
            ← My Quizzes
          </Link>
          <span className="badge badge-muted">PIN: {report.game.pin}</span>
          {report.game.partialReport && <span className="badge badge-warn">Partial Report</span>}
        </div>

        <a href={getGameReportCsvUrl(report.game.id)} className="btn btn-primary btn-sm" download>
          Export CSV
        </a>
      </header>

      <main className="stack-main">
        <section className="card">
          <h1 className="page-title">{report.game.title}</h1>
          <p className="page-subtitle">
            Subject: {report.game.subject} · Status: {report.game.status}
            {report.game.endReason ? ` (${report.game.endReason})` : ''}
          </p>

          <div className="summary-grid">
            <div className="summary-stat">
              <span className="field-label">Players</span>
              <strong className="summary-value">{report.summary.totalPlayers}</strong>
            </div>
            <div className="summary-stat">
              <span className="field-label">Completed Rounds</span>
              <strong className="summary-value">
                {report.summary.completedQuestions} / {report.summary.totalQuestions}
              </strong>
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
          </div>
        </section>

        <section className="card">
          <h2 className="section-heading">Question Accuracy (%)</h2>
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData} margin={{ top: 12, right: 16, left: 0, bottom: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#18181b', fontSize: 13, fontWeight: 700 }}
                  stroke="#d4d4d8"
                />
                <YAxis
                  domain={[0, 100]}
                  unit="%"
                  tick={{ fill: '#52525b', fontSize: 13, fontWeight: 600 }}
                  stroke="#d4d4d8"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#d4d4d8',
                    borderRadius: '10px',
                    color: '#18181b',
                    fontWeight: 700,
                  }}
                />
                <Bar dataKey="accuracy" name="Accuracy %" fill="#46178f" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card">
          <h2 className="section-heading">Hardest Questions (Top 3)</h2>
          {report.hardestQuestions.length === 0 ? (
            <p className="muted-note">No scored questions with eligible players recorded.</p>
          ) : (
            <div className="hardest-grid">
              {report.hardestQuestions.map((q) => (
                <article key={q.questionId} className="hardest-card">
                  <div className="q-list-header">
                    <span className="badge">
                      Q{q.questionIndex + 1} · {q.type}
                    </span>
                    <span className="badge badge-warn">{q.accuracy}% accuracy</span>
                  </div>
                  <p className="hardest-text">{q.text}</p>
                  <p className="muted-note">
                    Correct: {q.correctCount}/{q.eligibleCount} eligible · Answered:{' '}
                    {q.answeredCount}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>

        <ReportTable report={report} />
      </main>
    </div>
  );
}

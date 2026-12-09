import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LibraryQuery, QuizSummary } from '@ps04/contracts';
import { EmptyState, ErrorBanner, LoadingState } from '../components/RequestState';
import { ApiClientError, apiDuplicateQuiz, apiGetLibraryPreview, apiListLibrary } from '../lib/api';
import { useAuth } from '../lib/auth';

export function LibraryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [sort, setSort] = useState<LibraryQuery['sort']>('updatedAt:desc');
  const [page, setPage] = useState(1);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState('');

  const libraryQuery = useQuery({
    queryKey: ['library', { page, search, subject, sort }],
    queryFn: () =>
      apiListLibrary({
        page,
        limit: 12,
        search: search || undefined,
        subject: subject || undefined,
        sort,
      }),
  });

  const previewQuery = useQuery({
    queryKey: ['library-preview', previewId],
    queryFn: () => apiGetLibraryPreview(previewId!),
    enabled: Boolean(previewId),
  });

  const copyMutation = useMutation({
    mutationFn: (quizId: string) => apiDuplicateQuiz(quizId),
    onSuccess: (created) => {
      setCopyError('');
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
      navigate(`/host/quizzes/${created.id}/edit`);
    },
    onError: (err) => {
      setCopyError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/" className="brand">
            QuizPulse
          </Link>
          <Link to="/host/quizzes" className="btn btn-secondary btn-sm">
            My Quizzes
          </Link>
          {user?.role === 'ADMIN' && (
            <Link to="/admin" className="btn btn-secondary btn-sm">
              Admin
            </Link>
          )}
        </div>
        <span className="user-pill">{user?.name}</span>
      </header>

      <main className="dashboard-main">
        <div className="dashboard-header">
          <div>
            <h1 className="page-title">Public Quiz Library</h1>
            <p className="page-subtitle">
              Browse approved community quizzes, preview questions, and copy to your library.
            </p>
          </div>
        </div>

        <div className="library-filter-bar">
          <input
            type="search"
            className="input"
            aria-label="Search public quizzes"
            placeholder="Search title or description..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <input
            type="text"
            className="input"
            aria-label="Filter by subject"
            placeholder="Subject (e.g. Science)..."
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="Sort public quizzes"
            className="input"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as LibraryQuery['sort']);
              setPage(1);
            }}
          >
            <option value="updatedAt:desc">Recently Updated</option>
            <option value="timesPlayed:desc">Most Played</option>
            <option value="title:asc">Title (A–Z)</option>
          </select>
        </div>

        {copyError && <ErrorBanner message={copyError} />}

        {libraryQuery.isPending && <LoadingState message="Loading public library..." />}

        {libraryQuery.isError && (
          <ErrorBanner
            message={
              libraryQuery.error instanceof ApiClientError
                ? libraryQuery.error.message
                : 'Failed to load public quizzes'
            }
            onRetry={() => void libraryQuery.refetch()}
          />
        )}

        {libraryQuery.isSuccess && libraryQuery.data.items.length === 0 && (
          <EmptyState
            title="No approved public quizzes match"
            description="Adjust your search or subject filter, or publish one of your own quizzes for moderation."
          />
        )}

        {libraryQuery.isSuccess && libraryQuery.data.items.length > 0 && (
          <>
            <div className="quiz-grid">
              {libraryQuery.data.items.map((quiz: QuizSummary) => (
                <article key={quiz.id} className="quiz-card">
                  <div className="quiz-card-accent" aria-hidden="true" />
                  {quiz.coverUrl ? (
                    <img className="quiz-card-cover" src={quiz.coverUrl} alt="" />
                  ) : (
                    <div className="quiz-card-cover quiz-card-cover-placeholder" aria-hidden="true">
                      {quiz.subject || 'Public'}
                    </div>
                  )}
                  <div className="quiz-card-body">
                    <div className="quiz-card-meta">
                      <span className="badge">{quiz.subject || 'General'}</span>
                      <span className="badge badge-muted">{quiz.questionCount} Qs</span>
                      <span className="badge badge-muted">Played {quiz.timesPlayed}x</span>
                    </div>
                    <h2 className="quiz-card-title">{quiz.title}</h2>
                    {quiz.description && <p className="quiz-card-desc">{quiz.description}</p>}
                    <div className="quiz-card-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setPreviewId(quiz.id)}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={copyMutation.isPending}
                        onClick={() => copyMutation.mutate(quiz.id)}
                      >
                        Copy to My Quizzes
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {libraryQuery.data.totalPages > 1 && (
              <div className="pagination-bar">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>
                  Page {libraryQuery.data.page} of {libraryQuery.data.totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= libraryQuery.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {previewId && (
        <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Quiz preview">
          <div className="drawer-panel card">
            <div className="q-list-header">
              <h2 className="section-heading">Sanitized Quiz Preview</h2>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPreviewId(null)}
              >
                Close
              </button>
            </div>

            {previewQuery.isPending && <LoadingState message="Loading preview..." />}
            {previewQuery.isError && (
              <ErrorBanner
                message={
                  previewQuery.error instanceof ApiClientError
                    ? previewQuery.error.message
                    : 'Unable to load preview'
                }
              />
            )}
            {previewQuery.isSuccess && (
              <div className="stack-main">
                <div>
                  <h3 className="page-title">{previewQuery.data.title}</h3>
                  <p className="muted-note">
                    By {previewQuery.data.ownerName} · {previewQuery.data.subject} ·{' '}
                    {previewQuery.data.questions.length} questions (answer keys hidden)
                  </p>
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={copyMutation.isPending}
                  onClick={() => copyMutation.mutate(previewQuery.data.id)}
                >
                  Copy to My Quizzes &amp; Edit
                </button>

                <ul className="ai-draft-list">
                  {previewQuery.data.questions.map((q, idx) => (
                    <li key={q.id} className="ai-draft-item">
                      <div className="q-list-item-top">
                        <span className="badge">Q{idx + 1}</span>
                        <span className="badge badge-muted">{q.type}</span>
                        <span className="muted-note">{q.timeLimitSec}s</span>
                      </div>
                      <strong>{q.text}</strong>
                      {q.options.length > 0 && (
                        <div className="button-row">
                          {q.options.map((opt) => (
                            <span key={opt.id} className="badge badge-muted">
                              {opt.text}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

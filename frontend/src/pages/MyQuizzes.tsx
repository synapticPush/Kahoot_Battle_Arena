import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Suspense, lazy, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CreateGameData, QuizSort, QuizSummary } from '@ps04/contracts';
import { EmptyState, ErrorBanner, LoadingState } from '../components/RequestState';
import {
  ApiClientError,
  apiArchiveQuiz,
  apiCreateGame,
  apiCreateQuiz,
  apiDuplicateQuiz,
  apiListQuizzes,
} from '../lib/api';
import { useAuth, useLogoutMutation } from '../lib/auth';

const LazyHelpGuideModal = lazy(() =>
  import('../components/HelpGuideModal').then((m) => ({ default: m.HelpGuideModal })),
);
const LazyTemplatePickerModal = lazy(() =>
  import('../components/TemplatePickerModal').then((m) => ({ default: m.TemplatePickerModal })),
);
const LazyQuizResultModal = lazy(() =>
  import('../components/QuizResultModal').then((m) => ({ default: m.QuizResultModal })),
);

const QUIZZES_PAGE_SIZE = 10;

function formatQuizDateTime(iso: string | null): string {
  if (!iso) return 'Never played';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MyQuizzesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const logout = useLogoutMutation();

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<QuizSort>('createdAt:desc');
  const [page, setPage] = useState(1);
  const [newTitle, setNewTitle] = useState('');
  const [actionError, setActionError] = useState('');
  const [launchedGame, setLaunchedGame] = useState<CreateGameData | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [resultQuiz, setResultQuiz] = useState<QuizSummary | null>(null);

  const quizzesQuery = useQuery({
    queryKey: ['quizzes', { page, sort, search }],
    queryFn: () =>
      apiListQuizzes({
        page,
        limit: QUIZZES_PAGE_SIZE,
        sort,
        search: search || undefined,
      }),
  });

  const createQuizMutation = useMutation({
    mutationFn: (title: string) => apiCreateQuiz({ title }),
    onSuccess: (quiz) => {
      setNewTitle('');
      setActionError('');
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
      navigate(`/host/quizzes/${quiz.id}/edit`);
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: (quizId: string) => apiDuplicateQuiz(quizId),
    onSuccess: () => {
      setActionError('');
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (quizId: string) => apiArchiveQuiz(quizId),
    onSuccess: () => {
      setActionError('');
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  const launchMutation = useMutation({
    mutationFn: (quizId: string) => apiCreateGame(quizId),
    onSuccess: (data) => {
      setActionError('');
      setLaunchedGame(data);
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  function handleCreateQuiz(event: FormEvent) {
    event.preventDefault();
    const title = newTitle.trim() || 'Untitled Quiz';
    createQuizMutation.mutate(title);
  }

  function handleArchive(quiz: QuizSummary) {
    if (!window.confirm(`Archive "${quiz.title}"? Past game reports remain intact.`)) {
      return;
    }
    archiveMutation.mutate(quiz.id);
  }

  const isBusy =
    createQuizMutation.isPending ||
    duplicateMutation.isPending ||
    archiveMutation.isPending ||
    launchMutation.isPending;

  const joinFullUrl = launchedGame ? `${window.location.origin}${launchedGame.joinUrl}` : '';

  const totalCount = quizzesQuery.data?.total ?? 0;
  const totalPages = Math.max(1, quizzesQuery.data?.totalPages ?? 1);
  const currentPage = quizzesQuery.data?.page ?? page;
  const startRow = totalCount === 0 ? 0 : (currentPage - 1) * QUIZZES_PAGE_SIZE + 1;
  const endRow = Math.min(currentPage * QUIZZES_PAGE_SIZE, totalCount);

  return (
    <div className="page-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          QuizPulse
        </Link>
        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setGuideOpen(true)}
          >
            Arena Guide
          </button>
          <Link to="/library" className="btn btn-secondary btn-sm">
            Public Library
          </Link>
          {user?.role === 'ADMIN' && (
            <Link to="/admin" className="btn btn-secondary btn-sm">
              Admin
            </Link>
          )}
          <span className="user-pill">{user?.name}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={logout.isPending}
            onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/login') })}
          >
            Logout
          </button>
        </div>
      </header>

      <main className="dashboard-main">
        <div className="dashboard-header">
          <div>
            <h1 className="page-title">My Quizzes</h1>
            <p className="page-subtitle">
              Live Arcade Quiz Arena — manage quizzes, host live rooms, and view completed game
              results.
            </p>
          </div>

          <div className="dashboard-header-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setTemplatesOpen(true)}
            >
              Browse Starter Templates
            </button>
            <form className="create-quiz-form" onSubmit={handleCreateQuiz}>
              <input
                type="text"
                className="input"
                maxLength={140}
                placeholder="New quiz title..."
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={createQuizMutation.isPending}
              >
                {createQuizMutation.isPending ? 'Creating...' : '+ New Quiz'}
              </button>
            </form>
          </div>
        </div>

        <div className="filter-bar">
          <input
            type="search"
            className="input"
            placeholder="Search by title or subject..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <select
            aria-label="Sort quizzes"
            className="input"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as QuizSort);
              setPage(1);
            }}
          >
            <option value="createdAt:desc">Newest First (Created)</option>
            <option value="createdAt:asc">Oldest First (Created)</option>
            <option value="updatedAt:desc">Recently Updated</option>
            <option value="lastPlayedAt:desc">Recently Played</option>
            <option value="title:asc">Title (A–Z)</option>
          </select>
        </div>

        {actionError && <ErrorBanner message={actionError} />}

        {launchedGame && (
          <section className="card lobby-modal" aria-label="Game lobby created">
            <div className="lobby-modal-content">
              <div>
                <span className="badge badge-ok">Lobby Reserved</span>
                <h2 className="section-heading">Game PIN: {launchedGame.pin}</h2>
                <p className="page-subtitle">
                  Share this PIN or QR code with players to join at <code>{joinFullUrl}</code>.
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      navigate(`/host/game/${launchedGame.pin}`, { state: launchedGame })
                    }
                  >
                    Open Host Screen
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setLaunchedGame(null)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
              <div className="qr-box">
                <QRCodeSVG value={joinFullUrl} size={132} />
              </div>
            </div>
          </section>
        )}

        {quizzesQuery.isPending && <LoadingState message="Loading your quizzes..." />}

        {quizzesQuery.isError && (
          <ErrorBanner
            message={
              quizzesQuery.error instanceof ApiClientError
                ? quizzesQuery.error.message
                : 'Failed to load quizzes'
            }
            onRetry={() => void quizzesQuery.refetch()}
          />
        )}

        {quizzesQuery.isSuccess && quizzesQuery.data.items.length === 0 && (
          <EmptyState
            title="No quizzes found"
            description={
              search
                ? 'Try clearing your search filter or create a new quiz.'
                : 'Create your first quiz above to start authoring questions.'
            }
          />
        )}

        {quizzesQuery.isSuccess && quizzesQuery.data.items.length > 0 && (
          <section className="card quiz-table-card" aria-label="My Quizzes Table">
            <div className="q-list-header">
              <p className="muted-note">
                Showing <strong>{startRow}</strong>–<strong>{endRow}</strong> of{' '}
                <strong>{totalCount}</strong> quizzes
              </p>
              <div className="button-row">
                <button
                  type="button"
                  className={`btn btn-xs ${sort === 'createdAt:desc' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setSort('createdAt:desc');
                    setPage(1);
                  }}
                >
                  Newest First
                </button>
                <button
                  type="button"
                  className={`btn btn-xs ${sort === 'createdAt:asc' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => {
                    setSort('createdAt:asc');
                    setPage(1);
                  }}
                >
                  Oldest First
                </button>
              </div>
            </div>

            <div className="table-scroll-wrap">
              <table className="quiz-table">
                <thead>
                  <tr>
                    <th>Quiz</th>
                    <th>Questions</th>
                    <th>Created</th>
                    <th>Last Played</th>
                    <th>Plays</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {quizzesQuery.data.items.map((quiz) => {
                    const canLaunch = quiz.questionCount > 0;
                    const hasResults =
                      (quiz.completedSessionsCount ?? 0) > 0 ||
                      Boolean(quiz.latestGameId) ||
                      quiz.timesPlayed > 0;

                    return (
                      <tr key={quiz.id}>
                        <td>
                          <div className="quiz-table-title-cell">
                            <strong className="quiz-table-title">{quiz.title}</strong>
                            <div className="quiz-table-badges">
                              <span className="badge">{quiz.subject || 'General'}</span>
                              <span className="badge badge-muted">{quiz.visibility}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <strong>{quiz.questionCount}</strong>
                        </td>
                        <td className="quiz-table-date">{formatQuizDateTime(quiz.createdAt)}</td>
                        <td className="quiz-table-date">{formatQuizDateTime(quiz.lastPlayedAt)}</td>
                        <td>
                          <strong>{quiz.timesPlayed}x</strong>
                        </td>
                        <td>
                          <div className="quiz-table-actions">
                            <button
                              type="button"
                              className="btn btn-arcade-green btn-xs"
                              disabled={!canLaunch || isBusy}
                              title={
                                canLaunch
                                  ? 'Launch live lobby'
                                  : 'Add at least 1 question before hosting'
                              }
                              onClick={() => launchMutation.mutate(quiz.id)}
                            >
                              Host Live
                            </button>
                            {hasResults && (
                              <button
                                type="button"
                                className="btn btn-primary btn-xs"
                                onClick={() => setResultQuiz(quiz)}
                              >
                                View Result
                              </button>
                            )}
                            <Link
                              to={`/host/quizzes/${quiz.id}/edit`}
                              className="btn btn-secondary btn-xs"
                            >
                              Edit
                            </Link>
                            <button
                              type="button"
                              className="btn btn-secondary btn-xs"
                              disabled={isBusy}
                              onClick={() => duplicateMutation.mutate(quiz.id)}
                            >
                              Copy
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-xs"
                              disabled={isBusy}
                              onClick={() => handleArchive(quiz)}
                            >
                              Archive
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pagination-bar" role="navigation" aria-label="Quizzes pagination">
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
      </main>
      {templatesOpen && (
        <Suspense fallback={null}>
          <LazyTemplatePickerModal open={templatesOpen} onClose={() => setTemplatesOpen(false)} />
        </Suspense>
      )}
      {guideOpen && (
        <Suspense fallback={null}>
          <LazyHelpGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
        </Suspense>
      )}
      {resultQuiz && (
        <Suspense fallback={null}>
          <LazyQuizResultModal
            key={resultQuiz.id}
            quiz={resultQuiz}
            onClose={() => setResultQuiz(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

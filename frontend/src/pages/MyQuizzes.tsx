import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CreateGameData, QuizSort, QuizSummary } from '@ps04/contracts';
import { HelpGuideModal } from '../components/HelpGuideModal';
import { QuizCard } from '../components/QuizCard';
import { EmptyState, ErrorBanner, LoadingState } from '../components/RequestState';
import { TemplatePickerModal } from '../components/TemplatePickerModal';
import {
  ApiClientError,
  apiArchiveQuiz,
  apiCreateGame,
  apiCreateQuiz,
  apiDuplicateQuiz,
  apiListQuizzes,
} from '../lib/api';
import { useAuth, useLogoutMutation } from '../lib/auth';

export function MyQuizzesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const logout = useLogoutMutation();

  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<QuizSort>('updatedAt:desc');
  const [page, setPage] = useState(1);
  const [newTitle, setNewTitle] = useState('');
  const [actionError, setActionError] = useState('');
  const [launchedGame, setLaunchedGame] = useState<CreateGameData | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  const quizzesQuery = useQuery({
    queryKey: ['quizzes', { page, sort, search }],
    queryFn: () => apiListQuizzes({ page, limit: 12, sort, search: search || undefined }),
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
              Live Arcade Quiz Arena — create, edit, duplicate, or launch a live quiz room.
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
            <option value="updatedAt:desc">Recently Updated</option>
            <option value="updatedAt:asc">Oldest Updated</option>
            <option value="title:asc">Title (A–Z)</option>
            <option value="lastPlayedAt:desc">Recently Played</option>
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
          <>
            <div className="quiz-grid">
              {quizzesQuery.data.items.map((quiz) => (
                <QuizCard
                  key={quiz.id}
                  quiz={quiz}
                  isBusy={isBusy}
                  onLaunch={(q) => launchMutation.mutate(q.id)}
                  onDuplicate={(q) => duplicateMutation.mutate(q.id)}
                  onArchive={handleArchive}
                />
              ))}
            </div>

            {quizzesQuery.data.totalPages > 1 && (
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
                  Page {quizzesQuery.data.page} of {quizzesQuery.data.totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= quizzesQuery.data.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </main>
      <TemplatePickerModal open={templatesOpen} onClose={() => setTemplatesOpen(false)} />
      <HelpGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}

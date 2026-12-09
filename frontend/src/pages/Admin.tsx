import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ModerationStatus } from '@ps04/contracts';
import { EmptyState, ErrorBanner, LoadingState } from '../components/RequestState';
import {
  ApiClientError,
  apiGetAdminMetrics,
  apiListAdminQuizzes,
  apiListAdminUsers,
  apiModerateAdminQuiz,
  apiUpdateAdminUser,
} from '../lib/api';
import { useAuth } from '../lib/auth';

export function AdminPage() {
  const queryClient = useQueryClient();
  const { user: currentUser } = useAuth();

  const [tab, setTab] = useState<'moderation' | 'users'>('moderation');
  const [statusFilter, setStatusFilter] = useState<ModerationStatus | ''>('PENDING');
  const [quizPage, setQuizPage] = useState(1);
  const [userSearch, setUserSearch] = useState('');
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [draftUserName, setDraftUserName] = useState('');
  const [actionError, setActionError] = useState('');

  const metricsQuery = useQuery({
    queryKey: ['admin', 'metrics'],
    queryFn: apiGetAdminMetrics,
    refetchInterval: 10_000,
  });

  const quizzesQuery = useQuery({
    queryKey: ['admin', 'quizzes', statusFilter, quizPage],
    queryFn: () =>
      apiListAdminQuizzes({
        status: statusFilter || undefined,
        page: quizPage,
        limit: 10,
      }),
    enabled: tab === 'moderation',
  });

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', userSearch],
    queryFn: () =>
      apiListAdminUsers({
        search: userSearch || undefined,
        limit: 30,
      }),
    enabled: tab === 'users',
  });

  const moderateMutation = useMutation({
    mutationFn: ({
      id,
      moderationStatus,
      reason,
    }: {
      id: string;
      moderationStatus: ModerationStatus;
      reason?: string;
    }) => apiModerateAdminQuiz(id, { moderationStatus, reason }),
    onSuccess: () => {
      setActionError('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'quizzes'] });
      void queryClient.invalidateQueries({ queryKey: ['library'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  const updateUserMutation = useMutation({
    mutationFn: ({ id, isActive, name }: { id: string; isActive?: boolean; name?: string }) =>
      apiUpdateAdminUser(id, { isActive, name }),
    onSuccess: () => {
      setActionError('');
      setEditingUserId(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  return (
    <div className="page-shell">
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/" className="brand">
            QuizPulse Admin Console
          </Link>
          <Link to="/host/quizzes" className="btn btn-secondary btn-sm">
            My Quizzes
          </Link>
          <Link to="/library" className="btn btn-secondary btn-sm">
            Public Library
          </Link>
        </div>
        <span className="user-pill">{currentUser?.name} (Admin)</span>
      </header>

      <main className="stack-main">
        <section className="card">
          <div className="q-list-header">
            <h1 className="page-title">Live System Metrics</h1>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void metricsQuery.refetch()}
            >
              Refresh
            </button>
          </div>
          {metricsQuery.isSuccess && (
            <div className="summary-grid">
              <div className="summary-stat">
                <span className="field-label">Live Games</span>
                <strong className="summary-value">{metricsQuery.data.liveGames}</strong>
              </div>
              <div className="summary-stat">
                <span className="field-label">Players Online</span>
                <strong className="summary-value">{metricsQuery.data.playersOnline}</strong>
              </div>
              <div className="summary-stat">
                <span className="field-label">As Of</span>
                <strong>{new Date(metricsQuery.data.asOf).toLocaleTimeString()}</strong>
              </div>
            </div>
          )}
        </section>

        <div className="button-row" role="tablist" aria-label="Admin sections">
          <button
            type="button"
            className={`btn ${tab === 'moderation' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('moderation')}
          >
            Quiz Moderation
          </button>
          <button
            type="button"
            className={`btn ${tab === 'users' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTab('users')}
          >
            User Accounts
          </button>
        </div>

        {actionError && <ErrorBanner message={actionError} />}

        {tab === 'moderation' && (
          <section className="card">
            <div className="q-list-header">
              <h2 className="section-heading">Public Quiz Moderation</h2>
              <select
                aria-label="Filter moderation status"
                className="input report-search-input"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as ModerationStatus | '');
                  setQuizPage(1);
                }}
              >
                <option value="PENDING">Pending Review</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
                <option value="">All Public</option>
              </select>
            </div>

            {quizzesQuery.isPending && <LoadingState message="Loading moderation queue..." />}
            {quizzesQuery.isError && (
              <ErrorBanner
                message={
                  quizzesQuery.error instanceof ApiClientError
                    ? quizzesQuery.error.message
                    : 'Failed to load moderation queue'
                }
              />
            )}
            {quizzesQuery.isSuccess && quizzesQuery.data.items.length === 0 && (
              <EmptyState
                title="No quizzes in this queue"
                description="Switch the filter above to inspect approved or rejected public quizzes."
              />
            )}
            {quizzesQuery.isSuccess && quizzesQuery.data.items.length > 0 && (
              <>
                <div className="table-scroll-wrap">
                  <table className="quiz-table">
                    <thead>
                      <tr>
                        <th>Quiz Title</th>
                        <th>Host &amp; Subject</th>
                        <th>Updated</th>
                        <th>Status</th>
                        <th>Moderation Reason</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quizzesQuery.data.items.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.title}</strong>
                            <p className="muted-note" style={{ margin: 0 }}>
                              {item.questionCount} questions · Played {item.timesPlayed}x
                            </p>
                          </td>
                          <td>
                            <div>{item.ownerName}</div>
                            <span className="badge badge-muted">{item.subject}</span>
                          </td>
                          <td className="quiz-table-date">
                            {new Date(item.updatedAt).toLocaleString()}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                item.moderationStatus === 'APPROVED'
                                  ? 'badge-ok'
                                  : item.moderationStatus === 'REJECTED'
                                    ? 'badge-warn'
                                    : 'badge-muted'
                              }`}
                            >
                              {item.moderationStatus}
                            </span>
                          </td>
                          <td>
                            <input
                              type="text"
                              className="input"
                              style={{ minWidth: '180px' }}
                              placeholder="Optional reason..."
                              value={reasonDrafts[item.id] ?? ''}
                              onChange={(e) =>
                                setReasonDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                            />
                            {item.moderationReason && (
                              <p className="muted-note" style={{ margin: '0.25rem 0 0' }}>
                                Last: {item.moderationReason}
                              </p>
                            )}
                          </td>
                          <td>
                            <div className="button-row">
                              <button
                                type="button"
                                className="btn btn-primary btn-xs"
                                disabled={moderateMutation.isPending}
                                onClick={() =>
                                  moderateMutation.mutate({
                                    id: item.id,
                                    moderationStatus: 'APPROVED',
                                  })
                                }
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-xs"
                                disabled={moderateMutation.isPending}
                                onClick={() =>
                                  moderateMutation.mutate({
                                    id: item.id,
                                    moderationStatus: 'REJECTED',
                                    reason:
                                      reasonDrafts[item.id] ?? 'Does not meet classroom guidelines',
                                  })
                                }
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {quizzesQuery.data.totalPages > 1 && (
                  <div className="pagination-bar">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={quizPage <= 1}
                      onClick={() => setQuizPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </button>
                    <span>
                      Page {quizzesQuery.data.page} of {quizzesQuery.data.totalPages} (
                      {quizzesQuery.data.total} total)
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={quizPage >= quizzesQuery.data.totalPages}
                      onClick={() => setQuizPage((p) => p + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {tab === 'users' && (
          <section className="card">
            <div className="q-list-header">
              <h2 className="section-heading">Registered Accounts</h2>
              <input
                type="search"
                className="input report-search-input"
                placeholder="Search name or email..."
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
            </div>

            {usersQuery.isPending && <LoadingState message="Loading users..." />}
            {usersQuery.isError && (
              <ErrorBanner
                message={
                  usersQuery.error instanceof ApiClientError
                    ? usersQuery.error.message
                    : 'Failed to load users'
                }
              />
            )}
            {usersQuery.isSuccess && (
              <div className="table-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersQuery.data.items.map((u) => {
                      const isSelf = u.id === currentUser?.id;
                      return (
                        <tr key={u.id}>
                          <td>
                            {editingUserId === u.id ? (
                              <form
                                className="rename-inline"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  const trimmed = draftUserName.trim();
                                  if (trimmed.length >= 2) {
                                    updateUserMutation.mutate({ id: u.id, name: trimmed });
                                  }
                                }}
                              >
                                <input
                                  type="text"
                                  className="input rename-inline-input"
                                  maxLength={60}
                                  value={draftUserName}
                                  onChange={(e) => setDraftUserName(e.target.value)}
                                  aria-label={`Edit name for ${u.email}`}
                                />
                                <div className="rename-inline-actions">
                                  <button
                                    type="submit"
                                    className="btn btn-primary btn-xs"
                                    disabled={
                                      updateUserMutation.isPending ||
                                      draftUserName.trim().length < 2
                                    }
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-xs"
                                    onClick={() => setEditingUserId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </form>
                            ) : (
                              <strong>{u.name}</strong>
                            )}
                          </td>
                          <td>{u.email}</td>
                          <td>
                            <span className="badge badge-muted">{u.role}</span>
                          </td>
                          <td>
                            <span className={`badge ${u.isActive ? 'badge-ok' : 'badge-warn'}`}>
                              {u.isActive ? 'Active' : 'Deactivated'}
                            </span>
                          </td>
                          <td>
                            <div className="button-row">
                              {editingUserId !== u.id && (
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={updateUserMutation.isPending}
                                  onClick={() => {
                                    setEditingUserId(u.id);
                                    setDraftUserName(u.name);
                                  }}
                                >
                                  Rename
                                </button>
                              )}
                              <button
                                type="button"
                                className={`btn btn-sm ${u.isActive ? 'btn-danger' : 'btn-primary'}`}
                                disabled={isSelf || updateUserMutation.isPending}
                                title={
                                  isSelf ? 'Admins cannot deactivate their own account' : undefined
                                }
                                onClick={() =>
                                  updateUserMutation.mutate({ id: u.id, isActive: !u.isActive })
                                }
                              >
                                {u.isActive ? 'Deactivate' : 'Activate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

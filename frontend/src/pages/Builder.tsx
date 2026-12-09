import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ErrorCode,
  MAX_QUESTIONS_PER_QUIZ,
  QuestionSchema,
  UpdateQuizRequestSchema,
  type Question,
  type QuizDetail,
  type QuizVisibility,
} from '@ps04/contracts';
import { AiDrawer } from '../components/AiDrawer';
import { QuestionEditor } from '../components/QuestionEditor';
import { QuestionList } from '../components/QuestionList';
import { QuestionPreviewPane } from '../components/QuestionPreviewPane';
import { ErrorBanner, LoadingState } from '../components/RequestState';
import {
  ApiClientError,
  apiCreateGame,
  apiGetQuiz,
  apiUpdateQuiz,
  apiUploadImage,
} from '../lib/api';
import { shuffleAllQuizOptions } from '../lib/question-options';

interface QuizDraft {
  title: string;
  description: string;
  subject: string;
  coverUrl: string;
  visibility: QuizVisibility;
  questions: Question[];
}

function createBlankQuestion(order: number): Question {
  const rand = Math.random().toString(36).slice(2, 10);
  return {
    id: `q_${rand}`,
    type: 'MCQ',
    text: '',
    imageUrl: '',
    options: [
      { id: `o_${rand}_1`, text: 'Option 1', isCorrect: true },
      { id: `o_${rand}_2`, text: 'Option 2', isCorrect: false },
    ],
    acceptedAnswers: [],
    timeLimitSec: 20,
    multiplier: 1,
    order,
  };
}

function toDraft(quiz: QuizDetail): QuizDraft {
  return {
    title: quiz.title,
    description: quiz.description,
    subject: quiz.subject,
    coverUrl: quiz.coverUrl,
    visibility: quiz.visibility,
    questions: quiz.questions,
  };
}

export function BuilderPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<QuizDraft | null>(null);
  const [revision, setRevision] = useState<number>(1);
  const [dirty, setDirty] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [staleConflict, setStaleConflict] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);

  const initializedQuizIdRef = useRef<string | null>(null);

  const quizQuery = useQuery({
    queryKey: ['quiz', id],
    queryFn: () => apiGetQuiz(id!),
    enabled: Boolean(id),
  });

  useEffect(() => {
    const serverQuiz = quizQuery.data;
    if (!serverQuiz) return;

    if (initializedQuizIdRef.current !== serverQuiz.id) {
      initializedQuizIdRef.current = serverQuiz.id;
      setDraft(toDraft(serverQuiz));
      setRevision(serverQuiz.revision);
      setDirty(false);
      setStaleConflict(false);
      setSaveError('');
      setSelectedId(serverQuiz.questions[0]?.id ?? null);
    }
  }, [quizQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (payload: { draft: QuizDraft; rev: number }) =>
      apiUpdateQuiz(id!, {
        revision: payload.rev,
        title: payload.draft.title,
        description: payload.draft.description,
        subject: payload.draft.subject,
        coverUrl: payload.draft.coverUrl,
        visibility: payload.draft.visibility,
        questions: payload.draft.questions,
      }),
    onSuccess: (updated) => {
      setRevision(updated.revision);
      setDirty(false);
      setStaleConflict(false);
      setSaveError('');
      setLastSavedAt(new Date().toLocaleTimeString());
      queryClient.setQueryData(['quiz', id], updated);
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && err.code === ErrorCode.STALE_REVISION) {
        setStaleConflict(true);
        setSaveError(
          'A newer revision exists on the server. Your unsaved edits are preserved below — reload the latest version before saving.',
        );
        return;
      }
      setSaveError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  const launchMutation = useMutation({
    mutationFn: () => apiCreateGame(id!),
    onSuccess: (data) => {
      navigate(`/host/game/${data.pin}`, { state: data });
    },
    onError: (err) => {
      setSaveError(err instanceof ApiClientError ? err.message : err.message);
    },
  });

  const isDraftValid = useMemo(() => {
    if (!draft) return false;
    return UpdateQuizRequestSchema.safeParse({
      revision,
      ...draft,
    }).success;
  }, [draft, revision]);

  const triggerSave = useCallback(() => {
    if (!draft || !id || saveMutation.isPending || staleConflict) return;
    if (!isDraftValid) {
      setSaveError('Fix highlighted quiz or question validation errors before saving.');
      return;
    }
    saveMutation.mutate({ draft, rev: revision });
  }, [draft, id, isDraftValid, revision, saveMutation, staleConflict]);

  // Debounced autosave when valid and dirty
  useEffect(() => {
    if (!dirty || !isDraftValid || staleConflict || saveMutation.isPending) {
      return;
    }
    const timer = window.setTimeout(() => {
      triggerSave();
    }, 900);
    return () => window.clearTimeout(timer);
  }, [dirty, isDraftValid, staleConflict, saveMutation.isPending, triggerSave]);

  function updateDraft(updater: (prev: QuizDraft) => QuizDraft) {
    setDraft((prev) => (prev ? updater(prev) : prev));
    setDirty(true);
    setSaveError('');
  }

  function handleAddQuestion() {
    updateDraft((prev) => {
      const nextQuestion = createBlankQuestion(prev.questions.length);
      setSelectedId(nextQuestion.id);
      return {
        ...prev,
        questions: [...prev.questions, nextQuestion],
      };
    });
  }

  function handleDuplicateQuestion(questionId: string) {
    updateDraft((prev) => {
      const idx = prev.questions.findIndex((q) => q.id === questionId);
      if (idx < 0) return prev;
      const source = prev.questions[idx]!;
      const rand = Math.random().toString(36).slice(2, 10);
      const copy: Question = {
        ...source,
        id: `q_${rand}`,
        options: source.options.map((o, optIdx) => ({
          ...o,
          id: `o_${rand}_${optIdx}`,
        })),
        acceptedAnswers: [...source.acceptedAnswers],
      };
      const next = [...prev.questions];
      next.splice(idx + 1, 0, copy);
      setSelectedId(copy.id);
      return {
        ...prev,
        questions: next.map((q, order) => ({ ...q, order })),
      };
    });
  }

  function handleDeleteQuestion(questionId: string) {
    updateDraft((prev) => {
      const filtered = prev.questions
        .filter((q) => q.id !== questionId)
        .map((q, order) => ({ ...q, order }));
      if (selectedId === questionId) {
        setSelectedId(filtered[0]?.id ?? null);
      }
      return { ...prev, questions: filtered };
    });
  }

  async function handleReloadLatest() {
    const result = await quizQuery.refetch();
    if (result.data) {
      setDraft(toDraft(result.data));
      setRevision(result.data.revision);
      setDirty(false);
      setStaleConflict(false);
      setSaveError('');
      setSelectedId(result.data.questions[0]?.id ?? null);
    }
  }

  if (quizQuery.isPending || !draft) {
    return (
      <main className="page-shell">
        <LoadingState message="Loading quiz builder..." />
      </main>
    );
  }

  if (quizQuery.isError) {
    return (
      <main className="page-shell">
        <ErrorBanner
          message={
            quizQuery.error instanceof ApiClientError
              ? quizQuery.error.message
              : 'Unable to load quiz'
          }
          onRetry={() => void quizQuery.refetch()}
        />
      </main>
    );
  }

  const selectedIndex = draft.questions.findIndex((q) => q.id === selectedId);
  const selectedQuestion = selectedIndex >= 0 ? draft.questions[selectedIndex] : null;
  const canLaunch =
    !dirty &&
    draft.questions.length > 0 &&
    draft.questions.every((q) => QuestionSchema.safeParse(q).success);

  return (
    <div className="page-shell builder-shell">
      <header className="topbar">
        <div className="topbar-left">
          <Link to="/host/quizzes" className="btn btn-secondary btn-sm">
            ← My Quizzes
          </Link>
          <span className="save-indicator">
            {saveMutation.isPending
              ? 'Saving...'
              : staleConflict
                ? 'Conflict (unsaved)'
                : dirty
                  ? isDraftValid
                    ? 'Unsaved changes (autosaving...)'
                    : 'Incomplete edits (autosave paused)'
                  : lastSavedAt
                    ? `Saved at ${lastSavedAt}`
                    : `Revision ${revision}`}
          </span>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={draft.questions.length >= MAX_QUESTIONS_PER_QUIZ}
            onClick={() => setAiDrawerOpen(true)}
          >
            ✨ AI Generate
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!draft.questions.some((q) => q.type === 'MCQ' || q.type === 'MULTI_SELECT')}
            title="Randomize option positions across all MCQ and Multi-Select questions"
            onClick={() =>
              updateDraft((prev) => ({
                ...prev,
                questions: shuffleAllQuizOptions(prev.questions),
              }))
            }
          >
            Shuffle All Options
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!dirty || saveMutation.isPending || staleConflict}
            onClick={triggerSave}
          >
            Save Now
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!canLaunch || launchMutation.isPending}
            title={
              canLaunch ? 'Launch live lobby' : 'Save at least 1 valid question before launching'
            }
            onClick={() => launchMutation.mutate()}
          >
            {launchMutation.isPending ? 'Launching...' : 'Host Game'}
          </button>
        </div>
      </header>

      {saveError && (
        <ErrorBanner
          message={saveError}
          action={
            staleConflict ? (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleReloadLatest()}
              >
                Reload Latest
              </button>
            ) : undefined
          }
        />
      )}

      {draft.questions.length > 0 && (
        <div className="builder-mobile-nav card" aria-label="Active question quick jump">
          <span className="badge">
            Active: {selectedIndex >= 0 ? `Q${selectedIndex + 1}` : 'None'} /{' '}
            {draft.questions.length}
          </span>
          <select
            aria-label="Jump to question"
            className="input builder-mobile-select"
            value={selectedId ?? ''}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {draft.questions.map((q, idx) => (
              <option key={q.id} value={q.id}>
                Q{idx + 1}: {q.text.trim().slice(0, 42) || 'Untitled'}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="builder-split-layout">
        <div className="builder-main-col">
          <section className="card quiz-settings-card" aria-label="Quiz settings">
            <div className="form-grid">
              <label className="field">
                <span className="field-label">Quiz Title</span>
                <input
                  type="text"
                  className="input"
                  maxLength={140}
                  value={draft.title}
                  onChange={(e) => updateDraft((prev) => ({ ...prev, title: e.target.value }))}
                />
              </label>

              <label className="field">
                <span className="field-label">Subject</span>
                <input
                  type="text"
                  className="input"
                  maxLength={80}
                  value={draft.subject}
                  onChange={(e) => updateDraft((prev) => ({ ...prev, subject: e.target.value }))}
                />
              </label>

              <label className="field">
                <span className="field-label">Visibility</span>
                <select
                  className="input"
                  value={draft.visibility}
                  onChange={(e) =>
                    updateDraft((prev) => ({
                      ...prev,
                      visibility: e.target.value as QuizVisibility,
                    }))
                  }
                >
                  <option value="PRIVATE">Private</option>
                  <option value="PUBLIC">Public Library (Requires Moderation)</option>
                </select>
              </label>
            </div>

            <div className="form-grid">
              <label className="field">
                <span className="field-label">Description</span>
                <input
                  type="text"
                  className="input"
                  maxLength={1000}
                  value={draft.description}
                  onChange={(e) =>
                    updateDraft((prev) => ({ ...prev, description: e.target.value }))
                  }
                />
              </label>

              <div className="field">
                <span className="field-label">Cover Image (URL or Upload)</span>
                <div className="image-upload-row">
                  <input
                    type="url"
                    className="input"
                    value={draft.coverUrl}
                    placeholder="https://example.com/cover.jpg"
                    onChange={(e) => updateDraft((prev) => ({ ...prev, coverUrl: e.target.value }))}
                  />
                  <label className="btn btn-secondary btn-sm upload-btn-label">
                    {uploadingCover ? 'Uploading...' : 'Upload'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      disabled={uploadingCover}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setUploadingCover(true);
                        setSaveError('');
                        try {
                          const uploaded = await apiUploadImage(file);
                          updateDraft((prev) => ({ ...prev, coverUrl: uploaded.url }));
                        } catch (err) {
                          setSaveError(
                            err instanceof ApiClientError ? err.message : 'Cover upload failed',
                          );
                        } finally {
                          setUploadingCover(false);
                        }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>

          <div className="builder-workspace">
            <QuestionList
              questions={draft.questions}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onReorder={(nextQuestions) =>
                updateDraft((prev) => ({ ...prev, questions: nextQuestions }))
              }
              onAdd={handleAddQuestion}
              onDuplicate={handleDuplicateQuestion}
              onDelete={handleDeleteQuestion}
            />

            {selectedQuestion ? (
              <QuestionEditor
                question={selectedQuestion}
                index={selectedIndex}
                onChange={(updated) =>
                  updateDraft((prev) => ({
                    ...prev,
                    questions: prev.questions.map((q) => (q.id === updated.id ? updated : q)),
                  }))
                }
              />
            ) : (
              <section className="q-editor-panel">
                <p className="muted-note">
                  Select a question from the list or click <strong>+ Add</strong> to create one.
                </p>
              </section>
            )}
          </div>
        </div>

        <div className="builder-preview-col">
          <QuestionPreviewPane
            questions={draft.questions}
            selectedIndex={selectedIndex}
            selectedQuestion={selectedQuestion ?? null}
            onSelectQuestion={setSelectedId}
            onUpdateQuestion={(updated) =>
              updateDraft((prev) => ({
                ...prev,
                questions: prev.questions.map((q) => (q.id === updated.id ? updated : q)),
              }))
            }
          />
        </div>
      </div>

      <AiDrawer
        open={aiDrawerOpen}
        remainingCapacity={Math.max(0, MAX_QUESTIONS_PER_QUIZ - draft.questions.length)}
        onClose={() => setAiDrawerOpen(false)}
        onInsertQuestions={(incoming) => {
          updateDraft((prev) => {
            const combined = [...prev.questions, ...incoming]
              .slice(0, MAX_QUESTIONS_PER_QUIZ)
              .map((q, order) => ({ ...q, order }));
            if (incoming[0]) {
              setSelectedId(incoming[0].id);
            }
            return { ...prev, questions: combined };
          });
        }}
      />
    </div>
  );
}

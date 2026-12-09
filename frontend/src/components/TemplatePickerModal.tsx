import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiClientError, apiCreateQuiz } from '../lib/api';
import {
  STARTER_TEMPLATES,
  STARTER_TEMPLATE_CATEGORIES,
  filterStarterTemplates,
  toCreateQuizPayload,
  type StarterQuizTemplate,
  type TemplateCategory,
} from '../data/starter-templates';
import { EmptyState, ErrorBanner } from './RequestState';

interface TemplatePickerModalProps {
  open: boolean;
  onClose: () => void;
}

const QUESTION_TYPE_LABELS: Record<string, string> = {
  MCQ: 'MCQ',
  TRUE_FALSE: 'True / False',
  MULTI_SELECT: 'Multi-Select',
  TYPED_ANSWER: 'Short Answer',
  POLL: 'Poll',
};

export function TemplatePickerModal({ open, onClose }: TemplatePickerModalProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'All' | TemplateCategory>('All');
  const [selectedId, setSelectedId] = useState<string>(STARTER_TEMPLATES[0]?.id ?? '');

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const filteredTemplates = useMemo(
    () => filterStarterTemplates(STARTER_TEMPLATES, { search, category }),
    [search, category],
  );

  const activeTemplate: StarterQuizTemplate | null = useMemo(
    () => filteredTemplates.find((tpl) => tpl.id === selectedId) ?? filteredTemplates[0] ?? null,
    [filteredTemplates, selectedId],
  );

  const createFromTemplateMutation = useMutation({
    mutationFn: (template: StarterQuizTemplate) => apiCreateQuiz(toCreateQuizPayload(template)),
    onSuccess: (createdQuiz) => {
      void queryClient.invalidateQueries({ queryKey: ['quizzes'] });
      onClose();
      navigate(`/host/quizzes/${createdQuiz.id}/edit`);
    },
  });

  if (!open) return null;

  const errorMessage =
    createFromTemplateMutation.error instanceof ApiClientError
      ? createFromTemplateMutation.error.message
      : createFromTemplateMutation.error?.message;

  return (
    <div
      className="template-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Browse Starter Quiz Templates"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="template-modal-panel card">
        <div className="q-list-header">
          <div>
            <span className="badge">Starter Library</span>
            <h2 className="page-title">Browse Starter Templates</h2>
            <p className="muted-note">
              Pick a curated template to clone into your quizzes and customize in the builder.
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="template-toolbar">
          <input
            type="search"
            className="input template-search-input"
            placeholder="Search templates by title, subject, or topic..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search starter templates"
          />
          <div className="template-category-pills" role="tablist" aria-label="Template categories">
            {STARTER_TEMPLATE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={category === cat}
                className={`btn btn-xs ${category === cat ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setCategory(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {errorMessage && <ErrorBanner message={errorMessage} />}

        {filteredTemplates.length === 0 ? (
          <EmptyState
            title="No matching starter templates"
            description="Try clearing your search keyword or switching to All categories."
          />
        ) : (
          <div className="template-workspace">
            <div className="template-list" role="listbox" aria-label="Available templates">
              {filteredTemplates.map((tpl) => {
                const isSelected = activeTemplate?.id === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`template-card ${isSelected ? 'template-card-selected' : ''}`}
                    onClick={() => {
                      setSelectedId(tpl.id);
                      createFromTemplateMutation.reset();
                    }}
                  >
                    <div
                      className="template-card-accent"
                      style={{ backgroundColor: tpl.accentColor }}
                      aria-hidden="true"
                    />
                    <div className="template-card-top">
                      <span className="template-card-icon" aria-hidden="true">
                        {tpl.icon}
                      </span>
                      <div className="template-card-badges">
                        <span className="badge badge-muted">{tpl.questions.length} Qs</span>
                        <span className="badge badge-muted">~{tpl.estimatedMinutes}m</span>
                      </div>
                    </div>
                    <strong className="template-card-title">{tpl.title}</strong>
                    <span className="template-card-sub">
                      {tpl.subject} · {tpl.difficultyTag}
                    </span>
                    <p className="template-card-desc">{tpl.description}</p>
                  </button>
                );
              })}
            </div>

            {activeTemplate && (
              <section className="template-preview-pane" aria-label="Template question preview">
                <div className="template-preview-header">
                  <div>
                    <div className="quiz-card-meta">
                      <span className="badge">{activeTemplate.category}</span>
                      <span className="badge badge-muted">{activeTemplate.difficultyTag}</span>
                      <span className="badge badge-muted">
                        {activeTemplate.questions.length} Questions
                      </span>
                    </div>
                    <h3 className="section-heading" style={{ marginTop: '0.45rem' }}>
                      {activeTemplate.icon} {activeTemplate.title}
                    </h3>
                    <p className="muted-note">{activeTemplate.description}</p>
                  </div>

                  <button
                    type="button"
                    className="btn btn-arcade-green btn-sm"
                    disabled={createFromTemplateMutation.isPending}
                    onClick={() => createFromTemplateMutation.mutate(activeTemplate)}
                  >
                    {createFromTemplateMutation.isPending ? 'Creating Draft...' : 'Use Template'}
                  </button>
                </div>

                <ol className="template-question-list">
                  {activeTemplate.questions.map((q, idx) => (
                    <li key={q.id} className="template-question-item">
                      <div className="q-list-item-top">
                        <span className="badge badge-muted">
                          Q{idx + 1} · {QUESTION_TYPE_LABELS[q.type] ?? q.type}
                        </span>
                        <span className="badge badge-muted">{q.timeLimitSec}s</span>
                        {q.multiplier === 2 && <span className="badge badge-warn">2x Points</span>}
                      </div>
                      <p className="template-question-prompt">{q.text}</p>
                      {q.type === 'TYPED_ANSWER' ? (
                        <div className="button-row">
                          {q.acceptedAnswers.map((ans) => (
                            <span key={ans} className="badge badge-ok">
                              Accepted: {ans}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <div className="template-options-preview">
                          {q.options.map((opt) => (
                            <span
                              key={opt.id}
                              className={`badge ${opt.isCorrect ? 'badge-ok' : 'badge-muted'}`}
                            >
                              {opt.isCorrect ? '✓ ' : ''}
                              {opt.text}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

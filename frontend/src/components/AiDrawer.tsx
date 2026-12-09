import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import {
  MAX_AI_QUESTIONS_COUNT,
  MAX_AI_SPECIFICATIONS_CHARS,
  MAX_PDF_BYTES,
  type AiDifficulty,
  type Question,
  type QuestionType,
} from '@ps04/contracts';
import { ApiClientError, apiGenerateAiQuiz } from '../lib/api';
import { ErrorBanner } from './RequestState';

interface AiDrawerProps {
  open: boolean;
  remainingCapacity: number;
  onClose: () => void;
  onInsertQuestions: (questions: Question[]) => void;
}

const ALL_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'MCQ', label: 'MCQ' },
  { value: 'TRUE_FALSE', label: 'True / False' },
  { value: 'MULTI_SELECT', label: 'Multi-Select' },
  { value: 'TYPED_ANSWER', label: 'Typed Answer' },
  { value: 'POLL', label: 'Poll' },
];

export function AiDrawer({ open, remainingCapacity, onClose, onInsertQuestions }: AiDrawerProps) {
  const [sourceMode, setSourceMode] = useState<'TOPIC' | 'PDF'>('TOPIC');
  const [topic, setTopic] = useState('');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [count, setCount] = useState(5);
  const [difficulty, setDifficulty] = useState<AiDifficulty>('MEDIUM');
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>(['MCQ', 'TRUE_FALSE']);
  const [specifications, setSpecifications] = useState('');
  const [clientError, setClientError] = useState('');

  const [drafts, setDrafts] = useState<Question[]>([]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());

  const generateMutation = useMutation({
    mutationFn: (formData: FormData) => apiGenerateAiQuiz(formData),
    onSuccess: (data) => {
      setClientError('');
      setDrafts(data.draftQuestions);
      setCheckedIds(new Set(data.draftQuestions.map((q) => q.id)));
    },
  });

  if (!open) return null;

  function toggleType(type: QuestionType) {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length > 1 ? prev.filter((t) => t !== type) : prev;
      }
      return [...prev, type];
    });
  }

  function handleGenerate(event: FormEvent) {
    event.preventDefault();
    setClientError('');

    if (selectedTypes.length === 0) {
      setClientError('Select at least one question type');
      return;
    }

    const formData = new FormData();
    formData.append('count', String(count));
    formData.append('difficulty', difficulty);
    formData.append('types', JSON.stringify(selectedTypes));
    if (specifications.trim()) {
      formData.append('specifications', specifications.trim());
    }

    if (sourceMode === 'TOPIC') {
      if (!topic.trim()) {
        setClientError('Enter a topic to generate questions');
        return;
      }
      formData.append('topic', topic.trim());
    } else {
      if (!pdfFile) {
        setClientError('Select a text-based PDF file (max 10 MB)');
        return;
      }
      if (pdfFile.size > MAX_PDF_BYTES) {
        setClientError('PDF file exceeds the 10 MB limit');
        return;
      }
      formData.append('pdf', pdfFile);
    }

    generateMutation.mutate(formData);
  }

  function handleInsert() {
    const selected = drafts.filter((q) => checkedIds.has(q.id)).slice(0, remainingCapacity);
    if (selected.length === 0) return;
    onInsertQuestions(selected);
    setDrafts([]);
    setCheckedIds(new Set());
    onClose();
  }

  const serverError =
    generateMutation.error instanceof ApiClientError
      ? generateMutation.error.message
      : generateMutation.error?.message;

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="AI Quiz Generator">
      <div className="drawer-panel card">
        <div className="q-list-header">
          <div>
            <h2 className="section-heading">AI Question Generator</h2>
            <p className="muted-note">
              Generate draft questions from a topic or text-based PDF, then review before inserting.
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <form className="stack-form" onSubmit={handleGenerate}>
          <div className="button-row" role="tablist" aria-label="Input source">
            <button
              type="button"
              className={`btn btn-sm ${sourceMode === 'TOPIC' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setSourceMode('TOPIC');
                setClientError('');
                generateMutation.reset();
              }}
            >
              From Topic
            </button>
            <button
              type="button"
              className={`btn btn-sm ${sourceMode === 'PDF' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => {
                setSourceMode('PDF');
                setClientError('');
                generateMutation.reset();
              }}
            >
              From PDF (max 10 MB)
            </button>
          </div>

          {sourceMode === 'TOPIC' ? (
            <label className="field">
              <span className="field-label">Topic or Learning Objective</span>
              <textarea
                className="input textarea"
                rows={2}
                maxLength={500}
                placeholder="e.g. HTTP status codes, REST semantics, and caching"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              />
            </label>
          ) : (
            <label className="field">
              <span className="field-label">Upload Text-Based PDF</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="input"
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              />
            </label>
          )}

          <div className="form-grid">
            <label className="field">
              <span className="field-label">Question Count (1–{MAX_AI_QUESTIONS_COUNT})</span>
              <input
                type="number"
                className="input"
                min={1}
                max={MAX_AI_QUESTIONS_COUNT}
                value={count}
                onChange={(e) =>
                  setCount(
                    Math.max(1, Math.min(MAX_AI_QUESTIONS_COUNT, Number(e.target.value) || 5)),
                  )
                }
              />
            </label>

            <label className="field">
              <span className="field-label">Difficulty</span>
              <select
                className="input"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as AiDifficulty)}
              >
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </label>
          </div>

          <div className="field">
            <span className="field-label">Question Types</span>
            <div className="button-row">
              {ALL_TYPES.map((t) => (
                <label key={t.value} className="correct-toggle">
                  <input
                    type="checkbox"
                    checked={selectedTypes.includes(t.value)}
                    onChange={() => toggleType(t.value)}
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>
          </div>

          <label className="field">
            <div className="q-list-header" style={{ marginBottom: 0 }}>
              <span className="field-label">Custom Specifications &amp; Style (Optional)</span>
              <span className="muted-note">
                {specifications.length} / {MAX_AI_SPECIFICATIONS_CHARS}
              </span>
            </div>
            <textarea
              className="input textarea"
              rows={3}
              maxLength={MAX_AI_SPECIFICATIONS_CHARS}
              placeholder="e.g., Include short JavaScript/Python code snippets, focus on conceptual edge cases, avoid trivial definitions, keep options concise..."
              value={specifications}
              onChange={(e) => setSpecifications(e.target.value)}
            />
          </label>

          {(clientError || serverError) && (
            <ErrorBanner
              message={
                generateMutation.error instanceof ApiClientError &&
                generateMutation.error.code === 'SERVICE_UNAVAILABLE'
                  ? 'AI Quiz Forge is not configured yet: add GEMINI_API_KEY in backend/.env and restart the backend server.'
                  : clientError || serverError || ''
              }
            />
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={generateMutation.isPending || remainingCapacity <= 0}
          >
            {generateMutation.isPending ? 'Generating Drafts...' : 'Generate Draft Questions'}
          </button>
        </form>

        {drafts.length > 0 && (
          <section className="ai-review-section">
            <div className="q-list-header">
              <h3 className="section-heading">Review Drafts ({drafts.length})</h3>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={checkedIds.size === 0 || remainingCapacity <= 0}
                onClick={handleInsert}
              >
                Insert {Math.min(checkedIds.size, remainingCapacity)} into Quiz
              </button>
            </div>

            <ul className="ai-draft-list">
              {drafts.map((q, idx) => (
                <li key={q.id} className="ai-draft-item">
                  <div className="q-list-item-top">
                    <label className="correct-toggle">
                      <input
                        type="checkbox"
                        checked={checkedIds.has(q.id)}
                        onChange={(e) => {
                          setCheckedIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(q.id);
                            else next.delete(q.id);
                            return next;
                          });
                        }}
                      />
                      <span>Include</span>
                    </label>
                    <span className="badge badge-muted">{q.type}</span>
                    <span className="muted-note">{q.timeLimitSec}s</span>
                  </div>

                  <input
                    type="text"
                    className="input"
                    value={q.text}
                    aria-label={`Draft question ${idx + 1} text`}
                    onChange={(e) =>
                      setDrafts((prev) =>
                        prev.map((item) =>
                          item.id === q.id ? { ...item, text: e.target.value } : item,
                        ),
                      )
                    }
                  />

                  {q.type === 'TYPED_ANSWER' ? (
                    <p className="muted-note">Accepted: {q.acceptedAnswers.join(', ')}</p>
                  ) : (
                    <div className="button-row">
                      {q.options.map((opt) => (
                        <span
                          key={opt.id}
                          className={`badge ${opt.isCorrect ? 'badge-ok' : 'badge-muted'}`}
                        >
                          {opt.text}
                        </span>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

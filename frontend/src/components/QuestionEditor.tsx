import { useState } from 'react';
import {
  QuestionSchema,
  type Question,
  type QuestionMultiplier,
  type QuestionOption,
  type QuestionType,
} from '@ps04/contracts';
import { ApiClientError, apiUploadImage } from '../lib/api';
import { shuffleQuestionOptions, swapQuestionOptions } from '../lib/question-options';

interface QuestionEditorProps {
  question: Question;
  index: number;
  onChange: (updated: Question) => void;
}

const QUESTION_TYPES: Array<{ value: QuestionType; label: string }> = [
  { value: 'MCQ', label: 'Multiple Choice (Single)' },
  { value: 'TRUE_FALSE', label: 'True / False' },
  { value: 'MULTI_SELECT', label: 'Multi-Select' },
  { value: 'TYPED_ANSWER', label: 'Typed Answer' },
  { value: 'POLL', label: 'Poll (No Points)' },
];

const TIME_PRESETS = [10, 20, 30, 60, 90, 120];

function makeOptionId(): string {
  return `opt_${Math.random().toString(36).slice(2, 10)}`;
}

function adaptQuestionForType(question: Question, nextType: QuestionType): Question {
  if (nextType === question.type) return question;

  if (nextType === 'TRUE_FALSE') {
    return {
      ...question,
      type: 'TRUE_FALSE',
      options: [
        { id: makeOptionId(), text: 'True', isCorrect: true },
        { id: makeOptionId(), text: 'False', isCorrect: false },
      ],
      acceptedAnswers: [],
      multiplier: question.multiplier === 0 ? 1 : question.multiplier,
    };
  }

  if (nextType === 'TYPED_ANSWER') {
    return {
      ...question,
      type: 'TYPED_ANSWER',
      options: [],
      acceptedAnswers: question.acceptedAnswers.length > 0 ? question.acceptedAnswers : [''],
      multiplier: question.multiplier === 0 ? 1 : question.multiplier,
    };
  }

  const baseOptions: QuestionOption[] =
    question.options.length >= 2
      ? question.options.slice(0, nextType === 'MCQ' ? 4 : 6)
      : [
          { id: makeOptionId(), text: 'Option 1', isCorrect: nextType !== 'POLL' },
          { id: makeOptionId(), text: 'Option 2', isCorrect: nextType === 'MULTI_SELECT' },
        ];

  if (nextType === 'POLL') {
    return {
      ...question,
      type: 'POLL',
      options: baseOptions.map((o) => ({ ...o, isCorrect: false })),
      acceptedAnswers: [],
      multiplier: 0,
    };
  }

  if (nextType === 'MCQ') {
    let seenCorrect = false;
    const normalized = baseOptions.map((o, idx) => {
      if (o.isCorrect && !seenCorrect) {
        seenCorrect = true;
        return o;
      }
      if (!seenCorrect && idx === 0 && baseOptions.every((opt) => !opt.isCorrect)) {
        seenCorrect = true;
        return { ...o, isCorrect: true };
      }
      return { ...o, isCorrect: false };
    });
    return {
      ...question,
      type: 'MCQ',
      options: normalized,
      acceptedAnswers: [],
      multiplier: question.multiplier === 0 ? 1 : question.multiplier,
    };
  }

  // MULTI_SELECT
  let correctCount = baseOptions.filter((o) => o.isCorrect).length;
  const multiOptions = baseOptions.map((o) => {
    if (!o.isCorrect && correctCount < 2) {
      correctCount += 1;
      return { ...o, isCorrect: true };
    }
    return o;
  });

  return {
    ...question,
    type: 'MULTI_SELECT',
    options: multiOptions,
    acceptedAnswers: [],
    multiplier: question.multiplier === 0 ? 1 : question.multiplier,
  };
}

export function QuestionEditor({ question, index, onChange }: QuestionEditorProps) {
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const validation = QuestionSchema.safeParse(question);
  const validationIssues = validation.success
    ? []
    : validation.error.issues.map((issue) => issue.message);

  const maxOptions = question.type === 'MCQ' ? 4 : question.type === 'TRUE_FALSE' ? 2 : 6;
  const minOptions = 2;

  function updateOption(optIndex: number, patch: Partial<QuestionOption>) {
    const nextOptions = question.options.map((opt, idx) => {
      if (idx !== optIndex) {
        if (
          patch.isCorrect === true &&
          (question.type === 'MCQ' || question.type === 'TRUE_FALSE')
        ) {
          return { ...opt, isCorrect: false };
        }
        return opt;
      }
      return { ...opt, ...patch };
    });
    onChange({ ...question, options: nextOptions });
  }

  function addOption() {
    if (question.options.length >= maxOptions) return;
    onChange({
      ...question,
      options: [
        ...question.options,
        {
          id: makeOptionId(),
          text: `Option ${question.options.length + 1}`,
          isCorrect: false,
        },
      ],
    });
  }

  function removeOption(optIndex: number) {
    if (question.options.length <= minOptions) return;
    onChange({
      ...question,
      options: question.options.filter((_, idx) => idx !== optIndex),
    });
  }

  function updateAcceptedAnswer(ansIndex: number, value: string) {
    const next = question.acceptedAnswers.map((ans, idx) => (idx === ansIndex ? value : ans));
    onChange({ ...question, acceptedAnswers: next });
  }

  function addAcceptedAnswer() {
    if (question.acceptedAnswers.length >= 20) return;
    onChange({ ...question, acceptedAnswers: [...question.acceptedAnswers, ''] });
  }

  function removeAcceptedAnswer(ansIndex: number) {
    if (question.acceptedAnswers.length <= 1) return;
    onChange({
      ...question,
      acceptedAnswers: question.acceptedAnswers.filter((_, idx) => idx !== ansIndex),
    });
  }

  return (
    <section className="q-editor-panel" aria-label={`Edit question ${index + 1}`}>
      <div className="q-editor-header">
        <h2 className="section-heading">Question {index + 1}</h2>
        <span className={`badge ${validation.success ? 'badge-ok' : 'badge-warn'}`}>
          {validation.success ? 'Valid' : 'Needs fixes'}
        </span>
      </div>

      <div className="form-grid">
        <label className="field">
          <span className="field-label">Question Type</span>
          <select
            className="input"
            value={question.type}
            onChange={(e) =>
              onChange(adaptQuestionForType(question, e.target.value as QuestionType))
            }
          >
            {QUESTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">Time Limit (5–120s)</span>
          <div className="inline-controls">
            <input
              type="number"
              className="input"
              min={5}
              max={120}
              value={question.timeLimitSec}
              onChange={(e) =>
                onChange({
                  ...question,
                  timeLimitSec: Math.max(5, Math.min(120, Number(e.target.value) || 20)),
                })
              }
            />
            <select
              aria-label="Quick time presets"
              className="input"
              value={TIME_PRESETS.includes(question.timeLimitSec) ? question.timeLimitSec : ''}
              onChange={(e) => {
                if (e.target.value) {
                  onChange({ ...question, timeLimitSec: Number(e.target.value) });
                }
              }}
            >
              <option value="">Presets</option>
              {TIME_PRESETS.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}s
                </option>
              ))}
            </select>
          </div>
        </label>

        <label className="field">
          <span className="field-label">Points Multiplier</span>
          <select
            className="input"
            disabled={question.type === 'POLL'}
            value={question.type === 'POLL' ? 0 : question.multiplier}
            onChange={(e) =>
              onChange({
                ...question,
                multiplier: Number(e.target.value) as QuestionMultiplier,
              })
            }
          >
            <option value={0}>0x (No points)</option>
            <option value={1}>1x (Standard)</option>
            <option value={2}>2x (Double points)</option>
          </select>
        </label>
      </div>

      <label className="field">
        <span className="field-label">Question Prompt</span>
        <textarea
          className="input textarea"
          rows={3}
          maxLength={500}
          value={question.text}
          placeholder="Ask a clear question..."
          onChange={(e) => onChange({ ...question, text: e.target.value })}
        />
      </label>

      <div className="field">
        <span className="field-label">Optional Image (URL or Upload)</span>
        <div className="image-upload-row">
          <input
            type="url"
            className="input"
            value={question.imageUrl ?? ''}
            placeholder="https://example.com/diagram.png"
            onChange={(e) => onChange({ ...question, imageUrl: e.target.value })}
          />
          <label className="btn btn-secondary btn-sm upload-btn-label">
            {uploadingImage ? 'Uploading...' : 'Upload Image'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              disabled={uploadingImage}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setUploadingImage(true);
                setUploadError('');
                try {
                  const uploaded = await apiUploadImage(file);
                  onChange({ ...question, imageUrl: uploaded.url });
                } catch (err) {
                  setUploadError(
                    err instanceof ApiClientError ? err.message : 'Image upload failed',
                  );
                } finally {
                  setUploadingImage(false);
                }
              }}
            />
          </label>
        </div>
        {uploadError && <p className="field-error">{uploadError}</p>}
      </div>

      {question.imageUrl && (
        <div className="image-preview-wrap">
          <img className="image-preview" src={question.imageUrl} alt="Question visual preview" />
        </div>
      )}

      {question.type === 'TYPED_ANSWER' ? (
        <div className="options-block">
          <div className="options-header">
            <span className="field-label">Accepted Answer Variants (case-insensitive)</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={addAcceptedAnswer}>
              + Add Variant
            </button>
          </div>
          <div className="options-stack">
            {question.acceptedAnswers.map((variant, ansIndex) => (
              <div key={ansIndex} className="option-row">
                <input
                  type="text"
                  className="input"
                  maxLength={120}
                  value={variant}
                  placeholder={`Accepted answer ${ansIndex + 1}`}
                  onChange={(e) => updateAcceptedAnswer(ansIndex, e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={question.acceptedAnswers.length <= 1}
                  onClick={() => removeAcceptedAnswer(ansIndex)}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="options-block">
          <div className="options-header">
            <span className="field-label">
              {question.type === 'POLL'
                ? 'Poll Choices (no right/wrong answer)'
                : question.type === 'MULTI_SELECT'
                  ? 'Answer Options (check at least 2 correct)'
                  : 'Answer Options (select 1 correct)'}
            </span>
            {question.type !== 'TRUE_FALSE' && (
              <div className="button-row">
                {question.options.length >= 2 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onChange(shuffleQuestionOptions(question))}
                  >
                    Shuffle Options
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={question.options.length >= maxOptions}
                  onClick={addOption}
                >
                  + Add Option
                </button>
              </div>
            )}
          </div>

          <div className="options-stack">
            {question.options.map((opt, optIndex) => {
              const colorSlot = optIndex % 6;
              const shapeGlyph = ['▲', '◆', '●', '■', '⬡', '★'][colorSlot]!;
              return (
                <div key={opt.id} className={`option-row option-row-${colorSlot}`}>
                  <span className={`option-swatch swatch-${colorSlot}`} aria-hidden="true">
                    {shapeGlyph}
                  </span>
                  {question.type !== 'POLL' && (
                    <label className="correct-toggle">
                      <input
                        type={question.type === 'MULTI_SELECT' ? 'checkbox' : 'radio'}
                        name={`correct-${question.id}`}
                        checked={opt.isCorrect}
                        onChange={(e) => updateOption(optIndex, { isCorrect: e.target.checked })}
                      />
                      <span>Correct</span>
                    </label>
                  )}

                  <input
                    type="text"
                    className="input"
                    maxLength={200}
                    disabled={question.type === 'TRUE_FALSE'}
                    value={opt.text}
                    placeholder={`Option ${optIndex + 1}`}
                    onChange={(e) => updateOption(optIndex, { text: e.target.value })}
                  />

                  {question.type !== 'TRUE_FALSE' && (
                    <div className="option-reorder-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={optIndex === 0}
                        aria-label={`Move option ${optIndex + 1} up`}
                        title="Swap with option above"
                        onClick={() =>
                          onChange(swapQuestionOptions(question, optIndex, optIndex - 1))
                        }
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-xs"
                        disabled={optIndex === question.options.length - 1}
                        aria-label={`Move option ${optIndex + 1} down`}
                        title="Swap with option below"
                        onClick={() =>
                          onChange(swapQuestionOptions(question, optIndex, optIndex + 1))
                        }
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-xs"
                        disabled={question.options.length <= minOptions}
                        onClick={() => removeOption(optIndex)}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {validationIssues.length > 0 && (
        <ul className="validation-list" role="alert">
          {validationIssues.map((msg, idx) => (
            <li key={idx}>{msg}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

import { QuestionSchema, type Question } from '@ps04/contracts';

interface QuestionPreviewPaneProps {
  questions: Question[];
  selectedIndex: number;
  selectedQuestion: Question | null;
  onSelectQuestion: (questionId: string) => void;
  onUpdateQuestion: (updated: Question) => void;
}

const OPTION_STYLES = ['opt-red', 'opt-blue', 'opt-amber', 'opt-green', 'opt-purple', 'opt-teal'];
const OPTION_SHAPES = ['▲', '◆', '●', '■', '⬡', '★'];

const TYPE_BADGES: Record<Question['type'], string> = {
  MCQ: 'MCQ',
  TRUE_FALSE: 'True / False',
  MULTI_SELECT: 'Multi-Select',
  TYPED_ANSWER: 'Typed Answer',
  POLL: 'Poll',
};

function renderFormattedPrompt(promptText: string) {
  const trimmed = promptText.trim();
  if (!trimmed) {
    return <p className="preview-prompt-empty">Enter a question prompt on the left...</p>;
  }

  const segments = trimmed.split(/```(?:[a-zA-Z0-9_-]+)?\n?([\s\S]*?)```/g);
  return segments.map((part, idx) => {
    if (idx % 2 === 1) {
      return (
        <pre key={idx} className="preview-code-block">
          <code>{part.trimEnd()}</code>
        </pre>
      );
    }
    const clean = part.trim();
    if (!clean) return null;
    return (
      <p key={idx} className="preview-prompt-text">
        {clean}
      </p>
    );
  });
}

export function QuestionPreviewPane({
  questions,
  selectedIndex,
  selectedQuestion,
  onSelectQuestion,
  onUpdateQuestion,
}: QuestionPreviewPaneProps) {
  function toggleCorrectFromPreview(optionId: string) {
    if (!selectedQuestion) return;
    if (selectedQuestion.type === 'POLL' || selectedQuestion.type === 'TYPED_ANSWER') return;

    const nextOptions = selectedQuestion.options.map((opt) => {
      if (selectedQuestion.type === 'MCQ' || selectedQuestion.type === 'TRUE_FALSE') {
        return { ...opt, isCorrect: opt.id === optionId };
      }
      return opt.id === optionId ? { ...opt, isCorrect: !opt.isCorrect } : opt;
    });

    onUpdateQuestion({
      ...selectedQuestion,
      options: nextOptions,
    });
  }

  return (
    <aside className="builder-sticky-preview card" aria-label="Sticky Live Question Preview">
      <div className="q-list-header" style={{ marginBottom: '0.45rem' }}>
        <div>
          <h2 className="section-heading">Live Question Preview</h2>
          <p className="muted-note">Quick-jump navigator &amp; student-view tile</p>
        </div>
        {selectedQuestion && (
          <span className="badge">
            Q{selectedIndex + 1} / {questions.length}
          </span>
        )}
      </div>

      {questions.length > 0 && (
        <nav className="preview-jump-grid" aria-label="Quick question jump">
          {questions.map((q, idx) => {
            const valid = QuestionSchema.safeParse(q).success;
            const isActive = idx === selectedIndex;
            return (
              <button
                key={q.id}
                type="button"
                className={`preview-jump-pill ${isActive ? 'preview-jump-active' : ''} ${
                  !valid ? 'preview-jump-invalid' : ''
                }`}
                aria-current={isActive ? 'step' : undefined}
                title={`Jump to Question ${idx + 1}${q.text.trim() ? `: ${q.text.trim().slice(0, 60)}` : ''}`}
                onClick={() => onSelectQuestion(q.id)}
              >
                Q{idx + 1}
              </button>
            );
          })}
        </nav>
      )}

      {!selectedQuestion ? (
        <div className="state-box" style={{ padding: '1.25rem 0.5rem' }}>
          <p className="muted-note">
            Select or add a question to preview its live student appearance here.
          </p>
        </div>
      ) : (
        <div className="preview-student-stage">
          <div className="preview-meta-strip">
            <span className="q-type-pill">{TYPE_BADGES[selectedQuestion.type]}</span>
            <span className="badge badge-muted">{selectedQuestion.timeLimitSec}s</span>
            <span className="badge badge-muted">{selectedQuestion.multiplier}x pts</span>
          </div>

          <div className="preview-prompt-card">
            {renderFormattedPrompt(selectedQuestion.text)}
            {selectedQuestion.imageUrl && (
              <img
                src={selectedQuestion.imageUrl}
                alt="Question visual preview"
                className="preview-stage-img"
              />
            )}
          </div>

          {selectedQuestion.type === 'TYPED_ANSWER' ? (
            <div className="preview-typed-box">
              <span className="field-label">Accepted Typed Answers</span>
              <div className="button-row" style={{ marginTop: '0.35rem' }}>
                {selectedQuestion.acceptedAnswers.filter((a) => a.trim()).length > 0 ? (
                  selectedQuestion.acceptedAnswers
                    .filter((a) => a.trim())
                    .map((ans, idx) => (
                      <span key={idx} className="badge badge-ok">
                        {ans}
                      </span>
                    ))
                ) : (
                  <span className="muted-note">No accepted answers yet</span>
                )}
              </div>
            </div>
          ) : (
            <div className="preview-options-list">
              {selectedQuestion.options.map((opt, optIdx) => {
                const slot = optIdx % 6;
                const letter = String.fromCharCode(65 + optIdx);
                const canToggle = selectedQuestion.type !== 'POLL';
                return (
                  <div
                    key={opt.id}
                    className={`preview-option-tile ${OPTION_STYLES[slot]!} ${
                      opt.isCorrect ? 'preview-option-correct' : ''
                    }`}
                  >
                    <span className="preview-opt-shape" aria-hidden="true">
                      {OPTION_SHAPES[slot]!}
                    </span>
                    <span className="preview-opt-letter">{letter}.</span>
                    <span className="preview-opt-text">
                      {opt.text.trim() || `Option ${optIdx + 1}`}
                    </span>
                    {canToggle && (
                      <button
                        type="button"
                        className={`preview-correct-toggle ${
                          opt.isCorrect ? 'preview-correct-on' : 'preview-correct-off'
                        }`}
                        aria-pressed={opt.isCorrect}
                        onClick={() => toggleCorrectFromPreview(opt.id)}
                      >
                        {opt.isCorrect ? '✓ Correct' : 'Mark'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { MAX_QUESTIONS_PER_QUIZ, QuestionSchema, type Question } from '@ps04/contracts';

interface QuestionListProps {
  questions: Question[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onReorder: (nextQuestions: Question[]) => void;
  onAdd: () => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

const TYPE_LABELS: Record<Question['type'], string> = {
  MCQ: 'MCQ',
  TRUE_FALSE: 'True/False',
  MULTI_SELECT: 'Multi-select',
  TYPED_ANSWER: 'Typed',
  POLL: 'Poll',
};

function SortableQuestionItem({
  question,
  index,
  total,
  selected,
  onSelect,
  onMove,
  onDuplicate,
  onDelete,
  canDuplicate,
}: {
  question: Question;
  index: number;
  total: number;
  selected: boolean;
  onSelect: () => void;
  onMove: (from: number, to: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  canDuplicate: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: question.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.65 : 1,
  };

  const valid = QuestionSchema.safeParse(question).success;

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={`q-list-item ${selected ? 'q-list-item-selected' : ''}`}
    >
      <div className="q-list-item-top">
        <button
          type="button"
          className="q-drag-handle"
          aria-label={`Drag question ${index + 1}`}
          {...attributes}
          {...listeners}
        >
          ⋮⋮
        </button>

        <button type="button" className="q-select-btn" onClick={onSelect}>
          <span className="q-index">Q{index + 1}</span>
          <span className="q-type-pill">{TYPE_LABELS[question.type]}</span>
          <span className={`q-valid-dot ${valid ? 'q-valid-ok' : 'q-valid-bad'}`}>
            {valid ? 'Ready' : 'Needs fix'}
          </span>
        </button>
      </div>

      <button type="button" className="q-preview-text" onClick={onSelect}>
        {question.text.trim() || 'Untitled question'}
      </button>

      <div className="q-item-actions">
        <button
          type="button"
          className="btn btn-secondary btn-xs"
          disabled={index === 0}
          aria-label={`Move question ${index + 1} up`}
          onClick={() => onMove(index, index - 1)}
        >
          ↑
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-xs"
          disabled={index === total - 1}
          aria-label={`Move question ${index + 1} down`}
          onClick={() => onMove(index, index + 1)}
        >
          ↓
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-xs"
          disabled={!canDuplicate}
          aria-label={`Duplicate question ${index + 1}`}
          onClick={onDuplicate}
        >
          Copy
        </button>
        <button
          type="button"
          className="btn btn-danger btn-xs"
          aria-label={`Delete question ${index + 1}`}
          onClick={onDelete}
        >
          Delete
        </button>
      </div>
    </li>
  );
}

export function QuestionList({
  questions,
  selectedId,
  onSelect,
  onReorder,
  onAdd,
  onDuplicate,
  onDelete,
}: QuestionListProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function reindex(items: Question[]): Question[] {
    return items.map((q, order) => ({ ...q, order }));
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = questions.findIndex((q) => q.id === active.id);
    const newIndex = questions.findIndex((q) => q.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    onReorder(reindex(arrayMove(questions, oldIndex, newIndex)));
  }

  function handleMove(from: number, to: number) {
    if (to < 0 || to >= questions.length) return;
    onReorder(reindex(arrayMove(questions, from, to)));
  }

  return (
    <aside className="q-list-panel" aria-label="Question list">
      <div className="q-list-header">
        <h2 className="section-heading">
          Questions ({questions.length}/{MAX_QUESTIONS_PER_QUIZ})
        </h2>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={questions.length >= MAX_QUESTIONS_PER_QUIZ}
          onClick={onAdd}
        >
          + Add
        </button>
      </div>

      {questions.length === 0 ? (
        <p className="muted-note">No questions yet. Add your first question to build this quiz.</p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={questions.map((q) => q.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="q-list">
              {questions.map((question, index) => (
                <SortableQuestionItem
                  key={question.id}
                  question={question}
                  index={index}
                  total={questions.length}
                  selected={question.id === selectedId}
                  onSelect={() => onSelect(question.id)}
                  onMove={handleMove}
                  onDuplicate={() => onDuplicate(question.id)}
                  onDelete={() => onDelete(question.id)}
                  canDuplicate={questions.length < MAX_QUESTIONS_PER_QUIZ}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </aside>
  );
}

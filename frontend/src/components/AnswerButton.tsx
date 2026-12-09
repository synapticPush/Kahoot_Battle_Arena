import { motion } from 'framer-motion';

interface AnswerButtonProps {
  index: number;
  text: string;
  selected?: boolean;
  disabled?: boolean;
  state?: 'neutral' | 'correct' | 'wrong';
  onClick: () => void;
}

const OPTION_PALETTE = [
  { className: 'opt-red', label: 'Triangle' },
  { className: 'opt-blue', label: 'Diamond' },
  { className: 'opt-amber', label: 'Circle' },
  { className: 'opt-green', label: 'Square' },
  { className: 'opt-purple', label: 'Hexagon' },
  { className: 'opt-teal', label: 'Star' },
];

function OptionShape({ index }: { index: number }) {
  const variant = index % 6;
  return (
    <svg className="opt-shape" viewBox="0 0 24 24" aria-hidden="true">
      {variant === 0 && <polygon points="12,3 22,20 2,20" fill="currentColor" />}
      {variant === 1 && <polygon points="12,2 22,12 12,22 2,12" fill="currentColor" />}
      {variant === 2 && <circle cx="12" cy="12" r="9" fill="currentColor" />}
      {variant === 3 && <rect x="4" y="4" width="16" height="16" rx="2" fill="currentColor" />}
      {variant === 4 && <polygon points="12,2 21,7 21,17 12,22 3,17 3,7" fill="currentColor" />}
      {variant === 5 && (
        <polygon points="12,2 15,9 22,9 16,14 18,21 12,17 6,21 8,14 2,9 9,9" fill="currentColor" />
      )}
    </svg>
  );
}

export function AnswerButton({
  index,
  text,
  selected = false,
  disabled = false,
  state = 'neutral',
  onClick,
}: AnswerButtonProps) {
  const palette = OPTION_PALETTE[index % OPTION_PALETTE.length]!;

  const animateState =
    state === 'correct'
      ? { scale: [1, 1.05, 1], transition: { duration: 0.35 } }
      : state === 'wrong'
        ? { x: [0, -7, 7, -4, 4, 0], transition: { duration: 0.35 } }
        : selected
          ? { scale: 1.02, x: 0 }
          : { scale: 1, x: 0 };

  return (
    <motion.button
      type="button"
      className={`answer-btn ${palette.className} ${selected ? 'answer-btn-selected' : ''} ${
        state === 'correct' ? 'answer-btn-correct' : state === 'wrong' ? 'answer-btn-wrong' : ''
      }`}
      disabled={disabled}
      aria-pressed={selected}
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.97, y: 3 }}
      animate={animateState}
      transition={{ type: 'spring', stiffness: 460, damping: 28 }}
      onClick={onClick}
    >
      <span className="answer-btn-icon" aria-label={palette.label}>
        <OptionShape index={index} />
      </span>
      <span className="answer-btn-text">{text}</span>
      {selected && (
        <span className="answer-btn-check" aria-hidden="true">
          ✓
        </span>
      )}
    </motion.button>
  );
}

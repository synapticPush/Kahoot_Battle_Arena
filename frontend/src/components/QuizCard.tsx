import type { QuizSummary } from '@ps04/contracts';
import { Link } from 'react-router-dom';

interface QuizCardProps {
  quiz: QuizSummary;
  onLaunch: (quiz: QuizSummary) => void;
  onDuplicate: (quiz: QuizSummary) => void;
  onArchive: (quiz: QuizSummary) => void;
  isBusy?: boolean;
}

export function QuizCard({ quiz, onLaunch, onDuplicate, onArchive, isBusy }: QuizCardProps) {
  const canLaunch = quiz.questionCount > 0;

  return (
    <article className="quiz-card">
      <div className="quiz-card-accent" aria-hidden="true" />
      {quiz.coverUrl ? (
        <img className="quiz-card-cover" src={quiz.coverUrl} alt="" />
      ) : (
        <div className="quiz-card-cover quiz-card-cover-placeholder" aria-hidden="true">
          {quiz.subject || 'Quiz'}
        </div>
      )}

      <div className="quiz-card-body">
        <div className="quiz-card-meta">
          <span className="badge">{quiz.subject || 'General'}</span>
          <span className="badge badge-muted">{quiz.visibility}</span>
          <span className="badge badge-muted">{quiz.questionCount} Qs</span>
        </div>

        <h2 className="quiz-card-title">{quiz.title}</h2>
        {quiz.description && <p className="quiz-card-desc">{quiz.description}</p>}

        <p className="quiz-card-submeta">
          Rev {quiz.revision} · Played {quiz.timesPlayed}x
          {quiz.lastPlayedAt
            ? ` · Last played ${new Date(quiz.lastPlayedAt).toLocaleDateString()}`
            : ''}
        </p>

        <div className="quiz-card-actions">
          <button
            type="button"
            className="btn btn-arcade-green btn-sm"
            disabled={!canLaunch || isBusy}
            title={canLaunch ? 'Launch live lobby' : 'Add at least 1 question before hosting'}
            onClick={() => onLaunch(quiz)}
          >
            HOST LIVE
          </button>
          <Link to={`/host/quizzes/${quiz.id}/edit`} className="btn btn-secondary btn-sm">
            Edit
          </Link>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={isBusy}
            onClick={() => onDuplicate(quiz)}
          >
            Copy
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={isBusy}
            onClick={() => onArchive(quiz)}
          >
            Archive
          </button>
        </div>
      </div>
    </article>
  );
}

import type { jsPDF as JsPdfType } from 'jspdf';
import type {
  LeaderboardEntry,
  PlayerQuestionOutcome,
  QuestionType,
  QuizReviewQuestion,
} from '@ps04/contracts';

const TYPE_LABELS: Record<QuestionType, string> = {
  MCQ: 'Multiple Choice',
  TRUE_FALSE: 'True / False',
  MULTI_SELECT: 'Multi Select',
  TYPED_ANSWER: 'Typed Answer',
  POLL: 'Poll',
};

export interface QuizAnswersPdfQuestionItem {
  questionNumber: number;
  type: QuestionType;
  typeLabel: string;
  prompt: string;
  timeLimitSec: number;
  options: Array<{
    letter: string;
    text: string;
    isCorrect: boolean;
  }>;
  acceptedAnswers: string[];
}

export interface QuizAnswersPdfData {
  quizTitle: string;
  dateLabel: string;
  totalQuestions: number;
  questions: QuizAnswersPdfQuestionItem[];
}

export interface ResultBreakdownRow {
  questionNumber: number;
  prompt: string;
  yourAnswer: string;
  correctAnswer: string;
  status: 'Correct' | 'Incorrect' | 'Unanswered' | 'Poll';
  pointsEarned: number;
  responseMs: number;
}

export interface RankingListPdfRow {
  rank: number;
  nickname: string;
  score: number;
  correctCount: number | null;
  accuracyPercent: number | null;
  isCurrentUser: boolean;
}

export interface RankingListPdfData {
  quizTitle: string;
  dateLabel: string;
  totalPlayers: number;
  currentPlayerRankLabel?: string;
  topThree: Array<{
    rank: number;
    nickname: string;
    score: number;
  }>;
  rankings: RankingListPdfRow[];
}
export interface ResultScorecardPdfData {
  quizTitle: string;
  dateLabel: string;
  playerName: string;
  rank: number | null;
  totalPlayers: number;
  rankLabel: string;
  score: number;
  accuracyPercent: number;
  correctCount: number;
  totalScoredQuestions: number;
  averageResponseMs: number;
  topThree: Array<{
    rank: number;
    nickname: string;
    score: number;
  }>;
  breakdown: ResultBreakdownRow[];
}

function toSafeSlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'quizpulse';
}

function formatDateLabel(date: Date): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function buildQuizAnswersPdfData(params: {
  quizTitle: string;
  generatedAt?: Date;
  quizReview: QuizReviewQuestion[];
}): QuizAnswersPdfData {
  const sorted = [...params.quizReview].sort((a, b) => a.questionIndex - b.questionIndex);
  return {
    quizTitle: params.quizTitle.trim() || 'QuizPulse Arena Quiz',
    dateLabel: formatDateLabel(params.generatedAt ?? new Date()),
    totalQuestions: sorted.length,
    questions: sorted.map((q, idx) => ({
      questionNumber: idx + 1,
      type: q.type,
      typeLabel: TYPE_LABELS[q.type] ?? q.type,
      prompt: q.text,
      timeLimitSec: q.timeLimitSec,
      options: q.options.map((opt, optIdx) => ({
        letter: String.fromCharCode(65 + optIdx),
        text: opt.text,
        isCorrect: opt.isCorrect,
      })),
      acceptedAnswers: [...q.acceptedAnswers],
    })),
  };
}

export function buildResultScorecardPdfData(params: {
  quizTitle: string;
  generatedAt?: Date;
  playerName: string;
  rank: number | null;
  totalPlayers: number;
  score: number;
  accuracy?: number;
  correctCount?: number;
  averageResponseMs?: number;
  podiumEntries: LeaderboardEntry[];
  quizReview: QuizReviewQuestion[];
  questionOutcomes: PlayerQuestionOutcome[];
}): ResultScorecardPdfData {
  const outcomeByIndex = new Map(params.questionOutcomes.map((o) => [o.questionIndex, o]));
  const sortedQuestions = [...params.quizReview].sort((a, b) => a.questionIndex - b.questionIndex);

  let derivedCorrect = 0;
  let totalScoredQuestions = 0;
  let totalResponseMs = 0;
  let respondedCount = 0;

  const breakdown: ResultBreakdownRow[] = sortedQuestions.map((q, idx) => {
    const outcome = outcomeByIndex.get(q.questionIndex);
    const optionMap = new Map(q.options.map((o) => [o.id, o.text]));

    let yourAnswer = 'No answer';
    if (outcome) {
      if (q.type === 'TYPED_ANSWER') {
        yourAnswer = outcome.submittedText?.trim() ? outcome.submittedText.trim() : 'No answer';
      } else if (outcome.submittedOptionIds.length > 0) {
        yourAnswer = outcome.submittedOptionIds
          .map((id) => optionMap.get(id) ?? id)
          .filter(Boolean)
          .join(', ');
      }
      if (outcome.responseMs > 0) {
        totalResponseMs += outcome.responseMs;
        respondedCount += 1;
      }
    }

    const correctAnswer =
      q.type === 'POLL'
        ? 'Survey / Poll (All valid)'
        : q.type === 'TYPED_ANSWER'
          ? q.acceptedAnswers.join(', ') || '—'
          : q.options
              .filter((o) => o.isCorrect)
              .map((o) => o.text)
              .join(', ') || '—';

    let status: ResultBreakdownRow['status'];
    if (q.type === 'POLL') {
      status = 'Poll';
    } else {
      totalScoredQuestions += 1;
      if (outcome?.correct === true) {
        status = 'Correct';
        derivedCorrect += 1;
      } else if (yourAnswer !== 'No answer') {
        status = 'Incorrect';
      } else {
        status = 'Unanswered';
      }
    }

    return {
      questionNumber: idx + 1,
      prompt: q.text,
      yourAnswer,
      correctAnswer,
      status,
      pointsEarned: outcome?.points ?? 0,
      responseMs: outcome?.responseMs ?? 0,
    };
  });

  const finalCorrect = params.correctCount ?? derivedCorrect;
  const accuracyPercent =
    params.accuracy !== undefined
      ? Math.round(params.accuracy)
      : totalScoredQuestions > 0
        ? Math.round((finalCorrect / totalScoredQuestions) * 100)
        : 0;

  const averageResponseMs =
    params.averageResponseMs ??
    (respondedCount > 0 ? Math.round(totalResponseMs / respondedCount) : 0);

  const topThree = [...params.podiumEntries]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3)
    .map((entry) => ({
      rank: entry.rank,
      nickname: entry.nickname,
      score: entry.score,
    }));

  const rankLabel =
    params.rank && params.totalPlayers > 0
      ? `#${params.rank} of ${params.totalPlayers}`
      : params.rank
        ? `#${params.rank}`
        : '—';

  return {
    quizTitle: params.quizTitle.trim() || 'QuizPulse Arena Quiz',
    dateLabel: formatDateLabel(params.generatedAt ?? new Date()),
    playerName: params.playerName.trim() || 'Arena Participant',
    rank: params.rank,
    totalPlayers: params.totalPlayers,
    rankLabel,
    score: params.score,
    accuracyPercent,
    correctCount: finalCorrect,
    totalScoredQuestions,
    averageResponseMs,
    topThree,
    breakdown,
  };
}

function addFooters(doc: JsPdfType, subtitle: string): void {
  const pageCount = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, pageHeight - 14, pageWidth - 14, pageHeight - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(subtitle, 14, pageHeight - 8);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 8, { align: 'right' });
  }
}

export async function downloadQuizWithAnswersPdf(data: QuizAnswersPdfData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Branded Header Banner
  doc.setFillColor(70, 23, 143);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(250, 204, 21);
  doc.rect(0, 34, pageWidth, 2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(254, 240, 138);
  doc.text('QUIZPULSE · OFFICIAL ANSWER KEY', margin, 11);

  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  const titleLines = doc.splitTextToSize(data.quizTitle, contentWidth - 45) as string[];
  doc.text(titleLines[0] ?? data.quizTitle, margin, 21);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(224, 231, 255);
  doc.text(`${data.dateLabel}  •  ${data.totalQuestions} Questions`, margin, 29);

  let y = 44;

  for (const q of data.questions) {
    const promptLines = doc.splitTextToSize(
      `${q.questionNumber}. ${q.prompt}`,
      contentWidth - 10,
    ) as string[];
    const optionBlockLines =
      q.type === 'TYPED_ANSWER'
        ? Math.max(
            1,
            (
              doc.splitTextToSize(
                `Accepted: ${q.acceptedAnswers.join(', ')}`,
                contentWidth - 18,
              ) as string[]
            ).length,
          )
        : q.options.reduce((acc, opt) => {
            const lines = doc.splitTextToSize(
              `${opt.letter}. ${opt.text}`,
              contentWidth - 46,
            ) as string[];
            return acc + Math.max(1, lines.length) * 5 + 3.5;
          }, 0);

    const estimatedHeight =
      14 +
      promptLines.length * 5.5 +
      (typeof optionBlockLines === 'number' ? optionBlockLines : 12) +
      8;

    if (y + estimatedHeight > pageHeight - 20) {
      doc.addPage();
      y = 18;
    }

    // Card header badge row
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(70, 23, 143);
    doc.text(`Q${q.questionNumber} · ${q.typeLabel.toUpperCase()} · ${q.timeLimitSec}s`, margin, y);
    y += 5;

    // Question text
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(24, 24, 27);
    doc.text(promptLines, margin, y);
    y += promptLines.length * 5.2 + 2;

    if (q.type === 'TYPED_ANSWER') {
      const acceptedText = `Accepted Answers: ${q.acceptedAnswers.join(', ') || '—'}`;
      const wrapped = doc.splitTextToSize(acceptedText, contentWidth - 12) as string[];
      const boxH = wrapped.length * 5 + 5;
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(22, 163, 74);
      doc.roundedRect(margin, y, contentWidth, boxH, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(21, 128, 61);
      doc.text(wrapped, margin + 4, y + 5);
      y += boxH + 6;
    } else {
      for (const opt of q.options) {
        const optLines = doc.splitTextToSize(
          `${opt.letter}. ${opt.text}`,
          contentWidth - 44,
        ) as string[];
        const rowH = Math.max(8, optLines.length * 4.8 + 3.5);
        if (y + rowH > pageHeight - 18) {
          doc.addPage();
          y = 18;
        }
        if (opt.isCorrect) {
          doc.setFillColor(236, 253, 245);
          doc.setDrawColor(22, 163, 74);
          doc.roundedRect(margin, y, contentWidth, rowH, 2, 2, 'FD');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(9.5);
          doc.setTextColor(21, 128, 61);
          doc.text(optLines, margin + 4, y + 5.2);
          doc.text('✓ Correct Answer', pageWidth - margin - 3, y + 5.2, { align: 'right' });
        } else {
          doc.setFillColor(248, 250, 252);
          doc.setDrawColor(226, 232, 240);
          doc.roundedRect(margin, y, contentWidth, rowH, 2, 2, 'FD');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9.5);
          doc.setTextColor(51, 65, 85);
          doc.text(optLines, margin + 4, y + 5.2);
        }
        y += rowH + 2.2;
      }
      y += 4;
    }
  }

  addFooters(doc, `QuizPulse · ${data.quizTitle} · Answer Key`);
  doc.save(`${toSafeSlug(data.quizTitle)}-quiz-and-answers.pdf`);
}

export async function downloadResultScorecardPdf(data: ResultScorecardPdfData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Certificate-style Header
  doc.setFillColor(43, 9, 82);
  doc.rect(0, 0, pageWidth, 40, 'F');
  doc.setFillColor(234, 179, 8);
  doc.rect(0, 40, pageWidth, 2.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(254, 240, 138);
  doc.text('QUIZPULSE · OFFICIAL RESULT SCORECARD', margin, 11);

  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(data.playerName, margin, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(224, 231, 255);
  doc.text(`${data.quizTitle}  •  ${data.dateLabel}`, margin, 31);

  // KPI Highlight Strip
  let y = 49;
  const cardGap = 4;
  const kpiWidth = (contentWidth - cardGap * 2) / 3;
  const kpis = [
    { label: 'FINAL RANK', value: data.rankLabel },
    { label: 'TOTAL SCORE', value: `${data.score.toLocaleString()} pts` },
    { label: 'ACCURACY', value: `${data.accuracyPercent}%` },
  ];

  kpis.forEach((kpi, idx) => {
    const x = margin + idx * (kpiWidth + cardGap);
    doc.setFillColor(245, 243, 255);
    doc.setDrawColor(167, 139, 250);
    doc.roundedRect(x, y, kpiWidth, 20, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(109, 40, 217);
    doc.text(kpi.label, x + kpiWidth / 2, y + 6.5, { align: 'center' });
    doc.setFontSize(13.5);
    doc.setTextColor(24, 24, 27);
    doc.text(kpi.value, x + kpiWidth / 2, y + 14.8, { align: 'center' });
  });

  y += 27;

  // Top 3 Podium Summary
  if (data.topThree.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(70, 23, 143);
    doc.text('TOP 3 PODIUM STANDINGS', margin, y);
    y += 4;

    const pWidth = (contentWidth - cardGap * 2) / 3;
    data.topThree.forEach((entry, idx) => {
      const x = margin + idx * (pWidth + cardGap);
      const isFirst = entry.rank === 1;
      doc.setFillColor(isFirst ? 254 : 248, isFirst ? 249 : 250, isFirst ? 195 : 252);
      doc.setDrawColor(isFirst ? 234 : 203, isFirst ? 179 : 213, isFirst ? 8 : 225);
      doc.roundedRect(x, y, pWidth, 16, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(70, 23, 143);
      doc.text(`#${entry.rank} ${entry.nickname}`.slice(0, 22), x + 3, y + 6.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`${entry.score.toLocaleString()} pts`, x + 3, y + 12.2);
    });
    y += 23;
  }

  // Breakdown Header
  if (data.breakdown.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(70, 23, 143);
    doc.text('QUESTION-BY-QUESTION BREAKDOWN', margin, y);
    y += 5;

    for (const row of data.breakdown) {
      const qLines = doc.splitTextToSize(
        `${row.questionNumber}. ${row.prompt}`,
        contentWidth - 36,
      ) as string[];
      const yourLines = doc.splitTextToSize(
        `Your Answer: ${row.yourAnswer}`,
        contentWidth - 10,
      ) as string[];
      const corrLines = doc.splitTextToSize(
        `Correct Answer: ${row.correctAnswer}`,
        contentWidth - 10,
      ) as string[];
      const cardH = 8 + qLines.length * 4.5 + yourLines.length * 4.2 + corrLines.length * 4.2 + 4;

      if (y + cardH > pageHeight - 20) {
        doc.addPage();
        y = 18;
      }

      const isOk = row.status === 'Correct';
      const isBad = row.status === 'Incorrect' || row.status === 'Unanswered';
      doc.setFillColor(
        isOk ? 240 : isBad ? 254 : 248,
        isOk ? 253 : isBad ? 242 : 250,
        isOk ? 244 : isBad ? 242 : 252,
      );
      doc.setDrawColor(
        isOk ? 34 : isBad ? 248 : 203,
        isOk ? 197 : isBad ? 113 : 213,
        isOk ? 94 : isBad ? 113 : 225,
      );
      doc.roundedRect(margin, y, contentWidth, cardH, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(24, 24, 27);
      doc.text(qLines, margin + 4, y + 5.5);

      doc.setFontSize(8.5);
      doc.setTextColor(
        isOk ? 21 : isBad ? 185 : 71,
        isOk ? 128 : isBad ? 28 : 85,
        isOk ? 61 : isBad ? 28 : 105,
      );
      doc.text(`${row.status} (+${row.pointsEarned} pts)`, pageWidth - margin - 4, y + 5.5, {
        align: 'right',
      });

      const subY = y + 6.5 + qLines.length * 4.5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(yourLines, margin + 4, subY);
      doc.setTextColor(21, 128, 61);
      doc.text(corrLines, margin + 4, subY + yourLines.length * 4.2 + 0.5);

      y += cardH + 3;
    }
  }

  addFooters(doc, `QuizPulse Scorecard · ${data.playerName} · ${data.quizTitle}`);
  doc.save(`${toSafeSlug(data.quizTitle)}-${toSafeSlug(data.playerName)}-scorecard.pdf`);
}

export function buildRankingListPdfData(params: {
  quizTitle: string;
  generatedAt?: Date;
  entries: LeaderboardEntry[];
  currentPlayerId?: string;
  currentPlayerRank?: number | null;
  currentPlayerScore?: number;
  currentPlayerAccuracy?: number;
}): RankingListPdfData {
  const sorted = [...params.entries].sort((a, b) => a.rank - b.rank);
  const totalPlayers = sorted.length;

  const currentEntry = params.currentPlayerId
    ? sorted.find((e) => e.playerId === params.currentPlayerId)
    : undefined;
  const resolvedRank = params.currentPlayerRank ?? currentEntry?.rank ?? null;
  const resolvedScore = params.currentPlayerScore ?? currentEntry?.score;
  const resolvedAccuracy = params.currentPlayerAccuracy ?? currentEntry?.accuracy;

  let currentPlayerRankLabel: string | undefined;
  if (resolvedRank !== null) {
    const scorePart = resolvedScore !== undefined ? ` • ${resolvedScore.toLocaleString()} pts` : '';
    const accPart =
      resolvedAccuracy !== undefined ? ` • ${Math.round(resolvedAccuracy)}% Accuracy` : '';
    currentPlayerRankLabel = `Your Rank: #${resolvedRank} of ${totalPlayers}${scorePart}${accPart}`;
  }

  return {
    quizTitle: params.quizTitle.trim() || 'QuizPulse Arena Quiz',
    dateLabel: formatDateLabel(params.generatedAt ?? new Date()),
    totalPlayers,
    ...(currentPlayerRankLabel ? { currentPlayerRankLabel } : {}),
    topThree: sorted.slice(0, 3).map((e) => ({
      rank: e.rank,
      nickname: e.nickname,
      score: e.score,
    })),
    rankings: sorted.map((entry) => ({
      rank: entry.rank,
      nickname: entry.nickname,
      score: entry.score,
      correctCount: entry.correctCount ?? null,
      accuracyPercent: entry.accuracy !== undefined ? Math.round(entry.accuracy) : null,
      isCurrentUser: Boolean(params.currentPlayerId && entry.playerId === params.currentPlayerId),
    })),
  };
}

export async function downloadRankingListPdf(data: RankingListPdfData): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Branded Header Banner
  doc.setFillColor(43, 9, 82);
  doc.rect(0, 0, pageWidth, 34, 'F');
  doc.setFillColor(234, 179, 8);
  doc.rect(0, 34, pageWidth, 2.2, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(254, 240, 138);
  doc.text('QUIZPULSE · FULL RANKING LIST', margin, 11);

  doc.setFontSize(17);
  doc.setTextColor(255, 255, 255);
  const titleLines = doc.splitTextToSize(data.quizTitle, contentWidth - 20) as string[];
  doc.text(titleLines[0] ?? data.quizTitle, margin, 21);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(224, 231, 255);
  doc.text(`${data.dateLabel}  •  ${data.totalPlayers} Participants`, margin, 29);

  let y = 43;

  if (data.currentPlayerRankLabel) {
    doc.setFillColor(237, 233, 254);
    doc.setDrawColor(124, 58, 237);
    doc.roundedRect(margin, y, contentWidth, 13, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(70, 23, 143);
    doc.text(data.currentPlayerRankLabel, margin + 4, y + 8.3);
    y += 18;
  }

  if (data.topThree.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(70, 23, 143);
    doc.text('TOP 3 PODIUM CHAMPIONS', margin, y);
    y += 4;

    const cardGap = 4;
    const pWidth = (contentWidth - cardGap * 2) / 3;
    data.topThree.forEach((entry, idx) => {
      const x = margin + idx * (pWidth + cardGap);
      const isFirst = entry.rank === 1;
      doc.setFillColor(isFirst ? 254 : 248, isFirst ? 249 : 250, isFirst ? 195 : 252);
      doc.setDrawColor(isFirst ? 234 : 203, isFirst ? 179 : 213, isFirst ? 8 : 225);
      doc.roundedRect(x, y, pWidth, 16, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(70, 23, 143);
      doc.text(`#${entry.rank} ${entry.nickname}`.slice(0, 22), x + 3, y + 6.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(71, 85, 105);
      doc.text(`${entry.score.toLocaleString()} pts`, x + 3, y + 12.2);
    });
    y += 23;
  }

  const drawTableHeader = (startY: number) => {
    doc.setFillColor(70, 23, 143);
    doc.rect(margin, startY, contentWidth, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text('RANK', margin + 3, startY + 5.7);
    doc.text('PLAYER NAME', margin + 22, startY + 5.7);
    doc.text('SCORE', margin + 108, startY + 5.7);
    doc.text('CORRECT', margin + 138, startY + 5.7);
    doc.text('ACCURACY', margin + 165, startY + 5.7);
    return startY + 8.5;
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(70, 23, 143);
  doc.text('COMPLETE RANKED LEADERBOARD', margin, y);
  y += 4;
  y = drawTableHeader(y);

  data.rankings.forEach((row, idx) => {
    if (y + 8 > pageHeight - 18) {
      doc.addPage();
      y = 18;
      y = drawTableHeader(y);
    }

    if (row.isCurrentUser) {
      doc.setFillColor(237, 233, 254);
    } else if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
    } else {
      doc.setFillColor(255, 255, 255);
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 8, 'FD');

    doc.setFont('helvetica', row.isCurrentUser || row.rank <= 3 ? 'bold' : 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(24, 24, 27);
    doc.text(`#${row.rank}`, margin + 3, y + 5.4);
    doc.text(
      `${row.nickname}${row.isCurrentUser ? ' (You)' : ''}`.slice(0, 38),
      margin + 22,
      y + 5.4,
    );
    doc.text(`${row.score.toLocaleString()} pts`, margin + 108, y + 5.4);
    doc.text(row.correctCount !== null ? String(row.correctCount) : '—', margin + 138, y + 5.4);
    doc.text(row.accuracyPercent !== null ? `${row.accuracyPercent}%` : '—', margin + 165, y + 5.4);

    y += 8;
  });

  addFooters(doc, `QuizPulse Full Ranking List · ${data.quizTitle}`);
  doc.save(`${toSafeSlug(data.quizTitle)}-ranking-list.pdf`);
}

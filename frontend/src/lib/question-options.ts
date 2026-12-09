import type { Question } from '@ps04/contracts';

export function swapQuestionOptions(question: Question, indexA: number, indexB: number): Question {
  if (question.type === 'TRUE_FALSE' || question.type === 'TYPED_ANSWER') {
    return question;
  }
  if (
    indexA === indexB ||
    indexA < 0 ||
    indexB < 0 ||
    indexA >= question.options.length ||
    indexB >= question.options.length
  ) {
    return question;
  }
  const nextOptions = question.options.map((opt) => ({ ...opt }));
  const first = nextOptions[indexA]!;
  const second = nextOptions[indexB]!;
  nextOptions[indexA] = second;
  nextOptions[indexB] = first;
  return {
    ...question,
    options: nextOptions,
  };
}

export function shuffleQuestionOptions(
  question: Question,
  randomIndex?: (maxExclusive: number) => number,
): Question {
  if (question.type === 'TRUE_FALSE' || question.type === 'TYPED_ANSWER') {
    return question;
  }
  if (question.options.length < 2) {
    return question;
  }
  const pickIndex =
    randomIndex ?? ((maxExclusive: number) => Math.floor(Math.random() * maxExclusive));
  const shuffled = question.options.map((opt) => ({ ...opt }));

  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.max(0, Math.min(i, pickIndex(i + 1)));
    const temp = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = temp;
  }

  // Ensure interactive click with default RNG visibly changes position when possible
  if (!randomIndex && shuffled.every((opt, idx) => opt.id === question.options[idx]?.id)) {
    const first = shuffled[0]!;
    shuffled[0] = shuffled[shuffled.length - 1]!;
    shuffled[shuffled.length - 1] = first;
  }

  return {
    ...question,
    options: shuffled,
  };
}

export function shuffleAllQuizOptions(
  questions: Question[],
  randomIndex?: (maxExclusive: number) => number,
): Question[] {
  return questions.map((question) =>
    question.type === 'MCQ' || question.type === 'MULTI_SELECT'
      ? shuffleQuestionOptions(question, randomIndex)
      : question,
  );
}

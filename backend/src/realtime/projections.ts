import type {
  CheckpointStatusPayload,
  GameEndedPayload,
  GamePhase,
  GamePodiumPayload,
  GameStatus,
  HostSnapshot,
  LeaderboardEntry,
  LeaderboardPayload,
  LobbyPlayerSummary,
  PlayerPodiumPayload,
  PlayerResultPayload,
  PlayerSnapshot,
  Question,
  QuestionRevealPayload,
  QuestionShowPayload,
  QuizReviewQuestion,
} from '@ps04/contracts';

export function buildQuestionShowPayload(params: {
  gameId: string;
  serverNow: number;
  stateVersion: number;
  question: Question;
  index: number;
  total: number;
  releasedAt: number;
  deadlineAt: number;
}): QuestionShowPayload {
  const { gameId, serverNow, stateVersion, question, index, total, releasedAt, deadlineAt } =
    params;

  // Explicit allowlisted projection: never expose option.isCorrect or acceptedAnswers
  return {
    gameId,
    serverNow,
    stateVersion,
    index,
    total,
    type: question.type,
    text: question.text,
    imageUrl: question.imageUrl ?? '',
    options: question.options.map((opt) => ({
      id: opt.id,
      text: opt.text,
    })),
    timeLimitSec: question.timeLimitSec,
    multiplier: question.multiplier,
    releasedAt,
    deadlineAt,
  };
}

export function buildPlayerRevealPayload(
  reveal: QuestionRevealPayload,
  showCorrectOption: boolean,
): QuestionRevealPayload {
  if (showCorrectOption) {
    return reveal;
  }
  return {
    ...reveal,
    correctOptionIds: [],
    acceptedAnswers: [],
    distribution: reveal.distribution.map((entry) => ({
      ...entry,
      isCorrect: false,
    })),
  };
}

export function buildPlayerResultPayload(
  result: PlayerResultPayload,
  showCorrectOption: boolean,
): PlayerResultPayload {
  if (showCorrectOption) {
    return result;
  }
  return {
    ...result,
    correct: null,
  };
}

export function buildHostSnapshot(params: {
  gameId: string;
  pin: string;
  quizTitle: string;
  totalQuestions: number;
  status: GameStatus;
  phase: GamePhase;
  stateVersion: number;
  serverNow: number;
  locked: boolean;
  autoAdvance: boolean;
  showCorrectOption: boolean;
  showLeaderboardAfterEachQuestion: boolean;
  paused: boolean;
  pauseReason: string | null;
  pausedRemainingMs: number;
  resumeDeadlineAt: number | null;
  currentIndex: number;
  players: LobbyPlayerSummary[];
  answeredCount: number;
  eligibleCount: number;
  currentQuestion: QuestionShowPayload | null;
  reveal: QuestionRevealPayload | null;
  leaderboard: LeaderboardPayload | null;
  podium: GamePodiumPayload | null;
  checkpointStatus: CheckpointStatusPayload | null;
  endReason: string | null;
  partialReport: boolean;
}): HostSnapshot {
  const connectedPlayers = params.players.filter((p) => p.connected).length;
  return {
    gameId: params.gameId,
    pin: params.pin,
    quizTitle: params.quizTitle,
    totalQuestions: params.totalQuestions,
    status: params.status,
    phase: params.phase,
    stateVersion: params.stateVersion,
    serverNow: params.serverNow,
    locked: params.locked,
    autoAdvance: params.autoAdvance,
    showCorrectOption: params.showCorrectOption,
    showLeaderboardAfterEachQuestion: params.showLeaderboardAfterEachQuestion,
    paused: params.paused,
    pauseReason: params.pauseReason,
    pausedRemainingMs: params.pausedRemainingMs,
    resumeDeadlineAt: params.resumeDeadlineAt,
    currentIndex: params.currentIndex,
    players: params.players,
    totalPlayers: params.players.length,
    connectedPlayers,
    answeredCount: params.answeredCount,
    eligibleCount: params.eligibleCount,
    currentQuestion: params.currentQuestion,
    reveal: params.reveal,
    leaderboard: params.leaderboard,
    podium: params.podium,
    checkpointStatus: params.checkpointStatus,
    endReason: params.endReason,
    partialReport: params.partialReport,
  };
}

export function buildPlayerSnapshot(params: {
  gameId: string;
  pin: string;
  quizTitle: string;
  totalQuestions: number;
  playerId: string;
  nickname: string;
  score: number;
  streak: number;
  rank: number | null;
  status: GameStatus;
  phase: GamePhase;
  stateVersion: number;
  serverNow: number;
  locked: boolean;
  autoAdvance: boolean;
  showCorrectOption: boolean;
  showLeaderboardAfterEachQuestion: boolean;
  paused: boolean;
  pauseReason: string | null;
  pausedRemainingMs: number;
  currentIndex: number;
  currentQuestion: QuestionShowPayload | null;
  answerLocked: boolean;
  submittedOptionIds: string[] | null;
  submittedText: string | null;
  reveal: QuestionRevealPayload | null;
  lastResult: PlayerResultPayload | null;
  leaderboard: LeaderboardPayload | null;
  podium: GamePodiumPayload | null;
  finalStanding: PlayerPodiumPayload | null;
  endReason: string | null;
  partialReport: boolean;
}): PlayerSnapshot {
  const showQuestion = params.phase === 'QUESTION' || params.phase === 'REVEAL';
  const showReveal =
    params.phase === 'REVEAL' || params.phase === 'LEADERBOARD' || params.phase === 'PODIUM';

  return {
    gameId: params.gameId,
    pin: params.pin,
    quizTitle: params.quizTitle,
    totalQuestions: params.totalQuestions,
    playerId: params.playerId,
    nickname: params.nickname,
    score: params.score,
    streak: params.streak,
    rank: params.rank,
    status: params.status,
    phase: params.phase,
    stateVersion: params.stateVersion,
    serverNow: params.serverNow,
    locked: params.locked,
    autoAdvance: params.autoAdvance,
    showCorrectOption: params.showCorrectOption,
    showLeaderboardAfterEachQuestion: params.showLeaderboardAfterEachQuestion,
    paused: params.paused,
    pauseReason: params.pauseReason,
    pausedRemainingMs: params.pausedRemainingMs,
    currentIndex: params.currentIndex,
    currentQuestion: showQuestion ? params.currentQuestion : null,
    answerLocked: params.answerLocked,
    submittedOptionIds: params.submittedOptionIds,
    submittedText: params.submittedText,
    reveal:
      showReveal && params.reveal
        ? buildPlayerRevealPayload(params.reveal, params.showCorrectOption)
        : null,
    lastResult: params.lastResult
      ? buildPlayerResultPayload(params.lastResult, params.showCorrectOption)
      : null,
    leaderboard:
      params.phase === 'LEADERBOARD' || params.phase === 'PODIUM' ? params.leaderboard : null,
    podium: params.phase === 'PODIUM' || params.phase === 'ENDED' ? params.podium : null,
    finalStanding: params.finalStanding,
    endReason: params.endReason,
    partialReport: params.partialReport,
  };
}

export function buildLeaderboardPayload(params: {
  gameId: string;
  serverNow: number;
  stateVersion: number;
  questionIndex: number;
  ranked: LeaderboardEntry[];
  limit?: number;
}): LeaderboardPayload {
  const limit = params.limit ?? 5;
  return {
    gameId: params.gameId,
    serverNow: params.serverNow,
    stateVersion: params.stateVersion,
    questionIndex: params.questionIndex,
    entries: params.ranked.slice(0, limit),
    totalPlayers: params.ranked.length,
  };
}

export function buildPodiumPayload(params: {
  gameId: string;
  serverNow: number;
  stateVersion: number;
  ranked: LeaderboardEntry[];
  reportAvailable: boolean;
  quizTitle?: string;
  quizReview?: QuizReviewQuestion[];
}): GamePodiumPayload {
  return {
    gameId: params.gameId,
    serverNow: params.serverNow,
    stateVersion: params.stateVersion,
    entries: params.ranked,
    totalPlayers: params.ranked.length,
    reportAvailable: params.reportAvailable,
    ...(params.quizTitle !== undefined ? { quizTitle: params.quizTitle } : {}),
    ...(params.quizReview !== undefined ? { quizReview: params.quizReview } : {}),
  };
}

export function buildEndedPayload(params: {
  gameId: string;
  serverNow: number;
  stateVersion: number;
  endReason: string;
  partialReport: boolean;
  reportAvailable: boolean;
}): GameEndedPayload {
  return {
    gameId: params.gameId,
    serverNow: params.serverNow,
    stateVersion: params.stateVersion,
    endReason: params.endReason,
    partialReport: params.partialReport,
    reportAvailable: params.reportAvailable,
  };
}

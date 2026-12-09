import type {
  AnswerAck,
  AnswerCountEvent,
  CheckpointStatusPayload,
  GameEndedPayload,
  GamePausedPayload,
  GamePhase,
  GamePodiumPayload,
  GameResumedPayload,
  GameSettingsUpdatedPayload,
  GameStatus,
  HostSnapshot,
  LeaderboardEntry,
  LeaderboardPayload,
  LobbyPlayerSummary,
  LobbyPlayersEvent,
  PlayerPodiumPayload,
  PlayerRenamedPayload,
  PlayerResultPayload,
  PlayerSnapshot,
  QuestionRevealPayload,
  QuestionShowPayload,
} from '@ps04/contracts';

export const STANDINGS_PAGE_SIZE = 10;

export function paginateStandings(
  entries: LeaderboardEntry[],
  requestedPage: number,
  pageSize = STANDINGS_PAGE_SIZE,
): {
  page: number;
  totalPages: number;
  pageEntries: LeaderboardEntry[];
  startRank: number;
} {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(entries.length / safeSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage)), totalPages);
  const startIdx = (page - 1) * safeSize;
  return {
    page,
    totalPages,
    pageEntries: entries.slice(startIdx, startIdx + safeSize),
    startRank: entries.length === 0 ? 0 : startIdx + 1,
  };
}

export interface HostGameState {
  connectionState: 'connecting' | 'connected' | 'reconnecting' | 'error';
  connectionError: string | null;
  gameId: string;
  pin: string;
  quizTitle: string;
  totalQuestions: number;
  status: GameStatus;
  phase: GamePhase;
  stateVersion: number;
  serverOffsetMs: number;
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
  totalPlayers: number;
  connectedPlayers: number;
  answeredCount: number;
  eligibleCount: number;
  currentQuestion: QuestionShowPayload | null;
  reveal: QuestionRevealPayload | null;
  leaderboard: LeaderboardPayload | null;
  podium: GamePodiumPayload | null;
  checkpointStatus: CheckpointStatusPayload | null;
  endReason: string | null;
  partialReport: boolean;
}

export const initialHostGameState: HostGameState = {
  connectionState: 'connecting',
  connectionError: null,
  gameId: '',
  pin: '',
  quizTitle: '',
  totalQuestions: 0,
  status: 'ACTIVE',
  phase: 'LOBBY',
  stateVersion: 0,
  serverOffsetMs: 0,
  locked: false,
  autoAdvance: true,
  showCorrectOption: true,
  showLeaderboardAfterEachQuestion: true,
  paused: false,
  pauseReason: null,
  pausedRemainingMs: 0,
  resumeDeadlineAt: null,
  currentIndex: -1,
  players: [],
  totalPlayers: 0,
  connectedPlayers: 0,
  answeredCount: 0,
  eligibleCount: 0,
  currentQuestion: null,
  reveal: null,
  leaderboard: null,
  podium: null,
  checkpointStatus: null,
  endReason: null,
  partialReport: false,
};

export type HostGameAction =
  | { type: 'CONNECTION_STATE'; status: HostGameState['connectionState']; error?: string }
  | { type: 'SNAPSHOT'; snapshot: HostSnapshot }
  | { type: 'LOBBY_PLAYERS'; payload: LobbyPlayersEvent }
  | { type: 'ANSWER_COUNT'; payload: AnswerCountEvent }
  | { type: 'QUESTION_SHOW'; payload: QuestionShowPayload }
  | { type: 'QUESTION_REVEAL'; payload: QuestionRevealPayload }
  | { type: 'LEADERBOARD'; payload: LeaderboardPayload }
  | { type: 'GAME_PODIUM'; payload: GamePodiumPayload }
  | { type: 'GAME_PAUSED'; payload: GamePausedPayload }
  | { type: 'GAME_RESUMED'; payload: GameResumedPayload }
  | { type: 'GAME_ENDED'; payload: GameEndedPayload }
  | { type: 'CHECKPOINT_STATUS'; payload: CheckpointStatusPayload }
  | { type: 'LOCK_UPDATED'; locked: boolean; stateVersion: number }
  | { type: 'SETTINGS_UPDATED'; payload: GameSettingsUpdatedPayload };

export function hostGameReducer(state: HostGameState, action: HostGameAction): HostGameState {
  switch (action.type) {
    case 'CONNECTION_STATE':
      return {
        ...state,
        connectionState: action.status,
        connectionError: action.error ?? null,
      };
    case 'SNAPSHOT': {
      const s = action.snapshot;
      if (s.stateVersion < state.stateVersion && s.gameId === state.gameId) {
        return { ...state, connectionState: 'connected', connectionError: null };
      }
      return {
        ...state,
        connectionState: 'connected',
        connectionError: null,
        gameId: s.gameId,
        pin: s.pin,
        quizTitle: s.quizTitle,
        totalQuestions: s.totalQuestions,
        status: s.status,
        phase: s.phase,
        stateVersion: s.stateVersion,
        serverOffsetMs: s.serverNow - Date.now(),
        locked: s.locked,
        autoAdvance: s.autoAdvance ?? true,
        showCorrectOption: s.showCorrectOption ?? true,
        showLeaderboardAfterEachQuestion: s.showLeaderboardAfterEachQuestion ?? true,
        paused: s.paused,
        pauseReason: s.pauseReason,
        pausedRemainingMs: s.pausedRemainingMs,
        resumeDeadlineAt: s.resumeDeadlineAt,
        currentIndex: s.currentIndex,
        players: s.players,
        totalPlayers: s.totalPlayers,
        connectedPlayers: s.connectedPlayers,
        answeredCount: s.answeredCount,
        eligibleCount: s.eligibleCount,
        currentQuestion: s.currentQuestion,
        reveal: s.reveal,
        leaderboard: s.leaderboard,
        podium: s.podium,
        checkpointStatus: s.checkpointStatus,
        endReason: s.endReason,
        partialReport: s.partialReport,
      };
    }
    case 'LOBBY_PLAYERS': {
      if (action.payload.stateVersion < state.stateVersion) return state;
      return {
        ...state,
        stateVersion: Math.max(state.stateVersion, action.payload.stateVersion),
        serverOffsetMs: action.payload.serverNow - Date.now(),
        players: action.payload.players,
        totalPlayers: action.payload.totalCount,
        connectedPlayers: action.payload.connectedCount,
      };
    }
    case 'ANSWER_COUNT': {
      if (action.payload.questionIndex !== state.currentIndex) return state;
      return {
        ...state,
        answeredCount: action.payload.answered,
        eligibleCount: action.payload.total,
      };
    }
    case 'QUESTION_SHOW': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        phase: 'QUESTION',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        currentIndex: action.payload.index,
        currentQuestion: action.payload,
        reveal: null,
        leaderboard: null,
        checkpointStatus: null,
        answeredCount: 0,
      };
    }
    case 'QUESTION_REVEAL': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        phase: 'REVEAL',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        reveal: action.payload,
        answeredCount: action.payload.totalAnswered,
        eligibleCount: action.payload.totalEligible,
      };
    }
    case 'LEADERBOARD': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        phase: 'LEADERBOARD',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        leaderboard: action.payload,
      };
    }
    case 'GAME_PODIUM': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        status: 'ENDED',
        phase: 'PODIUM',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        podium: action.payload,
      };
    }
    case 'GAME_PAUSED': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        paused: true,
        pauseReason: action.payload.reason,
        pausedRemainingMs: action.payload.remainingMs,
        resumeDeadlineAt: action.payload.resumeDeadlineAt,
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
      };
    }
    case 'GAME_RESUMED': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        paused: false,
        pauseReason: null,
        pausedRemainingMs: 0,
        resumeDeadlineAt: null,
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        currentQuestion:
          state.currentQuestion && action.payload.deadlineAt
            ? { ...state.currentQuestion, deadlineAt: action.payload.deadlineAt }
            : state.currentQuestion,
      };
    }
    case 'GAME_ENDED': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        status: action.payload.partialReport ? 'INTERRUPTED' : 'ENDED',
        phase: 'ENDED',
        paused: false,
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        endReason: action.payload.endReason,
        partialReport: action.payload.partialReport,
      };
    }
    case 'CHECKPOINT_STATUS': {
      if (action.payload.questionIndex !== state.currentIndex) return state;
      return {
        ...state,
        checkpointStatus: action.payload,
      };
    }
    case 'LOCK_UPDATED': {
      if (action.stateVersion < state.stateVersion) return state;
      return {
        ...state,
        locked: action.locked,
        stateVersion: action.stateVersion,
      };
    }
    case 'SETTINGS_UPDATED': {
      if (action.payload.stateVersion < state.stateVersion) return state;
      return {
        ...state,
        autoAdvance: action.payload.autoAdvance,
        showCorrectOption: action.payload.showCorrectOption,
        showLeaderboardAfterEachQuestion:
          action.payload.showLeaderboardAfterEachQuestion ?? state.showLeaderboardAfterEachQuestion,
        stateVersion: action.payload.stateVersion,
      };
    }
    default:
      return state;
  }
}

export interface PlayerGameState {
  connectionState: 'connecting' | 'connected' | 'reconnecting' | 'error';
  connectionError: string | null;
  kickedReason: string | null;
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
  serverOffsetMs: number;
  autoAdvance: boolean;
  showCorrectOption: boolean;
  showLeaderboardAfterEachQuestion: boolean;
  paused: boolean;
  pauseReason: string | null;
  pausedRemainingMs: number;
  currentIndex: number;
  currentQuestion: QuestionShowPayload | null;
  answerPending: boolean;
  answerLocked: boolean;
  answerError: string | null;
  submittedOptionIds: string[];
  submittedText: string;
  reveal: QuestionRevealPayload | null;
  lastResult: PlayerResultPayload | null;
  leaderboard: LeaderboardPayload | null;
  podium: GamePodiumPayload | null;
  finalStanding: PlayerPodiumPayload | null;
  endReason: string | null;
  partialReport: boolean;
}

export const initialPlayerGameState: PlayerGameState = {
  connectionState: 'connecting',
  connectionError: null,
  kickedReason: null,
  gameId: '',
  pin: '',
  quizTitle: '',
  totalQuestions: 0,
  playerId: '',
  nickname: '',
  score: 0,
  streak: 0,
  rank: null,
  status: 'ACTIVE',
  phase: 'LOBBY',
  stateVersion: 0,
  serverOffsetMs: 0,
  autoAdvance: true,
  showCorrectOption: true,
  showLeaderboardAfterEachQuestion: true,
  paused: false,
  pauseReason: null,
  pausedRemainingMs: 0,
  currentIndex: -1,
  currentQuestion: null,
  answerPending: false,
  answerLocked: false,
  answerError: null,
  submittedOptionIds: [],
  submittedText: '',
  reveal: null,
  lastResult: null,
  leaderboard: null,
  podium: null,
  finalStanding: null,
  endReason: null,
  partialReport: false,
};

export type PlayerGameAction =
  | { type: 'CONNECTION_STATE'; status: PlayerGameState['connectionState']; error?: string }
  | { type: 'SNAPSHOT'; snapshot: PlayerSnapshot }
  | { type: 'QUESTION_SHOW'; payload: QuestionShowPayload }
  | { type: 'ANSWER_PENDING'; optionIds?: string[]; text?: string }
  | { type: 'ANSWER_ACK'; ack: AnswerAck }
  | { type: 'QUESTION_REVEAL'; payload: QuestionRevealPayload }
  | { type: 'PLAYER_RESULT'; payload: PlayerResultPayload }
  | { type: 'LEADERBOARD'; payload: LeaderboardPayload }
  | { type: 'GAME_PODIUM'; payload: GamePodiumPayload }
  | { type: 'PLAYER_PODIUM'; payload: PlayerPodiumPayload }
  | { type: 'GAME_PAUSED'; payload: GamePausedPayload }
  | { type: 'GAME_RESUMED'; payload: GameResumedPayload }
  | { type: 'GAME_ENDED'; payload: GameEndedPayload }
  | { type: 'PLAYER_KICKED'; reason: string }
  | { type: 'PLAYER_RENAMED'; payload: PlayerRenamedPayload }
  | { type: 'SETTINGS_UPDATED'; payload: GameSettingsUpdatedPayload };

export function playerGameReducer(
  state: PlayerGameState,
  action: PlayerGameAction,
): PlayerGameState {
  switch (action.type) {
    case 'CONNECTION_STATE':
      return {
        ...state,
        connectionState: action.status,
        connectionError: action.error ?? null,
      };
    case 'SNAPSHOT': {
      const s = action.snapshot;
      if (s.stateVersion < state.stateVersion && s.gameId === state.gameId) {
        return { ...state, connectionState: 'connected', connectionError: null };
      }
      return {
        ...state,
        connectionState: 'connected',
        connectionError: null,
        kickedReason: null,
        gameId: s.gameId,
        pin: s.pin,
        quizTitle: s.quizTitle,
        totalQuestions: s.totalQuestions,
        playerId: s.playerId,
        nickname: s.nickname,
        score: s.score,
        streak: s.streak,
        rank: s.rank,
        status: s.status,
        phase: s.phase,
        stateVersion: s.stateVersion,
        serverOffsetMs: s.serverNow - Date.now(),
        autoAdvance: s.autoAdvance ?? true,
        showCorrectOption: s.showCorrectOption ?? true,
        showLeaderboardAfterEachQuestion: s.showLeaderboardAfterEachQuestion ?? true,
        paused: s.paused,
        pauseReason: s.pauseReason,
        pausedRemainingMs: s.pausedRemainingMs,
        currentIndex: s.currentIndex,
        currentQuestion: s.currentQuestion,
        answerPending: false,
        answerLocked: s.answerLocked,
        answerError: null,
        submittedOptionIds: s.submittedOptionIds ?? [],
        submittedText: s.submittedText ?? '',
        reveal: s.reveal,
        lastResult: s.lastResult,
        leaderboard: s.leaderboard,
        podium: s.podium,
        finalStanding: s.finalStanding,
        endReason: s.endReason,
        partialReport: s.partialReport,
      };
    }
    case 'QUESTION_SHOW': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        phase: 'QUESTION',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        currentIndex: action.payload.index,
        currentQuestion: action.payload,
        answerPending: false,
        answerLocked: false,
        answerError: null,
        submittedOptionIds: [],
        submittedText: '',
        reveal: null,
        lastResult: null,
        leaderboard: null,
      };
    }
    case 'ANSWER_PENDING': {
      return {
        ...state,
        answerPending: true,
        answerError: null,
        submittedOptionIds: action.optionIds ?? state.submittedOptionIds,
        submittedText: action.text ?? state.submittedText,
      };
    }
    case 'ANSWER_ACK': {
      if (action.ack.questionIndex !== state.currentIndex) return state;
      if (action.ack.accepted) {
        return {
          ...state,
          answerPending: false,
          answerLocked: true,
          answerError: null,
        };
      }
      return {
        ...state,
        answerPending: false,
        answerError: action.ack.message ?? 'Answer could not be accepted',
      };
    }
    case 'QUESTION_REVEAL': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        phase: 'REVEAL',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        answerPending: false,
        reveal: action.payload,
      };
    }
    case 'PLAYER_RESULT': {
      if (action.payload.questionIndex !== state.currentIndex) return state;
      return {
        ...state,
        lastResult: action.payload,
        score: action.payload.score,
        streak: action.payload.streak,
        rank: action.payload.rank,
      };
    }
    case 'LEADERBOARD': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        phase: 'LEADERBOARD',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        leaderboard: action.payload,
      };
    }
    case 'GAME_PODIUM': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        status: 'ENDED',
        phase: 'PODIUM',
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        podium: action.payload,
      };
    }
    case 'PLAYER_PODIUM': {
      return {
        ...state,
        finalStanding: action.payload,
        rank: action.payload.rank,
        score: action.payload.score,
      };
    }
    case 'GAME_PAUSED': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        paused: true,
        pauseReason: action.payload.reason,
        pausedRemainingMs: action.payload.remainingMs,
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
      };
    }
    case 'GAME_RESUMED': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        paused: false,
        pauseReason: null,
        pausedRemainingMs: 0,
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        currentQuestion:
          state.currentQuestion && action.payload.deadlineAt
            ? { ...state.currentQuestion, deadlineAt: action.payload.deadlineAt }
            : state.currentQuestion,
      };
    }
    case 'GAME_ENDED': {
      if (action.payload.stateVersion <= state.stateVersion) return state;
      return {
        ...state,
        status: action.payload.partialReport ? 'INTERRUPTED' : 'ENDED',
        phase: 'ENDED',
        paused: false,
        stateVersion: action.payload.stateVersion,
        serverOffsetMs: action.payload.serverNow - Date.now(),
        endReason: action.payload.endReason,
        partialReport: action.payload.partialReport,
      };
    }
    case 'PLAYER_KICKED':
      return {
        ...state,
        kickedReason: action.reason,
        connectionState: 'error',
      };
    case 'PLAYER_RENAMED':
      if (action.payload.playerId !== state.playerId) return state;
      return {
        ...state,
        nickname: action.payload.nickname,
      };
    case 'SETTINGS_UPDATED': {
      if (action.payload.stateVersion < state.stateVersion) return state;
      return {
        ...state,
        autoAdvance: action.payload.autoAdvance,
        showCorrectOption: action.payload.showCorrectOption,
        showLeaderboardAfterEachQuestion:
          action.payload.showLeaderboardAfterEachQuestion ?? state.showLeaderboardAfterEachQuestion,
        stateVersion: action.payload.stateVersion,
      };
    }
    default:
      return state;
  }
}

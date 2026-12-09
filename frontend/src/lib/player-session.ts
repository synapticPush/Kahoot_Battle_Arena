export interface StoredPlayerSession {
  gameId: string;
  playerId: string;
  nickname: string;
  playerToken: string;
  pin: string;
  joinedAt: string;
}

const SESSION_PREFIX = 'ps04_player_session:';
const ACTIVE_GAME_KEY = 'ps04_active_player_game_id';

function isValidSession(value: unknown): value is StoredPlayerSession {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.gameId === 'string' &&
    typeof candidate.playerId === 'string' &&
    typeof candidate.nickname === 'string' &&
    typeof candidate.playerToken === 'string' &&
    typeof candidate.pin === 'string'
  );
}

export function savePlayerSession(session: StoredPlayerSession): void {
  try {
    localStorage.setItem(`${SESSION_PREFIX}${session.gameId}`, JSON.stringify(session));
    localStorage.setItem(ACTIVE_GAME_KEY, session.gameId);
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function getPlayerSessionByGameId(gameId: string): StoredPlayerSession | null {
  try {
    const raw = localStorage.getItem(`${SESSION_PREFIX}${gameId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function getActivePlayerSession(): StoredPlayerSession | null {
  try {
    const activeGameId = localStorage.getItem(ACTIVE_GAME_KEY);
    if (!activeGameId) return null;
    return getPlayerSessionByGameId(activeGameId);
  } catch {
    return null;
  }
}

export function getPlayerSessionForPin(pin: string): StoredPlayerSession | null {
  try {
    const active = getActivePlayerSession();
    if (active && active.pin === pin) {
      return active;
    }
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(SESSION_PREFIX)) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed: unknown = JSON.parse(raw);
      if (isValidSession(parsed) && parsed.pin === pin) {
        return parsed;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPlayerSession(gameId: string): void {
  try {
    localStorage.removeItem(`${SESSION_PREFIX}${gameId}`);
    if (localStorage.getItem(ACTIVE_GAME_KEY) === gameId) {
      localStorage.removeItem(ACTIVE_GAME_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

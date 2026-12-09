import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { GAME_PIN_REGEX, normalizeNicknameDisplay } from '@ps04/contracts';
import { ApiClientError, apiJoinGame } from '../lib/api';
import { getPlayerSessionForPin, savePlayerSession } from '../lib/player-session';

export function JoinPage() {
  const { pin: paramPin } = useParams<{ pin?: string }>();
  const navigate = useNavigate();

  const [pin, setPin] = useState(() => (paramPin ?? '').replace(/\D/g, '').slice(0, 6));
  const [nickname, setNickname] = useState('');
  const [validationError, setValidationError] = useState('');

  const existingSession = GAME_PIN_REGEX.test(pin) ? getPlayerSessionForPin(pin) : null;

  const joinMutation = useMutation({
    mutationFn: ({ targetPin, name }: { targetPin: string; name: string }) =>
      apiJoinGame(targetPin, name),
    onSuccess: (data, variables) => {
      savePlayerSession({
        gameId: data.gameId,
        playerId: data.playerId,
        nickname: data.nickname,
        playerToken: data.playerToken,
        pin: variables.targetPin,
        joinedAt: new Date().toISOString(),
      });
      navigate('/play');
    },
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanPin = pin.trim();
    const cleanNick = normalizeNicknameDisplay(nickname);

    if (!GAME_PIN_REGEX.test(cleanPin)) {
      setValidationError('Enter a valid 6-digit game PIN');
      return;
    }
    if (cleanNick.length < 2 || cleanNick.length > 15) {
      setValidationError('Nickname must be between 2 and 15 characters');
      return;
    }

    setValidationError('');
    joinMutation.mutate({ targetPin: cleanPin, name: cleanNick });
  }

  const serverError =
    joinMutation.error instanceof ApiClientError
      ? joinMutation.error.message
      : joinMutation.error?.message;

  return (
    <div className="page-shell auth-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          QuizPulse
        </Link>
        <Link to="/login" className="btn btn-secondary btn-sm">
          Host Login
        </Link>
      </header>

      <main className="card auth-card">
        <h1 className="page-title">Join Game Lobby</h1>
        <p className="page-subtitle">
          QuizPulse · Live Arcade Quiz Arena — pick a classroom nickname (2–15 characters).
        </p>

        {existingSession && (
          <div className="info-banner">
            <div>
              You already joined PIN <strong>{existingSession.pin}</strong> as{' '}
              <strong>{existingSession.nickname}</strong>.
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => navigate('/play')}
            >
              Resume Session
            </button>
          </div>
        )}

        <form className="stack-form" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span className="field-label">6-Digit Game PIN</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              className="input input-pin"
              placeholder="123456"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </label>

          <label className="field">
            <span className="field-label">Nickname</span>
            <input
              type="text"
              maxLength={15}
              className="input"
              placeholder="e.g. Alex"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </label>

          {(validationError || serverError) && (
            <div className="error-banner" role="alert">
              {validationError || serverError}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            disabled={joinMutation.isPending}
          >
            {joinMutation.isPending ? 'Joining...' : 'Join Game'}
          </button>
        </form>
      </main>
    </div>
  );
}

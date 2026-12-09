import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LoginRequestSchema } from '@ps04/contracts';
import { ApiClientError } from '../lib/api';
import { useLoginMutation } from '../lib/auth';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const login = useLoginMutation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState('');

  const redirectTo = (location.state as { from?: string } | null)?.from ?? '/host/quizzes';

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = LoginRequestSchema.safeParse({ email, password });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Check your credentials');
      return;
    }
    setFieldError('');
    login.mutate(parsed.data, {
      onSuccess: () => navigate(redirectTo, { replace: true }),
    });
  }

  const serverError =
    login.error instanceof ApiClientError ? login.error.message : login.error?.message;

  return (
    <div className="page-shell auth-shell">
      <header className="topbar">
        <Link to="/" className="brand">
          QuizPulse
        </Link>
        <Link to="/join" className="btn btn-secondary btn-sm">
          Join Game
        </Link>
      </header>

      <main className="card auth-card">
        <h1 className="page-title">Host Login</h1>
        <p className="page-subtitle">
          QuizPulse · Live Arcade Quiz Arena — sign in to author quizzes and host live sessions.
        </p>

        <form className="stack-form" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span className="field-label">Email</span>
            <input
              type="email"
              className="input"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>

          <label className="field">
            <span className="field-label">Password</span>
            <input
              type="password"
              className="input"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {(fieldError || serverError) && (
            <div className="error-banner" role="alert">
              {fieldError || serverError}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-lg" disabled={login.isPending}>
            {login.isPending ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <p className="auth-footer">
          Need a host account? <Link to="/register">Register here</Link>
        </p>
      </main>
    </div>
  );
}

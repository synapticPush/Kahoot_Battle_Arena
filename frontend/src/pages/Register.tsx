import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { RegisterRequestSchema } from '@ps04/contracts';
import { ApiClientError } from '../lib/api';
import { useRegisterMutation } from '../lib/auth';

export function RegisterPage() {
  const navigate = useNavigate();
  const register = useRegisterMutation();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState('');

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = RegisterRequestSchema.safeParse({ name, email, password });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Check your registration details');
      return;
    }
    setFieldError('');
    register.mutate(parsed.data, {
      onSuccess: () => navigate('/host/quizzes', { replace: true }),
    });
  }

  const serverError =
    register.error instanceof ApiClientError ? register.error.message : register.error?.message;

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
        <h1 className="page-title">Create Host Account</h1>
        <p className="page-subtitle">
          QuizPulse · Live Arcade Quiz Arena — register as an instructor/host to manage your
          quizzes.
        </p>

        <form className="stack-form" onSubmit={handleSubmit} noValidate>
          <label className="field">
            <span className="field-label">Full Name</span>
            <input
              type="text"
              className="input"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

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
            <span className="field-label">Password (min 8 characters)</span>
            <input
              type="password"
              className="input"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {(fieldError || serverError) && (
            <div className="error-banner" role="alert">
              {fieldError || serverError}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-lg" disabled={register.isPending}>
            {register.isPending ? 'Creating account...' : 'Create Account'}
          </button>
        </form>

        <p className="auth-footer">
          Already registered? <Link to="/login">Sign in</Link>
        </p>
      </main>
    </div>
  );
}

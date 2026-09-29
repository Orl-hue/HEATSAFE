import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import BrandLogo from '../components/BrandLogo.jsx';

export default function Login() {
  const { login, sessionNotice } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const pending = useRef(false);
  const usernameInput = useRef(null);
  const passwordInput = useRef(null);

  useEffect(() => { document.title = 'Administrator sign in | HEATSAFE'; }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    if (pending.current) return;
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      (!username.trim() ? usernameInput : passwordInput).current?.focus();
      return;
    }
    pending.current = true;
    setError('');
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page" aria-labelledby="login-heading">
      <div className="login-decoration login-decoration-a" aria-hidden="true" />
      <div className="login-decoration login-decoration-b" aria-hidden="true" />

      <form onSubmit={handleSubmit} className="login-card" noValidate aria-busy={submitting}>
        <div className="login-brand">
          <div className="brand-artwork"><BrandLogo /></div>
          <div className="login-brand-sub">Tagum City · CDRRMO</div>
        </div>

        <h1 className="login-heading" id="login-heading">Administrator sign in</h1>
        {sessionNotice && <p className="login-error" role="status">{sessionNotice}</p>}
        <p className="login-desc">
          Manage heat monitoring, system settings, and administrator access.
        </p>

        <div className="login-field">
          <label htmlFor="login-username">Username</label>
          <input
            id="login-username"
            ref={usernameInput}
            name="username"
            type="text"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={submitting}
            aria-describedby={error ? 'login-error' : undefined}
            autoComplete="username"
            placeholder="Enter your username"
            value={username}
            onChange={(e) => { setUsername(e.target.value); setError(''); }}
            required
          />
        </div>

        <div className="login-field">
          <label htmlFor="login-password">Password</label>
          <div className="login-password-wrap">
            <input
              id="login-password"
              ref={passwordInput}
              name="password"
              readOnly={submitting}
              aria-describedby={error ? 'login-error' : undefined}
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => { setPassword(e.target.value); setError(''); }}
              required
            />
            <button
              type="button"
              className="login-password-toggle"
              aria-controls="login-password"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="17" height="17" aria-hidden="true">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="17" height="17" aria-hidden="true">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div className="login-error" id="login-error" role="alert">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
            <span>{error}</span>
          </div>
        )}

        <button className="login-btn" type="submit" disabled={submitting} aria-live="polite">
          {submitting ? (
            <>
              <span className="login-spinner" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            'Sign in'
          )}
        </button>

        <p className="login-foot">
          Administrators only. Sessions end after 30 minutes without interaction.
        </p>
        <a className="tb-btn ghost" href="/">View public dashboard</a>
      </form>
    </main>
  );
}

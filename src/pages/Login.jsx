import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '../hooks/useAuth.jsx';
import BrandLogo from '../components/BrandLogo.jsx';
import LoginHeatWave from '../components/LoginHeatWave.jsx';
import { Icon } from '../lib/icons.jsx';
import './Login.css';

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

  useEffect(() => { document.title = "Administrator sign in | HEATSAFE · St. Mary's College of Tagum Inc."; }, []);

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
    <div className="login-page">
      <div className="login-decoration login-decoration-a" aria-hidden="true" />
      <div className="login-decoration login-decoration-b" aria-hidden="true" />
      <header className="login-header">
        <a className="login-wordmark" href="/" aria-label="HEATSAFE public dashboard"><BrandLogo compact decorative /><span className="login-brand-name">HEATSAFE</span></a>
        <a className="login-back" href="/"><Icon name="arrowright" /><span>Back to dashboard</span></a>
      </header>
      <main className="login-layout" aria-labelledby="login-heading">
        <section className="login-intro" aria-labelledby="login-intro-heading">
          <p className="login-eyebrow"><i />ST. MARY'S COLLEGE OF TAGUM INC.</p>
          <h2 id="login-intro-heading">A safer school community.<br /><span>Starts with awareness.</span></h2>
          <p className="login-intro-copy">Your workspace for monitoring school heat conditions, managing sensors, and keeping the school community informed.</p>
          <LoginHeatWave />
          <div className="login-features"><span><Icon name="live" />Live monitoring</span><span><Icon name="nodes" />Sensor management</span><span><Icon name="bell" />Heat alerts</span></div>
        </section>
      <form onSubmit={handleSubmit} className="login-card" noValidate aria-busy={submitting} aria-labelledby="login-heading">
        <div className="login-access-label"><span className="login-access-icon"><Icon name="user" /></span><span>ADMINISTRATOR ACCESS</span></div>
        <h1 className="login-heading" id="login-heading">Administrator sign in</h1>
        {sessionNotice && <p className="login-session-notice" role="status">{sessionNotice}</p>}
        <p className="login-desc">
          Welcome back. Sign in to manage your monitoring system.
        </p>

        <div className="login-field">
          <label htmlFor="login-username">Username</label>
          <div className="login-input-wrap"><span className="login-field-icon" aria-hidden="true"><Icon name="user" /></span><input
            id="login-username"
            ref={usernameInput}
            name="username"
            type="text"
            autoCapitalize="none"
            spellCheck={false}
            readOnly={submitting}
            aria-describedby={error ? 'login-error' : undefined}
            aria-invalid={error ? true : undefined}
            autoComplete="username"
            placeholder="Enter your username"
            value={username}
            onChange={(e) => { setUsername(e.target.value); setError(''); }}
            required
          /></div>
        </div>

        <div className="login-field">
          <label htmlFor="login-password">Password</label>
          <div className="login-input-wrap login-password-wrap">
            <span className="login-field-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></svg></span>
            <input
              id="login-password"
              ref={passwordInput}
              name="password"
              readOnly={submitting}
              aria-describedby={error ? 'login-error' : undefined}
              aria-invalid={error ? true : undefined}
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
              <span className={`login-password-icon${showPassword ? '' : ' is-active'}`} aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
              <span className={`login-password-icon${showPassword ? ' is-active' : ''}`} aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                  <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                  <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
                  <line x1="1" y1="1" x2="23" y2="23" />
                </svg>
              </span>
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
            <>Sign In</>
          )}
        </button>

        <p className="login-foot"><Icon name="clock" /><span>For your security, sessions end after 30 minutes of inactivity.</span></p>
        <div className="login-public-link"><span>Just checking the conditions?</span><a href="/">View public dashboard</a></div>
      </form>
      </main>
      <footer className="login-footer"><span>HEATSAFE <i /> Environmental monitoring</span><span>Feel informed. Stay safe.</span></footer>
    </div>
  );
}

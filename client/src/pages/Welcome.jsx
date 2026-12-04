import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext';
import { api } from '../api';
import EmailSuggest from '../EmailSuggest';
import PasswordField from '../PasswordField';
import {
  getLastRemembered,
  rememberLogin,
} from '../rememberedLogins';
import { IconChat } from '../icons';

export default function Welcome() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [needsAdminSignup, setNeedsAdminSignup] = useState(false);
  const [statusReady, setStatusReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await api.authStatus();
        if (!cancelled) setNeedsAdminSignup(Boolean(status.needsAdminSignup));
      } catch {
        if (!cancelled) setNeedsAdminSignup(false);
      } finally {
        if (!cancelled) setStatusReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const last =
      getLastRemembered('employee') || getLastRemembered('admin');
    if (last?.email) setEmail(last.email);
  }, []);

  // Only wait on session restore — never gate the entry form behind a spinner screen.
  if (loading) {
    return (
      <div className="auth-page compact">
        <p className="muted">Loading…</p>
      </div>
    );
  }

  if (user) {
    return <Navigate to="/discussions" replace />;
  }

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const next = await login(email.trim(), password);
      rememberLogin({
        email: next.email,
        displayName: next.displayName,
        role: next.role,
      });
      navigate('/discussions', { replace: true });
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="welcome-page compact">
      <div className="welcome-panel catchy login-entry">
        <div className="welcome-glow" aria-hidden="true" />
        <div className="welcome-brand-block">
          <span className="brand-icon brand-icon-lg welcome-brand-icon">
            <IconChat size={28} />
          </span>
          <h1 className="welcome-brand-title">
            <span className="welcome-brand-name">Discussions App</span>
          </h1>
        </div>
        <p className="welcome-tagline italic-appeal">
          Team conversations in one place
        </p>

        {statusReady && needsAdminSignup ? (
          <div className="portal-actions single-col">
            <Link className="portal-card primary welcome-cta" to="/admin/signup">
              <span className="portal-title">Get started</span>
            </Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="stack tight welcome-login-form" autoComplete="on">
            <EmailSuggest
              label="Email"
              role="employee"
              value={email}
              onChange={setEmail}
              required
            />
            <PasswordField
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
            {error && <p className="error">{error}</p>}
            <button type="submit" className="btn-compact welcome-cta" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            <p className="welcome-forgot">
              <Link to="/forgot-password">Forgot password?</Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

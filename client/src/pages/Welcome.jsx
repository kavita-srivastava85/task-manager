import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext';
import { api, openPlanPage, takePlanMessage } from '../api';
import EmailSuggest from '../EmailSuggest';
import { isValidEmail } from '../emailValidation';
import PasswordField from '../PasswordField';
import {
  getLastRemembered,
  rememberLogin,
} from '../rememberedLogins';
import { BrandLogo } from '../components';
import { AppMessage } from '../MessageDialog';
import { takePortalLaunchError } from '../portalLaunch';

// Keep the forgot-password handler, route, and API. Flip this on when the
// control should be linked for users again.
const SHOW_FORGOT_PASSWORD = false;

function ErrorText({ message, upgradeUrl }) {
  const label = 'App Zone';
  const href = String(upgradeUrl || '').trim();
  if (!href || !String(message || '').includes(label)) return message;
  const parts = String(message).split(label);
  return parts.map((part, index) => (
    <span key={`${index}-${part.slice(0, 12)}`}>
      {part}
      {index < parts.length - 1 && (
        <a className="plan-link" href={href}>
          {label}
        </a>
      )}
    </span>
  ));
}

export default function Welcome() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [needsAdminSignup, setNeedsAdminSignup] = useState(false);
  const [statusReady, setStatusReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [upgradeUrl, setUpgradeUrl] = useState('');
  const [errorTone, setErrorTone] = useState('danger');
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

  useEffect(() => {
    if (loading) return;
    const launchErr = takePortalLaunchError();
    if (launchErr) openPlanPage(launchErr);
    const plan = takePlanMessage();
    const message = launchErr?.message || plan.message;
    if (message) {
      setErrorTone('danger');
      setError(message);
      setUpgradeUrl(launchErr?.upgradeUrl || plan.upgradeUrl || '');
    }
  }, [loading]);

  useEffect(() => {
    if (location.state?.forgotNeedsEmail) {
      setErrorTone('plum');
      setError('Enter your email first');
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location, navigate]);

  // Only wait on session restore — never gate the entry form behind a spinner screen.
  if (loading) {
    return (
      <div className="auth-page compact">
        <p className="muted">Loading…</p>
      </div>
    );
  }

  if (user) {
    return <Navigate to="/home" replace />;
  }

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setErrorTone('danger');
    setBusy(true);
    try {
      const next = await login(email.trim(), password);
      rememberLogin({
        email: next.email,
        displayName: next.displayName,
        role: next.role,
      });
      navigate('/home', { replace: true });
    } catch (err) {
      setUpgradeUrl(err?.upgradeUrl || '');
      setError(err.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  }

  function onForgotPassword(e) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) {
      setErrorTone('plum');
      setError('Enter your email first');
      return;
    }
    if (!isValidEmail(trimmed)) {
      setErrorTone('plum');
      setError('Enter a valid email address');
      return;
    }
    setError('');
    setErrorTone('danger');
    navigate(
      `/forgot-password?email=${encodeURIComponent(trimmed)}`,
      { replace: false },
    );
  }

  return (
    <div className="welcome-page compact">
      <div className="welcome-panel catchy login-entry">
        <div className="welcome-glow" aria-hidden="true" />
        <div className="welcome-brand-block">
          <span className="brand-icon brand-icon-lg welcome-brand-icon">
            <BrandLogo size={56} />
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
              onChange={(next) => {
                setEmail(next);
                if (errorTone === 'plum') {
                  setError('');
                  setErrorTone('danger');
                }
              }}
              required
            />
            <PasswordField
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
            <AppMessage
              message={error}
              tone={errorTone === 'plum' ? 'info' : 'error'}
              onDismiss={() => {
                setError('');
                setUpgradeUrl('');
              }}
            >
              {error ? <ErrorText message={error} upgradeUrl={upgradeUrl} /> : null}
            </AppMessage>
            <button type="submit" className="btn-compact welcome-cta" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            {SHOW_FORGOT_PASSWORD ? (
              <p className="welcome-forgot">
                <button
                  type="button"
                  className="welcome-forgot-btn"
                  onClick={onForgotPassword}
                >
                  Forgot password?
                </button>
              </p>
            ) : null}
          </form>
        )}
      </div>
    </div>
  );
}

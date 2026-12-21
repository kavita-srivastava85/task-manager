import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../AuthContext';
import { api } from '../api';
import EmailSuggest from '../EmailSuggest';
import { isValidEmail } from '../emailValidation';
import PasswordField from '../PasswordField';
import {
  getLastRemembered,
  rememberLogin,
} from '../rememberedLogins';
import { BrandLogo } from '../components';
import { takePortalLaunchError } from '../portalLaunch';

function MailIcon() {
  return (
    <svg className="field-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        d="M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zm8 6.2L5.4 8h13.2L12 12.2zM5 9.3V16h14V9.3l-6.4 4.1a1 1 0 0 1-1.2 0L5 9.3z"
      />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg className="field-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        fill="currentColor"
        d="M7 10V8a5 5 0 0 1 10 0v2h1a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h1zm2 0h6V8a3 3 0 0 0-6 0v2zm3 4.2a1.3 1.3 0 0 0-.6 2.45V18h1.2v-1.35A1.3 1.3 0 0 0 12 14.2z"
      />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle cx="12" cy="8" r="3.2" fill="currentColor" />
      <path
        fill="currentColor"
        d="M5.5 18.2c.7-3 3.2-4.7 6.5-4.7s5.8 1.7 6.5 4.7a1 1 0 0 1-1 1.3h-11a1 1 0 0 1-1-1.3z"
      />
    </svg>
  );
}

export default function Welcome() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [needsAdminSignup, setNeedsAdminSignup] = useState(false);
  const [statusReady, setStatusReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [error, setError] = useState('');
  const [errorTone, setErrorTone] = useState('danger');
  const [notice, setNotice] = useState('');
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
    const launchErr = takePortalLaunchError();
    if (launchErr?.message) {
      setErrorTone('danger');
      setError(launchErr.message);
    }
  }, []);

  useEffect(() => {
    if (location.state?.forgotNeedsEmail) {
      setErrorTone('plum');
      setError('Enter your email first');
      navigate(location.pathname, { replace: true, state: {} });
      return;
    }
    if (location.state?.adminCreated) {
      setNotice('Admin account created. Sign in with your email and password.');
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location, navigate]);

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
    setNotice('');
    setErrorTone('danger');
    setBusy(true);
    try {
      const next = await login(email.trim(), password);
      if (rememberMe) {
        rememberLogin({
          email: next.email,
          displayName: next.displayName,
          role: next.role,
        });
      }
      navigate('/home', { replace: true });
    } catch (err) {
      setError(err.message || 'Login failed');
      if (err.code?.startsWith('SUBSCRIPTION') && err.upgradeUrl && err.isPrimary) {
        setError(
          `${err.message} You can manage your subscription in App Zone.`,
        );
      }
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
    <div className="welcome-page login-restyle">
      <div className="login-atmosphere" aria-hidden="true">
        <span className="login-wave login-wave-left" />
        <span className="login-wave login-wave-right" />
        <span className="login-dots login-dots-tl" />
        <span className="login-dots login-dots-br" />
      </div>
      <div className="login-stage">
        <div className="login-brand">
          <BrandLogo className="login-brand-logo" size={112} />
          <h1 className="login-brand-title">Discussions App</h1>
          <p className="login-brand-subtitle">Team conversations in one place</p>
        </div>

        <div className="login-card">
          <form onSubmit={onSubmit} className="login-form" autoComplete="on">
            <EmailSuggest
              label="Email"
              value={email}
              placeholder="Enter your email address"
              icon={<MailIcon />}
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
              placeholder="Enter your password"
              icon={<LockIcon />}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
            />
            <div className="login-row">
              <label className="login-remember">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                Remember Me
              </label>
              <button
                type="button"
                className="login-forgot"
                onClick={onForgotPassword}
              >
                Forgot Password?
              </button>
            </div>
            {notice && <p className="welcome-notice">{notice}</p>}
            {error && (
              <p className={errorTone === 'plum' ? 'error error-plum' : 'error'}>
                {error}
              </p>
            )}
            <button type="submit" className="login-signin" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign In'}
              {!busy && (
                <span className="login-signin-arrow" aria-hidden="true">
                  →
                </span>
              )}
            </button>
          </form>

          {statusReady && needsAdminSignup && (
            <>
              <div className="login-or" role="separator">
                <span>or</span>
              </div>
              <Link className="login-admin-signup" to="/admin/signup">
                <span className="login-admin-icon">
                  <PersonIcon />
                </span>
                Sign Up as Admin
                <span className="login-admin-spark" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </Link>
            </>
          )}

          <p className="login-card-footer">Connect • Collaborate • Grow</p>
        </div>
      </div>
    </div>
  );
}

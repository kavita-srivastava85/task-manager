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

export default function Welcome() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [needsAdminSignup, setNeedsAdminSignup] = useState(false);
  const [statusReady, setStatusReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    setNotice('');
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

        <form onSubmit={onSubmit} className="stack tight welcome-login-form" autoComplete="on">
          <EmailSuggest
            label="Email"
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
          {notice && <p className="welcome-notice">{notice}</p>}
          {error && (
            <p className={errorTone === 'plum' ? 'error error-plum' : 'error'}>
              {error}
            </p>
          )}
          <button type="submit" className="btn-compact welcome-cta" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          <p className="welcome-forgot">
            <button
              type="button"
              className="welcome-forgot-btn"
              onClick={onForgotPassword}
            >
              Forgot password?
            </button>
          </p>
        </form>
        {statusReady && needsAdminSignup && (
          <p className="welcome-create-admin">
            <Link className="welcome-create-admin-btn" to="/admin/signup">
              Create admin account
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

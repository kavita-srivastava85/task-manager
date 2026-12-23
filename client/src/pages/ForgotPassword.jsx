import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { isValidEmail } from '../emailValidation';
import { BrandLogo } from '../components';
import { AppMessage } from '../MessageDialog';

export default function ForgotPassword() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode = params.get('mode') === 'admin' ? 'admin' : 'employee';
  const emailFromLogin = String(params.get('email') || '').trim();
  const emailOk = Boolean(emailFromLogin && isValidEmail(emailFromLogin));
  const [code, setCode] = useState('');
  const [info, setInfo] = useState('');
  const [devHint, setDevHint] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // StrictMode remounts effects in dev: allow a second send; ignore the
  // cancelled first response so busy/info state still settles.
  useEffect(() => {
    if (user || !emailOk) return undefined;
    let cancelled = false;

    (async () => {
      setError('');
      setInfo('');
      setDevHint('');
      setBusy(true);
      try {
        const result = await api.forgotPassword(emailFromLogin);
        if (cancelled) return;
        setInfo(
          result.message ||
            'If an account exists for that email, a reset code has been sent.',
        );
        if (result.devCode) {
          setDevHint(`Dev only (SMTP not configured): code ${result.devCode}`);
          setCode(String(result.devCode));
        }
      } catch (err) {
        if (cancelled) return;
        setError(err.message || 'Could not start password reset');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, emailOk, emailFromLogin]);

  if (user) {
    return <Navigate to="/home" replace />;
  }

  // Forgot password must reuse the login email — no second email prompt.
  if (!emailOk) {
    return <Navigate to="/" replace state={{ forgotNeedsEmail: true }} />;
  }

  async function onResend() {
    setError('');
    setInfo('');
    setDevHint('');
    setBusy(true);
    try {
      const result = await api.forgotPassword(emailFromLogin);
      setInfo(
        result.message ||
          'If an account exists for that email, a reset code has been sent.',
      );
      if (result.devCode) {
        setDevHint(`Dev only (SMTP not configured): code ${result.devCode}`);
        setCode(String(result.devCode));
      }
    } catch (err) {
      setError(err.message || 'Could not start password reset');
    } finally {
      setBusy(false);
    }
  }

  function onContinueWithCode(e) {
    e.preventDefault();
    setError('');
    const token = String(code || '').trim();
    if (!/^\d{6}$/.test(token)) {
      setError('Enter the 6-digit code from your email');
      return;
    }
    navigate(
      `/reset-password?token=${encodeURIComponent(token)}&mode=${mode}`,
      { replace: true },
    );
  }

  return (
    <div className="auth-page compact">
      <div className="auth-panel">
        <div className="auth-top-row">
          <Link to="/" className="back-chip">
            ← Back
          </Link>
        </div>
        <p className="brand-mark hero-brand">
          <span className="brand-icon">
            <BrandLogo size={32} />
          </span>
          <span className="brand-name">Discussions App</span>
        </p>
        <p className="auth-subtitle">Enter the verification code</p>
        <p className="muted forgot-email-hint">
          Code sent to <strong>{emailFromLogin}</strong>
        </p>
        <form onSubmit={onContinueWithCode} className="stack tight">
          {busy && !info && !error && (
            <p className="muted">Sending verification code…</p>
          )}
          <AppMessage message={info} tone="success" onDismiss={() => setInfo('')} />
          {devHint && <p className="muted">{devHint}</p>}
          <label>
            Verification code
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
              disabled={busy && !info && !error}
            />
          </label>
          <AppMessage message={error} tone="error" onDismiss={() => setError('')} />
          <button type="submit" className="btn-compact" disabled={busy}>
            Continue
          </button>
          <button
            type="button"
            className="btn-compact"
            disabled={busy}
            onClick={onResend}
          >
            {busy ? 'Sending…' : 'Resend code'}
          </button>
        </form>
      </div>
    </div>
  );
}

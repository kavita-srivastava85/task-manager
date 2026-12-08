import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { isValidEmail } from '../emailValidation';
import { IconChat } from '../icons';

export default function ForgotPassword() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const mode = params.get('mode') === 'admin' ? 'admin' : 'employee';
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState('email');
  const [info, setInfo] = useState('');
  const [devHint, setDevHint] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) {
    return <Navigate to="/home" replace />;
  }

  async function onRequestCode(e) {
    e.preventDefault();
    setError('');
    setInfo('');
    setDevHint('');
    const trimmed = email.trim();
    if (!isValidEmail(trimmed)) {
      setError('Enter a valid email address');
      return;
    }
    setBusy(true);
    try {
      const result = await api.forgotPassword(trimmed);
      setInfo(
        result.message ||
          'If an account exists for that email, a reset code has been sent.',
      );
      if (result.devCode) {
        setDevHint(`Dev only (SMTP not configured): code ${result.devCode}`);
        setCode(String(result.devCode));
      }
      setStep('code');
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
          <Link
            to={mode === 'admin' ? '/admin/login' : '/login'}
            className="back-chip"
          >
            ← Back
          </Link>
        </div>
        <p className="brand-mark hero-brand">
          <span className="brand-icon">
            <IconChat size={20} />
          </span>
          <span className="brand-name">Discussions App</span>
        </p>
        <p className="auth-subtitle">Reset your password</p>
        {step === 'email' ? (
          <form onSubmit={onRequestCode} className="stack tight" noValidate>
            <label>
              Email
              <input
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button type="submit" className="btn-compact" disabled={busy}>
              {busy ? 'Sending…' : 'Send reset code'}
            </button>
          </form>
        ) : (
          <form onSubmit={onContinueWithCode} className="stack tight">
            {info && <p className="ok">{info}</p>}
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
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button type="submit" className="btn-compact">
              Continue
            </button>
            <button
              type="button"
              className="btn-compact"
              disabled={busy}
              onClick={onRequestCode}
            >
              {busy ? 'Sending…' : 'Resend code'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { ArrowRight, KeyRound, ShieldCheck } from 'lucide-react';
import { ErrorNote } from '../forms.jsx';
import { validateMobile, validateNewPassword } from '../domain/auth.js';
import { changePassword, employeeEdition, mode, requestPasswordReset, signIn } from '../repository.js';

export function LoginPage({ onLogin, Brand }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showReset, setShowReset] = useState(false);
  const [resetMobile, setResetMobile] = useState('');
  const [resetReason, setResetReason] = useState('');
  const demo = mode === 'demo';

  async function handleSubmit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      onLogin(await signIn(fields.get('username'), fields.get('password')));
    } catch (failure) {
      setError(failure.message || 'Sign-in failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetRequest(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const mobile = validateMobile(resetMobile);
      await requestPasswordReset(mobile, resetReason);
      setNotice('Password reset request sent to Admin for approval.');
      setResetMobile('');
      setResetReason('');
      setShowReset(false);
    } catch (failure) {
      setError(failure.message || 'Could not submit reset request.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <Brand />
    <div className="login-card">
      <span className="feature-icon attendance"><ShieldCheck size={25} /></span>
      <h1>{demo ? 'Field operations preview' : showReset ? 'Request password reset' : 'Sign in'}</h1>
      <p>{demo ? 'Try attendance, site visits, site work and advances. Preview records stay on this device.'
        : showReset ? 'Enter your registered mobile number. An Admin will approve and issue a new temporary password.'
        : 'Sign in with your Manager, Employee, or Admin mobile number and password.'}</p>

      {notice && <div className="notice" role="status" style={{ marginTop: 12 }}><span>{notice}</span></div>}

      {mode === 'invalid' ? <ErrorNote>App setup is incomplete. Both Supabase configuration values are required.</ErrorNote> :
        showReset ? (
          <form onSubmit={handleResetRequest}>
            <label className="field">
              <span>Mobile number</span>
              <input type="tel" inputMode="numeric" placeholder="10-digit mobile number"
                value={resetMobile} onChange={(e) => setResetMobile(e.target.value)} required />
            </label>
            <label className="field">
              <span>Reason <small>Optional</small></span>
              <input placeholder="e.g. Forgot password" value={resetReason} onChange={(e) => setResetReason(e.target.value)} maxLength={300} />
            </label>
            <ErrorNote>{error}</ErrorNote>
            <div className="button-row">
              <button type="button" className="secondary" onClick={() => { setShowReset(false); setError(''); }}>Back to sign-in</button>
              <button className="primary" disabled={busy}>{busy ? 'Sending…' : 'Send reset request'}</button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmit}>
            {!demo && <>
              <label className="field">
                <span>Mobile number / Username</span>
                <input name="username" autoComplete="username" autoCapitalize="none" placeholder="e.g. 9876543210" required />
              </label>
              <label className="field">
                <span>Password</span>
                <input name="password" type="password" autoComplete="current-password" required />
              </label>
            </>}
            <ErrorNote>{error}</ErrorNote>
            <button className="primary" disabled={busy}>{busy ? 'Opening…' : demo ? 'Open preview' : 'Sign in'} <ArrowRight size={18} /></button>
            {!demo && <button type="button" className="text-button" onClick={() => { setShowReset(true); setError(''); setNotice(''); }}>
              <KeyRound size={15} /> Forgot password? Request reset from Admin
            </button>}
          </form>
        )}
    </div>
  </main>;
}

export function ForcePasswordChange({ user, onChanged, Brand }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const current = fields.get('currentPassword');
    const next = fields.get('newPassword');
    const confirm = fields.get('confirmPassword');
    setBusy(true);
    setError('');
    try {
      validateNewPassword(current, next, confirm);
      await changePassword(user, current, next);
      onChanged();
    } catch (failure) {
      setError(failure.message || 'Could not update password.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <Brand />
    <div className="login-card">
      <span className="feature-icon attendance"><KeyRound size={25} /></span>
      <h1>Change starter password</h1>
      <p>Your account is using a common or temporary password. Set your own password to continue.</p>
      <form onSubmit={handleSubmit}>
        <label className="field"><span>Current password</span><input name="currentPassword" type="password" required /></label>
        <label className="field"><span>New password</span><input name="newPassword" type="password" minLength={8} maxLength={72} required /></label>
        <label className="field"><span>Confirm new password</span><input name="confirmPassword" type="password" minLength={8} maxLength={72} required /></label>
        <ErrorNote>{error}</ErrorNote>
        <button className="primary" disabled={busy}>{busy ? 'Updating…' : 'Save new password'} <ArrowRight size={18} /></button>
      </form>
    </div>
  </main>;
}

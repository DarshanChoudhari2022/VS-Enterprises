import React, { useEffect, useState } from 'react';
import { ErrorNote } from './forms.jsx';
import { changePassword, changeUsername, readAccountUsername } from './repository.js';

function PasswordField({ label, name, autoComplete, minLength }) {
  return <label className="field">
    <span>{label}</span>
    <input type="password" name={name} autoComplete={autoComplete} minLength={minLength} maxLength={72} required />
  </label>;
}

function ChangeForm({ title, action, label, children }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setStatus('');
    setError('');
    try {
      setStatus(await action(new FormData(form)));
      form.reset();
    } catch (failure) {
      setError(failure.message || 'Could not save this change. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="form-card" onSubmit={submit}>
    <fieldset disabled={busy}>
      <h2>{title}</h2>
      {children}
      <ErrorNote>{error}</ErrorNote>
      {status && <p className="help" role="status">{status}</p>}
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : label}</button>
    </fieldset>
  </form>;
}

export default function AccountSettings({ user }) {
  const [username, setUsername] = useState('');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    readAccountUsername().then((name) => {
      if (active) setUsername(name ?? '');
    }).catch(() => {
      if (active) setLoadError('The current username could not be loaded.');
    });
    return () => { active = false; };
  }, []);

  async function saveUsername(fields) {
    const updated = await changeUsername(user, fields.get('currentPassword'), fields.get('username'));
    setUsername(updated);
    setLoadError('');
    return 'Username changed to ' + updated + '.';
  }

  async function savePassword(fields) {
    const password = fields.get('newPassword');
    if (password !== fields.get('confirmPassword')) throw new Error('The new passwords do not match.');
    if (password === fields.get('currentPassword')) throw new Error('Choose a password different from your current password.');
    await changePassword(user, fields.get('currentPassword'), password);
    return 'Password updated. Use it the next time you sign in.';
  }

  return <div className="account-grid">
    <ChangeForm title="Change username" label="Save username" action={saveUsername}>
      {username && <p className="help">Current username <strong>{username}</strong></p>}
      <ErrorNote>{loadError}</ErrorNote>
      <label className="field">
        <span>New username</span>
        <input name="username" autoComplete="username" autoCapitalize="none" minLength={2}
          maxLength={40} spellCheck={false} required />
      </label>
      <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" />
    </ChangeForm>

    <ChangeForm title="Change password" label="Save password" action={savePassword}>
      <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" />
      <PasswordField label="New password" name="newPassword" autoComplete="new-password" minLength={10} />
      <PasswordField label="Confirm new password" name="confirmPassword" autoComplete="new-password" minLength={10} />
    </ChangeForm>
  </div>;
}

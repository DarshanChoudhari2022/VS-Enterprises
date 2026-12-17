import React, { useEffect, useState } from 'react';
import { ErrorNote } from './forms.jsx';
import { adminAccountChange, listAccounts } from './repository.js';

function AdminInput({ label, ...attributes }) {
  return <label className="field"><span>{label}</span><input {...attributes} /></label>;
}

function AccountAction({ user, selected, onSaved }) {
  const [kind, setKind] = useState('manager');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const username = values.get('username').trim();
    const password = values.get('password');
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (selected && !username && !password) throw new Error('Enter a new username or password.');
      const params = selected ? {
        target_account: selected.account_id, next_username: username || null, next_password: password || null,
      } : {
        new_kind: kind, new_name: values.get('fullName').trim(),
        new_username: username, new_password: password,
        manager_username: kind === 'employee' ? values.get('manager').trim() : null,
      };
      await adminAccountChange(user, values.get('adminPassword'), selected ? 'update' : 'create', params);
      setMessage(selected ? 'Account updated.' : 'Account created for ' + username + '.');
      form.reset();
      onSaved();
    } catch (failure) {
      setError(failure.message || 'Could not save this account.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="form-card admin-form" onSubmit={submit}>
    <fieldset disabled={busy}>
      <h2>{selected ? 'Edit ' + selected.username : 'Add an account'}</h2>
      {selected ? <p className="help">Enter the sign-in details you want to change.</p> : <>
        <label className="field"><span>Account role</span><select value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="manager">Manager</option><option value="employee">Field employee</option>
        </select></label>
        <AdminInput label="Full name" name="fullName" maxLength={120} required />
        {kind === 'employee' && <AdminInput label="Assigned manager username" name="manager" maxLength={40} required />}
      </>}
      <AdminInput label={selected ? 'New username (optional)' : 'Username'} name="username" minLength={2} maxLength={40}
        autoCapitalize="none" autoComplete="off" required={!selected} />
      <AdminInput label={selected ? 'New password (optional)' : 'Starter password'} name="password" type="password" minLength={10}
        maxLength={72} autoComplete="new-password" required={!selected} />
      <AdminInput label="Your Super Admin password" name="adminPassword" type="password" autoComplete="current-password" required />
      <ErrorNote>{error}</ErrorNote>
      {message && <p className="help" role="status">{message}</p>}
      <button className="primary">{busy ? 'Saving…' : selected ? 'Save changes' : 'Create account'}</button>
    </fieldset>
  </form>;
}

export default function AdminAccounts({ user }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [selected, setSelected] = useState(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    listAccounts(search).then((rows) => { if (active) setAccounts(rows); })
      .catch((failure) => { if (active) setError(failure.message || 'Could not load accounts.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [search, reload]);

  return <>
    <div className="page-heading"><h1>Manage accounts</h1><p>Add managers and field employees, or update their sign-in details.</p></div>
    <div className="admin-grid">
      <section className="form-card report-card">
        <div className="section-heading"><h2>Accounts</h2>
          {selected && <button type="button" className="text-button" onClick={() => setSelected(null)}>Add an account</button>}
        </div>
        <form className="account-search" onSubmit={(event) => { event.preventDefault(); setSearch(query.trim()); setReload(reload + 1); }}>
          <AdminInput label="Find by name or username" type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="secondary">Search</button>
        </form>
        <ErrorNote>{error}</ErrorNote>
        {loading ? <p className="help">Loading accounts…</p> : !accounts.length ? <p className="help">No matching accounts.</p>
          : <div className="report-employees">{accounts.map((account) => (
            <button type="button" key={account.account_id} className="report-employee"
              aria-pressed={selected?.account_id === account.account_id} onClick={() => setSelected(account)}>
              <span><strong>{account.account_name}</strong><small>{account.username} · {account.account_kind === 'manager' ? 'Manager' : 'Field employee'}</small></span>
              {account.assigned_manager && <small>Manager {account.assigned_manager}</small>}
            </button>
          ))}</div>}
      </section>
      <AccountAction key={selected?.account_id ?? 'new'} user={user} selected={selected} onSaved={() => setReload((value) => value + 1)} />
    </div>
  </>;
}

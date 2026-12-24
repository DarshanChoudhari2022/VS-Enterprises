import React, { useEffect, useState } from 'react';
import { Camera, Check, KeyRound, ShieldAlert, ShieldCheck, Upload, User } from 'lucide-react';
import { ErrorNote, WebCamera } from '../forms.jsx';
import { captureNativePhoto, native } from '../device.js';
import { blankProfile } from '../domain/profile.js';
import { listAccounts, mode } from '../repository.js';
import {
  getEmployeeMediaUrl, listEmployeeProfiles, listPasswordResetRequests,
  resolvePasswordResetRequest, saveEmployeeProfile, uploadEmployeeMedia,
} from '../repositories/profile-repository.js';

function MediaThumb({ path, label }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!path) return;
    getEmployeeMediaUrl(path).then((res) => {
      objectUrl = res;
      if (active) setUrl(res);
    }).catch(() => {});
    return () => {
      active = false;
      if (objectUrl?.startsWith('blob:')) URL.revokeObjectURL(objectUrl);
    };
  }, [path]);
  if (!path) return null;
  return <div className="media-slot">
    {url ? <img src={url} alt={label} /> : <span className="help">Loading…</span>}
    <small>{label}</small>
  </div>;
}

export function ProfileManager({ user, accounts: initialAccounts }) {
  const [accounts, setAccounts] = useState(initialAccounts || []);
  const [profiles, setProfiles] = useState([]);
  const [requests, setRequests] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [form, setForm] = useState(blankProfile);
  const [authPhotos, setAuthPhotos] = useState([]);
  const [govPhotos, setGovPhotos] = useState([]);
  const [capturingSlot, setCapturingSlot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [tempPasswords, setTempPasswords] = useState({});
  const [adminPassword, setAdminPassword] = useState('');

  async function reload() {
    try {
      const [p, r, a] = await Promise.all([
        listEmployeeProfiles(),
        listPasswordResetRequests(),
        !initialAccounts && mode === 'cloud' ? listAccounts('') : Promise.resolve(initialAccounts || []),
      ]);
      setProfiles(p);
      setRequests(r);
      if (a) setAccounts(a);
    } catch (err) {
      setError(err.message || 'Could not load profiles.');
    }
  }

  useEffect(() => { reload(); }, []);

  function selectAccount(account) {
    const existing = profiles.find((p) => p.id === account.account_id);
    setSelectedId(account.account_id);
    setStatus('');
    setError('');
    if (existing) {
      setForm({ ...blankProfile(), ...existing });
      setAuthPhotos(existing.auth_photo_paths || []);
      setGovPhotos(existing.gov_id_paths || []);
    } else {
      setForm({
        ...blankProfile(),
        id: account.account_id,
        full_name: account.account_name || '',
        mobile_no: /^\d{10,15}$/.test(account.username) ? account.username : '',
        role: account.account_kind === 'manager' ? 'manager' : 'employee',
      });
      setAuthPhotos([]);
      setGovPhotos([]);
    }
  }

  async function handleCaptureAuthPhoto(blob) {
    if (!selectedId) return;
    setBusy(true);
    setError('');
    try {
      const path = await uploadEmployeeMedia(selectedId, 'auth', authPhotos.length + 1, blob);
      setAuthPhotos((prev) => [...prev.slice(0, 2), path]);
      setCapturingSlot(null);
    } catch (err) {
      setError(err.message || 'Could not upload auth photo.');
    } finally {
      setBusy(false);
    }
  }

  async function captureSlot(slot) {
    if (native) {
      try {
        const res = await captureNativePhoto();
        await handleCaptureAuthPhoto(res.photo);
      } catch (err) {
        setError(err.message || 'Camera capture failed.');
      }
      return;
    }
    setCapturingSlot(slot);
  }

  async function handleGovIdUpload(event) {
    const file = event.target.files?.[0];
    if (!file || !selectedId) return;
    setBusy(true);
    setError('');
    try {
      const path = await uploadEmployeeMedia(selectedId, 'govid', govPhotos.length + 1, file);
      setGovPhotos((prev) => [...prev, path]);
    } catch (err) {
      setError(err.message || 'Could not upload Gov ID photo.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await saveEmployeeProfile(selectedId, form, authPhotos, govPhotos);
      setStatus('Employee profile saved.');
      await reload();
    } catch (err) {
      setError(err.message || 'Could not save profile.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDecision(reqId, approve) {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await resolvePasswordResetRequest(user, adminPassword, reqId, approve, tempPasswords[reqId] || '');
      setStatus(approve ? 'Reset approved. User will be prompted to change password on next login.' : 'Reset request rejected.');
      await reload();
    } catch (err) {
      setError(err.message || 'Could not process reset request.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="v2-admin-panels">
    <section className="form-card report-card">
      <div className="section-heading"><h2><KeyRound size={19} /> Password Reset Requests</h2></div>
      <label className="field">
        <span>Your Admin password <small>Required to approve/reject</small></span>
        <input type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="Confirm Admin password" />
      </label>
      {!requests.length ? <p className="help">No password reset requests.</p> : (
        <div className="record-list">
          {requests.map((req) => (
            <div className="form-card" key={req.id} style={{ padding: 12 }}>
              <strong>{req.full_name || req.mobile_no}</strong>
              <p className="help">Mobile: {req.mobile_no} · Status: <strong>{req.status}</strong>{req.reason ? ` · "${req.reason}"` : ''}</p>
              {req.status === 'pending' && (
                <div className="button-row" style={{ marginTop: 8 }}>
                  <input type="text" placeholder="Temp password (min 6 chars)" value={tempPasswords[req.id] || ''}
                    onChange={(e) => setTempPasswords({ ...tempPasswords, [req.id]: e.target.value })}
                    style={{ flex: '1 1 160px', padding: '8px 10px', borderRadius: 8, border: '1px solid #dfbba8' }} />
                  <button type="button" className="primary compact" disabled={busy} onClick={() => handleResetDecision(req.id, true)}>Approve</button>
                  <button type="button" className="secondary compact" disabled={busy} onClick={() => handleResetDecision(req.id, false)}>Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>

    <section className="form-card report-card">
      <div className="section-heading"><h2><User size={19} /> Employee Profiles</h2></div>
      <div className="employee-chips">
        {accounts.map((acc) => (
          <button type="button" key={acc.account_id}
            className={'employee-chip' + (selectedId === acc.account_id ? ' active' : '')}
            onClick={() => selectAccount(acc)}>
            {acc.account_name || acc.username}
          </button>
        ))}
      </div>

      {selectedId && <form onSubmit={handleSaveProfile} style={{ display: 'grid', gap: 12, marginTop: 12 }}>
        <label className="field"><span>Full name</span>
          <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required /></label>
        <div className="two-col-fields">
          <label className="field"><span>Phone 1 (Login mobile)</span>
            <input type="tel" value={form.mobile_no} onChange={(e) => setForm({ ...form, mobile_no: e.target.value })} required /></label>
          <label className="field"><span>Phone 2 <small>Optional</small></span>
            <input type="tel" value={form.phone_2 || ''} onChange={(e) => setForm({ ...form, phone_2: e.target.value })} /></label>
        </div>
        <div className="two-col-fields">
          <label className="field"><span>Join date</span>
            <input type="date" value={form.join_date || ''} onChange={(e) => setForm({ ...form, join_date: e.target.value })} /></label>
          <label className="field"><span>Date of birth</span>
            <input type="date" value={form.dob || ''} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></label>
        </div>
        <label className="field"><span>Address</span>
          <textarea value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={500} /></label>

        <div className="field">
          <span>Account status</span>
          <button type="button" className={form.is_active ? 'secondary' : 'primary'}
            onClick={() => setForm({ ...form, is_active: !form.is_active })}>
            {form.is_active ? <><ShieldCheck size={17} /> Account Enabled (Click to Disable)</>
              : <><ShieldAlert size={17} /> Account Disabled (Click to Enable)</>}
          </button>
        </div>

        <div className="field">
          <span>3 Authentication Photos ({authPhotos.length}/3 captured in app)</span>
          {capturingSlot !== null ? (
            <WebCamera onPhoto={({ photo }) => handleCaptureAuthPhoto(photo)} onCancel={() => setCapturingSlot(null)} />
          ) : (
            <div className="button-row">
              {authPhotos.length < 3 && (
                <button type="button" className="secondary" onClick={() => captureSlot(authPhotos.length + 1)}>
                  <Camera size={17} /> Capture Auth Photo {authPhotos.length + 1}
                </button>
              )}
            </div>
          )}
          <div className="media-grid">
            {authPhotos.map((p, i) => <MediaThumb key={p} path={p} label={`Auth ${i + 1}`} />)}
          </div>
        </div>

        <div className="field">
          <span>Gov. ID Photos ({govPhotos.length})</span>
          <label className="secondary" style={{ cursor: 'pointer', justifySelf: 'start' }}>
            <Upload size={17} /> Upload Gov. ID Photo
            <input type="file" accept="image/*" hidden onChange={handleGovIdUpload} />
          </label>
          <div className="media-grid">
            {govPhotos.map((p, i) => <MediaThumb key={p} path={p} label={`Gov ID ${i + 1}`} />)}
          </div>
        </div>

        <ErrorNote>{error}</ErrorNote>
        {status && <p className="help" role="status">{status}</p>}
        <button className="primary" disabled={busy}><Check size={18} /> {busy ? 'Saving…' : 'Save profile'}</button>
      </form>}
    </section>
  </div>;
}

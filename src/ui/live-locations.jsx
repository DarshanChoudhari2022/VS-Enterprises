import React, { useEffect, useState } from 'react';
import { ExternalLink, MapPin, Navigation, RefreshCw, UserPlus } from 'lucide-react';
import { ErrorNote, mapsUrl } from '../forms.jsx';
import { displayTime } from '../records.js';
import { fetchLiveLocations, managerAddEmployee, requestEmployeeLocation } from '../repositories/location-repository.js';

export function LiveLocationsPanel() {
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [requestingId, setRequestingId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function reload() {
    setLoading(true);
    setError('');
    try {
      setLocations(await fetchLiveLocations());
    } catch (err) {
      setError(err.message || 'Could not load live locations.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    const timer = setInterval(reload, 15000);
    return () => clearInterval(timer);
  }, []);

  async function handleGetCurrentLocation(emp) {
    setRequestingId(emp.employee_id);
    setNotice('');
    setError('');
    try {
      await requestEmployeeLocation(emp.employee_id);
      setNotice(`Location request sent to ${emp.employee_name}. Refreshing…`);
      setTimeout(reload, 2500);
    } catch (err) {
      setError(err.message || 'Could not request live location.');
    } finally {
      setRequestingId('');
    }
  }

  return <section className="form-card report-card">
    <div className="section-heading">
      <h2><Navigation size={19} /> Live Employee Locations</h2>
      <button type="button" className="text-button" onClick={reload} disabled={loading}>
        <RefreshCw size={15} /> Refresh
      </button>
    </div>
    <p className="help">Employees share live GPS from Attendance Log In until Log Out. Tap "Get Current Location" to request an immediate update.</p>
    <ErrorNote>{error}</ErrorNote>
    {notice && <p className="notice" role="status">{notice}</p>}
    {!locations.length ? <p className="help">{loading ? 'Loading live locations…' : 'No employee location sessions yet.'}</p> : (
      <div className="record-list">
        {locations.map((emp) => (
          <div className="form-card" key={emp.employee_id} style={{ padding: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <strong className="employee-highlight">{emp.employee_name}</strong>
              <span className={'fence-badge ' + (emp.is_tracking ? 'inside' : 'outside')}>
                {emp.is_tracking ? 'Live · Logged In' : 'Logged Out'}
              </span>
            </div>
            <p className="help" style={{ marginTop: 6 }}>
              {emp.latitude != null
                ? `${emp.latitude.toFixed(5)}, ${emp.longitude.toFixed(5)} · ±${Math.round(emp.accuracy || 0)}m · Updated ${displayTime(emp.updated_at)}`
                : 'Waiting for GPS coordinates…'}
            </p>
            <div className="button-row" style={{ marginTop: 8 }}>
              <button type="button" className="primary compact" disabled={requestingId === emp.employee_id}
                onClick={() => handleGetCurrentLocation(emp)}>
                <RefreshCw size={14} /> {requestingId === emp.employee_id ? 'Requesting…' : 'Get Current Location'}
              </button>
              {emp.latitude != null && (
                <a className="secondary compact" style={{ textDecoration: 'none' }}
                  href={mapsUrl({ latitude: emp.latitude, longitude: emp.longitude })}
                  target="_blank" rel="noopener noreferrer">
                  <MapPin size={14} /> Open Map <ExternalLink size={13} />
                </a>
              )}
            </div>
          </div>
        ))}
      </div>
    )}
  </section>;
}

export function AddEmployeeCard({ onAdded }) {
  const [form, setForm] = useState({ name: '', mobile: '', password: '', phone_2: '', join_date: '', dob: '', address: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await managerAddEmployee(form);
      setStatus(`Employee ${form.name} added! They can sign in with ${form.mobile}.`);
      setForm({ name: '', mobile: '', password: '', phone_2: '', join_date: '', dob: '', address: '' });
      onAdded?.();
    } catch (err) {
      setError(err.message || 'Could not add employee.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="form-card" onSubmit={handleSubmit}>
    <div className="section-heading"><h2><UserPlus size={19} /> Add Employee</h2></div>
    <p className="help">Create an employee account with mobile number and common starter password (they will change it on first login).</p>
    <fieldset disabled={busy}>
      <div className="two-col-fields">
        <label className="field"><span>Full name</span>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Ramesh Patil" required /></label>
        <label className="field"><span>Mobile number (Login ID)</span>
          <input type="tel" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} placeholder="10-digit mobile" required /></label>
      </div>
      <div className="two-col-fields">
        <label className="field"><span>Starter password</span>
          <input type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="e.g. vs123456" minLength={6} required /></label>
        <label className="field"><span>Phone 2 <small>Optional</small></span>
          <input type="tel" value={form.phone_2} onChange={(e) => setForm({ ...form, phone_2: e.target.value })} /></label>
      </div>
      <div className="two-col-fields">
        <label className="field"><span>Join date <small>Optional</small></span>
          <input type="date" value={form.join_date} onChange={(e) => setForm({ ...form, join_date: e.target.value })} /></label>
        <label className="field"><span>DOB <small>Optional</small></span>
          <input type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} /></label>
      </div>
      <label className="field"><span>Address <small>Optional</small></span>
        <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} maxLength={500} /></label>
      <ErrorNote>{error}</ErrorNote>
      {status && <p className="notice" role="status">{status}</p>}
      <button className="primary"><UserPlus size={17} /> Create Employee</button>
    </fieldset>
  </form>;
}

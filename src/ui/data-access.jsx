import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays, Check, Database, FileDown, HardHat, IndianRupee, KeyRound, Lock, MapPin, Plus, ShieldCheck, Trash2, Users,
} from 'lucide-react';
import { ErrorNote } from '../forms.jsx';
import { dayKey, displayTime, money } from '../records.js';
import { computeDailyAttendance, DEFAULT_SHIFT_SETTINGS } from '../domain/attendance.js';
import { encryptJson } from '../domain/crypto.js';
import { downloadTablePdf } from '../domain/pdf.js';
import { calculateMonthlySalary } from '../domain/salary.js';
import {
  deleteGeofence, fetchChangeRequests, fetchGeofences, fetchShiftSettings,
  fetchThreeMonthRecords, resolveChangeRequest, saveGeofence, saveShiftSettings,
} from '../repositories/attendance-repository.js';
import { listEmployeeProfiles } from '../repositories/profile-repository.js';
import { listSalaryConfigs, saveSalaryConfig } from '../repositories/salary-repository.js';
import { ProfileManager } from './profile-manager.jsx';

export function DataAccessHub({ user, localRecords = [], onOpenRecord }) {
  const [tab, setTab] = useState('profiles');
  const [records, setRecords] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [shift, setShift] = useState(DEFAULT_SHIFT_SETTINGS);
  const [fences, setFences] = useState([]);
  const [fenceForm, setFenceForm] = useState({ name: '', latitude: '', longitude: '', radius_meters: 200, strict_mode: false });
  const [changeRequests, setChangeRequests] = useState([]);
  const [salaryConfigs, setSalaryConfigs] = useState([]);
  const [salaryInputs, setSalaryInputs] = useState({});
  const [month, setMonth] = useState(() => dayKey().slice(0, 7));
  const [encPass, setEncPass] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function loadAll() {
    try {
      const [recs, profs, sh, fn, chg, sal] = await Promise.all([
        fetchThreeMonthRecords('all').catch(() => []),
        listEmployeeProfiles().catch(() => []),
        fetchShiftSettings().catch(() => DEFAULT_SHIFT_SETTINGS),
        fetchGeofences().catch(() => []),
        fetchChangeRequests(true).catch(() => []),
        listSalaryConfigs().catch(() => []),
      ]);
      setRecords(recs.length ? recs : localRecords);
      setProfiles(profs);
      setShift(sh);
      setFences(fn);
      setChangeRequests(chg);
      setSalaryConfigs(sal);
      const map = {};
      for (const s of sal) {
        map[s.employee_id] = {
          monthly: (s.monthly_salary_paise / 100).toFixed(0),
          ot: (s.ot_hourly_paise / 100).toFixed(0),
        };
      }
      setSalaryInputs(map);
    } catch (err) {
      setError(err.message || 'Could not load admin data.');
    }
  }

  useEffect(() => { loadAll(); }, []);

  const attendanceRecs = useMemo(() => records.filter((r) => r.kind === 'attendance'), [records]);
  const workRecs = useMemo(() => records.filter((r) => r.kind === 'work'), [records]);
  const surveyRecs = useMemo(() => records.filter((r) => r.kind === 'site_visit'), [records]);
  const advanceRecs = useMemo(() => records.filter((r) => r.kind === 'advance'), [records]);

  const salaryRows = useMemo(() => {
    const byEmp = new Map();
    for (const r of attendanceRecs) {
      const ts = r.occurred_at || r.recorded_at || '';
      if (!ts.startsWith(month)) continue;
      const name = r.payload?.worker || 'Unknown';
      if (!byEmp.has(name)) byEmp.set(name, []);
      byEmp.get(name).push(r);
    }

    const people = profiles.length
      ? profiles.map((p) => ({ id: p.id, name: p.full_name }))
      : Array.from(byEmp.keys()).map((name) => ({ id: name, name }));

    return people.map((person) => {
      const empRecs = byEmp.get(person.name) || [];
      const byDay = new Map();
      for (const r of empRecs) {
        const d = dayKey(r.occurred_at || r.recorded_at);
        if (!byDay.has(d)) byDay.set(d, []);
        byDay.get(d).push(r);
      }
      const dailySummaries = Array.from(byDay.values()).map((list) => computeDailyAttendance(list, shift));
      const advancesPaise = advanceRecs
        .filter((a) => (a.occurred_at || a.recorded_at || '').startsWith(month) &&
          (a.payload?.worker || '').toLowerCase() === person.name.toLowerCase())
        .reduce((sum, a) => sum + Number(a.payload?.amountPaise || 0), 0);
      const cfg = salaryConfigs.find((c) => c.employee_id === person.id);
      const calc = calculateMonthlySalary({
        dailySummaries,
        advancesPaise,
        monthlySalaryPaise: cfg?.monthly_salary_paise || 0,
        otHourlyPaise: cfg?.ot_hourly_paise || 0,
      });
      return { ...person, ...calc };
    });
  }, [attendanceRecs, advanceRecs, profiles, salaryConfigs, month, shift]);

  async function handleSaveShift(e) {
    e.preventDefault();
    setStatus(''); setError('');
    try {
      await saveShiftSettings(shift);
      setStatus('Shift timings saved.');
    } catch (err) { setError(err.message); }
  }

  async function handleAddFence(e) {
    e.preventDefault();
    setStatus(''); setError('');
    try {
      await saveGeofence(fenceForm);
      setFenceForm({ name: '', latitude: '', longitude: '', radius_meters: 200, strict_mode: false });
      setFences(await fetchGeofences());
      setStatus('Geofence added.');
    } catch (err) { setError(err.message); }
  }

  function downloadJsonBackup(encrypted = false) {
    const payload = { exportedAt: new Date().toISOString(), month, profiles, records, shift, fences };
    if (!encrypted) {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `vs-enterprises-backup-${dayKey()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (!encPass || encPass.length < 6) {
      setError('Enter an encryption passphrase (at least 6 characters).');
      return;
    }
    encryptJson(payload, encPass).then((enc) => {
      const blob = new Blob([JSON.stringify(enc, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `vs-enterprises-encrypted-${dayKey()}.json`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus('Encrypted backup downloaded.');
    }).catch((err) => setError(err.message));
  }

  const tabs = [
    ['profiles', 'Profiles & Resets', Users],
    ['attendance', 'Attendance & Fence', CalendarDays],
    ['work', 'Work Uploads', HardHat],
    ['surveys', 'Site Surveys', MapPin],
    ['salary', 'Salary', IndianRupee],
    ['exports', 'Download & Backup', FileDown],
  ];

  return <div className="v2-admin-panels">
    <div className="filters" role="tablist" aria-label="Data access sections">
      {tabs.map(([id, label, Icon]) => (
        <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}>
          <Icon size={15} /> {label}
        </button>
      ))}
    </div>
    <ErrorNote>{error}</ErrorNote>
    {status && <div className="notice" role="status">{status}</div>}

    {tab === 'profiles' && <>
      <ProfileManager user={user} />
      <section className="form-card report-card">
        <div className="section-heading"><h2><KeyRound size={19} /> Attendance Change Log Requests</h2></div>
        {!changeRequests.length ? <p className="help">No attendance change requests.</p> : (
          <div className="record-list">
            {changeRequests.map((req) => (
              <div className="form-card" key={req.id} style={{ padding: 12 }}>
                <strong>{req.employee_name} · {req.target_date}</strong>
                <p className="help">In: {req.requested_in || '—'} · Out: {req.requested_out || '—'} · Status: <strong>{req.status}</strong></p>
                <p className="help">Reason: {req.reason}</p>
                {req.status === 'pending' && (
                  <div className="button-row" style={{ marginTop: 8 }}>
                    <button type="button" className="primary compact" onClick={async () => {
                      await resolveChangeRequest(user, req.id, 'approved');
                      setChangeRequests(await fetchChangeRequests(true));
                    }}>Approve</button>
                    <button type="button" className="secondary compact" onClick={async () => {
                      await resolveChangeRequest(user, req.id, 'rejected');
                      setChangeRequests(await fetchChangeRequests(true));
                    }}>Reject</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </>}

    {tab === 'attendance' && <>
      <form className="form-card" onSubmit={handleSaveShift}>
        <h2>Shift & Auto-Mark Settings (IST)</h2>
        <div className="two-col-fields" style={{ marginTop: 10 }}>
          <label className="field"><span>Shift Start</span>
            <input type="time" value={shift.shift_start} onChange={(e) => setShift({ ...shift, shift_start: e.target.value })} /></label>
          <label className="field"><span>Shift End</span>
            <input type="time" value={shift.shift_end} onChange={(e) => setShift({ ...shift, shift_end: e.target.value })} /></label>
          <label className="field"><span>Late Grace (min)</span>
            <input type="number" value={shift.grace_minutes} onChange={(e) => setShift({ ...shift, grace_minutes: e.target.value })} /></label>
          <label className="field"><span>Half-Day (&lt; hrs)</span>
            <input type="number" step="0.5" value={shift.half_day_hours} onChange={(e) => setShift({ ...shift, half_day_hours: e.target.value })} /></label>
          <label className="field"><span>OT Threshold (min)</span>
            <input type="number" value={shift.ot_threshold_minutes} onChange={(e) => setShift({ ...shift, ot_threshold_minutes: e.target.value })} /></label>
        </div>
        <button className="primary" style={{ marginTop: 12 }}><Check size={17} /> Save shift settings</button>
      </form>

      <form className="form-card" onSubmit={handleAddFence}>
        <h2>GPS Geofences ({fences.length})</h2>
        <div className="two-col-fields" style={{ marginTop: 10 }}>
          <label className="field"><span>Site / Office Name</span>
            <input value={fenceForm.name} onChange={(e) => setFenceForm({ ...fenceForm, name: e.target.value })} required /></label>
          <label className="field"><span>Radius (meters)</span>
            <input type="number" value={fenceForm.radius_meters} onChange={(e) => setFenceForm({ ...fenceForm, radius_meters: e.target.value })} required /></label>
          <label className="field"><span>Latitude</span>
            <input type="number" step="any" value={fenceForm.latitude} onChange={(e) => setFenceForm({ ...fenceForm, latitude: e.target.value })} required /></label>
          <label className="field"><span>Longitude</span>
            <input type="number" step="any" value={fenceForm.longitude} onChange={(e) => setFenceForm({ ...fenceForm, longitude: e.target.value })} required /></label>
        </div>
        <label className="help" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <input type="checkbox" checked={fenceForm.strict_mode} onChange={(e) => setFenceForm({ ...fenceForm, strict_mode: e.target.checked })} />
          Block attendance outside this fence (Strict mode)
        </label>
        <button className="secondary" style={{ marginTop: 10 }}><Plus size={16} /> Add GPS fence</button>
        {!!fences.length && <div className="record-list" style={{ marginTop: 12 }}>
          {fences.map((f) => <div className="record-row" key={f.id} style={{ gridTemplateColumns: '1fr auto' }}>
            <div><strong>{f.name}</strong><small> · {f.latitude}, {f.longitude} · {f.radius_meters}m {f.strict_mode ? '(Strict)' : ''}</small></div>
            <button type="button" className="secondary compact" onClick={async () => { await deleteGeofence(f.id); setFences(await fetchGeofences()); }}><Trash2 size={15} /></button>
          </div>)}
        </div>}
      </form>
    </>}

    {tab === 'work' && <section className="form-card report-card">
      <div className="section-heading">
        <h2>Work Uploads (Last 3 Months: {workRecs.length})</h2>
        <button type="button" className="secondary compact" onClick={() => downloadTablePdf(
          `work-uploads-${dayKey()}.pdf`, 'VS Enterprises - Work Uploads', `Total: ${workRecs.length}`,
          ['Date', 'Site', 'Employees', 'Work'],
          workRecs.map((r) => [dayKey(r.occurred_at || r.recorded_at), r.payload?.sites?.[0]?.site || '', (r.payload?.sites?.[0]?.workers || []).join(', '), r.payload?.sites?.[0]?.work || '']),
        )}><FileDown size={15} /> PDF</button>
      </div>
      <div className="record-list">
        {workRecs.map((r) => <button key={r.id} className="record-row" onClick={() => onOpenRecord(r)}>
          <span className="record-name"><strong>{r.payload?.sites?.[0]?.site}</strong><small>{(r.payload?.sites?.[0]?.workers || []).join(', ')} · {r.payload?.sites?.[0]?.work}</small></span>
          <time>{displayTime(r.occurred_at || r.recorded_at)}</time>
        </button>)}
      </div>
    </section>}

    {tab === 'surveys' && <section className="form-card report-card">
      <h2>Site Surveys (Last 3 Months: {surveyRecs.length})</h2>
      <div className="record-list">
        {surveyRecs.map((r) => <button key={r.id} className="record-row" onClick={() => onOpenRecord(r)}>
          <span className="record-name"><strong className="employee-highlight">{r.payload?.worker}</strong><small>{r.payload?.site}</small></span>
          <time>{displayTime(r.occurred_at || r.recorded_at)}</time>
        </button>)}
      </div>
    </section>}

    {tab === 'salary' && <section className="form-card report-card">
      <div className="report-heading" style={{ marginBottom: 4 }}>
        <h2>Salary Management</h2>
        <div className="button-row">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #dfbba8' }} />
          <button type="button" className="secondary compact" onClick={() => downloadTablePdf(
            `salary-${month}.pdf`, 'VS Enterprises - Monthly Salary Sheet', `Month: ${month}`,
            ['Employee', 'Days', 'Half', 'OT Hrs', 'Advances', 'Net Payable'],
            salaryRows.map((s) => [s.name, s.fullDays, s.halfDays, s.otHours, money(s.advancesPaise), money(s.netPayablePaise)]),
          )}><FileDown size={15} /> Salary PDF</button>
        </div>
      </div>
      <div className="record-list">
        {salaryRows.map((s) => (
          <div className="form-card" key={s.id} style={{ padding: 12 }}>
            <strong>{s.name}</strong>
            <p className="help">Full days: {s.fullDays} · Half days: {s.halfDays} · OT: {s.otHours}h · Advances: {money(s.advancesPaise)}</p>
            <p><strong>Net Payable: {money(s.netPayablePaise)}</strong></p>
            <div className="two-col-fields" style={{ marginTop: 8 }}>
              <label className="field"><span>Monthly Salary (₹)</span>
                <input type="number" value={salaryInputs[s.id]?.monthly ?? ''}
                  onChange={(e) => setSalaryInputs({ ...salaryInputs, [s.id]: { ...salaryInputs[s.id], monthly: e.target.value } })} /></label>
              <label className="field"><span>OT Rate / hr (₹)</span>
                <input type="number" value={salaryInputs[s.id]?.ot ?? ''}
                  onChange={(e) => setSalaryInputs({ ...salaryInputs, [s.id]: { ...salaryInputs[s.id], ot: e.target.value } })} /></label>
            </div>
            <button type="button" className="secondary compact" style={{ marginTop: 8 }} onClick={async () => {
              const inp = salaryInputs[s.id] || {};
              await saveSalaryConfig(s.id, Number(inp.monthly || 0) * 100, Number(inp.ot || 0) * 100);
              setSalaryConfigs(await listSalaryConfigs());
              setStatus(`Salary config saved for ${s.name}.`);
            }}>Save rate</button>
          </div>
        ))}
      </div>
    </section>}

    {tab === 'exports' && <section className="form-card report-card">
      <h2><Database size={19} /> 3-Month Logs & Encrypted Backups</h2>
      <p className="help">Total records available (90-day window): {records.length}</p>
      <div className="button-row">
        <button type="button" className="primary" onClick={() => downloadTablePdf(
          `vs-all-logs-${dayKey()}.pdf`, 'VS Enterprises - 3 Month Activity Logs', `Records: ${records.length}`,
          ['Date', 'Type', 'Employee / Site', 'Details'],
          records.slice(0, 200).map((r) => [dayKey(r.occurred_at || r.recorded_at), r.kind, r.payload?.worker || r.payload?.sites?.[0]?.site || '', r.payload?.site || '']),
        )}><FileDown size={17} /> Download All Logs (PDF)</button>
        <button type="button" className="secondary" onClick={() => downloadJsonBackup(false)}>
          <FileDown size={17} /> Download JSON Backup
        </button>
      </div>
      <div className="field" style={{ marginTop: 12 }}>
        <span>Encrypted Backup (AES-GCM)</span>
        <div className="button-row">
          <input type="password" placeholder="Encryption passphrase (min 6 chars)" value={encPass} onChange={(e) => setEncPass(e.target.value)}
            style={{ flex: '1 1 200px', padding: '8px 10px', borderRadius: 8, border: '1px solid #dfbba8' }} />
          <button type="button" className="secondary" onClick={() => downloadJsonBackup(true)}>
            <Lock size={16} /> Download Encrypted Backup
          </button>
        </div>
      </div>
    </section>}
  </div>;
}

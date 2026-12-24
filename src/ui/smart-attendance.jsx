import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays, Camera, Clock, FileDown, LogIn, LogOut as LogOutIcon, MapPin, RefreshCw, Send,
} from 'lucide-react';
import { ErrorNote, mapsUrl } from '../forms.jsx';
import { captureLocation, captureNativePhoto, native } from '../device.js';
import { dayKey, displayTime } from '../records.js';
import { computeDailyAttendance, evaluateGeofence } from '../domain/attendance.js';
import { stampAndCompressPhoto } from '../domain/media.js';
import { downloadTablePdf } from '../domain/pdf.js';
import {
  fetchChangeRequests, fetchGeofences, fetchShiftSettings, submitChangeRequest,
} from '../repositories/attendance-repository.js';
import { stopLiveLocation, upsertLiveLocation } from '../repositories/location-repository.js';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function SmartAttendance({ user, records, onSave, onOpenRecord }) {
  const employee = Boolean(user?.managerId);
  const [worker, setWorker] = useState(user?.isPublic ? '' : (user?.name || ''));
  const [site, setSite] = useState('');
  const [location, setLocation] = useState(null);
  const [locating, setLocating] = useState(true);
  const [locationError, setLocationError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [settings, setSettings] = useState(null);
  const [fences, setFences] = useState([]);
  const [month, setMonth] = useState(() => dayKey().slice(0, 7));
  const [selectedDay, setSelectedDay] = useState(() => dayKey());
  const [showChangeForm, setShowChangeForm] = useState(false);
  const [changeReq, setChangeReq] = useState({ target_date: dayKey(), requested_in: '09:00', requested_out: '18:00', reason: '' });
  const [myRequests, setMyRequests] = useState([]);
  const [nowStr, setNowStr] = useState(() => displayTime(new Date().toISOString()));
  const videoRef = useRef(null);

  async function refreshGps() {
    setLocating(true);
    setLocationError('');
    try {
      setLocation(await captureLocation());
    } catch {
      setLocationError('Location is unavailable. Enable GPS and tap Retry.');
    } finally {
      setLocating(false);
    }
  }

  // Auto-start GPS, Shift Settings, Geofences, and Camera
  useEffect(() => {
    refreshGps();
    fetchShiftSettings().then(setSettings).catch(() => {});
    fetchGeofences().then(setFences).catch(() => {});
    if (user && !user.isPublic) {
      fetchChangeRequests(false).then(setMyRequests).catch(() => {});
    }
    const clock = setInterval(() => setNowStr(displayTime(new Date().toISOString())), 15000);
    return () => clearInterval(clock);
  }, [user?.id]);

  useEffect(() => {
    if (native) return;
    let closed = false;
    let stream;
    async function startCamera() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'user' } } });
        if (closed) stream.getTracks().forEach((t) => t.stop());
        else if (videoRef.current) videoRef.current.srcObject = stream;
      } catch {
        if (!closed) setCameraError('Camera access is unavailable. Allow camera access to mark attendance.');
      }
    }
    startCamera();
    return () => {
      closed = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const fenceStatus = useMemo(() => evaluateGeofence(location, fences), [location, fences]);

  async function handlePunch(punchType) {
    setError('');
    setStatus('');
    const workerName = (employee ? user.name : worker).trim();
    if (!workerName) {
      setError('Enter employee name before punching.');
      return;
    }
    if (!location) {
      setError('Wait for GPS location before punching.');
      return;
    }
    if (fenceStatus.strictBlocked) {
      setError(`Outside allowed GPS fence (${fenceStatus.nearestName}, ${fenceStatus.distanceMeters} m away).`);
      return;
    }

    setBusy(true);
    try {
      let rawBlob;
      let capturedAt = new Date().toISOString();
      if (native) {
        const res = await captureNativePhoto();
        rawBlob = res.photo;
        capturedAt = res.capturedAt;
      } else {
        const video = videoRef.current;
        if (!video || !cameraReady) throw new Error('Camera is not ready yet.');
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        rawBlob = await new Promise((resolve, reject) =>
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Photo capture failed.'))), 'image/jpeg', 0.85),
        );
      }

      const stampedPhoto = await stampAndCompressPhoto(rawBlob, {
        location,
        capturedAt,
        punchType,
        site: site.trim(),
      });

      const payload = {
        worker: workerName,
        capturedAt,
        location,
        punchType,
        fenceInside: fenceStatus.inside,
        fenceName: fenceStatus.nearestName,
      };
      if (site.trim()) payload.site = site.trim();

      await onSave({
        id: crypto.randomUUID(),
        kind: 'attendance',
        photo: stampedPhoto,
        payload,
      });
      if (punchType === 'in') {
        await upsertLiveLocation(user, location, true, true).catch(() => {});
      } else {
        await stopLiveLocation(user, location).catch(() => {});
      }
      setStatus(`${punchType === 'in' ? 'Log In' : 'Log Out'} saved with GPS-stamped selfie.${punchType === 'in' ? ' Live location tracking started.' : ' Live location tracking stopped.'}`);
    } catch (err) {
      setError(err.message || 'Could not save attendance.');
    } finally {
      setBusy(false);
    }
  }

  // Monthly calendar computation from attendance records
  const attendanceRecords = useMemo(
    () => records.filter((r) => r.kind === 'attendance' && (r.occurred_at || r.recorded_at || '').startsWith(month)),
    [records, month],
  );

  const dailyMap = useMemo(() => {
    const byDay = new Map();
    for (const r of attendanceRecords) {
      const d = dayKey(r.occurred_at || r.payload?.capturedAt || r.recorded_at);
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(r);
    }
    const summaries = new Map();
    for (const [d, list] of byDay.entries()) {
      summaries.set(d, computeDailyAttendance(list, settings || undefined));
    }
    return summaries;
  }, [attendanceRecords, settings]);

  const [year, monthNumber] = month.split('-').map(Number);
  const startDay = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const selectedSummary = dailyMap.get(selectedDay);

  function handleDownloadPdf() {
    const rows = Array.from(dailyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([d, s]) => [
        d,
        s.inTime ? displayTime(s.inTime).replace(' IST', '') : '-',
        s.outTime ? displayTime(s.outTime).replace(' IST', '') : '-',
        `${s.workedHours}h`,
        s.otMinutes ? `${Math.floor(s.otMinutes / 60)}h ${s.otMinutes % 60}m` : '-',
        s.statusLabel,
      ]);
    downloadTablePdf(
      `attendance-${month}.pdf`,
      'VS Enterprises - Attendance Log',
      `Employee: ${worker || user?.name || 'All'} | Month: ${month}`,
      ['Date', 'In Time', 'Out Time', 'Hours', 'OT', 'Status'],
      rows.length ? rows : [['No attendance logs for this month', '', '', '', '', '']],
    );
  }

  async function handleSubmitChange(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await submitChangeRequest(user, changeReq);
      setStatus('Attendance change log request submitted to Admin.');
      setShowChangeForm(false);
      setChangeReq({ ...changeReq, reason: '' });
      setMyRequests(await fetchChangeRequests(false));
    } catch (err) {
      setError(err.message || 'Could not submit change request.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="v2-admin-panels">
    <section className="form-card report-card">
      <div className="section-heading">
        <h2><Camera size={19} /> Live Attendance Camera</h2>
        <button type="button" className="text-button" onClick={refreshGps} disabled={locating}>
          <RefreshCw size={15} /> {locating ? 'Locating…' : 'Refresh GPS'}
        </button>
      </div>

      {!employee && <label className="field"><span>Employee name</span>
        <input value={worker} onChange={(e) => setWorker(e.target.value)} placeholder="e.g. Ramesh Patil" maxLength={120} /></label>}
      <label className="field"><span>Site <small>Optional</small></span>
        <input value={site} onChange={(e) => setSite(e.target.value)} placeholder="Enter site name or address" maxLength={300} /></label>

      {!native && <div className="camera-panel stamped-camera">
        <video ref={videoRef} autoPlay playsInline muted onPlaying={() => setCameraReady(true)} />
        <div className="gps-camera-overlay">
          <span><Clock size={13} /> {nowStr}</span>
          <span><MapPin size={13} /> {location
            ? `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)} (±${Math.round(location.accuracy)}m)`
            : locating ? 'Acquiring GPS…' : 'GPS unavailable'}</span>
        </div>
      </div>}

      {fenceStatus.configured && location && (
        <p className={'help fence-badge ' + (fenceStatus.inside ? 'inside' : 'outside')}>
          <MapPin size={14} /> {fenceStatus.inside
            ? `Inside fence: ${fenceStatus.nearestName} (${fenceStatus.distanceMeters} m)`
            : `Outside fence: ${fenceStatus.nearestName} (${fenceStatus.distanceMeters} m away)`}
        </p>
      )}

      <ErrorNote>{cameraError || locationError || error}</ErrorNote>
      {status && <p className="notice" role="status">{status}</p>}

      <div className="punch-buttons">
        <button type="button" className="primary" disabled={busy || locating || (!native && !cameraReady)} onClick={() => handlePunch('in')}>
          <LogIn size={18} /> {busy ? 'Saving…' : 'Log In'}
        </button>
        <button type="button" className="secondary" disabled={busy || locating || (!native && !cameraReady)} onClick={() => handlePunch('out')}>
          <LogOutIcon size={18} /> {busy ? 'Saving…' : 'Log Out'}
        </button>
      </div>
    </section>

    <section className="form-card report-card">
      <div className="report-heading" style={{ marginBottom: 4 }}>
        <h2><CalendarDays size={19} /> Attendance Calendar</h2>
        <div className="button-row">
          <input type="month" value={month} max={dayKey().slice(0, 7)}
            onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && setMonth(e.target.value)}
            style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #dfbba8' }} />
          <button type="button" className="secondary compact" onClick={handleDownloadPdf}>
            <FileDown size={16} /> Download PDF
          </button>
        </div>
      </div>

      <div className="attendance-legend">
        <span><i className="calendar-dot present" /> Present / On Time</span>
        <span><i className="calendar-dot work-only" /> Late / Half Day</span>
      </div>

      <div className="month-calendar">
        {weekdays.map((d) => <span className="calendar-weekday" key={d}>{d}</span>)}
        {Array.from({ length: startDay }, (_, i) => <span key={'b-' + i} />)}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const d = month + '-' + String(i + 1).padStart(2, '0');
          const sum = dailyMap.get(d);
          const cls = !sum ? '' : (sum.late || sum.halfDay) ? 'work-only' : 'present';
          return <button type="button" key={d} aria-pressed={selectedDay === d}
            className={'calendar-day ' + cls} onClick={() => setSelectedDay(d)}>{i + 1}</button>;
        })}
      </div>

      <div className="day-detail">
        <h3>Details for {selectedDay}</h3>
        {selectedSummary ? <>
          <p className="employee-highlight" style={{ justifySelf: 'start' }}>{selectedSummary.statusLabel}</p>
          <dl className="two-col-fields">
            <div><dt>Log In</dt><dd>{selectedSummary.inTime ? displayTime(selectedSummary.inTime) : '—'}</dd></div>
            <div><dt>Log Out</dt><dd>{selectedSummary.outTime ? displayTime(selectedSummary.outTime) : 'Pending'}</dd></div>
            <div><dt>Worked Hours</dt><dd>{selectedSummary.workedHours} hrs</dd></div>
            <div><dt>Overtime (OT)</dt><dd>{selectedSummary.otMinutes ? `${Math.floor(selectedSummary.otMinutes / 60)}h ${selectedSummary.otMinutes % 60}m` : '0m'}</dd></div>
          </dl>
          <div className="button-row">
            {selectedSummary.records.map((rec) => (
              <button type="button" key={rec.id} className="secondary compact" onClick={() => onOpenRecord(rec)}>
                <Camera size={15} /> {rec.payload?.punchType === 'out' ? 'Out' : 'In'} · {displayTime(rec.occurred_at || rec.recorded_at)}
              </button>
            ))}
            {selectedSummary.inRecord?.payload?.location && (
              <a className="secondary compact" style={{ textDecoration: 'none' }}
                href={mapsUrl(selectedSummary.inRecord.payload.location)} target="_blank" rel="noopener noreferrer">
                <MapPin size={15} /> Open Map
              </a>
            )}
          </div>
        </> : <p className="help">No attendance logs recorded for {selectedDay}.</p>}

        {user && !user.isPublic && (
          <div style={{ marginTop: 8 }}>
            <button type="button" className="text-button" onClick={() => setShowChangeForm(!showChangeForm)}>
              <Send size={15} /> {showChangeForm ? 'Hide change log request' : 'Request attendance change log'}
            </button>
            {showChangeForm && (
              <form onSubmit={handleSubmitChange} style={{ display: 'grid', gap: 10, marginTop: 8 }}>
                <div className="two-col-fields">
                  <label className="field"><span>Date</span>
                    <input type="date" value={changeReq.target_date} onChange={(e) => setChangeReq({ ...changeReq, target_date: e.target.value })} required /></label>
                  <label className="field"><span>Requested In</span>
                    <input type="time" value={changeReq.requested_in} onChange={(e) => setChangeReq({ ...changeReq, requested_in: e.target.value })} /></label>
                  <label className="field"><span>Requested Out</span>
                    <input type="time" value={changeReq.requested_out} onChange={(e) => setChangeReq({ ...changeReq, requested_out: e.target.value })} /></label>
                </div>
                <label className="field"><span>Reason</span>
                  <input value={changeReq.reason} onChange={(e) => setChangeReq({ ...changeReq, reason: e.target.value })} placeholder="Explain the correction needed" required /></label>
                <button className="primary compact" disabled={busy}>Submit change request</button>
              </form>
            )}
            {!!myRequests.length && <p className="help">Recent requests: {myRequests.slice(0, 3).map((r) => `${r.target_date} (${r.status})`).join(', ')}</p>}
          </div>
        )}
      </div>
    </section>
  </div>;
}

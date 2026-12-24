import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, MapPin, Plus, Trash2, X } from 'lucide-react';
import { captureLocation, captureNativePhoto, native, photoFromCamera } from './device.js';
import { advancePayload, blankSite, displayTime, workPayload } from './records.js';

export const cameraDraftKey = 'vs-camera-draft';

export function mapsUrl(location) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${location.latitude},${location.longitude}`)}`;
}

export function ErrorNote({ children }) {
  return children && <p className="error-note" role="alert">{children}</p>;
}

function Field({ label, optional, required = !optional, multiline, ...attributes }) {
  const Input = multiline ? 'textarea' : 'input';
  return <label className="field">
    <span>{label} {optional && <small>Optional</small>}</span>
    <Input required={required} {...attributes} />
  </label>;
}

function useSubmission(onSave) {
  const record = useRef(null);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function submit(buildRecord) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError('');
    setBusy(true);
    try {
      if (!record.current) {
        record.current = { id: crypto.randomUUID(), ...buildRecord() };
        setAttempted(true);
      }
      await onSave(record.current);
    } catch (failure) {
      setError(failure.message || 'The record could not be saved. Please try again.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, error, attempted, submit };
}

function SaveButton({ attempted, busy, disabled, error, label }) {
  return <div className="save-controls">
    <ErrorNote>{error}</ErrorNote>
    <button className="primary submit" disabled={busy || disabled}>
      <Check size={19} /> {busy ? 'Saving…' : attempted ? 'Retry save' : label}
    </button>
  </div>;
}

export function WebCamera({ onPhoto, onCancel }) {
  const video = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let closed = false;
    let stream;
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
        if (closed) stream.getTracks().forEach((track) => track.stop());
        else video.current.srcObject = stream;
      } catch {
        if (!closed) setError('Camera access is unavailable. Allow camera access and try again.');
      }
    }
    start();
    return () => {
      closed = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function takePhoto() {
    const frame = video.current;
    const scale = Math.min(1, 1024 / Math.max(frame.videoWidth, frame.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(frame.videoWidth * scale);
    canvas.height = Math.round(frame.videoHeight * scale);
    canvas.getContext('2d').drawImage(frame, 0, 0, canvas.width, canvas.height);
    const capturedAt = new Date().toISOString();
    canvas.toBlob((photo) => {
      if (photo) onPhoto({ photo, capturedAt });
      else setError('The photo could not be captured. Try again.');
    }, 'image/jpeg', 0.74);
  }

  return <section className="camera-panel" aria-label="Live camera">
    <video ref={video} autoPlay playsInline muted onPlaying={() => setReady(true)} />
    <ErrorNote>{error}</ErrorNote>
    <div className="button-row">
      <button className="secondary" type="button" onClick={onCancel}><X size={17} /> Close camera</button>
      <button className="primary" type="button" disabled={!ready} onClick={takePhoto}><Camera size={17} /> Capture photo</button>
    </div>
  </section>;
}

function PhotoLocationForm({ kind, user, onSave, restored }) {
  const isSiteVisit = kind === 'site_visit';
  const employee = Boolean(user?.managerId);
  const [worker, setWorker] = useState(restored?.worker || '');
  const [site, setSite] = useState(restored?.site || '');
  const [notes, setNotes] = useState('');
  const workerName = employee ? user.name : worker;
  const [evidence, setEvidence] = useState(null);
  const [preview, setPreview] = useState('');
  const [location, setLocation] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [webCamera, setWebCamera] = useState(false);
  const [captureError, setCaptureError] = useState('');
  const [locationError, setLocationError] = useState('');
  const { busy, error, attempted, submit } = useSubmission(onSave);

  async function locate() {
    setLocating(true);
    setLocationError('');
    try {
      setLocation(await captureLocation());
    } catch {
      setLocationError('Location is unavailable. Enable device location and allow access, then retry.');
    } finally {
      setLocating(false);
    }
  }

  function attachPhoto(result) {
    setEvidence(result);
    setLocation(null);
    setCaptureError('');
    setWebCamera(false);
    locate();
  }

  useEffect(() => {
    if (!restored) return;
    setCapturing(true);
    if (restored.data) photoFromCamera(restored.data).then(attachPhoto).catch((err) => setCaptureError(err.message)).finally(() => setCapturing(false));
    else {
      setCaptureError('The previous camera session ended. Take a new photo to continue.');
      setCapturing(false);
    }
  }, [restored]);

  useEffect(() => {
    if (!evidence) return;
    const url = URL.createObjectURL(evidence.photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [evidence]);

  async function takePhoto() {
    setCaptureError('');
    if (!native) {
      setWebCamera(true);
      return;
    }
    setCapturing(true);
    localStorage.setItem(cameraDraftKey, JSON.stringify({ owner: user?.id || 'public', kind, worker: workerName, site }));
    try {
      attachPhoto(await captureNativePhoto());
    } catch (err) {
      setCaptureError(err.code === 'OS-PLUG-CAMR-0006' ? 'Photo capture canceled.' : 'Camera unavailable. Allow camera access and try again.');
    } finally {
      localStorage.removeItem(cameraDraftKey);
      setCapturing(false);
    }
  }

  const photoNoun = isSiteVisit ? 'site visit' : 'attendance';
  return <form className="form-card" onSubmit={(event) => {
    event.preventDefault();
    submit(() => {
      if (!workerName.trim() || !evidence || !location) throw new Error('An employee name, photo and location are required.');
      if ((employee || isSiteVisit) && !site.trim()) throw new Error('Enter the site name or address.');
      const payload = { worker: workerName.trim(), capturedAt: evidence.capturedAt, location };
      if (site.trim()) payload.site = site.trim();
      if (isSiteVisit && notes.trim()) payload.notes = notes.trim();
      return { kind, photo: evidence.photo, payload };
    });
  }}>
    <fieldset disabled={busy || attempted}>
      <Field label={employee ? 'Your name' : 'Employee name'} placeholder="e.g. Ramesh Patil"
        value={workerName} readOnly={employee} onChange={(event) => setWorker(event.target.value)} maxLength={120} />
      <Field label="Site" placeholder="Enter site name or address" optional={!employee && !isSiteVisit}
        value={site} onChange={(event) => setSite(event.target.value)} maxLength={300} />
      {isSiteVisit && <Field label="Visit notes" optional multiline placeholder="Describe work or inspection at this site"
        value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={1000} />}
      <div className="field">
        <span>{isSiteVisit ? 'Site visit photo' : 'Attendance photo'}</span>
        {webCamera ? <WebCamera onPhoto={attachPhoto} onCancel={() => setWebCamera(false)} /> : <>
          {evidence && preview && <img className="evidence" src={preview} alt={'Captured ' + photoNoun + ' photo'} />}
          <button type="button" className="photo-button" onClick={takePhoto} disabled={capturing || locating}>
            <Camera size={20} /> {capturing ? 'Opening camera…' : evidence ? 'Retake photo' : `Take ${photoNoun} photo`}
          </button>
        </>}
      </div>
      <ErrorNote>{captureError}</ErrorNote>
      <div className="location">
        <MapPin size={20} />
        <div>
          <strong>{locating ? 'Getting location…' : location ? 'Location captured' : 'GPS location'}</strong>
          <small>{location
            ? <a className="map-link" href={mapsUrl(location)} target="_blank" rel="noopener noreferrer">
                {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)} · ±{Math.round(location.accuracy)} m · Open map
              </a>
            : `Captured after the ${photoNoun} photo.`}</small>
        </div>
        {locationError && <button className="text-button" type="button" onClick={locate}>Retry GPS</button>}
      </div>
      {evidence && <p className="help">Photo captured {displayTime(evidence.capturedAt)}</p>}
      <ErrorNote>{locationError}</ErrorNote>
    </fieldset>
    <SaveButton {...{ attempted, busy, error }} disabled={capturing || locating || webCamera || !location}
      label={isSiteVisit ? 'Save site visit' : 'Save attendance'} />
  </form>;
}

export function AttendanceForm(props) {
  return <PhotoLocationForm kind="attendance" {...props} />;
}

export function SiteVisitForm(props) {
  return <PhotoLocationForm kind="site_visit" {...props} />;
}

export function WorkForm({ onSave }) {
  const [sites, setSites] = useState(() => [{ id: crypto.randomUUID(), ...blankSite() }]);
  const { busy, error, attempted, submit } = useSubmission(onSave);
  const fields = [
    ['workers', 'Employee names', 'e.g. Ramesh Patil, Suresh Jadhav', true],
    ['lineman', 'Lineman', 'Enter lineman name'],
    ['site', 'Site', 'Enter site name or address'],
    ['work', 'Work', 'e.g. New meter installation'],
    ['description', 'Description', 'Describe the work completed', true],
  ];

  return <form className="form-card" onSubmit={(event) => {
    event.preventDefault();
    submit(() => ({ kind: 'work', payload: workPayload(sites.map(({ id, ...entry }) => entry)) }));
  }}>
    <fieldset disabled={busy || attempted}>
      {sites.map((entry, index) => <section className="site-fields" key={entry.id}>
        <div className="site-heading">
          <h2>Site {index + 1} {!!index && <small>Optional</small>}</h2>
          {!!index && <button type="button" className="secondary compact" aria-label={'Remove site ' + (index + 1)} onClick={() => setSites(sites.filter((site) => site.id !== entry.id))}><Trash2 size={17} /> Remove</button>}
        </div>
        {fields.map(([key, label, placeholder, multiline]) => <Field key={key} label={label}
          optional={key === 'description' || index > 0} required={index === 0 && key !== 'description'}
          multiline={multiline} placeholder={placeholder}
          value={entry[key]} maxLength={key === 'description' ? 1000 : 300}
          onChange={(event) => setSites(sites.map((site) => site.id === entry.id ? { ...site, [key]: event.target.value } : site))} />)}
      </section>)}
      {sites.length < 3 && <button type="button" className="secondary add-site" onClick={() => setSites([...sites, { id: crypto.randomUUID(), ...blankSite() }])}><Plus size={18} /> Add another site</button>}
    </fieldset>
    <SaveButton {...{ attempted, busy, error }} label="Save work log" />
  </form>;
}

export function AdvanceForm({ onSave }) {
  const { busy, error, attempted, submit } = useSubmission(onSave);
  return <form className="form-card" onSubmit={(event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    submit(() => ({ kind: 'advance', payload: advancePayload(fields.get('worker'), fields.get('amount'), fields.get('notes')) }));
  }}>
    <fieldset disabled={busy || attempted}>
      <Field label="Employee name" name="worker" placeholder="e.g. Ramesh Patil" maxLength={120} />
      <Field label="Amount (₹)" name="amount" inputMode="decimal" placeholder="0.00" maxLength={11} />
      <Field label="Notes" name="notes" optional multiline placeholder="Purpose of the advance" maxLength={1000} />
    </fieldset>
    <SaveButton {...{ attempted, busy, error }} label="Save advance" />
  </form>;
}

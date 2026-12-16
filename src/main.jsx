import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App as NativeApp } from '@capacitor/app';
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, Camera, ChevronRight, ClipboardList, HardHat,
  History, House, IndianRupee, LogOut, MapPin, ShieldCheck, X, Zap,
} from 'lucide-react';
import { AttendanceForm, AdvanceForm, WorkForm, ErrorNote, cameraDraftKey } from './forms.jsx';
import { mode, watchSession, signIn, signOut, listRecords, saveRecord, recordPhotoUrl } from './repository.js';
import { dayKey, displayDate, displayTime, money } from './records.js';
import { native } from './device.js';
import './styles.css';

const actions = {
  attendance: { label: 'Attendance', title: 'Mark attendance', description: 'Capture a photo with GPS and time.', Icon: Camera, color: 'green', form: AttendanceForm },
  work: { label: 'Work logs', title: 'Log site work', description: 'Record labour, lineman and work by site.', Icon: HardHat, color: 'amber', form: WorkForm },
  advance: { label: 'Advances', title: 'Record advance', description: 'Log cash advances paid to labour.', Icon: IndianRupee, color: 'blue', form: AdvanceForm },
};

function Brand() {
  return <div className="brand">
    <span className="brand-icon"><Zap size={23} strokeWidth={2.5} /></span>
    <span><strong>VS Enterprises</strong><small>Field Operations</small></span>
  </div>;
}

function Login({ onLogin }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const demo = mode === 'demo';

  async function handleSubmit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      onLogin(await signIn(fields.get('username'), fields.get('password')));
    } catch (failure) {
      setError(failure.message || 'Sign-in failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <Brand />
    <div className="login-card">
      <span className="feature-icon green"><ShieldCheck size={25} /></span>
      <h1>{demo ? 'Field operations preview' : 'Manager sign-in'}</h1>
      <p>{demo ? 'Try attendance, site work and advances. Preview records stay on this device.' : 'Sign in to record your crew’s field activity.'}</p>
      {mode === 'invalid' ? <ErrorNote>App setup is incomplete. Both Supabase configuration values are required.</ErrorNote> :
        <form onSubmit={handleSubmit}>
          {!demo && <>
            <label className="field"><span>Username</span><input name="username" autoComplete="username" autoCapitalize="none" required /></label>
            <label className="field"><span>Password</span><input name="password" type="password" autoComplete="current-password" required /></label>
          </>}
          <ErrorNote>{error}</ErrorNote>
          <button className="primary" disabled={busy}>{busy ? 'Opening…' : demo ? 'Open preview' : 'Sign in'} <ArrowRight size={18} /></button>
        </form>}
    </div>
  </main>;
}

function describe(record) {
  const { kind, payload } = record;
  if (kind === 'work') return { title: payload.sites[0].site, subtitle: payload.sites.length + (payload.sites.length === 1 ? ' site logged' : ' sites logged') };
  if (kind === 'advance') return { title: payload.worker, subtitle: money(payload.amountPaise) + ' advance' };
  return { title: payload.worker, subtitle: 'Attendance captured' };
}

function RecordList({ records, onOpen }) {
  if (!records.length) return <div className="empty">
    <span className="feature-icon empty-icon"><ClipboardList size={23} /></span>
    <div><strong>No records yet</strong><p>Saved records will appear here.</p></div>
  </div>;

  return <div className="record-list">{records.map((record) => {
    const { Icon, color } = actions[record.kind];
    const { title, subtitle } = describe(record);
    return <button className="record-row" key={record.id} onClick={() => onOpen(record)}>
      <span className={'feature-icon small ' + color}><Icon size={18} /></span>
      <span className="record-name"><strong>{title}</strong><small>{subtitle}</small></span>
      <time dateTime={record.recorded_at}>{displayTime(record.recorded_at)}</time>
      <ChevronRight size={17} />
    </button>;
  })}</div>;
}

function Home({ records, onChange, onOpen, pending }) {
  const today = dayKey();
  const current = records.filter((record) => dayKey(record.payload.capturedAt || record.recorded_at) === today);
  const count = (kind) => current.filter((record) => record.kind === kind).length;

  return <>
    <section className="hero">
      <div className="hero-watermark" aria-hidden="true"><Zap strokeWidth={0.8} /></div>
      <div className="hero-content">
        <p className="hero-date"><span /> {displayDate()}</p>
        <h1>Field dashboard</h1>
        <p>Manage your crew’s daily field activity.</p>
        <div className="stats" aria-label="Today's activity">
          <div><strong>{pending ? '–' : count('attendance')}</strong><small>Attendance</small></div>
          <div><strong>{pending ? '–' : count('work')}</strong><small>Work logs</small></div>
          <div><strong>{pending ? '–' : count('advance')}</strong><small>Advances</small></div>
        </div>
      </div>
    </section>

    <section className="section">
      <div className="section-heading"><h2>Quick actions</h2></div>
      <div className="actions">
        {Object.entries(actions).map(([key, { title, description, Icon, color }]) => <button className="action-card" key={key} onClick={() => onChange(key)}>
          <span className={'feature-icon ' + color}><Icon size={23} /></span>
          <span className="action-text"><strong>{title}</strong><small>{description}</small></span>
          <ArrowDownRight className="action-arrow" size={19} />
        </button>)}
      </div>
    </section>

    <section className="section">
      <div className="section-heading"><h2><Activity size={19} /> Recent activity</h2>
        <button className="text-button" onClick={() => onChange('records')}>View records <ArrowRight size={16} /></button>
      </div>
      {pending ? <p className="help">Loading activity…</p> : <RecordList records={records.slice(0, 4)} onOpen={onOpen} />}
    </section>
  </>;
}

function HistoryView({ records, onOpen, pending }) {
  const [filter, setFilter] = useState('all');
  const entries = filter === 'all' ? records : records.filter((record) => record.kind === filter);
  return <>
    <div className="page-heading"><h1>Records</h1><p>Review saved attendance, site work and advances.</p></div>
    <div className="filters" aria-label="Filter records">
      {[['all', 'All'], ...Object.entries(actions).map(([key, { label }]) => [key, label])].map(([key, label]) =>
        <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</button>)}
    </div>
    {pending ? <p className="help">Loading records…</p> : <RecordList records={entries} onOpen={onOpen} />}
  </>;
}

function Details({ record }) {
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (record.kind !== 'attendance') return;
    let closed = false;
    let url;
    recordPhotoUrl(record).then((result) => {
      url = result;
      if (closed && result.startsWith('blob:')) URL.revokeObjectURL(result);
      else if (!closed) setPhoto(result);
    }).catch(() => { if (!closed) setError('Photo unavailable. Reopen the record to retry.'); });
    return () => {
      closed = true;
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
    };
  }, [record]);

  const { payload, kind } = record;
  return <div className="form-card details">
    <h1>{describe(record).title}</h1>
    <p className="help">Saved {displayTime(record.recorded_at)}</p>
    {kind === 'attendance' && <>
      <ErrorNote>{error}</ErrorNote>
      {!photo && !error && <p className="help">Loading photo…</p>}
      {photo && <img className="evidence" src={photo} alt={'Attendance photo of ' + payload.worker} onError={() => setError('Photo unavailable. Reopen the record to retry.')} />}
      <p>Photo captured {displayTime(payload.capturedAt)}</p>
      <p className="coordinate"><MapPin size={18} /> {payload.location.latitude.toFixed(5)}, {payload.location.longitude.toFixed(5)} · ±{Math.round(payload.location.accuracy)} m</p>
    </>}
    {kind === 'work' && payload.sites.map((site, index) => <section className="site-fields" key={index}>
      <h2>{site.site}</h2>
      <dl><dt>Labour names</dt><dd>{site.workers.join(', ')}</dd><dt>Lineman</dt><dd>{site.lineman}</dd><dt>Work</dt><dd>{site.work}</dd><dt>Description</dt><dd>{site.description}</dd></dl>
    </section>)}
    {kind === 'advance' && <dl><dt>Amount paid</dt><dd>{money(payload.amountPaise)}</dd>{payload.notes && <><dt>Notes</dt><dd>{payload.notes}</dd></>}</dl>}
  </div>;
}

function Workspace({ user, onLogout }) {
  const [page, setPage] = useState('home');
  const [records, setRecords] = useState([]);
  const [selected, setSelected] = useState(null);
  const [origin, setOrigin] = useState('records');
  const [restored, setRestored] = useState(null);
  const [pending, setPending] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const action = actions[page];

  async function refresh() {
    setPending(true);
    setLoadError('');
    try {
      setRecords(await listRecords());
    } catch {
      setLoadError('Records could not be loaded. Check your connection and retry.');
    } finally {
      setPending(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    if (!native) return;
    const listener = NativeApp.addListener('appRestoredResult', (result) => {
      if (result.pluginId !== 'Camera' || result.methodName !== 'takePhoto') return;
      const draft = JSON.parse(localStorage.getItem(cameraDraftKey) || 'null');
      localStorage.removeItem(cameraDraftKey);
      if (draft?.owner !== user.id) return;
      setRestored({ worker: draft.worker, data: result.success ? result.data : null });
      setPage('attendance');
    });
    return () => { listener.then((handle) => handle.remove()); };
  }, [user.id]);

  function navigate(next) {
    setNotice('');
    setRestored(null);
    setPage(next);
    window.scrollTo(0, 0);
  }

  function openRecord(record) {
    setSelected(record);
    setOrigin(page);
    navigate('details');
  }

  async function handleSave(record) {
    await saveRecord(user, record);
    navigate('records');
    setNotice('Record saved.');
    refresh();
  }

  async function handleLogout() {
    try {
      await signOut();
      onLogout();
    } catch {
      setNotice('Sign-out failed. Please try again.');
    }
  }

  return <div className="workspace">
    <header className="topbar"><div className="top-inner">
      <Brand />
      <div className="profile"><span>{user.name}</span><button type="button" className="logout" aria-label="Sign out" title="Sign out" onClick={handleLogout}><LogOut size={19} /></button></div>
    </div></header>
    <main className="dashboard">
      {mode === 'demo' && <p className="demo-label"><span /> Preview mode · records saved on this device</p>}
      {notice && <div className="notice" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={17} /></button></div>}
      {loadError && (page === 'home' || page === 'records') && <div className="notice"><ErrorNote>{loadError}</ErrorNote><button className="text-button" onClick={refresh}>Retry</button></div>}
      {page === 'home' && <Home {...{ records, pending }} onChange={navigate} onOpen={openRecord} />}
      {page === 'records' && <HistoryView {...{ records, pending }} onOpen={openRecord} />}
      {action && <>
        <button className="back" onClick={() => navigate('home')}><ArrowLeft size={18} /> Dashboard</button>
        <div className="page-heading"><h1>{action.title}</h1><p>{action.description}</p></div>
        <action.form user={user} onSave={handleSave} restored={restored} />
      </>}
      {page === 'details' && <>
        <button className="back" onClick={() => navigate(origin)}><ArrowLeft size={18} /> Back</button>
        <Details record={selected} />
      </>}
    </main>
    <nav className="bottom-nav" aria-label="Main navigation">
      <button aria-current={page === 'home' ? 'page' : undefined} onClick={() => navigate('home')}><House size={20} /> Dashboard</button>
      <button aria-current={page === 'records' || page === 'details' ? 'page' : undefined} onClick={() => navigate('records')}><History size={20} /> Records</button>
    </nav>
  </div>;
}

function App() {
  const [user, setUser] = useState(undefined);
  useEffect(() => watchSession(setUser), []);
  if (user === undefined) return <main className="login-page"><Brand /><p role="status">Opening workspace…</p></main>;
  return user ? <Workspace key={user.id} user={user} onLogout={() => setUser(null)} /> : <Login onLogin={setUser} />;
}

createRoot(document.getElementById('root')).render(<App />);

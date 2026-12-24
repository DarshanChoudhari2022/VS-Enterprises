import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App as NativeApp } from '@capacitor/app';
import {
  Activity, ArrowDownRight, ArrowLeft, ArrowRight, CalendarDays, Camera, ChevronRight, ClipboardList, ExternalLink, HardHat,
  History, House, IndianRupee, LogOut, MapPin, Navigation, Plus, Settings, ShieldCheck, UserPlus, Users, X, Zap,
} from 'lucide-react';
import { AttendanceForm, AdvanceForm, SiteVisitForm, WorkForm, ErrorNote, cameraDraftKey, mapsUrl } from './forms.jsx';
import { employeeEdition, mode, watchSession, signOut, recordKey, recordPhotoUrl } from './repository.js';
import { fetchMyProfile } from './repositories/profile-repository.js';
import { ForcePasswordChange, LoginPage } from './ui/login-page.jsx';
import { HomeOverview } from './ui/home-page.jsx';
import { ProfileManager } from './ui/profile-manager.jsx';
import { SmartAttendance } from './ui/smart-attendance.jsx';
import { InventoryPage } from './ui/inventory-page.jsx';
import { DataAccessHub } from './ui/data-access.jsx';
import { AddEmployeeCard, LiveLocationsPanel } from './ui/live-locations.jsx';
import { isMissingTodayLogin } from './domain/attendance.js';
import { fetchShiftSettings } from './repositories/attendance-repository.js';
import { checkLocationRequested, upsertLiveLocation } from './repositories/location-repository.js';
import { useFieldRecords } from './use-field-records.js';
import { dayKey, displayDate, displayTime, money } from './records.js';
import { captureLocation, native, watchLocation } from './device.js';
import './styles.css';

const AccountSettings = lazy(() => import('./account-settings.jsx'));
const AdminAccounts = lazy(() => import('./admin-accounts.jsx'));
const MonthlyAttendance = lazy(() => import('./monthly-attendance.jsx'));

function LoadingSection({ children }) {
  return <Suspense fallback={<p className="help" role="status">Loading…</p>}>{children}</Suspense>;
}

const actions = {
  attendance: { label: 'Attendance', title: 'Mark attendance', description: 'Capture a photo with GPS and time.', Icon: Camera, color: 'attendance', form: AttendanceForm },
  site_visit: { label: 'Site visits', title: 'Mark site visit', description: 'Log a site visit with photo, GPS and site name.', Icon: MapPin, color: 'site-visit', form: SiteVisitForm },
  work: { label: 'Work logs', title: 'Log site work', description: 'Record employees, lineman and work by site.', Icon: HardHat, color: 'work', form: WorkForm },
  advance: { label: 'Advances', title: 'Record advance', description: 'Log cash advances paid to employees.', Icon: IndianRupee, color: 'advance', form: AdvanceForm },
};

function Brand({ admin = false, employee = employeeEdition }) {
  const Icon = admin ? ShieldCheck : employee ? HardHat : Zap;
  const variant = admin ? 'admin' : employee ? 'employee' : '';
  return <div className="brand">
    <span className={'brand-icon ' + variant}><Icon size={23} strokeWidth={2.4} /></span>
    <span><strong>VS Enterprises</strong><small>{admin ? 'Super Admin' : employee ? 'Employee Attendance' : 'Field Operations'}</small></span>
  </div>;
}

function Login({ onLogin, onQuickStart }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loginAs, setLoginAs] = useState(employeeEdition ? 'employee' : 'manager');
  const demo = mode === 'demo';

  async function handleSubmit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      onLogin(await signIn(fields.get('username'), fields.get('password'), loginAs));
    } catch (failure) {
      setError(failure.message || 'Sign-in failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <main className="login-page">
    <Brand />
    {mode !== 'invalid' && <div className="login-card quick-checkin-card">
      <h2>Employee check-in</h2>
      <p className="help">No manager login required to mark attendance or site visits.</p>
      <div className="quick-checkin-actions">
        <button type="button" className="primary" onClick={() => onQuickStart('attendance')}>
          <Camera size={18} /> Mark attendance
        </button>
        <button type="button" className="secondary" onClick={() => onQuickStart('site_visit')}>
          <MapPin size={18} /> Mark site visit
        </button>
      </div>
    </div>}
    <div className="login-card">
      <span className="feature-icon attendance"><ShieldCheck size={25} /></span>
      <h1>{demo ? 'Field operations preview' : loginAs === 'employee' ? 'Employee sign-in' : 'Manager sign-in'}</h1>
      <p>{demo ? 'Try attendance, site visits, site work and advances. Preview records stay on this device.'
        : loginAs === 'employee' ? 'Use the username and password issued for your attendance.'
        : 'Sign in with your manager or Super Admin account.'}</p>
      {!demo && !employeeEdition && mode !== 'invalid' && <div className="filters login-role-tabs" role="tablist" aria-label="Account type">
        <button type="button" role="tab" aria-selected={loginAs === 'manager'} aria-pressed={loginAs === 'manager'}
          onClick={() => { setLoginAs('manager'); setError(''); }}>Manager</button>
        <button type="button" role="tab" aria-selected={loginAs === 'employee'} aria-pressed={loginAs === 'employee'}
          onClick={() => { setLoginAs('employee'); setError(''); }}>Employee</button>
      </div>}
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
  if (kind === 'advance') return { title: payload.worker, subtitle: money(payload.amountPaise) + ' advance', isEmployee: true };
  if (kind === 'site_visit') return { title: payload.worker, subtitle: 'Site visit · ' + payload.site, isEmployee: true };
  return { title: payload.worker, subtitle: record.employee_id && !employeeEdition ? 'Employee check-in' : 'Attendance captured', isEmployee: true };
}

function attendanceSource(record) {
  if (employeeEdition || (record.kind !== 'attendance' && record.kind !== 'site_visit') || !record.manager_name) return '';
  return (record.employee_id ? 'Assigned to ' : 'Marked by ') + record.manager_name;
}

function recordEmployeeNames(record) {
  if (record.kind === 'work') return record.payload.sites.flatMap((site) => site.workers || []);
  return record.payload.worker ? [record.payload.worker] : [];
}

function RecordList({ records, onOpen }) {
  if (!records.length) return <div className="empty">
    <span className="feature-icon empty-icon"><ClipboardList size={23} /></span>
    <div><strong>No records yet</strong><p>Saved records will appear here.</p></div>
  </div>;

  return <div className="record-list">{records.map((record) => {
    const { Icon, color } = actions[record.kind];
    const { title, subtitle, isEmployee } = describe(record);
    const source = attendanceSource(record);
    return <button className="record-row" key={recordKey(record)} onClick={() => onOpen(record)}>
      <span className={'feature-icon small ' + color}><Icon size={18} /></span>
      <span className="record-name">
        <strong className={isEmployee ? 'employee-highlight' : undefined}>{title}</strong>
        <small>{subtitle}{source && ' · ' + source}
          {record.kind === 'attendance' && record.payload.site && ' · ' + record.payload.site}
          {record.pendingSync && ' · Pending sync'}</small>
      </span>
      <time dateTime={record.occurred_at || record.recorded_at}>{displayTime(record.occurred_at || record.recorded_at)}</time>
      <ChevronRight size={17} />
    </button>;
  })}</div>;
}

function PhotoThumb({ record, onOpen }) {
  const [photo, setPhoto] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let closed = false;
    let url;
    recordPhotoUrl(record).then((result) => {
      url = result;
      if (closed && result.startsWith('blob:')) URL.revokeObjectURL(result);
      else if (!closed) setPhoto(result);
    }).catch(() => { if (!closed) setFailed(true); });
    return () => {
      closed = true;
      if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
    };
  }, [record]);

  return <button type="button" className="photo-card" onClick={() => onOpen(record)}>
    <div className="photo-frame">
      {photo ? <img src={photo} alt={record.payload.worker + ' photo'} onError={() => setFailed(true)} />
        : <span className="photo-placeholder"><Camera size={22} /><span>{failed ? 'Unavailable' : 'Loading…'}</span></span>}
    </div>
    <div className="photo-meta">
      <strong className="employee-highlight">{record.payload.worker}</strong>
      {record.payload.site && <small>{record.payload.site}</small>}
      <time dateTime={record.occurred_at || record.recorded_at}>{displayTime(record.occurred_at || record.recorded_at)}</time>
    </div>
  </button>;
}

function PhotoGallerySection({ title, icon: Icon, records, emptyText, onViewAll, onOpen }) {
  return <section className="section">
    <div className="section-heading">
      <h2><Icon size={19} /> {title}</h2>
      <button className="text-button" onClick={onViewAll}>View all <ArrowRight size={16} /></button>
    </div>
    {records.length ? <div className="photo-grid">
      {records.slice(0, 6).map((record) => <PhotoThumb key={recordKey(record)} record={record} onOpen={onOpen} />)}
    </div> : <div className="empty">
      <span className="feature-icon empty-icon"><Icon size={22} /></span>
      <div><strong>No photos yet</strong><p>{emptyText}</p></div>
    </div>}
  </section>;
}

function Home({ user, profile, records, counts, onChange, onOpen, onFilterEmployee, onFilterKind, pending }) {
  const today = dayKey();
  const current = records.filter((record) => dayKey(record.occurred_at || record.payload.capturedAt || record.recorded_at) === today);
  const count = (kind) => {
    const matching = current.filter((record) => record.kind === kind);
    const synced = matching.filter((record) => !record.pendingSync).length;
    const remote = counts?.day === today ? Number(counts[kind] ?? 0) : 0;
    return Math.max(synced, remote) + matching.length - synced;
  };
  const attendancePhotos = records.filter((record) => record.kind === 'attendance');
  const siteVisitPhotos = records.filter((record) => record.kind === 'site_visit');
  const employeeNames = [...new Set(records.flatMap(recordEmployeeNames))].slice(0, 12);

  return <>
    <section className="hero">
      <div className="hero-watermark" aria-hidden="true"><Zap strokeWidth={0.8} /></div>
      <div className="hero-content">
        <p className="hero-date"><span /> {displayDate()}</p>
        <h1>Field dashboard</h1>
        <p>Manage your crew’s daily field activity.</p>
        <div className="stats" aria-label="Today's activity">
          <div><strong>{pending ? '–' : count('attendance')}</strong><small>Attendance</small></div>
          <div><strong>{pending ? '–' : count('site_visit')}</strong><small>Site visits</small></div>
          <div><strong>{pending ? '–' : count('work')}</strong><small>Work logs</small></div>
          <div><strong>{pending ? '–' : count('advance')}</strong><small>Advances</small></div>
        </div>
      </div>
    </section>

    <HomeOverview user={user} profile={profile} onNavigate={onChange} />

    <div className="dashboard-panels">
      <section className="section">
        <div className="section-heading"><h2>Quick actions</h2></div>
        <div className="actions">
          {Object.entries(actions)
            .filter(([key]) => Boolean(user?.managerId || user?.isEmployee) || key !== 'attendance')
            .map(([key, { title, description, Icon, color }]) => <button className="action-card" key={key} onClick={() => onChange(key)}>
            <span className={'feature-icon ' + color}><Icon size={23} /></span>
            <span className="action-text"><strong>{title}</strong><small>{description}</small></span>
            <ArrowDownRight className="action-arrow" size={19} />
          </button>)}
        </div>
      </section>

      <div className="dashboard-main-column">
        {!!employeeNames.length && <section className="section">
          <div className="section-heading"><h2><Users size={19} /> Employees</h2></div>
          <div className="employee-chips" aria-label="Filter by employee">
            {employeeNames.map((name) => (
              <button type="button" key={name} className="employee-chip" onClick={() => onFilterEmployee(name)}>
                {name} <ChevronRight size={14} />
              </button>
            ))}
          </div>
        </section>}

        <PhotoGallerySection
          title="Attendance Photos"
          icon={Camera}
          records={attendancePhotos}
          emptyText="Attendance photos will appear here."
          onViewAll={() => onFilterKind('attendance')}
          onOpen={onOpen}
        />

        <PhotoGallerySection
          title="Site Visit Photos"
          icon={MapPin}
          records={siteVisitPhotos}
          emptyText="Site visit photos will appear here."
          onViewAll={() => onFilterKind('site_visit')}
          onOpen={onOpen}
        />

        <section className="section">
          <div className="section-heading"><h2><Activity size={19} /> Recent activity</h2>
            <button className="text-button" onClick={() => onChange('records')}>View records <ArrowRight size={16} /></button>
          </div>
          {pending ? <p className="help">Loading activity…</p> : <RecordList records={records.slice(0, 4)} onOpen={onOpen} />}
        </section>
      </div>
    </div>
  </>;
}

function HistoryView({ historyRecords, onOpen, pending, filter, selectFilter, employeeFilter, clearEmployeeFilter, hasOlder, loadOlder, historyLoading, refresh, online, isLimitedUser }) {
  const visibleRecords = employeeFilter
    ? historyRecords.filter((record) => recordEmployeeNames(record).some((name) => name.toLowerCase() === employeeFilter.toLowerCase()))
    : historyRecords;

  return <>
    <div className="page-heading">
      <h1>{isLimitedUser ? 'My records' : 'Records'}</h1>
      <p>{isLimitedUser ? 'Review your saved check-ins and site visits.' : 'Review team attendance, site visits, site work and advances.'}</p>
      {mode === 'cloud' && !isLimitedUser && <button className="text-button" type="button" disabled={!online} onClick={refresh}>Refresh records</button>}
    </div>
    {employeeFilter && <div className="notice" role="status">
      <span>Showing records for <strong>{employeeFilter}</strong></span>
      <button type="button" className="text-button" onClick={clearEmployeeFilter}>Show all <X size={16} /></button>
    </div>}
    {!isLimitedUser && <div className="filters" aria-label="Filter records">
      {[['all', 'All'], ...Object.entries(actions).map(([key, { label }]) => [key, label])].map(([key, label]) =>
        <button key={key} aria-pressed={filter === key} onClick={() => selectFilter(key)}>{label}</button>)}
    </div>}
    {(pending || (historyLoading && !visibleRecords.length)) ? <p className="help">Loading records…</p>
      : <RecordList records={visibleRecords} onOpen={onOpen} />}
    {hasOlder && !isLimitedUser && <button className="secondary load-older" type="button" disabled={historyLoading} onClick={loadOlder}>
      {historyLoading ? 'Loading records…' : 'Load older records'}
    </button>}
  </>;
}

function ClickableMap({ location }) {
  const lat = location.latitude;
  const lon = location.longitude;
  const delta = 0.003;
  const bbox = `${(lon - delta).toFixed(5)},${(lat - delta).toFixed(5)},${(lon + delta).toFixed(5)},${(lat + delta).toFixed(5)}`;
  const osmEmbed = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(5)},${lon.toFixed(5)}`;

  return <a className="map-card" href={mapsUrl(location)} target="_blank" rel="noopener noreferrer" aria-label="Open location in Google Maps">
    <div className="map-preview">
      <iframe title="Captured location map" src={osmEmbed} loading="lazy" tabIndex={-1} />
    </div>
    <div className="map-footer">
      <span className="coordinate"><MapPin size={18} /> {lat.toFixed(5)}, {lon.toFixed(5)} · ±{Math.round(location.accuracy)} m</span>
      <span className="map-cta">Open map <ExternalLink size={15} /></span>
    </div>
  </a>;
}

function Details({ record }) {
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  const hasPhoto = record.kind === 'attendance' || record.kind === 'site_visit';
  useEffect(() => {
    if (!hasPhoto) return;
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
  }, [record, hasPhoto]);

  const { payload, kind } = record;
  return <div className="form-card details">
    <h1>{describe(record).title}</h1>
    <p className="help">Recorded {displayTime(record.occurred_at || record.recorded_at)}{record.pendingSync && ' · Pending sync'}</p>
    {hasPhoto && <>
      {attendanceSource(record) && <p className="help">{attendanceSource(record)}</p>}
      {payload.site && <p className="coordinate"><MapPin size={18} /> {payload.site}</p>}
      {payload.notes && <dl><dt>Visit notes</dt><dd>{payload.notes}</dd></dl>}
      <ErrorNote>{error}</ErrorNote>
      {!photo && !error && <p className="help">Loading photo…</p>}
      {photo && <img className="evidence" src={photo} alt={(kind === 'site_visit' ? 'Site visit' : 'Attendance') + ' photo of ' + payload.worker} onError={() => setError('Photo unavailable. Reopen the record to retry.')} />}
      <p>Photo captured {displayTime(payload.capturedAt)}</p>
      <ClickableMap location={payload.location} />
    </>}
    {kind === 'work' && payload.sites.map((site, index) => <section className="site-fields" key={index}>
      <h2>{site.site}</h2>
      <dl><dt>Employee names</dt><dd>{site.workers.join(', ')}</dd><dt>Lineman</dt><dd>{site.lineman}</dd><dt>Work</dt><dd>{site.work}</dd>{site.description && <><dt>Description</dt><dd>{site.description}</dd></>}</dl>
    </section>)}
    {kind === 'advance' && <dl><dt>Amount paid</dt><dd>{money(payload.amountPaise)}</dd>{payload.notes && <><dt>Notes</dt><dd>{payload.notes}</dd></>}</dl>}
  </div>;
}

function Workspace({ user, profile, initialPage, onLogout }) {
  const isLimitedUser = Boolean(employeeEdition || user.isEmployee || user.isPublic);
  const homePage = isLimitedUser ? (initialPage || 'attendance') : 'home';
  const [page, setPage] = useState(homePage);
  const [selected, setSelected] = useState(null);
  const [origin, setOrigin] = useState('records');
  const [restored, setRestored] = useState(null);
  const [notice, setNotice] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [reportMonth, setReportMonth] = useState(() => dayKey().slice(0, 7));
  const [reportEmployee, setReportEmployee] = useState(null);
  const [reportDay, setReportDay] = useState('');
  const [missingLoginAlert, setMissingLoginAlert] = useState(false);
  const action = actions[page];
  const field = useFieldRecords(user);

  useEffect(() => {
    if (field.initialLoading || user.isAdmin) return;
    fetchShiftSettings().then((shift) => {
      const missing = isMissingTodayLogin(field.recent, shift);
      setMissingLoginAlert(missing);
      if (missing && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification('VS Enterprises Attendance', { body: 'You have not marked your attendance login today.' });
      }
    }).catch(() => {});
  }, [field.initialLoading, field.recent.length, user.isAdmin]);

  // Live GPS tracking for employees while logged in (from Attendance Log In until Log Out)
  useEffect(() => {
    if (!isLimitedUser) return;
    const today = dayKey();
    const todayAttendance = field.recent.filter(
      (r) => r.kind === 'attendance' && dayKey(r.occurred_at || r.payload?.capturedAt || r.recorded_at) === today,
    );
    const latest = todayAttendance[0];
    const isActivelyLoggedIn = Boolean(latest && latest.payload?.punchType !== 'out');
    if (!isActivelyLoggedIn) return;

    let lastSent = 0;
    const stopWatch = watchLocation((coords) => {
      const now = Date.now();
      if (now - lastSent < 15000) return;
      lastSent = now;
      upsertLiveLocation(user, coords, true, false).catch(() => {});
    });

    const pingPoll = setInterval(async () => {
      try {
        const requested = await checkLocationRequested(user);
        if (requested) {
          const fresh = await captureLocation();
          await upsertLiveLocation(user, fresh, true, false);
        }
      } catch {
        // Ignore transient GPS/network errors
      }
    }, 10000);

    return () => {
      stopWatch();
      clearInterval(pingPoll);
    };
  }, [isLimitedUser, field.recent, user]);

  useEffect(() => {
    if (!native) return;
    const listener = NativeApp.addListener('appRestoredResult', (result) => {
      if (result.pluginId !== 'Camera' || result.methodName !== 'takePhoto') return;
      const draft = JSON.parse(localStorage.getItem(cameraDraftKey) || 'null');
      localStorage.removeItem(cameraDraftKey);
      if (draft?.owner !== user.id) return;
      setRestored({ worker: draft.worker, site: draft.site, data: result.success ? result.data : null });
      setPage(draft.kind || 'attendance');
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

  function openEmployeeRecords(name) {
    setEmployeeFilter(name);
    field.selectFilter('all');
    navigate('records');
  }

  function openKindRecords(kind) {
    setEmployeeFilter('');
    field.selectFilter(kind);
    navigate('records');
  }

  async function handleSave(record) {
    await field.save(record);
    navigate('records');
    setNotice(mode === 'cloud' ? 'Record saved on this device.' : 'Record saved.');
  }

  async function handleLogout() {
    if (user.isPublic) {
      onLogout();
      return;
    }
    try {
      await signOut();
      onLogout();
    } catch {
      setNotice('Sign-out failed. Please try again.');
    }
  }

  return <div className={'workspace ' + (isLimitedUser ? 'employee-workspace' : 'manager-workspace')}>
    <header className="topbar"><div className="top-inner">
      <Brand employee={isLimitedUser} />
      <nav className="bottom-nav" aria-label="Main navigation">
        {isLimitedUser ? <>
          <button aria-current={page === 'attendance' ? 'page' : undefined} onClick={() => navigate('attendance')}>
            <Camera size={20} /> Check in
          </button>
          <button aria-current={page === 'site_visit' ? 'page' : undefined} onClick={() => navigate('site_visit')}>
            <MapPin size={20} /> Site visit
          </button>
        </> : <button aria-current={page === 'home' ? 'page' : undefined} onClick={() => navigate('home')}>
          <House size={20} /> Dashboard
        </button>}
        <button aria-current={page === 'records' || (page === 'details' && origin === 'records') ? 'page' : undefined} onClick={() => navigate('records')}>
          <History size={20} /> {isLimitedUser ? 'My records' : 'Records'}
        </button>
        {!isLimitedUser && <button aria-current={page === 'monthly' || (page === 'details' && origin === 'monthly') ? 'page' : undefined}
          onClick={() => navigate('monthly')}><CalendarDays size={20} /> Monthly</button>}
      </nav>
      <div className="profile">
        <span>{user.name}</span>
        {mode === 'cloud' && !user.isPublic && <button type="button" className="logout" aria-label="Account settings" title="Account settings" onClick={() => navigate('account')}><Settings size={19} /></button>}
        <button type="button" className="logout" aria-label={user.isPublic ? 'Back to sign-in' : 'Sign out'} title={user.isPublic ? 'Back to sign-in' : 'Sign out'} onClick={handleLogout}><LogOut size={19} /></button>
      </div>
    </div></header>
    <main className="dashboard">
      {mode === 'demo' && <p className="demo-label"><span /> Preview mode · records saved on this device</p>}
      {mode === 'cloud' && (!field.online || field.queued.length > 0) && <div className="notice" role="status">
        <span>{field.syncing ? 'Syncing records…' : field.queued.length
          ? `${field.queued.length} ${field.queued.length === 1 ? 'record' : 'records'} pending sync`
          : 'Offline · showing device records'}</span>
        {field.online && !field.syncing && <button className="text-button" onClick={() => field.syncNow()}>Sync now</button>}
      </div>}
      {notice && <div className="notice" role="status">{notice}<button type="button" aria-label="Dismiss message" onClick={() => setNotice('')}><X size={17} /></button></div>}
      {missingLoginAlert && isLimitedUser && page !== 'attendance' && (
        <div className="notice" role="alert">
          <span>Reminder: You have not logged in for today’s attendance.</span>
          <button type="button" className="text-button" onClick={() => navigate('attendance')}>Mark now</button>
        </div>
      )}
      {field.loadError && (page === 'home' || page === 'records') && <div className="notice"><ErrorNote>{field.loadError}</ErrorNote><button className="text-button" onClick={field.refresh}>Retry</button></div>}
      {page === 'home' && <Home user={user} profile={profile} records={field.recent} counts={field.counts} pending={field.initialLoading} onChange={navigate} onOpen={openRecord} onFilterEmployee={openEmployeeRecords} onFilterKind={openKindRecords} />}
      {page === 'records' && <>
        {isLimitedUser && <div className="quick-checkin-actions" style={{ marginBottom: 14 }}>
          <button type="button" className="secondary" onClick={() => navigate('site_visit')}><Plus size={17} /> Mark another site visit</button>
        </div>}
        <HistoryView {...field} pending={field.initialLoading} onOpen={openRecord} employeeFilter={employeeFilter} clearEmployeeFilter={() => setEmployeeFilter('')} isLimitedUser={isLimitedUser} />
      </>}
      {page === 'monthly' && <LoadingSection><MonthlyAttendance month={reportMonth} selected={reportEmployee} selectedDay={reportDay}
        onMonth={(month) => { setReportMonth(month); setReportDay(''); }}
        onSelect={(employee) => { setReportEmployee(employee); setReportDay(''); }}
        onSelectDay={setReportDay} onOpen={openRecord} /></LoadingSection>}
      {page === 'attendance' && isLimitedUser && <>
        <div className="page-heading"><h1>Smart Attendance</h1><p>Camera starts automatically with live GPS stamp. Tap Log In or Log Out to save.</p></div>
        <SmartAttendance user={user} records={field.recent} onSave={async (rec) => { await field.save(rec); setNotice('Attendance saved.'); }} onOpenRecord={openRecord} />
      </>}
      {page === 'live_locations' && !isLimitedUser && <>
        <button className="back" onClick={() => navigate('home')}><ArrowLeft size={18} /> Dashboard</button>
        <div className="page-heading"><h1>Live Employee Locations</h1><p>View live GPS of logged-in employees and request current location anytime.</p></div>
        <LiveLocationsPanel />
      </>}
      {page === 'add_employee' && !isLimitedUser && <>
        <button className="back" onClick={() => navigate('home')}><ArrowLeft size={18} /> Dashboard</button>
        <div className="page-heading"><h1>Add Employee</h1><p>Create an employee login using their mobile number and starter password.</p></div>
        <AddEmployeeCard />
      </>}
      {page !== 'attendance' && action && <>
        {!isLimitedUser && <button className="back" onClick={() => navigate('home')}><ArrowLeft size={18} /> Dashboard</button>}
        <div className="page-heading"><h1>{action.title}</h1><p>{isLimitedUser
          ? (page === 'site_visit' ? 'Enter the site name, take a photo, and save each site visit.' : 'Enter your name and site, take a photo, and save your check-in.')
          : action.description}</p></div>
        <action.form user={user} onSave={handleSave} restored={restored} />
      </>}
      {page === 'data_access' && <>
        <button className="back" onClick={() => navigate('home')}><ArrowLeft size={18} /> Dashboard</button>
        <div className="page-heading"><h1>Data Access</h1><p>Admin controls for profiles, logs, shift rules, geofences, salary &amp; backups.</p></div>
        <DataAccessHub user={user} localRecords={field.recent} onOpenRecord={openRecord} />
      </>}
      {page === 'inventory' && <>
        <button className="back" onClick={() => navigate('home')}><ArrowLeft size={18} /> Dashboard</button>
        <div className="page-heading"><h1>Inventory</h1><p>Manage equipment, cables, meters and stock levels.</p></div>
        <InventoryPage />
      </>}
      {page === 'details' && <>
        <button className="back" onClick={() => navigate(origin)}><ArrowLeft size={18} /> Back</button>
        <Details record={selected} />
      </>}
      {page === 'account' && <>
        <button className="back" onClick={() => navigate(homePage)}><ArrowLeft size={18} /> Back</button>
        <div className="page-heading"><h1>Account settings</h1><p>Update the username and password you use to sign in.</p></div>
        <LoadingSection><AccountSettings user={user} /></LoadingSection>
      </>}
    </main>
  </div>;
}

function AdminWorkspace({ user, onLogout }) {
  const [tab, setTab] = useState('accounts');
  const [error, setError] = useState('');

  async function logout() {
    try {
      await signOut();
      onLogout();
    } catch {
      setError('Sign-out failed. Please try again.');
    }
  }

  return <div className="workspace admin-workspace">
    <header className="topbar"><div className="top-inner">
      <Brand admin />
      <nav className="bottom-nav" aria-label="Admin navigation">
        <button aria-current={tab === 'accounts' ? 'page' : undefined} onClick={() => setTab('accounts')}><ShieldCheck size={20} /> Accounts</button>
        <button aria-current={tab === 'live' ? 'page' : undefined} onClick={() => setTab('live')}><Navigation size={20} /> Live GPS</button>
        <button aria-current={tab === 'add_emp' ? 'page' : undefined} onClick={() => setTab('add_emp')}><UserPlus size={20} /> Add Employee</button>
        <button aria-current={tab === 'profiles' ? 'page' : undefined} onClick={() => setTab('profiles')}><Users size={20} /> Data Access</button>
        <button aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => setTab('settings')}><Settings size={20} /> My sign-in</button>
      </nav>
      <div className="profile"><span>{user.name}</span>
        <button type="button" className="logout" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={19} /></button>
      </div>
    </div></header>
    <main className="dashboard">
      <ErrorNote>{error}</ErrorNote>
      {tab === 'settings' ? <>
        <div className="page-heading"><h1>Account settings</h1><p>Update the mobile number/username and password you use to sign in.</p></div>
        <LoadingSection><AccountSettings user={user} /></LoadingSection>
      </> : tab === 'live' ? <>
        <div className="page-heading"><h1>Live Employee Locations</h1><p>View live GPS of logged-in employees and request current location anytime.</p></div>
        <LiveLocationsPanel />
      </> : tab === 'add_emp' ? <>
        <div className="page-heading"><h1>Add Employee</h1><p>Super Manager quick employee creation.</p></div>
        <AddEmployeeCard />
      </> : tab === 'profiles' ? <>
        <div className="page-heading"><h1>Data Access</h1><p>Manage employee profiles, 3 auth photos, Gov IDs, attendance, salary &amp; backups.</p></div>
        <DataAccessHub user={user} />
      </> : <LoadingSection><AdminAccounts user={user} /></LoadingSection>}
    </main>
  </div>;
}

function App() {
  const [user, setUser] = useState(undefined);
  const [profile, setProfile] = useState(null);

  useEffect(() => watchSession(setUser), []);

  useEffect(() => {
    let active = true;
    if (!user) {
      setProfile(null);
      return;
    }
    fetchMyProfile(user).then((p) => { if (active) setProfile(p); }).catch(() => { if (active) setProfile(null); });
    return () => { active = false; };
  }, [user?.id]);

  if (user === undefined) return <main className="login-page"><Brand /><p role="status">Opening workspace…</p></main>;
  if (!user) return <LoginPage Brand={Brand} onLogin={setUser} />;
  if (mode === 'cloud' && profile?.must_change_password) {
    return <ForcePasswordChange Brand={Brand} user={user} onChanged={() => setProfile({ ...profile, must_change_password: false })} />;
  }
  const SignedInWorkspace = user.isAdmin ? AdminWorkspace : Workspace;
  return <SignedInWorkspace key={user.id} user={user} profile={profile}
    onLogout={() => { setUser(null); setProfile(null); }} />;
}

createRoot(document.getElementById('root')).render(<App />);

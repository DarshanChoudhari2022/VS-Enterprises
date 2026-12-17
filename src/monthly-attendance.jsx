import React, { useEffect, useRef, useState } from 'react';
import { CalendarDays, Camera, ChevronRight, MapPin } from 'lucide-react';
import { ErrorNote } from './forms.jsx';
import { dayKey, displayTime } from './records.js';
import { mode, readMonthlyAttendance, recordKey } from './repository.js';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dateLabel = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

function DayCalendar({ month, activity, selectedDay, onSelect }) {
  const [year, monthNumber] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const summaries = new Map(activity.map((day) => [day.day, day]));

  return <>
    <div className="attendance-legend">
      <span><i className="calendar-dot present" /> Present</span>
      <span><i className="calendar-dot work-only" /> Work logged only</span>
    </div>
    <div className="month-calendar" aria-label="Attendance calendar">
      {weekdays.map((day) => <span className="calendar-weekday" key={day}>{day}</span>)}
      {Array.from({ length: start }, (_, index) => <span key={'blank-' + index} aria-hidden="true" />)}
      {Array.from({ length: daysInMonth }, (_, index) => {
        const day = month + '-' + String(index + 1).padStart(2, '0');
        const entry = summaries.get(day);
        const status = entry?.check_ins.length ? 'present' : entry?.sites.length ? 'work-only' : '';
        const label = dateLabel.format(new Date(day + 'T00:00:00Z')) +
          (status === 'present' ? ', present' : status === 'work-only' ? ', work logged only' : ', no activity');
        return <button type="button" aria-pressed={selectedDay === day} aria-label={label}
          className={'calendar-day ' + status} key={day} onClick={() => onSelect(day)}>{index + 1}</button>;
      })}
    </div>
  </>;
}

export default function MonthlyAttendance({ month, selected, selectedDay, onMonth, onSelect, onSelectDay, onOpen }) {
  const [roster, setRoster] = useState([]);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const detail = useRef(null);

  useEffect(() => {
    if (mode === 'demo') return;
    let active = true;
    setLoading(true);
    setError('');
    readMonthlyAttendance(month).then((rows) => {
      if (active) setRoster(rows);
    }).catch((failure) => {
      if (active) setError(failure.message || 'Could not open the month.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [month]);

  useEffect(() => {
    if (!selected || mode === 'demo') return;
    let active = true;
    setDetailLoading(true);
    setDetailError('');
    setActivity([]);
    readMonthlyAttendance(month, selected).then((rows) => {
      if (!active) return;
      setActivity(rows);
      if (!selectedDay) onSelectDay(rows.find((day) => day.check_ins.length)?.day ?? rows[0]?.day ?? month + '-01');
    }).catch((failure) => {
      if (active) setDetailError(failure.message || 'Could not open employee attendance.');
    }).finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [month, selected]);

  if (mode === 'demo') return <div className="form-card">
    <h1>Monthly attendance</h1><p className="help">Sign in to the connected manager app to view employee attendance by month.</p>
  </div>;

  const person = roster.find((row) => row.employee_id === selected);
  const day = activity.find((entry) => entry.day === selectedDay);
  function selectEmployee(employeeId) {
    onSelect(employeeId);
    if (window.matchMedia('(max-width: 899px)').matches) detail.current?.scrollIntoView({ block: 'start' });
  }

  return <>
    <div className="report-heading">
      <div className="page-heading"><h1>Monthly attendance</h1><p>See days present and sites worked by each employee.</p></div>
      <label className="field month-field"><span>Month</span>
        <input type="month" value={month} max={dayKey().slice(0, 7)} onChange={(event) => {
          if (/^\d{4}-\d{2}$/.test(event.target.value)) onMonth(event.target.value);
        }} />
      </label>
    </div>
    <ErrorNote>{error}</ErrorNote>
    <div className="report-grid">
      <section className="form-card report-card" aria-label="Employees">
        <h2>Employees</h2>
        {loading ? <p className="help">Loading employees…</p> : !error && !roster.length
          ? <p className="help">Employee accounts will appear here.</p> : <>
            <div className="report-employees">{roster.map((employee) => (
              <button type="button" className="report-employee" aria-pressed={selected === employee.employee_id}
                key={employee.employee_id} onClick={() => selectEmployee(employee.employee_id)}>
                <span><strong>{employee.employee_name}</strong><small>{employee.username} · {employee.check_ins} {Number(employee.check_ins) === 1 ? 'check-in' : 'check-ins'}</small></span>
                <span className="present-count"><strong>{employee.present_days}</strong><small>{Number(employee.present_days) === 1 ? 'day present' : 'days present'}</small></span>
                <ChevronRight size={16} />
              </button>
            ))}</div>
          </>}
      </section>
      <section ref={detail} className="form-card report-card" aria-label="Employee month">
        <h2>{person?.employee_name ?? 'Employee calendar'}</h2>
        {!selected ? <div className="empty"><CalendarDays size={22} /><p>Select an employee to view their month.</p></div>
          : detailLoading ? <p className="help">Loading the calendar…</p>
          : detailError ? <ErrorNote>{detailError}</ErrorNote>
          : <>
            <DayCalendar month={month} activity={activity} selectedDay={selectedDay} onSelect={onSelectDay} />
            {selectedDay && <div className="day-detail">
              <h2>{dateLabel.format(new Date(selectedDay + 'T00:00:00Z'))}</h2>
              {day ? <>
                <p className="help">{day.check_ins.length ? 'Present' : 'Work logged without a check-in'}</p>
                {day.sites.length ? <ul className="site-list">{day.sites.map((site) => <li key={site}><MapPin size={16} /> {site}</li>)}</ul>
                  : <p className="help">No site was recorded for this day.</p>}
                {day.check_ins.map((record) => <button type="button" className="secondary calendar-check-in"
                  key={recordKey(record)} onClick={() => onOpen(record)}>
                  <Camera size={17} /> View check-in · {displayTime(record.occurred_at)}
                </button>)}
              </> : <p className="help">No attendance or site work recorded for this day.</p>}
            </div>}
          </>}
      </section>
    </div>
  </>;
}

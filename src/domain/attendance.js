import { dayKey } from '../records.js';

export const DEFAULT_SHIFT_SETTINGS = {
  shift_start: '09:00',
  shift_end: '18:00',
  grace_minutes: 15,
  early_minutes: 5,
  half_day_hours: 4.5,
  ot_threshold_minutes: 30,
};

const istTimeParts = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function parseTimeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '09:00').split(':').map(Number);
  return (Number.isFinite(h) ? h : 9) * 60 + (Number.isFinite(m) ? m : 0);
}

export function istMinutesOfDay(iso) {
  const parts = istTimeParts.format(new Date(iso)).split(':').map(Number);
  return parts[0] * 60 + parts[1];
}

export function distanceMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function evaluateGeofence(location, fences = []) {
  const active = (fences || []).filter((f) => f.is_active !== false);
  if (!active.length || !location) {
    return { configured: false, inside: true, nearestName: '', distanceMeters: 0, strictBlocked: false };
  }
  let nearest = null;
  let minDist = Infinity;
  let insideFence = null;
  for (const fence of active) {
    const dist = Math.round(distanceMeters(location.latitude, location.longitude, fence.latitude, fence.longitude));
    if (dist < minDist) {
      minDist = dist;
      nearest = fence;
    }
    if (dist <= fence.radius_meters) {
      insideFence = fence;
    }
  }
  const anyStrict = active.some((f) => f.strict_mode);
  return {
    configured: true,
    inside: Boolean(insideFence),
    nearestName: (insideFence || nearest)?.name || '',
    distanceMeters: minDist,
    strictBlocked: !insideFence && anyStrict,
  };
}

export function computeDailyAttendance(dayRecords, settings = DEFAULT_SHIFT_SETTINGS) {
  const sorted = [...dayRecords].sort((a, b) =>
    Date.parse(a.occurred_at || a.recorded_at) - Date.parse(b.occurred_at || b.recorded_at),
  );
  if (!sorted.length) return null;

  const explicitIns = sorted.filter((r) => r.payload?.punchType === 'in');
  const explicitOuts = sorted.filter((r) => r.payload?.punchType === 'out');
  const inRecord = explicitIns[0] || sorted[0];
  const outRecord = explicitOuts.length ? explicitOuts.at(-1) : (sorted.length > 1 ? sorted.at(-1) : null);

  const shiftStart = parseTimeToMinutes(settings.shift_start);
  const shiftEnd = parseTimeToMinutes(settings.shift_end);
  const grace = Number(settings.grace_minutes ?? 15);
  const early = Number(settings.early_minutes ?? 5);
  const halfDayHours = Number(settings.half_day_hours ?? 4.5);
  const otThreshold = Number(settings.ot_threshold_minutes ?? 30);

  const inTs = inRecord.occurred_at || inRecord.payload?.capturedAt || inRecord.recorded_at;
  const inMin = istMinutesOfDay(inTs);
  const earlyCome = inMin <= shiftStart - early;
  const late = inMin > shiftStart + grace;

  let workedMinutes = 0;
  let otMinutes = 0;
  if (outRecord) {
    const outTs = outRecord.occurred_at || outRecord.payload?.capturedAt || outRecord.recorded_at;
    workedMinutes = Math.max(0, Math.round((Date.parse(outTs) - Date.parse(inTs)) / 60000));
    const outMin = istMinutesOfDay(outTs);
    if (outMin >= shiftEnd + otThreshold) {
      otMinutes = outMin - shiftEnd;
    }
  }

  const workedHours = Number((workedMinutes / 60).toFixed(2));
  const halfDay = Boolean(outRecord && workedHours < halfDayHours) || inMin >= shiftStart + 180;

  const flags = [];
  if (earlyCome) flags.push('Early Come');
  if (late) flags.push('Late');
  if (halfDay) flags.push('Half Day');
  if (otMinutes > 0) flags.push(`OT ${Math.floor(otMinutes / 60)}h ${otMinutes % 60}m`);

  return {
    day: dayKey(inTs),
    inRecord,
    outRecord,
    inTime: inTs,
    outTime: outRecord ? (outRecord.occurred_at || outRecord.payload?.capturedAt || outRecord.recorded_at) : null,
    workedMinutes,
    workedHours,
    earlyCome,
    late,
    halfDay,
    otMinutes,
    statusLabel: flags.length ? flags.join(' · ') : 'On Time',
    records: sorted,
  };
}

export function isMissingTodayLogin(records, settings = DEFAULT_SHIFT_SETTINGS) {
  const today = dayKey();
  const hasTodayAttendance = records.some(
    (r) => r.kind === 'attendance' && dayKey(r.occurred_at || r.payload?.capturedAt || r.recorded_at) === today,
  );
  if (hasTodayAttendance) return false;
  const nowMin = istMinutesOfDay(new Date().toISOString());
  const cutoff = parseTimeToMinutes(settings.shift_start) + Number(settings.grace_minutes ?? 15);
  return nowMin >= cutoff;
}

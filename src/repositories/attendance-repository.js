import { createStore, del, get, set, values } from 'idb-keyval';
import { mode, orderRecords, supabase } from '../repository.js';
import { DEFAULT_SHIFT_SETTINGS } from '../domain/attendance.js';

const demoShift = createStore('vs-enterprises-v2', 'shift-settings');
const demoFences = createStore('vs-enterprises-v2', 'geofences');
const demoChanges = createStore('vs-enterprises-v2', 'change-requests');

export async function fetchShiftSettings() {
  if (mode !== 'cloud') {
    return (await get('default', demoShift)) || DEFAULT_SHIFT_SETTINGS;
  }
  const { data, error } = await supabase.from('shift_settings').select('*').eq('id', 1).maybeSingle();
  if (error) return DEFAULT_SHIFT_SETTINGS;
  return data || DEFAULT_SHIFT_SETTINGS;
}

export async function saveShiftSettings(settings) {
  const payload = {
    id: 1,
    shift_start: settings.shift_start,
    shift_end: settings.shift_end,
    grace_minutes: Number(settings.grace_minutes),
    early_minutes: Number(settings.early_minutes),
    half_day_hours: Number(settings.half_day_hours),
    ot_threshold_minutes: Number(settings.ot_threshold_minutes),
    updated_at: new Date().toISOString(),
  };
  if (mode !== 'cloud') {
    await set('default', payload, demoShift);
    return payload;
  }
  const { data, error } = await supabase.from('shift_settings').upsert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function fetchGeofences() {
  if (mode !== 'cloud') {
    return values(demoFences);
  }
  const { data, error } = await supabase.from('geofences').select('*').order('created_at', { ascending: false });
  if (error) return [];
  return data || [];
}

export async function saveGeofence(fence) {
  const row = {
    id: fence.id || crypto.randomUUID(),
    name: String(fence.name || '').trim(),
    latitude: Number(fence.latitude),
    longitude: Number(fence.longitude),
    radius_meters: Number(fence.radius_meters || 200),
    strict_mode: Boolean(fence.strict_mode),
    is_active: fence.is_active !== false,
  };
  if (mode !== 'cloud') {
    await set(row.id, row, demoFences);
    return row;
  }
  const { data, error } = await supabase.from('geofences').upsert(row).select().single();
  if (error) throw error;
  return data;
}

export async function deleteGeofence(id) {
  if (mode !== 'cloud') {
    await del(id, demoFences);
    return;
  }
  const { error } = await supabase.from('geofences').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchChangeRequests(isAdmin) {
  if (mode !== 'cloud') {
    return values(demoChanges);
  }
  const query = supabase.from('attendance_change_requests').select('*').order('created_at', { ascending: false }).limit(100);
  const { data, error } = await query;
  if (error) return [];
  return data || [];
}

export async function submitChangeRequest(user, req) {
  const row = {
    id: crypto.randomUUID(),
    user_id: user.id,
    employee_name: user.name,
    target_date: req.target_date,
    requested_in: req.requested_in || null,
    requested_out: req.requested_out || null,
    reason: String(req.reason || '').trim(),
    status: 'pending',
    created_at: new Date().toISOString(),
  };
  if (mode !== 'cloud') {
    await set(row.id, row, demoChanges);
    return row;
  }
  const { data, error } = await supabase.from('attendance_change_requests').insert(row).select().single();
  if (error) throw error;
  return data;
}

export async function resolveChangeRequest(user, id, status) {
  if (mode !== 'cloud') {
    const existing = await get(id, demoChanges);
    if (existing) {
      await set(id, { ...existing, status, resolved_at: new Date().toISOString() }, demoChanges);
    }
    return;
  }
  const { error } = await supabase
    .from('attendance_change_requests')
    .update({ status, resolved_at: new Date().toISOString(), resolved_by: user.id })
    .eq('id', id);
  if (error) throw error;
}

export async function fetchThreeMonthRecords(kind = 'all') {
  if (mode !== 'cloud') return [];
  const since = new Date(Date.now() - 92 * 24 * 60 * 60 * 1000).toISOString();
  let query = supabase
    .from('field_records')
    .select('id,kind,recorded_at,occurred_at,payload,employee_id,manager_id,manager_name')
    .gte('occurred_at', since)
    .order('occurred_at', { ascending: false })
    .limit(1000);
  if (kind !== 'all') query = query.eq('kind', kind);
  const { data, error } = await query;
  if (error) throw error;
  return orderRecords(data || []);
}

import { createStore, get, set, values } from 'idb-keyval';
import { mode, supabase } from '../repository.js';
import { validateMobile } from '../domain/auth.js';

const demoLocations = createStore('vs-enterprises-v2', 'live-locations');

export async function upsertLiveLocation(user, coords, isTracking = true, isLogin = false) {
  if (!user || user.isAdmin || (!user.managerId && !user.isEmployee)) return null;
  const now = new Date().toISOString();
  const row = {
    employee_id: user.id,
    employee_name: user.name,
    manager_id: user.managerId || null,
    latitude: coords?.latitude ?? null,
    longitude: coords?.longitude ?? null,
    accuracy: coords?.accuracy ?? null,
    is_tracking: isTracking,
    ...(isLogin ? { logged_in_at: now, logged_out_at: null } : {}),
    updated_at: now,
  };
  if (mode !== 'cloud') {
    const existing = (await get(user.id, demoLocations)) || {};
    const merged = { ...existing, ...row };
    await set(user.id, merged, demoLocations);
    return merged;
  }
  const { data, error } = await supabase
    .from('employee_live_locations')
    .upsert(row, { onConflict: 'employee_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function stopLiveLocation(user, coords) {
  if (!user || user.isAdmin || (!user.managerId && !user.isEmployee)) return null;
  const now = new Date().toISOString();
  const patch = {
    employee_id: user.id,
    employee_name: user.name,
    manager_id: user.managerId || null,
    ...(coords ? { latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy } : {}),
    is_tracking: false,
    logged_out_at: now,
    updated_at: now,
  };
  if (mode !== 'cloud') {
    const existing = (await get(user.id, demoLocations)) || {};
    const merged = { ...existing, ...patch };
    await set(user.id, merged, demoLocations);
    return merged;
  }
  const { data, error } = await supabase
    .from('employee_live_locations')
    .upsert(patch, { onConflict: 'employee_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function fetchLiveLocations() {
  if (mode !== 'cloud') {
    return values(demoLocations);
  }
  const { data, error } = await supabase
    .from('employee_live_locations')
    .select('*')
    .order('is_tracking', { ascending: false })
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function requestEmployeeLocation(employeeId) {
  if (mode !== 'cloud') {
    const existing = await get(employeeId, demoLocations);
    if (existing) {
      await set(employeeId, { ...existing, location_requested_at: new Date().toISOString() }, demoLocations);
    }
    return;
  }
  const { error } = await supabase
    .from('employee_live_locations')
    .update({ location_requested_at: new Date().toISOString() })
    .eq('employee_id', employeeId);
  if (error) throw error;
}

export async function checkLocationRequested(user) {
  if (mode !== 'cloud' || !user) return false;
  const { data, error } = await supabase
    .from('employee_live_locations')
    .select('is_tracking,location_requested_at,updated_at')
    .eq('employee_id', user.id)
    .maybeSingle();
  if (error || !data) return false;
  if (!data.is_tracking) return false;
  if (!data.location_requested_at) return false;
  return Date.parse(data.location_requested_at) > Date.parse(data.updated_at || 0);
}

export async function managerAddEmployee(input) {
  const mobile = validateMobile(input.mobile, 'Mobile number');
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Enter employee full name.');
  if (!input.password || input.password.length < 6) throw new Error('Starter password must be at least 6 characters.');

  if (mode !== 'cloud') {
    return crypto.randomUUID();
  }
  const { data, error } = await supabase.rpc('manager_add_employee', {
    new_name: name,
    new_mobile: mobile,
    new_password: input.password,
    phone_2: input.phone_2 || null,
    join_date: input.join_date || null,
    dob: input.dob || null,
    address: input.address || null,
  });
  if (error?.code === '23505') throw new Error('An account with this mobile number already exists.');
  if (error) throw error;
  return data;
}

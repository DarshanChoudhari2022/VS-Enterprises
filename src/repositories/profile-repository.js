import { createStore, get, set, values } from 'idb-keyval';
import { mode, supabase, withConfirmedPassword } from '../repository.js';
import { validateProfileInput } from '../domain/profile.js';

const mediaBucket = 'employee-media';
const demoProfiles = createStore('vs-enterprises-v2', 'profiles');
const demoResetRequests = createStore('vs-enterprises-v2', 'reset-requests');
const demoMedia = createStore('vs-enterprises-v2', 'employee-media');

export async function fetchMyProfile(user) {
  if (!user || user.isPublic) return null;
  if (mode !== 'cloud') {
    return (await get(user.id, demoProfiles)) || {
      id: user.id,
      full_name: user.name,
      mobile_no: '9999999999',
      phone_2: '',
      join_date: '2026-01-01',
      dob: '',
      address: 'Preview workspace',
      auth_photo_paths: [],
      gov_id_paths: [],
      is_active: true,
      must_change_password: false,
      role: user.isAdmin ? 'admin' : user.managerId ? 'employee' : 'manager',
    };
  }
  const { data, error } = await supabase
    .from('employee_profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export async function listEmployeeProfiles() {
  if (mode !== 'cloud') {
    return values(demoProfiles);
  }
  const { data, error } = await supabase
    .from('employee_profiles')
    .select('*')
    .order('full_name');
  if (error) throw error;
  return data || [];
}

export async function uploadEmployeeMedia(targetUserId, category, index, blob) {
  const path = `${targetUserId}/${category}-${index}-${crypto.randomUUID().slice(0, 8)}.jpg`;
  if (mode !== 'cloud') {
    await set(path, blob, demoMedia);
    return path;
  }
  const { error } = await supabase.storage
    .from(mediaBucket)
    .upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

export async function getEmployeeMediaUrl(path) {
  if (!path) return '';
  if (mode !== 'cloud') {
    const blob = await get(path, demoMedia);
    return blob ? URL.createObjectURL(blob) : '';
  }
  const { data, error } = await supabase.storage.from(mediaBucket).createSignedUrl(path, 120);
  if (error) throw error;
  return data.signedUrl;
}

export async function saveEmployeeProfile(targetUserId, rawInput, authPhotoPaths, govIdPaths) {
  const clean = validateProfileInput(rawInput);
  if (mode !== 'cloud') {
    const existing = (await get(targetUserId, demoProfiles)) || {};
    const saved = {
      ...existing,
      id: targetUserId,
      ...clean,
      auth_photo_paths: authPhotoPaths ?? existing.auth_photo_paths ?? [],
      gov_id_paths: govIdPaths ?? existing.gov_id_paths ?? [],
      must_change_password: existing.must_change_password ?? true,
      updated_at: new Date().toISOString(),
    };
    await set(targetUserId, saved, demoProfiles);
    return saved;
  }

  const { data, error } = await supabase.rpc('admin_upsert_employee_profile', {
    target_id: targetUserId,
    p_full_name: clean.full_name,
    p_mobile_no: clean.mobile_no,
    p_phone_2: clean.phone_2,
    p_join_date: clean.join_date,
    p_dob: clean.dob,
    p_address: clean.address,
    p_auth_photo_paths: authPhotoPaths ?? null,
    p_gov_id_paths: govIdPaths ?? null,
    p_is_active: clean.is_active,
    p_role: clean.role,
  });
  if (error) throw error;
  return data;
}

export async function listPasswordResetRequests() {
  if (mode !== 'cloud') {
    return values(demoResetRequests);
  }
  const { data, error } = await supabase.rpc('admin_list_reset_requests');
  if (error) throw error;
  return data || [];
}

export async function resolvePasswordResetRequest(user, adminPassword, requestId, approve, nextPassword) {
  if (mode !== 'cloud') {
    const existing = await get(requestId, demoResetRequests);
    if (existing) {
      await set(requestId, {
        ...existing,
        status: approve ? 'approved' : 'rejected',
        resolved_at: new Date().toISOString(),
      }, demoResetRequests);
    }
    return;
  }
  return withConfirmedPassword(user, adminPassword, async (client) => {
    const { error } = await client.rpc('admin_resolve_password_reset', {
      request_id: requestId,
      approve,
      next_password: approve ? nextPassword : null,
    });
    if (error) throw error;
  });
}

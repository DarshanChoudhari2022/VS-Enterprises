import { createClient } from '@supabase/supabase-js';
import { createStore, del, get, set, update, values } from 'idb-keyval';

const demoBuild = import.meta.env.MODE === 'demo';
export const employeeEdition = import.meta.env.MODE === 'employee';
const loginKind = employeeEdition ? 'employee' : 'manager';
const url = demoBuild ? undefined : import.meta.env.VITE_SUPABASE_URL;
const key = demoBuild ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const mode = url && key ? 'cloud' : url || key || employeeEdition ? 'invalid' : 'demo';
export const supabase = mode === 'cloud'
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }, global: { fetch: boundedFetch } })
  : null;
const demoStore = createStore('vs-enterprises', 'demo-field-records');
const demoUser = { id: 'demo', name: 'Demo manager' };
const bucket = 'attendance-photos';
const cacheStore = createStore('vs-enterprises-cache', 'history');
const outboxes = new Map();
const pageSize = 30;
const recordColumns = 'id,kind,recorded_at,occurred_at,payload,employee_id,manager_id,manager_name';

async function boundedFetch(input, options) {
  const controller = new AbortController();
  const signal = options?.signal;
  const cancel = () => controller.abort(signal.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    return await fetch(input, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

function outbox(user) {
  if (!outboxes.has(user.id)) {
    outboxes.set(user.id, createStore('vs-enterprises-outbox-' + user.id, 'records'));
  }
  return outboxes.get(user.id);
}

export function orderRecords(records) {
  return [...records].sort((first, second) =>
    Date.parse(second.occurred_at || second.recorded_at) - Date.parse(first.occurred_at || first.recorded_at)
      || second.id.localeCompare(first.id)
      || (second.manager_id ?? '').localeCompare(first.manager_id ?? ''),
  );
}

export function recordKey(record) {
  return (record.manager_id ?? '') + '/' + record.id;
}

function account(session) {
  const user = session?.user;
  const employee = user?.app_metadata?.vs_employee;
  if (employeeEdition) {
    if (!employee?.manager_id || !employee?.name) return null;
    return { id: user.id, email: user.email, name: employee.name, managerId: employee.manager_id };
  }
  if (user?.app_metadata?.vs_admin === true) {
    return { id: user.id, email: user.email, name: user.user_metadata?.name || 'Super Admin', isAdmin: true };
  }
  if (user?.app_metadata?.vs_manager === true) {
    return { id: user.id, email: user.email, name: user.user_metadata?.name || user.email.split('@')[0] };
  }
  if (employee?.manager_id && employee?.name) {
    return { id: user.id, email: user.email, name: employee.name, managerId: employee.manager_id, isEmployee: true };
  }
  return null;
}

export function watchSession(onChange) {
  if (!supabase) {
    onChange(mode === 'demo' && sessionStorage.getItem('vs-demo') ? demoUser : null);
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, session) => onChange(account(session)));
  return () => data.subscription.unsubscribe();
}

export async function signIn(username, password, kind = employeeEdition ? 'employee' : 'any') {
  if (mode === 'demo') {
    sessionStorage.setItem('vs-demo', '1');
    return demoUser;
  }
  const lookup = await supabase.rpc('resolve_vs_login', { login_kind: kind, login_username: username });
  if (lookup.error) throw lookup.error;
  if (!lookup.data) throw new Error('Invalid username or password.');
  const { data, error } = await supabase.auth.signInWithPassword({ email: lookup.data, password });
  if (error) throw error;
  const user = account(data.session);
  if (!user) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error(kind === 'employee' ? 'This account is not assigned to a manager.' : 'This account does not have manager access.');
  }
  return user;
}

export async function signOut() {
  if (!supabase) {
    sessionStorage.removeItem('vs-demo');
    return;
  }
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
}

export async function readAccountUsername() {
  const { data, error } = await supabase.rpc('my_vs_username');
  if (error) throw error;
  return data;
}

export async function withConfirmedPassword(user, password, change) {
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false, storageKey: 'vs-confirm-' + crypto.randomUUID() },
    global: { fetch: boundedFetch },
  });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password });
  if (error) throw error;
  try {
    return await change(client);
  } finally {
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
  }
}

export function changeUsername(user, currentPassword, username) {
  return withConfirmedPassword(user, currentPassword, async (client) => {
    const { data, error } = await client.rpc('change_vs_username', { next_username: username });
    if (error?.code === '23505') throw new Error('That username is already in use.');
    if (error) throw error;
    return data;
  });
}

export function changePassword(user, currentPassword, newPassword) {
  return withConfirmedPassword(user, currentPassword, async (client) => {
    const { error } = await client.auth.updateUser({ current_password: currentPassword, password: newPassword });
    if (error) throw error;
    await client.rpc('mark_password_changed').catch(() => {});
  });
}

export async function requestPasswordReset(mobileNo, reason) {
  if (!supabase) return 'demo-reset-' + crypto.randomUUID();
  const { data, error } = await supabase.rpc('request_password_reset', {
    target_mobile: mobileNo,
    reset_reason: reason || '',
  });
  if (error) throw error;
  return data;
}

export async function listAccounts(search) {
  const { data, error } = await supabase.rpc('admin_vs_accounts', { search_text: search });
  if (error) throw error;
  return data;
}

export function adminAccountChange(user, password, action, params) {
  const rpc = action === 'create' ? 'admin_create_vs_account' : 'admin_update_vs_account';
  return withConfirmedPassword(user, password, async (client) => {
    const { data, error } = await client.rpc(rpc, params);
    if (error?.code === '23505') throw new Error('That username is already in use.');
    if (error) throw error;
    return data;
  });
}

export async function readMonthlyAttendance(month, employeeId) {
  const rpc = employeeId ? 'vs_monthly_employee' : 'vs_monthly_attendance';
  const args = { month_start: month + '-01' };
  if (employeeId) args.target_employee = employeeId;
  const { data, error } = await supabase.rpc(rpc, args);
  if (error) throw error;
  return data;
}

export async function readLocalRecords(user) {
  if (!supabase) {
    return { recent: orderRecords(await values(demoStore)), queued: [], counts: null };
  }
  const [cached, queued] = await Promise.all([get(user.id, cacheStore), values(outbox(user))]);
  const withManager = (record) => ({ ...record, manager_id: record.manager_id ?? user.managerId ?? user.id });
  return { recent: (cached?.recent ?? []).map(withManager), counts: cached?.counts ?? null, queued: queued.map(withManager) };
}

export async function listRecords(user, before, kind) {
  if (user?.isPublic) return { records: [], next: null };
  let query = supabase.from('field_records')
    .select(recordColumns)
    .order('occurred_at', { ascending: false })
    .order('id', { ascending: false }).order('manager_id', { ascending: false }).limit(pageSize + 1);

  if (employeeEdition || user?.isEmployee) query = query.eq('employee_id', user.id);

  if (before) {
    const date = before.occurred_at;
    query = query.or([
      'occurred_at.lt.' + date,
      'and(occurred_at.eq.' + date + ',id.lt.' + before.id + ')',
      'and(occurred_at.eq.' + date + ',id.eq.' + before.id + ',manager_id.lt.' + before.manager_id + ')',
    ].join(','));
  }
  if (kind !== 'all') query = query.eq('kind', kind);
  const { data, error } = await query;
  if (error) throw error;
  const records = data.slice(0, pageSize);
  return { records, next: data.length > pageSize ? records.at(-1) : null };
}

export async function readCounts(user) {
  if (employeeEdition || user?.isEmployee || user?.isPublic) return null;
  const { data, error } = await supabase.rpc('field_dashboard_counts').single();
  if (error) throw error;
  return data;
}

export function cacheHistory(user, snapshot) {
  return update(user.id, (cached) => ({ ...cached, ...snapshot }), cacheStore);
}

export async function saveRecord(user, { id, kind, payload, photo }) {
  const recorded_at = new Date().toISOString();
  const occurred_at = payload.capturedAt || recorded_at;
  const record = { id, kind, payload, photo, recorded_at, occurred_at, manager_id: user.managerId ?? user.id };
  await set(id, record, supabase ? outbox(user) : demoStore);
  return record;
}

async function sendRecord(user, { id, kind, occurred_at, payload, photo }) {
  if (photo) {
    const photoPath = (user.isPublic ? 'public' : user.id) + '/' + id + '.jpg';
    const { error } = await supabase.storage.from(bucket).upload(photoPath, photo, { contentType: 'image/jpeg' });
    if (error && Number(error.statusCode) !== 409 && error.error !== 'Duplicate') throw error;
    payload = { ...payload, photoPath };
  }
  if (user.isPublic) {
    const { data, error } = await supabase.rpc('submit_public_field_record', {
      record_id: id,
      record_kind: kind,
      record_occurred_at: occurred_at,
      record_payload: payload,
    });
    if (error) throw error;
    return Array.isArray(data) ? data[0] : data;
  }
  const table = supabase.from('field_records');
  const manager_id = user.managerId ?? user.id;
  const result = await table.insert({
    id, kind, occurred_at, payload, manager_id,
    employee_id: (employeeEdition || user.isEmployee) ? user.id : null,
  })
    .select(recordColumns).single();
  if (!result.error) return result.data;
  if (result.error.code !== '23505') throw result.error;

  const existing = await table.select(recordColumns).eq('manager_id', manager_id).eq('id', id).single();
  if (existing.error) throw existing.error;
  return existing.data;
}

export async function syncRecords(user, records, onSynced, shouldContinue) {
  for (const queued of orderRecords(records).reverse()) {
    if (!shouldContinue()) return;
    const record = await sendRecord(user, queued);
    await update(user.id, (snapshot) => ({
      ...snapshot,
      recent: orderRecords([record, ...(snapshot?.recent ?? []).filter((cached) => recordKey(cached) !== recordKey(record))])
        .slice(0, pageSize),
    }), cacheStore);
    await del(record.id, outbox(user));
    onSynced(record);
  }
}

export async function recordPhotoUrl(record) {
  if (record.photo) return URL.createObjectURL(record.photo);
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(record.payload.photoPath, 120);
  if (error) throw error;
  return data.signedUrl;
}

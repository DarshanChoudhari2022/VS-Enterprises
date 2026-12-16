import { createClient } from '@supabase/supabase-js';
import { createStore, del, get, set, update, values } from 'idb-keyval';
import { employeeEmail, managerEmail } from './managers.js';

const demoBuild = import.meta.env.MODE === 'demo';
export const employeeEdition = import.meta.env.MODE === 'employee';
const url = demoBuild ? undefined : import.meta.env.VITE_SUPABASE_URL;
const key = demoBuild ? undefined : import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const mode = url && key ? 'cloud' : url || key || employeeEdition ? 'invalid' : 'demo';
const supabase = mode === 'cloud'
  ? createClient(url, key, { auth: { detectSessionInUrl: false }, global: { fetch: boundedFetch } })
  : null;
const demoStore = createStore('vs-enterprises', 'demo-field-records');
const demoUser = { id: 'demo', name: 'Demo manager' };
const bucket = 'attendance-photos';
const cacheStore = createStore('vs-enterprises-cache', 'history');
const outboxes = new Map();
const pageSize = 30;
const recordColumns = 'id,kind,recorded_at,occurred_at,payload,employee_id';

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
      || second.id.localeCompare(first.id),
  );
}

function account(session) {
  const user = session?.user;
  if (employeeEdition) {
    const employee = user?.app_metadata?.vs_employee;
    if (!employee?.manager_id || !employee?.name) return null;
    return { id: user.id, name: employee.name, managerId: employee.manager_id };
  }
  if (user?.app_metadata?.vs_manager !== true) return null;
  return { id: user.id, name: user.user_metadata?.name || user.email.split('@')[0] };
}

export function watchSession(onChange) {
  if (!supabase) {
    onChange(mode === 'demo' && sessionStorage.getItem('vs-demo') ? demoUser : null);
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, session) => onChange(account(session)));
  return () => data.subscription.unsubscribe();
}

export async function signIn(username, password) {
  if (mode === 'demo') {
    sessionStorage.setItem('vs-demo', '1');
    return demoUser;
  }
  const email = (employeeEdition ? employeeEmail : managerEmail)(username);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const user = account(data.session);
  if (!user) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error(employeeEdition ? 'This account is not assigned to a manager.' : 'This account does not have manager access.');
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

export async function readLocalRecords(user) {
  if (!supabase) {
    return { recent: orderRecords(await values(demoStore)), queued: [], counts: null };
  }
  const [cached, queued] = await Promise.all([get(user.id, cacheStore), values(outbox(user))]);
  return { recent: cached?.recent ?? [], counts: cached?.counts ?? null, queued };
}

export async function listRecords(user, before, kind) {
  let query = supabase.from('field_records')
    .select(recordColumns).eq(employeeEdition ? 'employee_id' : 'manager_id', user.id)
    .order('occurred_at', { ascending: false }).order('id', { ascending: false }).limit(pageSize + 1);

  if (before) {
    const date = before.occurred_at;
    query = query.or('occurred_at.lt.' + date + ',and(occurred_at.eq.' + date + ',id.lt.' + before.id + ')');
  }
  if (kind !== 'all') query = query.eq('kind', kind);
  const { data, error } = await query;
  if (error) throw error;
  const records = data.slice(0, pageSize);
  return { records, next: data.length > pageSize ? records.at(-1) : null };
}

export async function readCounts() {
  if (employeeEdition) return null;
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
  const record = { id, kind, payload, photo, recorded_at, occurred_at };
  await set(id, record, supabase ? outbox(user) : demoStore);
  return record;
}

async function sendRecord(user, { id, kind, occurred_at, payload, photo }) {
  if (photo) {
    const photoPath = user.id + '/' + id + '.jpg';
    const { error } = await supabase.storage.from(bucket).upload(photoPath, photo, { contentType: 'image/jpeg' });
    if (error && Number(error.statusCode) !== 409 && error.error !== 'Duplicate') throw error;
    payload = { ...payload, photoPath };
  }
  const table = supabase.from('field_records');
  const manager_id = user.managerId ?? user.id;
  const result = await table.insert({
    id, kind, occurred_at, payload, manager_id,
    employee_id: employeeEdition ? user.id : null,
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
      recent: orderRecords([record, ...(snapshot?.recent ?? []).filter(({ id }) => id !== record.id)])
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

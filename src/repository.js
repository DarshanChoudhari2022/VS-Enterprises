import { createClient } from '@supabase/supabase-js';
import { createStore, set, values } from 'idb-keyval';
import { managerEmail } from './managers.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
export const mode = url && key ? 'cloud' : url || key ? 'invalid' : 'demo';
const supabase = mode === 'cloud'
  ? createClient(url, key, { auth: { detectSessionInUrl: false } })
  : null;
const demoStore = createStore('vs-enterprises', 'demo-field-records');
const demoUser = { id: 'demo', name: 'Demo manager' };
const bucket = 'attendance-photos';

function manager(session) {
  const user = session?.user;
  if (user?.app_metadata?.vs_manager !== true) return null;
  return { id: user.id, name: user.user_metadata?.name || user.email.split('@')[0] };
}

export function watchSession(onChange) {
  if (!supabase) {
    onChange(mode === 'demo' && sessionStorage.getItem('vs-demo') ? demoUser : null);
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, session) => onChange(manager(session)));
  return () => data.subscription.unsubscribe();
}

export async function signIn(username, password) {
  if (mode === 'demo') {
    sessionStorage.setItem('vs-demo', '1');
    return demoUser;
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email: managerEmail(username), password });
  if (error) throw error;
  const user = manager(data.session);
  if (!user) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error('This account does not have manager access.');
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

export async function listRecords() {
  if (!supabase) {
    const records = await values(demoStore);
    return records.sort((first, second) => second.recorded_at.localeCompare(first.recorded_at));
  }
  const records = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('field_records')
      .select('id,kind,recorded_at,payload')
      .order('recorded_at', { ascending: false }).order('id')
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    records.push(...data);
    if (data.length < pageSize) return records;
  }
}

export async function saveRecord(user, { id, kind, payload, photo }) {
  if (!supabase) {
    await set(id, { id, kind, payload, photo, recorded_at: new Date().toISOString() }, demoStore);
    return;
  }
  if (photo) {
    const photoPath = user.id + '/' + id + '.jpg';
    const { error } = await supabase.storage.from(bucket).upload(photoPath, photo, { contentType: 'image/jpeg' });
    if (error && error.statusCode !== '409' && error.error !== 'Duplicate') throw error;
    payload = { ...payload, photoPath };
  }
  const { error } = await supabase.from('field_records').insert({ id, kind, payload, manager_id: user.id });
  if (error && error.code !== '23505') throw error;
}

export async function recordPhotoUrl(record) {
  if (record.photo) return URL.createObjectURL(record.photo);
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(record.payload.photoPath, 120);
  if (error) throw error;
  return data.signedUrl;
}

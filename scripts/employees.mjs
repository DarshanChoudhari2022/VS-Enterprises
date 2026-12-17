import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { employeeEmail } from '../src/managers.js';

const [rawEmployee, rawName, rawManager] = process.argv.slice(2);
const employeeUsername = rawEmployee?.trim().toLowerCase();
const name = rawName?.trim();
const managerUsername = rawManager?.trim().toLowerCase();
const usernamePattern = /^[a-z0-9][a-z0-9._-]{1,39}$/;
if (!usernamePattern.test(employeeUsername ?? '') || !usernamePattern.test(managerUsername ?? '') || !name || name.length > 120) {
  throw new Error('Usage: npm run employees:provision -- EMPLOYEE_USERNAME "FULL NAME" MANAGER_USERNAME');
}

const { SUPABASE_URL, SUPABASE_SERVER_KEY } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVER_KEY) throw new Error('Set SUPABASE_URL and SUPABASE_SERVER_KEY in the operator terminal.');

const client = createClient(SUPABASE_URL, SUPABASE_SERVER_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { auth } = client;
const resolve = async (kind, username) => {
  const { data, error } = await client.rpc('resolve_vs_login', { login_kind: kind, login_username: username });
  if (error) throw error;
  return data;
};
const managerAlias = await resolve('manager', managerUsername);
const resolvedEmployee = await resolve('employee', employeeUsername);
if (!managerAlias) throw new Error('The manager account could not be found.');
const employeeAlias = resolvedEmployee ?? employeeEmail(employeeUsername);
let manager;
let existing;
for (let page = 1; ; page += 1) {
  const { data, error } = await auth.admin.listUsers({ page, perPage: 100 });
  if (error) throw error;
  manager ??= data.users.find((user) => user.email === managerAlias);
  existing ??= data.users.find((user) => user.email === employeeAlias);
  if ((manager && existing) || data.users.length < 100) break;
}
if (manager?.app_metadata?.vs_manager !== true) throw new Error('The manager account could not be found.');
if (existing && !resolvedEmployee) throw new Error('This username was previously used. Choose a new employee username.');
if (existing && (existing.app_metadata?.vs_employee?.manager_id !== manager.id || existing.app_metadata?.vs_employee?.name !== name)) {
  throw new Error('That employee username is already in use with different account details.');
}

const directory = new URL('../.local/employees/', import.meta.url);
const file = new URL(employeeUsername + '.json', directory);
await mkdir(directory, { recursive: true });

let credentials;
try {
  credentials = JSON.parse(await readFile(file, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  if (existing) throw new Error('This employee already exists. The initial password is managed by your Supabase administrator.');
  credentials = { username: employeeUsername, name, manager: managerUsername, password: randomBytes(24).toString('base64url') };
  await writeFile(file, JSON.stringify(credentials, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
}
if (credentials.name !== name || credentials.manager !== managerUsername) {
  throw new Error('The saved credentials belong to a different employee assignment.');
}

if (!existing) {
  const { error } = await auth.admin.createUser({
    email: employeeAlias,
    password: credentials.password,
    email_confirm: true,
    app_metadata: { vs_employee: { manager_id: manager.id, name } },
    user_metadata: { name },
  });
  if (error) throw error;
}

console.log(employeeUsername + ' is assigned to ' + managerUsername + '. Read .local/employees/' + employeeUsername + '.json to share the initial credentials privately.');

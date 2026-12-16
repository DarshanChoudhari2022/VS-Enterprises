import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { managerEmail } from '../src/managers.js';

const directory = new URL('../.local/', import.meta.url);
const file = new URL('manager-credentials.json', directory);
await mkdir(directory, { recursive: true });

try {
  const accounts = Array.from({ length: 5 }, (_, index) => {
    const name = 'Manager ' + (index + 1);
    const username = 'manager' + String(index + 1).padStart(2, '0');
    return { name, username, email: managerEmail(username), password: randomBytes(24).toString('base64url') };
  });
  await writeFile(file, JSON.stringify(accounts, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Created five manager credentials in .local/manager-credentials.json');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Using existing credentials from .local/manager-credentials.json');
}

if (process.argv.includes('--provision')) {
  const { SUPABASE_URL, SUPABASE_SERVER_KEY } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVER_KEY) {
    throw new Error('Set SUPABASE_URL and SUPABASE_SERVER_KEY for this terminal session.');
  }

  const { auth } = createClient(SUPABASE_URL, SUPABASE_SERVER_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const accounts = JSON.parse(await readFile(file, 'utf8'));
  const pending = new Map(accounts.map((account) => [account.email, account]));

  for (let page = 1; ; page += 1) {
    const { data, error } = await auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error(error.message);
    for (const user of data.users) {
      const account = pending.get(user.email);
      if (!account) continue;
      if (user.app_metadata?.vs_manager !== true) {
        throw new Error(account.username + ' is already in use by an account without manager access.');
      }
      pending.delete(account.email);
      console.log(account.username + ' already exists. Its current password is preserved.');
    }
    if (data.users.length < 100) break;
  }

  for (const account of pending.values()) {
    const { error } = await auth.admin.createUser({
      email: account.email,
      password: account.password,
      email_confirm: true,
      app_metadata: { vs_manager: true },
      user_metadata: { name: account.name },
    });
    if (error) throw new Error(account.username + ': ' + error.message);
    console.log(account.username + ' provisioned');
  }
}

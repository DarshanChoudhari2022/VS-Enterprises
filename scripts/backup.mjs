import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY before running backup.');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
const day = new Date().toISOString().slice(0, 10);
const outDir = path.resolve('.local', 'backups', day);
fs.mkdirSync(outDir, { recursive: true });

const tables = ['employee_profiles', 'field_records', 'shift_settings', 'geofences', 'attendance_change_requests', 'inventory_items', 'salary_configs'];
const snapshot = { exportedAt: new Date().toISOString(), tables: {} };

for (const table of tables) {
  const { data, error } = await supabase.from(table).select('*');
  if (error) console.warn(`Skipping ${table}: ${error.message}`);
  else snapshot.tables[table] = data;
}

const jsonPath = path.join(outDir, `data-${day}.json`);
fs.writeFileSync(jsonPath, JSON.stringify(snapshot, null, 2));
console.log(`Laptop backup written to ${jsonPath}`);

// Also upload snapshot to cloud backup bucket if available
await supabase.storage.createBucket('backups', { public: false }).catch(() => {});
const { error: uploadErr } = await supabase.storage.from('backups').upload(`daily/data-${day}.json`, fs.readFileSync(jsonPath), {
  contentType: 'application/json',
  upsert: true,
});
if (uploadErr) console.warn(`Cloud backup upload skipped: ${uploadErr.message}`);
else console.log(`Cloud backup uploaded to backups/daily/data-${day}.json`);

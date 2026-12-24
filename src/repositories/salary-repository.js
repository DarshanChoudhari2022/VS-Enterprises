import { createStore, set, values } from 'idb-keyval';
import { mode, supabase } from '../repository.js';

const demoSalary = createStore('vs-enterprises-v2', 'salary-configs');

export async function listSalaryConfigs() {
  if (mode !== 'cloud') {
    return values(demoSalary);
  }
  const { data, error } = await supabase.from('salary_configs').select('*');
  if (error) throw error;
  return data || [];
}

export async function saveSalaryConfig(employeeId, monthlySalaryPaise, otHourlyPaise) {
  const row = {
    employee_id: employeeId,
    monthly_salary_paise: Math.max(0, Math.round(Number(monthlySalaryPaise || 0))),
    ot_hourly_paise: Math.max(0, Math.round(Number(otHourlyPaise || 0))),
    updated_at: new Date().toISOString(),
  };
  if (mode !== 'cloud') {
    await set(employeeId, row, demoSalary);
    return row;
  }
  const { data, error } = await supabase.from('salary_configs').upsert(row).select().single();
  if (error) throw error;
  return data;
}

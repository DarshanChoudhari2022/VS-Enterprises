import { createStore, del, set, values } from 'idb-keyval';
import { mode, supabase } from '../repository.js';

const demoInventory = createStore('vs-enterprises-v2', 'inventory');

export async function listInventory() {
  if (mode !== 'cloud') {
    return values(demoInventory);
  }
  const { data, error } = await supabase.from('inventory_items').select('*').order('name');
  if (error) throw error;
  return data || [];
}

export async function upsertInventoryItem(item) {
  const row = {
    id: item.id || crypto.randomUUID(),
    name: String(item.name || '').trim(),
    category: String(item.category || 'General').trim() || 'General',
    quantity: Number(item.quantity || 0),
    unit: String(item.unit || 'pcs').trim() || 'pcs',
    min_stock: Number(item.min_stock || 0),
    assigned_to: String(item.assigned_to || '').trim() || null,
    notes: String(item.notes || '').trim() || null,
    updated_at: new Date().toISOString(),
  };
  if (!row.name) throw new Error('Enter an item name.');
  if (mode !== 'cloud') {
    await set(row.id, row, demoInventory);
    return row;
  }
  const { data, error } = await supabase.from('inventory_items').upsert(row).select().single();
  if (error) throw error;
  return data;
}

export async function deleteInventoryItem(id) {
  if (mode !== 'cloud') {
    await del(id, demoInventory);
    return;
  }
  const { error } = await supabase.from('inventory_items').delete().eq('id', id);
  if (error) throw error;
}

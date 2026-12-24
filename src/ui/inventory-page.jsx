import React, { useEffect, useState } from 'react';
import { Package, Plus, Trash2 } from 'lucide-react';
import { ErrorNote } from '../forms.jsx';
import { deleteInventoryItem, listInventory, upsertInventoryItem } from '../repositories/inventory-repository.js';

const blankItem = { id: '', name: '', category: 'Electrical', quantity: 0, unit: 'pcs', min_stock: 5, assigned_to: '', notes: '' };

export function InventoryPage() {
  const [items, setItems] = useState([]);
  const [form, setForm] = useState(blankItem);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reload() {
    try {
      setItems(await listInventory());
    } catch (err) {
      setError(err.message || 'Could not load inventory.');
    }
  }

  useEffect(() => { reload(); }, []);

  async function handleSave(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await upsertInventoryItem(form);
      setForm(blankItem);
      await reload();
    } catch (err) {
      setError(err.message || 'Could not save item.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id) {
    setBusy(true);
    try {
      await deleteInventoryItem(id);
      await reload();
    } catch (err) {
      setError(err.message || 'Could not delete item.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="v2-admin-panels">
    <form className="form-card" onSubmit={handleSave}>
      <div className="section-heading"><h2><Package size={19} /> {form.id ? 'Edit Inventory Item' : 'Add Inventory Item'}</h2></div>
      <fieldset disabled={busy}>
        <div className="two-col-fields">
          <label className="field"><span>Item name</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. 1-Phase Meter" required /></label>
          <label className="field"><span>Category</span>
            <input value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="e.g. Cable / Meter" /></label>
        </div>
        <div className="two-col-fields">
          <label className="field"><span>Quantity</span>
            <input type="number" step="0.01" min="0" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} required /></label>
          <label className="field"><span>Unit</span>
            <input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="pcs / meters / box" /></label>
          <label className="field"><span>Min stock alert</span>
            <input type="number" step="0.01" min="0" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} /></label>
        </div>
        <label className="field"><span>Assigned to / Site <small>Optional</small></span>
          <input value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })} placeholder="Employee or site name" /></label>
        <ErrorNote>{error}</ErrorNote>
        <div className="button-row">
          <button className="primary"><Plus size={17} /> {form.id ? 'Update item' : 'Add item'}</button>
          {form.id && <button type="button" className="secondary" onClick={() => setForm(blankItem)}>Cancel edit</button>}
        </div>
      </fieldset>
    </form>

    <section className="form-card report-card">
      <h2>Current Stock ({items.length})</h2>
      {!items.length ? <p className="help">No inventory items added yet.</p> : (
        <div className="record-list">
          {items.map((item) => {
            const low = Number(item.quantity) <= Number(item.min_stock);
            return <div className="record-row" key={item.id} style={{ gridTemplateColumns: '1fr auto auto' }}>
              <div className="record-name" onClick={() => setForm({ ...blankItem, ...item })} style={{ cursor: 'pointer' }}>
                <strong>{item.name} {low && <span className="employee-highlight">Low stock</span>}</strong>
                <small>{item.category} · {item.quantity} {item.unit}{item.assigned_to ? ` · ${item.assigned_to}` : ''}</small>
              </div>
              <button type="button" className="secondary compact" onClick={() => setForm({ ...blankItem, ...item })}>Edit</button>
              <button type="button" className="secondary compact" aria-label="Delete" onClick={() => handleDelete(item.id)}><Trash2 size={15} /></button>
            </div>;
          })}
        </div>
      )}
    </section>
  </div>;
}

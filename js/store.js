// Everything lives in memory for speed, and every change is written to the phone's own
// database (IndexedDB) before the screen updates. "dirty" rows are waiting to be synced.
import { CATEGORIES, ACCOUNTS } from './defaults.js';
import { today, dueDates, occId, parse, addDays, isPlan, coverBills } from './logic.js';

export const TABLES = ['accounts', 'categories', 'transactions', 'recurring', 'goals', 'goal_entries', 'prefs'];
const SEED = '2000-01-01T00:00:00.000Z';       // default rows look "old", so your real edits always win
export const S = { ready: false, v: 0, partner: [], meta: {}, sync: { state: 'off', pending: 0 } };
for (const t of TABLES) S[t] = new Map();

let db = null, chan = null, saveHook = null, writes = 0;
const subs = new Set();
export const subscribe = f => (subs.add(f), () => subs.delete(f));
export const changed = () => { S.v++; cache.clear(); S.sync.pending = countDirty(); subs.forEach(f => f()); };
export const onSave = f => { saveHook = f; };
const countDirty = () => { let n = 0; for (const t of TABLES) for (const r of S[t].values()) if (r.dirty) n++; return n; };

export async function open({ memory = false } = {}) {
  if (!memory) {
    const { Dexie } = await import('../vendor/dexie.mjs');
    db = new Dexie('kanakku');
    db.version(1).stores({ ...Object.fromEntries(TABLES.map(t => [t, 'id'])), partner: '[user_id+id]', meta: 'k' });
    await db.open();
    if ('BroadcastChannel' in self) {
      chan = new BroadcastChannel('kanakku');
      // Another tab saved something. If this tab writes while reading, read again, so neither change is lost.
      chan.onmessage = async () => { for (let w = -1; w !== writes;) { w = writes; await load(() => w === writes); } changed(); };
    }
    navigator.storage?.persist?.().catch(() => {});
    await load();
  }
  // Default categories: add new ones, refresh those you never edited, leave yours alone
  await putRaw('categories', CATEGORIES.filter(c => { const e = S.categories.get(c.id); return !e || (Date.parse(e.edited_at) === Date.parse(SEED) && !e.deleted_at && Object.keys(c).some(k => (e[k] ?? null) !== (c[k] ?? null))); }).map(seed));
  if (!S.accounts.size) await putRaw('accounts', ACCOUNTS.map(seed));
  if (!S.prefs.size) await putRaw('prefs', [seed({ id: 'main', cap: null, people_from: null, mm_version: null, plan_income: null, plan_spend: null })]);
  S.ready = true;
  await postAuto();
  changed();
}
const seed = r => ({ ...r, edited_at: SEED, deleted_at: null, dirty: 1 });
async function load(ok = () => true) {
  const got = await Promise.all([...TABLES, 'partner', 'meta'].map(t => db[t].toArray()));
  if (!ok()) return;
  TABLES.forEach((t, i) => { S[t] = new Map(got[i].map(r => [r.id, r])); });
  S.partner = got[TABLES.length];
  S.meta = Object.fromEntries(got[TABLES.length + 1].map(m => [m.k, m.v]));
}

/** Write rows exactly as given (used by sync, import and seeding). */
export async function putRaw(table, rows) {
  if (!rows.length) return;
  writes++;
  for (const r of rows) S[table].set(r.id, r);          // memory first, so nothing can slip in between
  if (db) await db[table].bulkPut(rows);
  writes++;
}
export async function done() { chan?.postMessage(1); changed(); }

/** Save your own change. Several tables at once are saved together or not at all. */
export async function save(changes, { restoring = false } = {}) {
  const now = Date.now();
  const sets = Object.entries(changes).map(([t, rows]) => [t, [].concat(rows).map(r => {
    const old = S[t].get(r.id);
    const at = Math.max(now, old ? Date.parse(old.edited_at) + 1 : 0);   // a slow clock never loses to itself
    const row = { deleted_at: null, ...old, ...r, edited_at: new Date(at).toISOString(), dirty: 1 };
    delete row.bad; delete row.plan;                  // edited, so the server may accept it now; plan is worked out, never stored
    if (row.src === 'mm' && !restoring) row.src = 'mm-edited';
    if (t === 'transactions') row.cat_label = S.categories.get(row.category_id)?.name || null;
    return row;
  })]);
  const before = sets.map(([t, rows]) => rows.map(r => [t, r.id, S[t].get(r.id)])).flat();
  writes++;
  for (const [t, rows] of sets) for (const r of rows) S[t].set(r.id, r);
  try {
    if (db) await db.transaction('rw', sets.map(([t]) => db[t]), () => Promise.all(sets.map(([t, rows]) => db[t].bulkPut(rows))));
  } catch (e) {
    for (const [t, id, r] of before) r ? S[t].set(id, r) : S[t].delete(id);
    changed();
    throw new Error('Not saved: this device could not store it. Free some space and try again.');
  }
  writes++;
  await done(); saveHook?.();
  return sets[0][1];
}
export const remove = (table, id) => save({ [table]: { id, deleted_at: new Date().toISOString() } });
export async function setMeta(k, v, quiet = false) { S.meta[k] = v; writes++; if (db) await db.meta.put({ k, v }); writes++; if (!quiet) changed(); }
export async function setPartner(rows) {
  S.partner = rows; writes++;
  if (db) await db.transaction('rw', db.partner, async () => { await db.partner.clear(); await db.partner.bulkPut(rows); });
  writes++;
}
export async function eraseDevice() {
  if (db) { chan?.close(); await db.delete(); }
  try { localStorage.clear(); } catch {}
}
export const uid = () => crypto.randomUUID();

// ---- quick lookups, recalculated only when something changes
const cache = new Map();
const memo = (k, f) => { if (!cache.has(k)) cache.set(k, f()); return cache.get(k); };
const live = t => [...S[t].values()].filter(r => !r.deleted_at);
/** Names of planned costs, also finished ones. An entry marked with such a name belongs to that cost and stays outside the monthly limit. */
export const planNames = () => memo('plann', () => new Set([...S.recurring.values()].filter(r => r.kind === 'expense' && isPlan(r)).map(r => String(r.name).trim().toLowerCase())));
export const txns = () => memo('tx', () => { const p = planNames(); return live('transactions').map(t => p.size && t.kind === 'expense' && t.tag && p.has(t.tag.trim().toLowerCase()) ? { ...t, plan: true } : t).sort((a, b) => b.date.localeCompare(a.date) || b.edited_at.localeCompare(a.edited_at)); });
export const cats = () => memo('cat', () => new Map(live('categories').sort((a, b) => a.sort - b.sort).map(c => [c.id, c])));
export const accounts = () => memo('acc', () => live('accounts').sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)));
export const list = t => memo('l' + t, () => live(t).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || String(a.name || a.date).localeCompare(b.name || b.date)));
export const prefs = () => S.prefs.get('main') || {};
export { memo };

/** Marks entries as part of a planned cost. Imported ones stay linked to Money Manager. */
export async function markAs(ids, tag) {
  const now = new Date().toISOString(), rows = ids.map(id => S.transactions.get(id)).filter(Boolean).map(t => ({ ...t, tag, edited_at: now > t.edited_at ? now : t.edited_at, dirty: 1 }));
  if (rows.length) { await putRaw('transactions', rows); await done(); saveHook?.(); }
  return rows.length;
}
/** Bills covered by your own entries. Worked out from the entries each time, so correcting or deleting one corrects this too. */
const exists = id => { const t = S.transactions.get(id); return !!t && t.src !== 'matched'; };       // 'matched' marks come from version 5 and 6
export const covered = () => memo('cover', () => coverBills(list('recurring'), txns(), addDays(today(), 45), exists));
export const has = id => exists(id) || !!covered().get(id)?.done;
export const spentOn = id => covered().get(id)?.spent || 0;

/** Repeating entries marked "add automatically". The fixed id stops two devices adding the same one twice. */
export async function postAuto() {
  cache.clear();                                      // rows may have arrived without a redraw
  const rows = [];
  for (const r of live('recurring')) if (r.auto)
    for (const d of dueDates(r, today(), has)) rows.push(fromRule(r, d));
  if (rows.length) { await putRaw('transactions', rows); cache.clear(); }
  return rows.length;
}
export const fromRule = (r, d) => ({
  id: occId(r, d), kind: r.kind, amount: r.amount, date: d, account_id: r.account_id, to_account_id: r.to_account_id || null,
  category_id: r.category_id || null, cat_label: S.categories.get(r.category_id)?.name || null, person: r.person || null, tag: null,
  note: r.name, shared: !!r.shared, flag: null, src: null, edited_at: parse(d).toISOString(), deleted_at: null, dirty: 1,
});

// ---- backup
export function backup() {
  const out = { app: 'kanakku', format: 1, made: new Date().toISOString() };
  for (const t of TABLES) out[t] = [...S[t].values()].map(({ dirty, bad, ...r }) => r);
  return JSON.stringify(out);
}
/** Brings back rows from a backup. Entries added after the backup stay. Returns how many rows changed. */
export async function restore(text) {
  let d; try { d = JSON.parse(text); } catch { d = null; }
  if (d?.app !== 'kanakku') throw new Error('This is not a Kanakku backup file.');
  const skip = new Set(['edited_at', 'updated_at', 'dirty', 'user_id', 'bad']), ch = {};
  let n = 0;
  for (const t of TABLES) {
    const rows = (d[t] || []).filter(r => {
      if (!r || typeof r.id !== 'string') return false;
      const e = S[t].get(r.id);
      return !e ? !r.deleted_at : Object.keys(r).some(k => !skip.has(k) && (e[k] ?? null) !== (r[k] ?? null));
    });
    if (rows.length) { ch[t] = rows; n += rows.length; }
  }
  if (n) await save(ch, { restoring: true });       // imported entries stay linked to Money Manager
  return n;
}
const q = v => { let s = String(v ?? ''); if (/^[=+\-@\t]/.test(s) && typeof v !== 'number') s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function csv() {
  const a = id => S.accounts.get(id)?.name, c = cats();
  const rows = [['Date', 'Type', 'Amount', 'Category', 'Group', 'Need/Want', 'Account', 'To account', 'Person', 'For', 'Note', 'Shared']];
  for (const t of txns()) { const k = c.get(t.category_id); rows.push([t.date, t.kind, +t.amount, k?.name, k?.grp, k?.nature, a(t.account_id), a(t.to_account_id), t.person, t.tag, t.note, t.shared ? 'yes' : '']); }
  return '\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n');
}

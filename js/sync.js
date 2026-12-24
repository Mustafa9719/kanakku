// Sync with Supabase.
//   1. send     my waiting changes, in batches; a bad row is set aside, never blocks the rest
//   2. fetch    what changed on the server since last time
//   3. shared   the other member's shared entries
// Rules that keep two people and many devices safe:
//   * every row belongs to one person; the other can only read it, and only if it is shared
//   * the newest edit of a row wins, decided by the server, so the order of arrival does not matter
//   * sending the same change twice is harmless (fixed ids), so a lost reply can simply be retried
import { S, TABLES, putRaw, setPartner, setMeta, done, changed, onSave, postAuto } from './store.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

export const configured = /^https?:\/\//.test(SUPABASE_URL || '') && !!SUPABASE_KEY;
const PAGE = 500, POLL = 15000, FULL = 300000, OVERLAP = 120000, WAIT = 45000;
// Exactly the columns of schema.sql, with the value to use when one is missing.
const BASE = { id: null, edited_at: null, deleted_at: null };
const COLS = {
  accounts: { ...BASE, name: 'Account', type: 'bank', sort: 0, hidden: false },
  categories: { ...BASE, name: 'Category', icon: 'tag', grp: 'Other', nature: 'want', outside_cap: false, budget: null, sort: 0, hidden: false },
  transactions: { ...BASE, kind: 'expense', amount: 0, date: null, account_id: null, to_account_id: null, category_id: null, cat_label: null, person: null, tag: null, note: null, shared: false, flag: null, src: null },
  recurring: { ...BASE, name: 'Bill', kind: 'expense', amount: 0, account_id: null, to_account_id: null, category_id: null, person: null, freq: 'monthly', start: null, auto: false, shared: false },
  goals: { ...BASE, name: 'Goal', target: 0, by_date: null, sort: 0 },
  goal_entries: { ...BASE, goal_id: null, amount: 0, date: null, note: null },
  prefs: { ...BASE, cap: null, people_from: null, mm_version: null, plan_income: null, plan_spend: null },
};
const wire = (t, r, me) => { const o = { user_id: me }; for (const k in COLS[t]) o[k] = r[k] ?? COLS[t][k]; return o; };

let sb = null, running = null, again = false, timer = 0, lastFull = 0, lastHead = '', failed = 0;
const status = (state, error = '') => { if (S.sync.state === state && S.sync.error === error) return; S.sync = { ...S.sync, state, error }; changed(); };

export async function start() {
  if (!configured) return;
  try {
    await new Promise((ok, bad) => {
      if (self.supabase) return ok();
      const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = bad; document.head.append(s);
    });
    // Give up on a hanging connection, so the next try can start
    const fetch_ = (u, o = {}) => fetch(u, { ...o, signal: o.signal ? AbortSignal.any([o.signal, AbortSignal.timeout(WAIT)]) : AbortSignal.timeout(WAIT) });
    sb = self.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { detectSessionInUrl: false, storageKey: 'kanakku-auth' }, global: { fetch: fetch_ } });
  } catch { return status('error', 'Sync could not start. Close the app and open it again.'); }
  status(S.meta.user && !S.meta.signedout ? 'idle' : 'signedout');
  onSave(() => soon(800));
  addEventListener('online', () => soon(200));
  addEventListener('offline', () => S.meta.user && !S.meta.signedout && status('offline'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(200); });
  setInterval(() => { if (!document.hidden && !timer && (!failed || Date.now() - failed > 60000)) soon(0); }, POLL);
  soon(0);
}
export const soon = ms => { clearTimeout(timer); timer = setTimeout(() => { timer = 0; sync(); }, ms); };

export async function signIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'Wrong email or password.' : lost(error) ? 'Could not reach the server. Check your internet and try again.' : error.message);
  const u = data.user;
  if (S.meta.user && S.meta.user.id !== u.id) {
    await sb.auth.signOut({ scope: 'local' });
    throw new Error(`This device holds the entries of ${S.meta.user.email}. Erase this device first, then sign in.`);
  }
  await setMeta('user', { id: u.id, email: u.email });
  await setMeta('signedout', false);
  lastFull = 0; soon(0);
}
export async function signOut() {
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  await setMeta('signedout', true); status('signedout');
}

/** full = look at everything, even if the quick check says nothing changed. */
export function sync(full = false) {
  if (full) lastFull = 0;
  if (!sb || !S.meta.user || S.meta.signedout) return Promise.resolve();
  if (running) { again = true; return running; }
  if (!navigator.onLine) { status('offline'); return Promise.resolve(); }
  const go = lock => {
    if (lock === null) { soon(4000); return; }                 // another open tab is syncing right now
    return run().then(() => { failed = 0; }, e => { failed = Date.now(); status(navigator.onLine ? 'error' : 'offline', explain(e)); });
  };
  running = (navigator.locks ? navigator.locks.request('kanakku-sync', { ifAvailable: true }, go) : Promise.resolve(go()))
    .finally(() => { running = null; if (again) { again = false; soon(200); } });
  return running;
}
const lost = e => /fetch|network|load failed|timed? ?out|abort/i.test(`${e?.name} ${e?.message || e}`) || e?.status === 0 || e?.status >= 502;
function explain(e) {
  const c = e?.code;
  if (lost(e)) return 'Could not reach the server. Your entries are safe on this device and will sync later.';
  if (c === '42P01' || c === 'PGRST205') return 'The database tables are missing. Run schema.sql in Supabase.';
  if (c === '42703' || c === 'PGRST204') return 'The database needs an update. Run the newest schema.sql in Supabase.';
  if (c === '42501') return 'This login has no access yet. The owner of the database must add it to the members list (last step of schema.sql). Your entries stay on this device until then.';
  return e?.message || String(e);
}
const ask = async q => { const { data, error } = await q; if (error) throw error; return data; };

async function run() {
  const { data: { session }, error } = await sb.auth.getSession();
  if (error && lost(error)) throw error;                       // no connection is not the same as signed out
  if (!session) return status(navigator.onLine ? 'signedout' : 'offline');
  const me = session.user.id;
  if (me !== S.meta.user.id) return status('signedout');

  const waiting = TABLES.some(t => [...S[t].values()].some(r => r.dirty && !r.bad));
  const head = await quick();
  if (!waiting && head && head === lastHead && Date.now() - lastFull < FULL) { status('idle'); return; }
  status('syncing');
  const members = await ask(sb.from('members').select('user_id,name'));
  if (!members.length) throw { code: '42501' };
  if (JSON.stringify(S.meta.members) !== JSON.stringify(members)) await setMeta('members', members, true);

  for (const t of TABLES) await send(t, me);
  for (const t of TABLES) await fetchNew(t, me);
  await fetchShared(me);
  lastHead = waiting ? '' : head || '';                         // after sending, look once more next time
  lastFull = Date.now();
  await setMeta('synced', Date.now(), true);
  if (await postAuto()) soon(500);                              // a repeating bill arrived from another device
  S.sync = { state: 'idle', error: '' };
  await done();
}
/** One tiny question: "did anything change?" Older databases don't have it, then we always look. */
async function quick() {
  const { data, error } = await sb.rpc('sync_state');
  if (error) { if (lost(error)) throw error; return null; }
  return JSON.stringify(data);
}

async function send(t, me) {
  const rows = [...S[t].values()].filter(r => r.dirty && !r.bad);
  for (let i = 0; i < rows.length; i += 400) await push(t, me, rows.slice(i, i + 400));
}
async function push(t, me, part) {
  const { data, error } = await sb.from(t).upsert(part.map(r => wire(t, r, me)), { onConflict: 'user_id,id' }).select('id,edited_at,updated_at');
  if (error) {
    if (!/^(22|23)/.test(error.code || '')) throw error;        // not about the data itself
    if (part.length > 1) { const h = part.length >> 1; await push(t, me, part.slice(0, h)); return push(t, me, part.slice(h)); }
    const now = S[t].get(part[0].id);                           // this one row is refused: keep it here, let the others through
    if (now.edited_at === part[0].edited_at) await putRaw(t, [{ ...now, bad: error.message }]);
    return;
  }
  const got = new Map(data.map(r => [r.id, r])), same = r => S[t].get(r.id)?.edited_at === r.edited_at;   // not edited again meanwhile
  await putRaw(t, part.filter(r => got.has(r.id) && same(r)).map(r => ({ ...r, ...got.get(r.id), dirty: 0 })));
  // Rows the server did not take: another device has a newer edit. Bring that one here.
  const older = part.filter(r => !got.has(r.id));
  for (let i = 0; i < older.length; i += 80) {
    const ids = older.slice(i, i + 80), win = await ask(sb.from(t).select('*').eq('user_id', me).in('id', ids.map(r => r.id)));
    const was = new Map(ids.map(r => [r.id, r]));
    await putRaw(t, win.filter(w => same(was.get(w.id))).map(({ user_id, ...w }) => ({ ...w, dirty: 0 })));
  }
}

async function fetchNew(t, me) {
  const key = 'pull:' + t, from = S.meta[key];
  let newest = from || '', at = from ? new Date(Date.parse(from) - OVERLAP).toISOString() : '1970-01-01T00:00:00Z', id = '';
  for (;;) {
    // Continue after the last row seen, not after a number of rows: rows that move meanwhile can't be skipped
    let q = sb.from(t).select('*').eq('user_id', me);
    q = id ? q.or(`updated_at.gt."${at}",and(updated_at.eq."${at}",id.gt."${id.replace(/["\\]/g, '\\$&')}")`) : q.gte('updated_at', at);
    const rows = await ask(q.order('updated_at').order('id').limit(PAGE)), take = [];
    for (const { user_id, ...r } of rows) {
      if (r.updated_at > newest) newest = r.updated_at;
      const mine = S[t].get(r.id);
      if (mine && mine.updated_at === r.updated_at) continue;
      if (mine?.dirty && Date.parse(mine.edited_at) > Date.parse(r.edited_at)) continue;      // my newer edit is still waiting
      take.push({ ...r, dirty: 0 });
    }
    await putRaw(t, take);
    if (rows.length < PAGE) break;
    ({ updated_at: at, id } = rows[rows.length - 1]);
  }
  if (newest && newest !== from) await setMeta(key, newest, true);
}
/** Always the full list, so an entry that was un-shared or deleted disappears here too. */
async function fetchShared(me) {
  const all = []; let id = '';
  for (;;) {
    let q = sb.from('transactions').select('*').eq('shared', true).is('deleted_at', null).neq('user_id', me);
    if (id) q = q.gt('id', id);
    const rows = await ask(q.order('id').limit(PAGE));
    all.push(...rows);
    if (rows.length < PAGE) break;
    id = rows[rows.length - 1].id;
  }
  await setPartner(all);
}

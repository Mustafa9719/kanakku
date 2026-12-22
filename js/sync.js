// Sync with Supabase. Order: 1) send my waiting changes, 2) fetch what is new, 3) refresh shared entries.
import { S, TABLES, putRaw, setPartner, setMeta, done, changed, onSave } from './store.js';
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';

export const configured = /^https?:\/\//.test(SUPABASE_URL || '') && !!SUPABASE_KEY;
let sb = null, running = null, again = false, timer = 0;
const status = (state, error = '') => { S.sync = { ...S.sync, state, error }; changed(); };

export async function start() {
  if (!configured) return;
  try {
    await new Promise((ok, bad) => {
      if (self.supabase) return ok();
      const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = bad; document.head.append(s);
    });
    sb = self.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { detectSessionInUrl: false, storageKey: 'kanakku-auth' } });
  } catch { return status('error', 'Sync could not start. Close the app and open it again.'); }
  status(S.meta.user && !S.meta.signedout ? 'idle' : 'signedout');
  onSave(() => soon(1200));
  addEventListener('online', () => soon(200));
  addEventListener('offline', () => S.meta.user && status('offline'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) soon(200); });
  setInterval(() => { if (!document.hidden) soon(0); }, 60000);
  soon(0);
}
export const soon = ms => { clearTimeout(timer); timer = setTimeout(sync, ms); };

export async function signIn(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error(/invalid/i.test(error.message) ? 'Wrong email or password.' : /fetch|network/i.test(error.message) ? 'No internet. Try again when you are online.' : error.message);
  const u = data.user;
  if (S.meta.user && S.meta.user.id !== u.id) {
    await sb.auth.signOut({ scope: 'local' });
    throw new Error(`This device holds the entries of ${S.meta.user.email}. Erase this device first, then sign in.`);
  }
  await setMeta('user', { id: u.id, email: u.email });
  await setMeta('signedout', false);
  soon(0);
}
export async function signOut() {
  await sb.auth.signOut({ scope: 'local' }).catch(() => {});
  await setMeta('signedout', true); status('signedout');
}

export function sync() {
  if (!sb || !S.meta.user || S.meta.signedout) return Promise.resolve();
  if (running) { again = true; return running; }
  if (!navigator.onLine) { status('offline'); return Promise.resolve(); }
  const go = () => run().catch(e => status(navigator.onLine ? 'error' : 'offline', explain(e)));
  // One tab at a time
  running = (navigator.locks ? navigator.locks.request('kanakku-sync', go) : go()).finally(() => { running = null; if (again) { again = false; soon(300); } });
  return running;
}
function explain(e) {
  const m = e?.message || String(e);
  if (/fetch|network|load failed/i.test(m)) return 'Could not reach the server. Your entries are safe on this device and will sync later.';
  if (e?.code === '42P01' || e?.code === 'PGRST205') return 'The database tables are missing. Run schema.sql in Supabase.';
  if (e?.code === '42501') return 'Your login is not in the members list. Run the last step of schema.sql.';
  return m;
}

async function run() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return navigator.onLine ? status('signedout') : status('offline');
  if (session.user.id !== S.meta.user.id) return status('signedout');
  status('syncing');
  const me = session.user.id;
  const mem = await sb.from('members').select('user_id,name');
  if (mem.error) throw mem.error;
  if (!mem.data.length) throw { code: '42501' };
  if (JSON.stringify(S.meta.members) !== JSON.stringify(mem.data)) await setMeta('members', mem.data);

  for (const t of TABLES) {                                   // 1. send
    const dirty = [...S[t].values()].filter(r => r.dirty);
    for (let i = 0; i < dirty.length; i += 400) {
      const part = dirty.slice(i, i + 400);
      const { error } = await sb.from(t).upsert(part.map(({ dirty, updated_at, ...r }) => ({ ...r, user_id: me })), { onConflict: 'user_id,id' });
      if (error) throw error;
      // Clear "waiting" only if the row was not edited again while it was being sent
      await putRaw(t, part.filter(r => S[t].get(r.id) === r).map(r => ({ ...r, dirty: 0 })));
    }
  }
  for (const t of TABLES) {                                   // 2. fetch
    const key = 'pull:' + t, from = S.meta[key];
    const since = from ? new Date(Date.parse(from) - 120000).toISOString() : '1970-01-01';   // small overlap, so nothing slips through
    let newest = from || '';
    await pages(() => sb.from(t).select('*').eq('user_id', me).gte('updated_at', since).order('updated_at').order('id'), async rows => {
      const take = [];
      for (const { user_id, ...r } of rows) {
        if (r.updated_at > newest) newest = r.updated_at;
        const mine = S[t].get(r.id);
        if (mine && mine.updated_at === r.updated_at) continue;
        if (mine?.dirty && Date.parse(mine.edited_at) > Date.parse(r.edited_at)) continue;    // my newer edit is still waiting
        take.push({ ...r, dirty: 0 });
      }
      await putRaw(t, take);
    });
    if (newest && newest !== from) await setMeta(key, newest);
  }
  const shared = [];                                          // 3. shared by the other member (always the full list,
  await pages(() => sb.from('transactions').select('*').eq('shared', true).is('deleted_at', null).neq('user_id', me).order('date', { ascending: false }).order('id'),
    rows => { shared.push(...rows); });                       //    so an un-shared or deleted entry disappears here too)
  await setPartner(shared);
  await setMeta('synced', Date.now());
  S.sync = { state: 'idle', error: '' };
  await done();
}
async function pages(query, use) {
  for (let i = 0; ; i += 1000) {
    const { data, error } = await query().range(i, i + 999);
    if (error) throw error;
    await use(data);
    if (data.length < 1000) return;
  }
}

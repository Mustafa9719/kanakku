// A stand-in for Supabase that runs the real schema.sql in an in-memory PostgreSQL,
// so tests use the real privacy rules, triggers and constraints. Nothing leaves this process.
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
export const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', U3 = '33333333-3333-3333-3333-333333333333';
const BOOT = `create role anon; create role authenticated; create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;
  insert into auth.users values ('${U1}', 'u1@x.com'), ('${U2}', 'u2@x.com'), ('${U3}', 'u3@x.com');`;
const id = s => '"' + s.replace(/"/g, '') + '"';

export async function server({ schema } = {}) {
  const pg = new PGlite(), sql = schema || fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await pg.exec(BOOT); await pg.exec(sql);
  await pg.exec(`insert into public.members (user_id, name) values ('${U1}', 'One'), ('${U2}', 'Two')`); if (/family text/.test(sql)) await pg.exec(`update public.members set family = 'home'`);
  const st = { pg, down: false, loseReply: 0, lag: 0, calls: 0, sql: async (q, p) => (await pg.query(q, p)).rows };
  const as = (uid, q, p) => pg.transaction(async tx => {
    await tx.query(`select set_config('test.uid', $1, true)`, [uid]); await tx.exec('set local role authenticated');
    return (await tx.query(q, p)).rows;
  });
  async function rest(uid, method, name, params, body) {
    if (name === 'rpc') return (await as(uid, 'select public.sync_state() r'))[0].r;
    const cols = (params.get('select') || '*') === '*' ? 'x.*' : params.get('select').split(',').map(c => 'x.' + id(c)).join(',');
    if (method === 'POST') {
      const c = Object.keys(body[0]).map(id), set = c.filter(k => k !== '"id"' && k !== '"user_id"').map(k => `${k}=excluded.${k}`);
      const rows = await as(uid, `with x as (insert into public.${id(name)} (${c}) select ${c} from json_populate_recordset(null::public.${id(name)}, $1::json)
        on conflict (user_id, id) do update set ${set} returning *) select coalesce(json_agg(row_to_json(y)), '[]') r from (select ${cols} from x) y`, [JSON.stringify(body)]);
      return rows[0].r;
    }
    const w = [], v = [], put = x => '$' + v.push(x);
    for (const [k, raw] of params) {
      if (['select', 'order', 'limit', 'offset', 'columns', 'on_conflict'].includes(k)) continue;
      if (k === 'or') { const m = raw.match(/^\(updated_at\.gt\."(.+?)",and\(updated_at\.eq\."(.+?)",id\.gt\."(.+)"\)\)$/); w.push(`(updated_at > ${put(m[1])}::timestamptz or (updated_at = ${put(m[2])}::timestamptz and id > ${put(m[3])}))`); continue; }
      const i = raw.indexOf('.'), op = raw.slice(0, i), val = raw.slice(i + 1);
      if (op === 'is') w.push(`${id(k)} is null`);
      else if (op === 'in') w.push(`${id(k)} = any(${put(val.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '')))})`);
      else w.push(`${id(k)} ${{ eq: '=', neq: '<>', gte: '>=', gt: '>' }[op]} ${put(val)}`);
    }
    const order = params.get('order') ? ' order by ' + params.get('order').split(',').map(o => id(o.split('.')[0])).join(',') : '';
    const lim = Math.min(1000, +(params.get('limit') || 1000));
    return (await as(uid, `select coalesce(json_agg(row_to_json(y)), '[]') r from (select ${cols} from public.${id(name)} x ${w.length ? 'where ' + w.join(' and ') : ''}${order} limit ${lim}) y`, v))[0].r;
  }
  st.attach = async ctx => {
    await ctx.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL='https://demo.supabase.co';export const SUPABASE_KEY='test';` }));
    await ctx.route('https://demo.supabase.co/**', async r => {
      const q = r.request(), u = new URL(q.url()), headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
      const json = (b, s = 200) => r.fulfill({ status: s, headers, contentType: 'application/json', body: JSON.stringify(b) }).catch(() => {});
      if (st.down) return r.abort().catch(() => {});
      if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers }).catch(() => {});
      if (u.pathname.includes('/auth/')) {
        if (u.pathname.endsWith('logout')) return json({});
        const b = q.postDataJSON(), uid = { 'u1@x.com': U1, 'u2@x.com': U2, 'u3@x.com': U3 }[b.email];
        if (!uid || b.password !== 'pw') return json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
        return json({ access_token: 'token-' + uid, token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, refresh_token: 'r', user: { id: uid, email: b.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } });
      }
      st.calls++;
      const uid = q.headers().authorization?.slice(-36), name = u.pathname.split('/')[3];
      try {
        if (st.lag) await new Promise(ok => setTimeout(ok, Math.random() * st.lag));
        const out = await rest(uid, name === 'rpc' ? 'GET' : q.method(), name, u.searchParams, q.method() === 'POST' ? q.postDataJSON() : null);
        if (Math.random() < st.loseReply) return r.abort().catch(() => {});          // saved, but the phone never hears back
        return json(out);
      } catch (e) { return json({ code: e.code, message: e.message }, e.code === '42501' ? 403 : e.code === '42883' ? 404 : 400); }
    });
  };
  return st;
}

// Checks schema.sql in a temporary in-memory PostgreSQL: privacy rules, newest-edit-wins, views.
// Run: node tests/schema.test.mjs   (needs: npm i -D @electric-sql/pglite)
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs'; import assert from 'assert/strict';
const db = new PGlite(), sql = fs.readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
await db.exec(`create role anon; create role authenticated; create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated;`);
await db.exec(sql); await db.exec(sql);                                    // safe to run twice
const [A, B, X] = ['1', '2', '3'].map(n => `${n.repeat(8)}-1111-1111-1111-111111111111`);
await db.exec(`insert into auth.users values ('${A}','a'),('${B}','b'),('${X}','x'); insert into public.members (user_id, name, family) values ('${A}','A','Home '),('${B}','B','home')`);
const as = async (uid, q, role = 'authenticated') => { await db.exec(`select set_config('test.uid','${uid}',false); set role ${role}`); try { return (await db.query(q)).rows; } finally { await db.exec('reset role'); } };
const put = (u, id, amt, at, x = {}) => as(u, `insert into transactions (user_id,id,kind,amount,date,category_id,shared,edited_at) values ('${x.owner || u}','${id}','expense',${amt},'2026-12-01',${x.cat ? `'${x.cat}'` : 'null'},${!!x.shared},'${at}')
  on conflict (user_id,id) do update set amount=excluded.amount, shared=excluded.shared, edited_at=excluded.edited_at`);
await put(A, 't1', 100, '2026-12-01T10:00Z'); await put(A, 't2', 50, '2026-12-01T10:00Z', { shared: true });
assert.equal((await as(A, 'select * from transactions')).length, 2);
assert.deepEqual((await as(B, 'select id from transactions')).map(r => r.id), ['t2'], 'partner sees only shared');
await as(B, `update transactions set amount=1`);
assert.equal(+(await as(A, `select amount from transactions where id='t2'`))[0].amount, 50, 'partner cannot change it');
await assert.rejects(put(B, 'bad', 1, '2026-12-01T10:00Z', { owner: A }), /row-level security/);
await assert.rejects(put(X, 'x', 1, '2026-12-01T10:00Z'), /row-level security/, 'a stranger with a login cannot write');
assert.equal((await as(X, 'select * from transactions')).length, 0); assert.equal((await as(X, 'select * from members')).length, 0);
for (const t of ['transactions', 'members', 'prefs', 'v_monthly']) await assert.rejects(as('', `select * from ${t}`, 'anon'), /permission denied/);
await assert.rejects(as(A, 'delete from transactions'), /permission denied/); await assert.rejects(as(A, `insert into members values ('${X}','x')`), /permission denied/);
await put(A, 't1', 200, '2026-12-01T12:00Z'); await put(A, 't1', 999, '2026-12-01T11:00Z');
assert.equal(+(await as(A, `select amount from transactions where id='t1'`))[0].amount, 200, 'newest edit wins');
await put(A, 't3', 5, '2099-01-01T00:00Z');
assert.ok(new Date((await as(A, `select edited_at from transactions where id='t3'`))[0].edited_at) < new Date(Date.now() + 6e4), 'wrong clock corrected');
await as(A, `insert into categories (user_id,id,name,nature,outside_cap,edited_at) values ('${A}','rent','Rent','need',true,now())`);
await put(A, 'r', 9000, '2026-12-02T10:00Z', { cat: 'rent' });
const v = (await as(A, 'select * from v_monthly'))[0]; assert.equal(+v.spent, 9255); assert.equal(+v.inside_limit, 255); assert.equal(+v.needs, 9000);

// a friend: a member, but not in the family. Neither side may see anything of the other, not even the name
await db.exec(`insert into public.members (user_id, name) values ('${X}','Friend')`);
await put(X, 'f1', 700, '2026-12-01T10:00Z', { shared: true }); await put(X, 'f2', 300, '2026-12-01T10:00Z');
for (const [t, c] of [['accounts', "'a','X'"], ['goals', "'g','X'"]]) for (const u of [A, X]) await as(u, `insert into ${t} (id,name,edited_at) values (${c},now())`);
await as(A, `insert into goal_entries (id,goal_id,amount,date,edited_at) values ('ge','g',5,'2026-12-01',now())`); await as(A, `insert into prefs (cap,edited_at) values (40000,now())`); await as(A, `insert into recurring (id,name,kind,amount,freq,start,shared,edited_at) values ('b','Bill','expense',5,'monthly','2026-12-01',true,now())`);
for (const t of ['accounts', 'categories', 'transactions', 'recurring', 'goals', 'goal_entries', 'prefs', 'members', 'v_spending', 'v_monthly', 'v_balances']) {
  assert.ok((await as(X, `select user_id from ${t}`)).every(r => r.user_id === X), `friend sees only his own ${t}`);
  for (const u of [A, B]) assert.ok((await as(u, `select user_id from ${t}`)).every(r => r.user_id !== X), `the family sees nothing of the friend in ${t}`);
}
assert.equal((await as(X, 'select * from transactions')).length, 2); assert.deepEqual((await as(X, 'select name from members')).map(r => r.name), ['Friend']); assert.equal((await as(A, 'select * from members')).length, 2);
const state = (await as(X, 'select sync_state() s'))[0].s; assert.equal(state.shared[0], 0); assert.equal(state.members, 1);
await as(X, `update transactions set amount=1`); assert.equal(+(await as(A, `select amount from transactions where id='t2'`))[0].amount, 50); await assert.rejects(put(X, 'bad', 1, '2026-12-01T10:00Z', { owner: A }), /row-level security/); await assert.rejects(as(X, 'select * from entry_history'), /permission denied/); await assert.rejects(as(X, `update members set family='home'`), /permission denied/, 'nobody can join a family by himself');
await db.exec(`update public.members set family = '  ' where user_id in ('${A}','${X}')`); assert.equal((await as(X, 'select * from members')).length, 1, 'two empty family words are not one family');
await db.exec(`update public.members set family = 'home' where user_id = '${A}'; delete from public.members where user_id = '${X}'`); assert.equal((await as(X, 'select * from transactions')).length, 0, 'access can be taken away');
console.log('schema: all checks passed');

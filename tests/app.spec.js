import { test, expect } from '@playwright/test';
import fs from 'fs';

const add = async (page, amount, cat, note) => {
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.fill('#amount', String(amount));
  if (note) await page.fill('#note', note);
  if (cat) { if (!(await page.getByRole('button', { name: cat, exact: true }).count())) await page.getByRole('button', { name: 'Show all' }).click(); await page.getByRole('button', { name: cat, exact: true }).click(); }
  await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
};
const noSync = c => c.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL='';export const SUPABASE_KEY='';` }));   // tests never touch the real database
test.beforeEach(async ({ page, context }) => { await noSync(context); page.on('pageerror', e => { throw e; }); });

test('add, edit, delete, undo, and keep after reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Set a monthly limit' }).click(); await page.fill('#amount', '40,000'); await page.getByRole('button', { name: 'Save limit' }).click();
  await add(page, 250.5, 'Groceries', 'Corner shop');
  await expect(page.locator('.hero .big')).toHaveText('₹39,750');
  await add(page, 9000, 'Rent');                                     // rent stays outside the limit
  await expect(page.locator('.hero .big')).toHaveText('₹39,750');
  await page.reload();
  await expect(page.locator('.hero .big')).toHaveText('₹39,750');
  await page.getByRole('button', { name: /Corner shop/ }).click(); await page.fill('#amount', '300'); await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.locator('.hero .big')).toHaveText('₹39,700');
  await page.getByRole('button', { name: /Corner shop/ }).click(); await page.getByRole('button', { name: 'Delete entry' }).click();
  await expect(page.locator('.hero .big')).toHaveText('₹40,000');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.hero .big')).toHaveText('₹39,700');
});
test('a known note picks its category; bad input is refused', async ({ page }) => {
  await page.goto('/'); await add(page, 80, 'Fuel', 'HP pump');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Save entry' }).click(); await expect(page.getByRole('alert')).toHaveText('Enter an amount above zero.');
  await page.fill('#amount', '12abc'); await page.getByRole('button', { name: 'Save entry' }).click(); await expect(page.getByRole('alert')).toBeVisible();
  await page.fill('#amount', '60'); await page.getByRole('button', { name: 'Save entry' }).click(); await expect(page.getByRole('alert')).toHaveText('Pick a category.');
  await page.fill('#note', 'hp PUMP'); await expect(page.getByRole('button', { name: 'Fuel', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toHaveCount(0);
});
test('phone Back button closes the form, then goes back a page', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0); await expect(page.getByRole('heading', { name: 'More' })).toBeVisible();
  await page.goBack(); await expect(page.locator('.hero')).toBeVisible();
});
test('bills, transfers, people, goals, account correction', async ({ page }) => {
  await page.goto('/#bills'); await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.fill('#bname', 'House rent'); await page.fill('#bamount', '9000'); await page.selectOption('#bcat', 'rent'); await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Home', exact: true }).click(); await page.getByRole('button', { name: 'Paid', exact: true }).click();
  await expect(page.getByText('Due soon')).toHaveCount(0); await expect(page.getByRole('button', { name: /House rent/ })).toBeVisible();
  await page.goto('/#accounts'); await page.getByRole('button', { name: /Bank account/ }).click(); await page.fill('#bal', '50000'); await page.getByRole('button', { name: 'Save account' }).click();
  await expect(page.getByRole('alert')).toContainText('Say why'); await page.fill('#why', 'Starting balance'); await page.getByRole('button', { name: 'Save account' }).click();
  await expect(page.getByRole('button', { name: /Bank account/ })).toContainText('₹50,000');
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.getByRole('button', { name: 'Moved' }).click(); await page.fill('#amount', '2000'); await page.selectOption('#account', 'bank'); await page.selectOption('#to', 'cash'); await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByRole('button', { name: /Bank account/ })).toContainText('₹48,000');
  await page.goto('/#people'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.fill('#amount', '500'); await page.fill('#person', 'Ravi'); await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.getByText('owes you')).toBeVisible(); await page.getByRole('button', { name: 'Settle' }).click(); await expect(page.getByText('Settled: Ravi')).toBeVisible();
  await page.goto('/#goals'); await page.getByRole('button', { name: 'New goal' }).click(); await page.fill('#gname', 'Emergency'); await page.fill('#gtarget', '1000'); await page.getByRole('button', { name: 'Save goal' }).click();
  await page.locator('main').getByRole('button', { name: /^Emergency/ }).click(); await page.fill('#amount', '400'); await page.getByRole('button', { name: 'Set aside' }).last().click(); await expect(page.getByText('₹600 to go')).toBeVisible();
});
test('backup, erase, restore', async ({ page }) => {
  await page.goto('/'); await add(page, 777, 'Groceries', 'Keep me'); await page.goto('/#backup');
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save backup file' }).click()]); const f = await d.path();
  const [c] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save CSV file' }).click()]); expect(fs.readFileSync(await c.path(), 'utf8')).toContain('expense,777,Groceries');
  await page.goto('/#sync'); await page.getByRole('button', { name: 'Erase this device' }).click(); await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Erase now' }).click()]);
  await expect(page.getByText('No entries yet')).toBeVisible();
  await page.goto('/#backup'); await page.setInputFiles('input[type=file]', { name: 'b.json', mimeType: 'application/json', buffer: fs.readFileSync(f) });
  await page.getByRole('button', { name: 'Home', exact: true }).click(); await expect(page.getByRole('button', { name: /Keep me/ })).toBeVisible();
});
test('PIN lock and fingerprint', async ({ page, context }) => {
  const cdp = await context.newCDPSession(page); await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto('/#lock'); await page.fill('#newpin', '2580'); await page.getByRole('button', { name: 'Save PIN' }).click(); await expect(page.getByText('PIN saved')).toBeVisible();
  await page.reload(); await expect(page.getByText('Enter your PIN')).toBeVisible(); await expect(page.locator('main')).toHaveCount(0);
  for (const k of '1111') await page.keyboard.press(k); await expect(page.getByText('Wrong PIN')).toBeVisible();
  for (const k of '2580') { await page.keyboard.press(k); } await expect(page.locator('main')).toBeVisible();
  await page.getByRole('switch').click(); await expect(page.getByText('Fingerprint is on')).toBeVisible(); await page.reload(); await expect(page.locator('main')).toBeVisible();
});
test('opens and saves with no internet', async ({ browser }) => {
  const c = await browser.newContext({ serviceWorkers: 'allow', viewport: { width: 400, height: 800 } }), page = await c.newPage(); await noSync(c);
  await page.goto('http://localhost:4173/'); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(() => navigator.serviceWorker.controller);
  await c.setOffline(true); await page.reload(); await add(page, 45, 'Snacks & tea', 'Offline tea'); await page.reload();
  await expect(page.getByRole('button', { name: /Offline tea/ })).toBeVisible(); await c.close();
});

// ---- sync, against a small in-memory copy of the server rules in schema.sql
function server() {
  const T = {}, members = [{ user_id: 'u1', name: 'One' }, { user_id: 'u2', name: 'Two' }]; let clock = Date.now(); const st = { down: false, T };
  st.attach = async ctx => {
    await ctx.route('**/config.js', r => r.fulfill({ contentType: 'text/javascript', body: `export const SUPABASE_URL='https://demo.supabase.co';export const SUPABASE_KEY='test';` }));
    await ctx.route('https://demo.supabase.co/**', async r => {
      const q = r.request(), u = new URL(q.url()), h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization', 'access-control-allow-methods': '*' };
      const json = (b, s = 200) => r.fulfill({ status: s, headers: h, contentType: 'application/json', body: JSON.stringify(b) });
      if (st.down) return r.abort(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h });
      if (u.pathname.includes('/auth/')) { if (u.pathname.endsWith('logout')) return json({}); const b = q.postDataJSON(); if (b.password !== 'pw') return json({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
        const id = b.email.slice(0, 2); return json({ access_token: 'token-' + id, token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user: { id, email: b.email, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01' } }); }
      const me = q.headers().authorization?.slice(-2), t = u.pathname.split('/').pop(); if (t === 'members') return json(members);
      const tab = (T[t] ||= new Map());
      if (q.method() === 'POST') { for (const n of q.postDataJSON()) { if (n.user_id !== me) return json({ code: '42501', message: 'rls' }, 403); const k = me + '|' + n.id, o = tab.get(k); if (o && Date.parse(n.edited_at) < Date.parse(o.edited_at)) continue; tab.set(k, { ...o, ...n, updated_at: new Date(clock = Math.max(clock + 1, Date.now())).toISOString() }); } return r.fulfill({ status: 201, headers: h }); }
      let rows = [...tab.values()].filter(x => x.user_id === me || (t === 'transactions' && x.shared));
      for (const [k, v] of u.searchParams) { const [op, ...z] = v.split('.'), val = z.join('.'); if (op === 'eq') rows = rows.filter(x => String(x[k]) === val); if (op === 'neq') rows = rows.filter(x => String(x[k]) !== val); if (op === 'gte') rows = rows.filter(x => Date.parse(x[k]) >= Date.parse(val)); if (op === 'is') rows = rows.filter(x => x[k] == null); }
      rows.sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id));
      const off = +u.searchParams.get('offset') || 0; return json(rows.slice(off, off + Math.min(1000, +u.searchParams.get('limit') || 1000)));
    });
  };
  return st;
}
const device = async (browser, s, email) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 400, height: 850 } }); await s.attach(c); const p = await c.newPage(); p.ctx = c; p.on('pageerror', e => { throw e; });
  await p.goto('http://localhost:4173/#sync'); await p.fill('#email', email); await p.fill('#password', 'pw'); await p.getByRole('button', { name: 'Sign in' }).click(); await now(p); return p; };
const now = async p => { await expect(p.getByRole('dialog')).toHaveCount(0); await p.waitForTimeout(250); await p.goto('http://localhost:4173/#sync'); await expect(p.getByRole('button', { name: 'Sync now' })).toBeEnabled(); await p.waitForTimeout(300); await p.getByRole('button', { name: 'Sync now' }).click(); await expect(p.locator('.notice')).toContainText('Last synced', { timeout: 10000 }); await p.waitForTimeout(200); };
const home = async p => { await p.waitForTimeout(250); await p.goto('http://localhost:4173/#home'); };

test('two devices sync; offline edits; newest wins; delete; partner privacy', async ({ browser }) => {
  const s = server(), a = await device(browser, s, 'u1@x.com'), b = await device(browser, s, 'u1@x.com'), w = await device(browser, s, 'u2@x.com');
  await home(a); await add(a, 111, 'Groceries', 'From phone'); await now(a); await now(b); await home(b); await expect(b.getByRole('button', { name: /From phone/ })).toBeVisible();
  // A edits offline first, B edits later and syncs first: B's later edit must survive on both
  await a.ctx.setOffline(true); await home(a); await a.getByRole('button', { name: /From phone/ }).click(); await a.fill('#amount', '222'); await a.getByRole('button', { name: 'Save entry' }).click(); await expect(a.locator('.hero')).toContainText('1 waiting');
  await b.getByRole('button', { name: /From phone/ }).click(); await b.fill('#amount', '333'); await b.getByRole('button', { name: 'Save entry' }).click(); await now(b);
  await a.ctx.setOffline(false); await now(a); await home(a); await expect(a.getByRole('button', { name: /From phone/ })).toContainText('₹333');
  // privacy: private entry never reaches the partner, shared one does, and leaves again when un-shared
  await now(w); await w.goto('http://localhost:4173/#shared'); await expect(w.getByText('No shared entries')).toBeVisible();
  await home(a); await a.getByRole('button', { name: /From phone/ }).click(); await a.locator('#shared').check(); await a.getByRole('button', { name: 'Save entry' }).click(); await now(a); await now(w); await w.goto('http://localhost:4173/#shared'); await expect(w.getByText('From phone')).toBeVisible(); await expect(w.getByText('One paid ₹333')).toBeVisible();
  await home(a); await a.getByRole('button', { name: /From phone/ }).click(); await a.locator('#shared').uncheck(); await a.getByRole('button', { name: 'Save entry' }).click(); await now(a); await now(w); await w.goto('http://localhost:4173/#shared'); await expect(w.getByText('From phone')).toHaveCount(0);
  await home(a); await a.getByRole('button', { name: /From phone/ }).click(); await a.getByRole('button', { name: 'Delete entry' }).click(); await now(a); await now(b); await home(b); await expect(b.getByRole('button', { name: /From phone/ })).toHaveCount(0);
  // server failure keeps entries safe and says so
  s.down = true; await home(a); await add(a, 5, 'Groceries', 'Kept'); await a.goto('http://localhost:4173/#sync'); await expect(a.locator('.notice')).toContainText('safe on this device', { timeout: 15000 });
  s.down = false; await now(a); expect([...s.T.transactions.values()].some(t => t.note === 'Kept')).toBe(true);
  // another person cannot sign in over these entries
  await a.getByRole('button', { name: 'Sign out' }).click(); await a.fill('#email', 'u2@x.com'); await a.fill('#password', 'pw'); await a.getByRole('button', { name: 'Sign in' }).click(); await expect(a.getByRole('alert')).toContainText('Erase this device first');
});

const MM = process.env.MM, OLD = process.env.MM_OLD, SETUP = process.env.SETUP;
test('import a real Money Manager backup, sync it, import again', async ({ browser }) => {
  test.skip(!MM, 'set MM=path to a .mmbak file'); const s = server(), p = await device(browser, s, 'u1@x.com');
  await p.goto('http://localhost:4173/#import'); if (SETUP) { await p.setInputFiles('#setupfile', SETUP); await expect(p.getByText('Setup file added').first()).toBeVisible(); }
  const run = async f => { await p.goto('http://localhost:4173/#home'); await p.goto('http://localhost:4173/#import'); await p.setInputFiles('#mmfile', { name: 'x.mmbak', mimeType: 'application/octet-stream', buffer: fs.readFileSync(f) }); await expect(p.getByText('Check before importing')).toBeVisible({ timeout: 15000 }); };
  await run(OLD || MM); await p.click('#doimport'); await expect(p.getByText('entries imported')).toBeVisible({ timeout: 15000 });
  if (OLD) { await run(MM); await expect(p.locator('.list').first()).toContainText('New entries1'); await p.click('#doimport'); await expect(p.getByText('1 entries imported')).toBeVisible(); }
  await run(MM); await expect(p.getByText('Nothing new to import.')).toBeVisible(); await now(p);
  const q = await device(browser, s, 'u1@x.com'); await q.goto('http://localhost:4173/#accounts'); await p.goto('http://localhost:4173/#accounts');
  expect(await q.locator('main').innerText()).toBe(await p.locator('main').innerText()); console.log((await q.locator('main').innerText()).replace(/\n+/g, ' ').slice(0, 700));
});

test('plan: big costs, can I afford it, limit left alone', async ({ page }) => {
  await page.goto('/#accounts'); await page.getByRole('button', { name: /Bank account/ }).click(); await page.fill('#bal', '100000'); await page.fill('#why', 'Start'); await page.getByRole('button', { name: 'Save account' }).click();
  await page.waitForTimeout(250); await page.goto('/#plan'); await page.getByRole('button', { name: 'Change amounts' }).click(); await page.fill('#pinc', '0'); await page.fill('#pspend', '0'); await page.getByRole('button', { name: 'Save amounts' }).click();
  await expect(page.getByText('lowest point is ₹1,00,000')).toBeVisible();
  await page.fill('#afford', '60000'); await expect(page.getByRole('status').first()).toContainText('Yes. Your lowest point would be ₹40,000');
  await page.getByRole('button', { name: 'Add to plan' }).click(); await expect(page.locator('#bdate')).toHaveValue(/-01$/); await page.fill('#bname', 'Function'); await page.selectOption('#bcat', 'gifts'); await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.fill('#afford', '0'); await expect(page.getByText('lowest point is ₹40,000')).toBeVisible();
  await page.fill('#afford', '50000'); await expect(page.getByRole('status').first()).toContainText('short by ₹10,000');
});
test('split a bill: only my share is spending', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.fill('#amount', '1000'); await page.getByRole('button', { name: 'Show all' }).click(); await page.getByRole('button', { name: 'Eating out', exact: true }).click();
  await page.locator('#split').check(); await page.fill('#who', 'Ravi, Kumar'); await expect(page.locator('#mine')).toHaveValue('334'); await page.getByRole('button', { name: 'Save entry' }).click();
  await expect(page.locator('.hero .big')).toHaveText('₹334'); await page.waitForTimeout(250); await page.goto('/#people'); await expect(page.getByText('₹333')).toHaveCount(2);
  await page.goto('/#accounts'); await expect(page.getByText('−₹1,000').first()).toBeVisible();
});
test('correct one, change all alike; half-typed entry comes back', async ({ page }) => {
  await page.goto('/'); for (let i = 0; i < 3; i++) await add(page, 50, 'Snacks & tea', 'Night shop');
  await page.getByRole('button', { name: /Night shop/ }).first().click(); if (!(await page.getByRole('button', { name: 'Groceries', exact: true }).count())) await page.getByRole('button', { name: 'Show all' }).click(); await page.getByRole('button', { name: 'Groceries', exact: true }).click(); await page.getByRole('button', { name: 'Save entry' }).click();
  await page.getByRole('button', { name: 'Change all' }).click(); await expect(page.getByRole('button', { name: /Night shop Groceries|Night shopGroceries/ })).toHaveCount(3);
  await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.fill('#amount', '88'); await page.getByRole('button', { name: 'Close' }).click(); await page.getByRole('button', { name: 'Keep editing' }).click(); await expect(page.locator('#amount')).toHaveValue('88');
});
test('bills still due are kept aside from the daily amount', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.getByRole('button', { name: 'Set a monthly limit' }).click(); await page.fill('#amount', '40000'); await page.getByRole('button', { name: 'Save limit' }).click(); await page.waitForTimeout(250);
  await page.goto('/#bills'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.fill('#bname', 'Parents'); await page.fill('#bamount', '10000'); await page.selectOption('#bcat', 'parents'); await page.fill('#bdate', '2026-12-28'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(250);
  await page.goto('/#home'); await expect(page.locator('.hero')).toContainText('₹3,000 a day for 10 more days'); await expect(page.locator('.hero')).toContainText('₹10,000 of this is for bills still due');
});

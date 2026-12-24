import { test, expect } from '@playwright/test';
import fs from 'fs';
import { server, U1, U2 } from './fake-supabase.js';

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

// ---- Insights: Spending, Future, Invest
const history_ = page => page.evaluate(async () => {        // 100 ordinary days, one salary a month, one planned cost
  const { putRaw, save, done } = await import('/js/store.js'), { addDays, today, monthOf, addMonth } = await import('/js/logic.js'), t = today(), rows = [];
  const add = (o, i) => rows.push({ id: 'h' + rows.length, kind: 'expense', account_id: 'bank', to_account_id: null, category_id: 'groceries', person: null, tag: null, note: null, shared: false, flag: null, src: null, edited_at: '2026-01-01T00:00:00.000Z', deleted_at: null, dirty: 1, ...o });
  add({ kind: 'opening', amount: 95000, date: addDays(t, -130), category_id: null });
  for (let i = 0; i < 100; i++) { const d = addDays(t, -i); add({ amount: 700 + (i * 37) % 500, date: d, note: 'Shop' }); add({ amount: 60, date: d, category_id: 'snacks', note: i % 2 ? 'Tea' : 'tea' }); if (i % 11 === 0) add({ amount: 3000, date: d, category_id: 'medical', note: 'Clinic' }); }
  for (let k = 0; k < 4; k++) { const m = addMonth(monthOf(t), -k); add({ kind: 'income', amount: 60000, date: m + '-01', category_id: 'salary' }); add({ amount: 9000, date: m + '-01', category_id: 'rent', note: 'Rent' }); add({ amount: 6000, date: m + '-02', category_id: 'furniture', note: 'Chair' }); }
  await putRaw('transactions', rows); await done();
  await save({ prefs: { id: 'main', cap: 35000 }, recurring: [{ id: 'big', name: 'Big function', kind: 'expense', amount: 70000, category_id: 'gifts', account_id: 'bank', to_account_id: null, person: null, freq: 'once', start: addMonth(monthOf(t), 2) + '-10', auto: false, shared: false }, { id: 'rent', name: 'Rent', kind: 'expense', amount: 9000, category_id: 'rent', account_id: 'bank', to_account_id: null, person: null, freq: 'monthly', start: addMonth(monthOf(t), 1) + '-01', auto: false, shared: false }] });
});
const lasts = async p => +(await p.locator('.score b').innerText()).match(/\d+/)[0];
test('spending: findings, items inside a category, and the way to the entries', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page); await page.getByRole('button', { name: 'Insights' }).click();
  await expect(page.getByRole('heading', { name: 'What stands out' })).toBeVisible(); await expect(page.locator('.plot svg').first()).toHaveAttribute('aria-label', /Expected at the end/); await expect(page.getByText('Most likely end')).toBeVisible();
  await page.locator('.bars summary', { hasText: 'Snacks & tea' }).click(); await expect(page.locator('.its button', { hasText: 'Tea' }).first()).toContainText('22 times');      // Tea and tea are one item
  await page.locator('.its button', { hasText: /tea.*22 times/i }).click(); await expect(page.getByText('22 entries, ₹1,320 spent')).toBeVisible();
  await page.goBack(); await page.getByRole('button', { name: 'Previous month' }).click(); await expect(page.getByRole('heading', { name: 'November 2026' })).toBeVisible(); await page.getByText('Month by month').click(); await page.getByRole('cell', { name: /^Medical, November/ }).click(); await expect(page.locator('.chip', { hasText: 'Medical' })).toBeVisible();
});
test('future: chance, what if, afford; the saved plan stays as it was', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page); await page.goto('/#plan');
  await expect(page.locator('.lead')).toContainText('100 tries'); const plan = await lasts(page); expect(await page.locator('.hund i').count()).toBe(100);
  await page.locator('#wspend').fill('60000'); const high = await lasts(page); expect(high).toBeLessThan(plan); await expect(page.locator('.score')).toContainText(`instead of ${plan}`);
  await page.locator('.sws .sw', { hasText: 'Big function' }).click(); expect(await lasts(page)).toBeGreaterThan(high);
  await page.getByRole('button', { name: 'Reset' }).click(); expect(await lasts(page)).toBe(plan);
  await page.fill('#afford', '900000'); await expect(page.locator('.afford [role=status]')).toHaveClass(/bad/); await page.fill('#afford', '10'); await expect(page.locator('.afford [role=status]')).not.toHaveClass(/bad/);
  expect(await page.evaluate(async () => { const { S } = await import('/js/store.js'); return [S.prefs.get('main').plan_spend ?? null, [...S.recurring.values()].filter(r => r.deleted_at).length]; })).toEqual([null, 0]);
  await page.locator('#wspend').fill('31000'); await page.getByRole('button', { name: 'Use ₹31,000 as my plan' }).click(); await expect(page.getByText('Saved to your plan')).toBeVisible(); await page.reload(); await expect(page.locator('#wspend')).toHaveValue('31000');
});
test('entries that stop some days ago are counted from their last day', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 8, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page); await page.goto('/#insights'); await expect(page.getByText('Your entries stop')).toHaveCount(0); const then = await page.locator('.huge + .dim').innerText();
  await page.clock.setFixedTime(new Date(2026, 11, 20, 10)); await page.reload(); await expect(page.getByText('Your entries stop on Tue, 8 Dec.')).toBeVisible(); expect(await page.locator('.huge + .dim').innerText()).toBe(then);
});
test('invest: get, need, other places, fit and add to bills', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page); await page.goto('/#invest');
  await expect(page.locator('.huge')).toHaveText('about ₹9,02,000'); await expect(page.locator('.trio')).toContainText('₹6,99,000'); await expect(page.getByText('467 past 10-year periods')).toBeVisible();
  await page.locator('#iyears').fill('5'); await expect(page.locator('.facts')).toContainText('15 in 100'); await page.locator('#iyears').fill('10');
  await page.locator('.ranges button', { hasText: 'Bank deposit' }).click(); await expect(page.locator('.huge')).toHaveText('₹8,24,391'); await expect(page.locator('.trio')).toHaveCount(0);
  await page.getByRole('button', { name: 'Your own rate' }).click(); await page.fill('#iown', '24'); await expect(page.getByText('Nothing safe pays that for certain')).toBeVisible();
  await page.getByRole('button', { name: 'Gold BeES' }).first().click(); await page.getByRole('button', { name: 'What do I need?' }).click(); await expect(page.locator('.huge')).toHaveText('₹5,550'); await expect(page.getByText('₹7,160 a month')).toBeVisible();
  await page.fill('#itarget', '0'); await expect(page.getByText('Enter the amount you want')).toBeVisible(); await page.getByRole('button', { name: 'What will I get?' }).click(); await page.fill('#imonthly', 'abc'); await expect(page.getByText('Enter an amount to see')).toBeVisible(); await page.fill('#imonthly', '2,000');
  await expect(page.locator('.panel [role=status]')).toBeVisible(); await page.locator('.ready button', { hasText: 'Term life' }).click(); await expect(page.getByText('2 of 4 done')).toBeVisible(); await page.waitForTimeout(300);
  await page.reload(); await expect(page.locator('#imonthly')).toHaveValue('2,000'); await expect(page.getByText('2 of 4 done')).toBeVisible();      // remembered on this device
  await page.getByRole('button', { name: 'Add to my bills' }).click(); await expect(page.locator('#bname')).toHaveValue('Gold BeES'); await expect(page.locator('#bdate')).toHaveValue('2027-01-05'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Bill saved')).toBeVisible();
});
test('new pages work before there is any data, and fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 340, height: 700 });
  for (const h of ['insights', 'plan', 'invest']) { await page.goto('/#' + h); await expect(page.locator('.pages')).toBeVisible(); expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(340); }
  await history_(page); for (const h of ['insights', 'plan', 'invest']) { await page.goto('/#' + h); await page.waitForTimeout(200); for (const d of await page.locator('.fold > summary').all()) await d.click(); expect(await page.evaluate(() => document.documentElement.scrollWidth), h).toBeLessThanOrEqual(340); }
});

// ---- sync, against the real schema.sql in an in-memory PostgreSQL
const device = async (browser, s, email) => { const c = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 400, height: 850 } }); await s.attach(c); const p = await c.newPage(); p.ctx = c; p.on('pageerror', e => { throw e; });
  await p.goto('http://localhost:4173/#sync'); await p.fill('#email', email); await p.fill('#password', 'pw'); await p.getByRole('button', { name: 'Sign in' }).click(); await now(p); return p; };
const now = async p => { await expect(p.getByRole('dialog')).toHaveCount(0); await p.waitForTimeout(250); await p.goto('http://localhost:4173/#sync'); await expect(p.getByRole('button', { name: 'Sync now' })).toBeEnabled(); await p.waitForTimeout(300); await p.getByRole('button', { name: 'Sync now' }).click(); await expect(p.locator('.notice')).toContainText('Last synced', { timeout: 10000 }); await p.waitForTimeout(200); };
const home = async p => { await p.waitForTimeout(250); await p.goto('http://localhost:4173/#home'); };

test('two devices sync; offline edits; newest wins; delete; partner privacy', async ({ browser }) => {
  const s = await server(), a = await device(browser, s, 'u1@x.com'), b = await device(browser, s, 'u1@x.com'), w = await device(browser, s, 'u2@x.com');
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
  s.down = false; await now(a); expect((await s.sql(`select 1 from transactions where note='Kept'`)).length).toBe(1);
  // another person cannot sign in over these entries
  await a.getByRole('button', { name: 'Sign out' }).click(); await a.fill('#email', 'u2@x.com'); await a.fill('#password', 'pw'); await a.getByRole('button', { name: 'Sign in' }).click(); await expect(a.getByRole('alert')).toContainText('Erase this device first');
});

const MM = process.env.MM, OLD = process.env.MM_OLD, SETUP = process.env.SETUP;
test('import a real Money Manager backup, sync it, import again', async ({ browser }) => {
  test.skip(!MM, 'set MM=path to a .mmbak file'); const s = await server(), p = await device(browser, s, 'u1@x.com');
  await p.goto('http://localhost:4173/#import'); if (SETUP) { await p.setInputFiles('#setupfile', SETUP); await expect(p.getByText('Setup file added').first()).toBeVisible(); }
  const run = async f => { await p.goto('http://localhost:4173/#home'); await p.goto('http://localhost:4173/#import'); await p.setInputFiles('#mmfile', { name: 'x.mmbak', mimeType: 'application/octet-stream', buffer: fs.readFileSync(f) }); await expect(p.getByText('Check before importing')).toBeVisible({ timeout: 15000 }); };
  await run(OLD || MM); await p.click('#doimport'); await expect(p.getByText('entries imported')).toBeVisible({ timeout: 15000 });
  if (OLD) { await run(MM); await expect(p.locator('.list').first()).toContainText('New entries1'); await p.click('#doimport'); await expect(p.getByText('1 entries imported')).toBeVisible(); }
  await run(MM); await expect(p.getByText('Nothing new to import.')).toBeVisible(); await now(p);
  const q = await device(browser, s, 'u1@x.com'); await q.goto('http://localhost:4173/#accounts'); await p.goto('http://localhost:4173/#accounts');
  expect(await q.locator('main').innerText()).toBe(await p.locator('main').innerText()); 
  // The database's own sums (SQL views) must equal the app's sums (JavaScript), account by account and month by month
  const app = await q.evaluate(async () => { const st = await import('/js/store.js'), l = await import('/js/logic.js'); const b = l.balances(st.txns());
    return { bal: Object.fromEntries(st.accounts().map(a => [a.id, b[a.id] || 0])), months: Object.fromEntries(['2026-06', '2026-10', '2026-11', '2026-12'].map(m => { const x = l.monthStats(st.txns(), st.cats(), m); return [m, [x.spent, x.need, x.capped]]; })) }; });
  for (const v of await s.sql('select account_id, balance::float b from v_balances')) expect(v.b, v.account_id).toBeCloseTo(app.bal[v.account_id], 2);
  for (const v of await s.sql(`select to_char(month,'YYYY-MM') m, spent::float s, needs::float n, inside_limit::float c from v_monthly`)) if (app.months[v.m]) expect([v.s, v.n, v.c]).toEqual(app.months[v.m]);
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
  await page.goto('/#bills'); await page.getByRole('button', { name: 'New', exact: true }).click(); await page.fill('#bname', 'Course fee'); await page.fill('#bamount', '10000'); await page.selectOption('#bcat', 'education'); await page.fill('#bdate', '2026-12-28'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForTimeout(250);
  await page.goto('/#home'); await expect(page.locator('.hero')).toContainText('₹3,000 a day for 10 more days'); await expect(page.locator('.hero')).toContainText('₹10,000 of this is for bills still due');
});

// ---- bills, planned costs and the reserve
const bill = (id, x) => ({ id, name: id, kind: 'expense', account_id: 'bank', to_account_id: null, person: null, auto: false, shared: false, ...x });
const put = (page, rows, table = 'transactions') => page.evaluate(async ([rows, table]) => { const { putRaw, done, postAuto } = await import('/js/store.js'); const b = { kind: 'expense', account_id: 'bank', to_account_id: null, category_id: null, person: null, tag: null, note: null, shared: false, flag: null, src: null, edited_at: '2026-01-01T00:00:00.000Z', deleted_at: null, dirty: 1 }; await putRaw(table, rows.map(r => ({ ...(table === 'transactions' ? b : { edited_at: b.edited_at, deleted_at: null, dirty: 1 }), ...r }))); await postAuto(); await done(); }, [rows, table]);
test('a bill is due once: imported, typed, automatic, skipped and undone', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 10, 10)); await page.goto('/'); await page.waitForSelector('.hero');
  await put(page, [bill('Rent', { amount: 9000, category_id: 'rent', freq: 'monthly', start: '2027-01-02' }), bill('Mother', { amount: 10000, category_id: 'parents', freq: 'monthly', start: '2027-01-01' })], 'recurring');
  const dueBox = page.locator('section', { has: page.getByRole('heading', { name: 'Due soon' }) }); await expect(dueBox).toContainText('Rent'); await expect(dueBox).toContainText('Mother');
  await put(page, [{ id: 'mm:1', src: 'mm', amount: 9000, date: '2027-01-03', category_id: 'rent', note: 'House' }, { id: 'mm:2', src: 'mm', amount: 10000, date: '2026-12-26', category_id: 'parents' }]);      // rent for January, and the December money for mother
  await expect(dueBox).not.toContainText('Rent'); await expect(dueBox).toContainText('Mother');
  await page.getByRole('button', { name: 'Skip Mother this time' }).click(); await expect(dueBox).toHaveCount(0); await page.getByRole('button', { name: 'Undo' }).click(); await expect(dueBox).toContainText('Mother');      // undo a skip: due again, not paid
  expect(await page.evaluate(async () => (await import('/js/store.js')).txns().length)).toBe(2);
  await put(page, [bill('Net', { amount: 700, category_id: 'mobile', freq: 'monthly', start: '2027-01-05', auto: true })], 'recurring'); await put(page, [{ id: 'mm:3', src: 'mm', amount: 9000, date: '2027-01-09', category_id: 'medical' }]);
  expect(await page.evaluate(async () => (await import('/js/store.js')).txns().filter(t => t.category_id === 'mobile').length)).toBe(1);
  await page.evaluate(async () => { const { save } = await import('/js/store.js'); await save({ transactions: { id: 'mm:1', deleted_at: new Date().toISOString() } }); }); await expect(dueBox).toContainText('Rent');      // the payment was deleted, so the bill is open again
});
test('a bill added automatically is not added again when your import already has it', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 0, 1, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await put(page, [{ id: 'mm:1', src: 'mm', amount: 9000, date: '2027-01-01', category_id: 'rent', note: 'Rent' }]);
  await put(page, [bill('Rent', { amount: 9000, category_id: 'rent', freq: 'monthly', start: '2027-01-02', auto: true })], 'recurring'); await page.clock.setFixedTime(new Date(2027, 0, 12, 10)); await page.reload(); await page.waitForSelector('.hero');
  expect(await page.evaluate(async () => (await import('/js/store.js')).txns().filter(t => t.category_id === 'rent').map(t => t.id))).toEqual(['mm:1']);
});
test('a planned cost paid in parts stays outside the limit, in the app and in the database', async ({ browser }) => {
  const s = await server(), p = await device(browser, s, 'u1@x.com'); await p.clock.setFixedTime(new Date(Date.now())); await home(p);
  const day = await p.evaluate(async () => (await import('/js/logic.js')).today()), first = day.slice(0, 7);
  await p.evaluate(async () => { const { save } = await import('/js/store.js'); await save({ prefs: { id: 'main', cap: 40000 } }); });
  await p.evaluate(async d => { const { save } = await import('/js/store.js'); await save({ recurring: { id: 'fn', name: 'Big function', kind: 'expense', amount: 50000, category_id: 'gifts', account_id: 'bank', to_account_id: null, person: null, freq: 'once', start: d, auto: false, shared: false } }); }, day);
  await p.getByRole('button', { name: 'Add', exact: true }).click(); await p.fill('#amount', '20000'); await p.fill('#note', 'Hall'); await p.getByRole('button', { name: 'Show all' }).click(); await p.getByRole('button', { name: 'Eating out', exact: true }).click(); await p.selectOption('#part', 'Big function'); await expect(p.getByText('stays outside your monthly limit')).toBeVisible(); await p.getByRole('button', { name: 'Save entry' }).click(); await expect(p.getByRole('dialog')).toHaveCount(0);
  await expect(p.locator('.hero .big')).toHaveText('₹40,000'); await expect(p.getByText('₹20,000 of ₹50,000 spent')).toBeVisible();
  await add(p, 500, 'Groceries', 'Milk'); await expect(p.locator('.hero .big')).toHaveText('₹39,500'); await now(p);
  const v = (await s.sql(`select spent::float s, inside_limit::float c from v_monthly where to_char(month,'YYYY-MM')='${first}'`))[0]; expect([v.s, v.c]).toEqual([20500, 500]);      // SQL agrees
  await p.goto('http://localhost:4173/#bills'); await p.getByRole('button', { name: /Big function/ }).first().click(); await p.fill('#bname', 'Family function'); await p.getByRole('button', { name: 'Save', exact: true }).click(); await expect(p.getByText('Bill saved')).toBeVisible(); await home(p); await expect(p.locator('.hero .big')).toHaveText('₹39,500');      // renamed: its entries follow
  await p.getByRole('button', { name: 'Done' }).click(); await expect(p.getByText('of ₹50,000 spent')).toHaveCount(0); await expect(p.locator('.hero .big')).toHaveText('₹39,500');
});
test('import marks a planned cost, and the mark survives the next import', async ({ page }) => {
  await page.goto('/'); await page.waitForSelector('.hero'); const r = await page.evaluate(async () => {
    const { plan } = await import('/js/importer.js'), t = { id: 'mm:1', kind: 'expense', amount: 12900, date: '2026-10-02', account_id: 'bank', to_account_id: null, category_id: 'vehicle_ins', person: null, tag: null, note: 'Policy', flag: null, src: 'mm', edited_at: '2026-10-02T00:00:00.000Z' };
    const have = new Map([['mm:1', { ...t, tag: 'Car insurance' }]]), same = plan({ txns: [t], version: 1 }, have, 0), other = plan({ txns: [{ ...t, amount: 13000 }], version: 1 }, have, 0); return [same.same, same.change.length, other.change[0].tag]; });
  expect(r).toEqual([1, 0, 'Car insurance']);
});
test('entries that name a planned cost are offered, added with one tap, and can be taken back', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2027, 1, 3, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await put(page, [bill('Big function (home)', { amount: 50000, category_id: 'gifts', freq: 'once', start: '2027-01-31' })], 'recurring');
  await put(page, [{ id: 'mm:1', src: 'mm', amount: 21000, date: '2027-01-30', category_id: 'eating_out', note: 'Function food' }, { id: 'mm:2', src: 'mm', amount: 9000, date: '2027-01-31', category_id: 'travel', note: 'function van' }, { id: 'mm:3', src: 'mm', amount: 300, date: '2027-01-31', category_id: 'eating_out', note: 'Dinner' }]);
  await page.locator('.hint').click(); await expect(page.getByText('₹30,000 of ₹50,000 spent')).toBeVisible(); await expect(page.locator('.hint')).toHaveCount(0);
  const s = () => page.evaluate(async () => { const { stats } = await import('/js/data.js'), { S } = await import('/js/store.js'); return [stats('2027-01').capped, S.transactions.get('mm:1').src]; }); expect(await s()).toEqual([300, 'mm']);      // still linked to Money Manager
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.locator('.hint')).toBeVisible(); expect((await s())[0]).toBe(30300);
});
test('money moved into a deposit is reserve, not spending', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page);
  await put(page, [{ id: 'rd', name: 'My RD', type: 'deposit', sort: 5, hidden: false }, { id: 'adv', name: 'House advance', type: 'deposit', sort: 6, hidden: false }], 'accounts');
  await put(page, [...['2026-09-03', '2026-10-03', '2026-11-03'].map((date, i) => ({ id: 'rd' + i, kind: 'transfer', amount: 14000, date, to_account_id: 'rd' })), { id: 'adv1', kind: 'transfer', amount: 20000, date: '2026-10-05', to_account_id: 'adv' }]);
  await page.goto('/#plan'); await expect(page.locator('#wsave')).toHaveValue('14000'); await expect(page.getByText('you would need your reserve (My RD)')).toBeVisible();
  const look = () => page.evaluate(async () => { const { future } = await import('/js/data.js'), a = future(), b = future({ save: 0 }); return { lasts: [a.sim.chance, b.sim.chance], uses: [a.sim.uses, b.sim.uses], end: [a.sim.rows[12].mid, b.sim.rows[12].mid], kept: [a.kept, a.rows[1].kept, a.rows[2].kept] }; }), x = await look();
  expect(x.lasts[0]).toBe(x.lasts[1]); expect(x.end[0]).toBe(x.end[1]); expect(x.uses[0]).toBeGreaterThan(x.uses[1]); expect(x.kept).toEqual([42000, 70000, 84000]);      // 14,000 is still due this month
  await page.locator('.sws .sw', { hasText: 'House advance' }).click(); await expect.poll(async () => (await look()).kept[0]).toBe(62000); await page.reload(); await expect(page.locator('.hund')).toBeVisible(); await expect.poll(async () => (await look()).kept[0]).toBe(62000);
});
test('saving one plan amount leaves the other automatic', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page); await page.goto('/#plan'); await page.locator('#wspend').fill('31000'); await page.getByRole('button', { name: 'Use ₹31,000 as my plan' }).click(); await expect(page.getByText('Saved to your plan')).toBeVisible();
  await page.getByRole('button', { name: 'Change amounts' }).click(); await expect(page.locator('#pinc')).toHaveValue(''); await expect(page.locator('#pinc')).toHaveAttribute('placeholder', 'Automatic: ₹60,000'); await page.getByRole('button', { name: 'Save amounts' }).click();
  expect(await page.evaluate(async () => { const { S } = await import('/js/store.js'), p = S.prefs.get('main'); return [p.plan_income ?? null, p.plan_spend]; })).toEqual([null, 31000]);
});
test('invest: monthly and first payment both reach the bills, and are not counted twice', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 22, 10)); await page.goto('/'); await page.waitForSelector('.hero'); await history_(page); await page.goto('/#invest'); await page.fill('#imonthly', '1000'); await page.fill('#ilump', '3000');
  const line = () => page.locator('.panel [role=status] + p').innerText(), before = await line();
  await page.getByRole('button', { name: 'Add the monthly part' }).click(); await expect(page.locator('#bamount')).toHaveValue('1000'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Your bills already hold ₹1,000 a month')).toBeVisible(); expect(await line()).toBe(before);
  await page.getByRole('button', { name: 'Add the first payment' }).click(); await expect(page.locator('#bname')).toHaveValue('Gold BeES, first payment'); await expect(page.locator('#bfreq')).toHaveValue('once');
  await page.getByRole('button', { name: 'Close' }).click(); await page.locator('#iyears').fill('1'); await expect(page.getByText('taxed at your income tax slab, which is not taken off here')).toBeVisible();
  await page.fill('#imonthly', '0'); await page.fill('#ilump', '40'); await expect(page.locator('.huge')).not.toHaveText('about ₹0');
  await page.clock.setFixedTime(new Date(2028, 5, 1)); await page.reload(); await expect(page.getByText('These rates are old.')).toBeVisible();
});

const st = p => ({
  act: (seed, n) => p.evaluate(async ([seed, n]) => {               // n random things a person might do
    const { S, save, uid, txns, putRaw } = await import('/js/store.js'); let x = seed; const rnd = k => (x = x * 48271 % 2147483647) % k;
    for (let i = 0; i < n; i++) {
      const mine = [...S.transactions.values()].sort((a, b) => a.id < b.id ? -1 : 1), t = mine.length && mine[rnd(mine.length)], what = rnd(10);
      if (!t || what < 4) await save({ transactions: { id: uid(), kind: 'expense', amount: 1 + rnd(900), date: '2026-12-' + String(1 + rnd(28)).padStart(2, '0'), account_id: 'cash', to_account_id: null, category_id: 'groceries', person: null, tag: null, note: 'n' + rnd(1e6), shared: rnd(3) === 0, flag: null, src: null } });
      else if (what < 7) await save({ transactions: { id: t.id, amount: 1 + rnd(900), note: 'e' + rnd(1e6) } });
      else if (what < 8) await save({ transactions: { id: t.id, shared: !t.shared } });
      else if (what < 9) await save({ transactions: { id: t.id, deleted_at: t.deleted_at ? null : new Date().toISOString() } });
      else await save({ goals: { id: 'g' + rnd(3), name: 'G' + rnd(99), target: rnd(9999), by_date: null, sort: 0 } });
    }
  }, [seed, n]),
  sync: () => p.evaluate(async () => { const y = await import('/js/sync.js'); await y.sync(true); }),
  settle: () => p.evaluate(async () => { const y = await import('/js/sync.js'), { S } = await import('/js/store.js'); for (let i = 0; i < 40; i++) { await y.sync(true); await new Promise(r => setTimeout(r, 120)); if (S.sync.state === 'idle' && !S.sync.pending) return; } throw new Error('never settled: ' + JSON.stringify(S.sync)); }),
  view: () => p.evaluate(async () => { const { S } = await import('/js/store.js'), k = r => [r.id, +r.amount, r.note, r.shared, !!r.deleted_at, r.edited_at && Date.parse(r.edited_at)].join('|');
    const own = [...S.transactions.values()].map(k).sort(), goals = [...S.goals.values()].map(g => [g.id, g.name, +g.target].join('|')).sort();
    const disk = await new Promise(ok => { const o = indexedDB.open('kanakku'); o.onsuccess = () => { const q = o.result.transaction('transactions').objectStore('transactions').getAll(); q.onsuccess = () => ok(q.result.map(k).sort()); }; });
    return { own, goals, disk, partner: S.partner.map(r => [r.id, +r.amount, r.note].join('|')).sort() }; }),
});
for (const seed of (process.env.SEEDS || "11,222,3333").split(",").map(Number)) test(`storm: two people, four devices, bad network, wrong clocks (${seed})`, async ({ browser }) => {
  test.setTimeout(180000); const s = await server(); s.lag = 25;
  const make = async (email, skew) => { const c = await browser.newContext({ serviceWorkers: 'block' }); await s.attach(c);
    await c.addInitScript(m => { const D = Date; self.Date = class extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + m); } static now() { return D.now() + m; } }; }, skew * 60000);
    const p = await c.newPage(); p.ctx = c; p.on('pageerror', e => { throw e; }); await p.goto('http://localhost:4173/#sync'); await p.fill('#email', email); await p.fill('#password', 'pw'); await p.getByRole('button', { name: 'Sign in' }).click(); await expect(p.locator('.notice')).toContainText('Last synced', { timeout: 20000 }); return p; };
  const D = [await make('u1@x.com', 0), await make('u1@x.com', -12), await make('u2@x.com', 25), await make('u2@x.com', 0)], X = D.map(st);
  let r = seed; const rnd = k => (r = r * 16807 % 2147483647) % k;
  s.loseReply = .12;
  for (let round = 0; round < 14; round++) {
    for (const p of D) await p.ctx.setOffline(rnd(4) === 0);
    await Promise.all(X.map((x, i) => (async () => { await x.act(1 + rnd(1e6), rnd(6)); if (i % 2) await x.sync(); await x.act(1 + rnd(1e6), rnd(4)); })()));
    if (rnd(5) === 0) { s.down = true; await Promise.all(X.map(x => x.sync())); s.down = false; }
    await Promise.all(X.map(x => x.sync()));
  }
  s.loseReply = 0; for (const p of D) await p.ctx.setOffline(false);
  for (let i = 0; i < 2; i++) await Promise.all(X.map(x => x.settle()));
  const V = await Promise.all(X.map(x => x.view()));
  const db = async u => (await s.sql(`select * from transactions where user_id=$1`, [u])).map(t => [t.id, +t.amount, t.note, t.shared, !!t.deleted_at, new Date(t.edited_at).getTime()].join('|')).sort();
  const [d1, d2] = [await db(U1), await db(U2)];
  expect(d1.length).toBeGreaterThan(15);
  expect(V[0].own).toEqual(d1); expect(V[1].own).toEqual(d1); expect(V[2].own).toEqual(d2); expect(V[3].own).toEqual(d2);           // every device = the database
  V.forEach(v => expect(v.disk).toEqual(v.own));                                                                                    // and what is on screen = what is on disk
  expect(V[0].goals).toEqual(V[1].goals); expect(V[2].goals).toEqual(V[3].goals);
  const shared = d => d.filter(x => x.includes('|true|false|')).map(x => x.split('|').slice(0, 3).join('|')).sort();
  expect(V[0].partner).toEqual(shared(d2)); expect(V[3].partner).toEqual(shared(d1));                                                // each sees exactly what the other shares
  console.log(`seed ${seed}: ${d1.length}+${d2.length} entries, ${s.calls} requests, history`, JSON.stringify(await s.sql('select why, count(*)::int n from entry_history group by 1')));
});
test('first download is complete even while another device keeps saving', async ({ browser }) => {
  test.setTimeout(90000); const s = await server();
  await s.sql(`insert into transactions (user_id,id,kind,amount,date,edited_at) select '${U1}','b'||g,'expense',g,'2026-11-01',now() from generate_series(1,1700) g`);
  const c = await browser.newContext({ serviceWorkers: 'block' }); await s.attach(c); const p = await c.newPage(); s.lag = 60; let on = true, n = 0;
  const busy = (async () => { while (on) { await s.sql(`update transactions set note='x${n}', edited_at=now() where id = 'b${1 + n++ * 37 % 1700}'`); await new Promise(r => setTimeout(r, 2)); } })();
  await p.goto('http://localhost:4173/#sync'); await p.fill('#email', 'u1@x.com'); await p.fill('#password', 'pw'); await p.getByRole('button', { name: 'Sign in' }).click(); await expect(p.locator('.notice')).toContainText('Last synced', { timeout: 30000 });
  on = false; await busy; expect(await p.evaluate(async () => (await import('/js/store.js')).S.transactions.size)).toBe(1700); console.log('changes during download:', n);
});
test('one bad entry never blocks the others; idle devices ask one small question', async ({ browser }) => {
  const s = await server(), p = await device(browser, s, 'u1@x.com');
  await p.evaluate(async () => { const { save, uid } = await import('/js/store.js'); const b = { kind: 'expense', date: '2026-12-01', account_id: 'cash', to_account_id: null, category_id: 'other', person: null, tag: null, shared: false, flag: null, src: null };
    await save({ transactions: [{ ...b, id: 'ok1', amount: 5, note: 'fine' }, { ...b, id: 'bad', amount: 7, note: 'x'.repeat(2000) }, { ...b, id: 'ok2', amount: 6, note: 'fine' }] }); });
  await p.waitForTimeout(1500); expect((await s.sql(`select id from transactions order by id`)).map(r => r.id)).toEqual(['ok1', 'ok2']);
  await p.goto('http://localhost:4173/#sync'); await expect(p.getByText('1 item could not be uploaded')).toBeVisible();
  await p.evaluate(async () => { const { save } = await import('/js/store.js'); await save({ transactions: { id: 'bad', note: 'short' } }); });
  await p.waitForTimeout(1500); expect((await s.sql(`select 1 from transactions`)).length).toBe(3);
  await p.evaluate(async () => { const y = await import('/js/sync.js'); await y.sync(); await y.sync(); }); await p.waitForTimeout(500); const before = s.calls; await p.evaluate(async () => { const y = await import('/js/sync.js'); await y.sync(); }); expect(s.calls - before).toBe(1);
});
test('a friend on the same database is completely apart', async ({ browser }) => {
  const s = await server(), a = await device(browser, s, 'u1@x.com'); const c = await browser.newContext({ serviceWorkers: 'block' }); await s.attach(c); const f = await c.newPage(); f.ctx = c;
  await f.goto('http://localhost:4173/'); await f.waitForSelector('.hero'); await add(f, 77, 'Groceries', 'Friend milk');                 // he tries the app before he signs in
  await f.goto('http://localhost:4173/#sync'); await f.fill('#email', 'u3@x.com'); await f.fill('#password', 'pw'); await f.getByRole('button', { name: 'Sign in' }).click(); await expect(f.getByText('This device already holds 1 entry.')).toBeVisible(); expect(await f.evaluate(async () => (await import('/js/store.js')).S.meta.user ?? null)).toBe(null);
  await f.getByRole('button', { name: 'Yes, they are mine. Sign in' }).click(); await expect(f.getByText('This login has no access yet')).toBeVisible(); expect((await s.sql('select 1 from transactions')).length).toBe(0);
  await s.sql(`insert into members (user_id, name) values ('33333333-3333-3333-3333-333333333333', 'Friend')`); await now(f); expect((await s.sql('select note from transactions')).map(r => r.note)).toEqual(['Friend milk']);
  await home(a); await add(a, 111, 'Groceries', 'Our shared rice'); await a.getByRole('button', { name: /Our shared rice/ }).click(); await a.locator('#shared').check(); await a.getByRole('button', { name: 'Save entry' }).click(); await now(a);
  await home(f); await f.getByRole('button', { name: /Friend milk/ }).click(); await f.locator('#shared').check(); await f.getByRole('button', { name: 'Save entry' }).click(); await now(f); await now(a);
  const all = p => p.evaluate(async () => { const { S } = await import('/js/store.js'); return [[...S.transactions.values()].map(t => t.note), S.partner.length, S.meta.members.length]; });
  expect(await all(f)).toEqual([['Friend milk'], 0, 1]); expect(await all(a)).toEqual([['Our shared rice'], 0, 2]);
});
test('an entry reopened while it syncs saves without a false warning', async ({ browser }) => {
  const s = await server(), a = await device(browser, s, 'u1@x.com'); await home(a); await add(a, 111, 'Groceries', 'Rice'); await a.getByRole('button', { name: /Rice/ }).click(); await expect.poll(async () => (await s.sql('select 1 from transactions')).length).toBe(1); await a.waitForTimeout(400);
  await a.locator('#shared').check(); await a.getByRole('button', { name: 'Save entry' }).click(); await expect(a.getByRole('dialog')).toHaveCount(0);
});
test('works with the older database until it is updated, and the update keeps data', async ({ browser }) => {
  test.skip(!process.env.OLD_SCHEMA, 'set OLD_SCHEMA'); const s = await server({ schema: fs.readFileSync(process.env.OLD_SCHEMA, 'utf8') }), p = await device(browser, s, 'u1@x.com');
  await home(p); await add(p, 42, 'Groceries', 'Before'); await now(p); expect((await s.sql(`select 1 from transactions where note='Before'`)).length).toBe(1);
  await s.pg.exec(fs.readFileSync('supabase/schema.sql', 'utf8')); await home(p); await add(p, 43, 'Groceries', 'After'); await now(p);
  expect((await s.sql(`select note from transactions order by amount`)).map(r => r.note)).toEqual(['Before', 'After']);
});
test('restoring a backup keeps imported entries linked to Money Manager', async ({ page }) => {
  await page.goto('/'); await page.waitForSelector('.hero'); expect(await page.evaluate(async () => { const { putRaw, backup, restore, S } = await import('/js/store.js'); await putRaw('transactions', [{ id: 'mm:1', kind: 'expense', amount: 5, date: '2026-12-01', account_id: 'cash', category_id: 'other', note: 'a', shared: false, src: 'mm', edited_at: '2026-12-01T00:00:00.000Z', deleted_at: null, dirty: 1 }]); const b = backup(); S.transactions.delete('mm:1'); await restore(b); return S.transactions.get('mm:1').src; })).toBe('mm');
});
test('missing money becomes Untracked spending; same entry twice is noticed', async ({ page }) => {
  await page.goto('/'); await page.waitForSelector('.hero'); await page.evaluate(async () => { const { save, uid } = await import('/js/store.js'); await save({ transactions: { id: uid(), kind: 'opening', amount: 1000, date: '2026-01-01', account_id: 'bank', to_account_id: null, category_id: null, person: null, tag: null, note: null, shared: false, flag: null, src: null } }); });
  await page.goto('/#accounts'); await page.getByRole('button', { name: /Bank account/ }).click(); await page.fill('#bal', '850'); await expect(page.getByText('₹150 is missing')).toBeVisible(); await page.getByRole('button', { name: 'Save account' }).click(); await page.waitForTimeout(300);
  await page.goto('/#home'); await expect(page.locator('.hero .big')).toHaveText('₹150'); await expect(page.getByRole('button', { name: /Untracked/ })).toBeVisible();
  await add(page, 60, 'Groceries', 'Milk'); await page.getByRole('button', { name: 'Add', exact: true }).click(); await page.fill('#amount', '60'); await page.getByRole('button', { name: 'Groceries', exact: true }).click(); await expect(page.getByText('You already have ₹60 for Milk')).toBeVisible();
});
test('both people add the same shared bill; an open entry changed elsewhere is noticed', async ({ browser }) => {
  const s = await server(), a = await device(browser, s, 'u1@x.com'), a2 = await device(browser, s, 'u1@x.com'), w = await device(browser, s, 'u2@x.com');
  await home(a); await a.getByRole('button', { name: 'Add', exact: true }).click(); await a.fill('#amount', '900'); await a.fill('#note', 'Gas'); await a.getByRole('button', { name: 'Groceries', exact: true }).click(); await a.locator('#shared').check(); await a.getByRole('button', { name: 'Save entry' }).click();
  await home(w); await expect(w.getByRole('button', { name: /Latest|All entries/ })).toBeVisible({ timeout: 20000 }); await expect(w.getByText('Gas')).toBeVisible({ timeout: 20000 });      // arrives by itself, nobody pressed Sync
  await w.getByRole('button', { name: 'Add', exact: true }).click(); await w.fill('#amount', '900'); await w.getByRole('button', { name: 'Groceries', exact: true }).click(); await w.locator('#shared').check(); await expect(w.getByText('One already added ₹900 for Gas')).toBeVisible();
  await now(a2); await home(a2); await a2.getByRole('button', { name: /Gas/ }).click(); await a2.fill('#amount', '905');
  await a.getByRole('button', { name: /Gas/ }).click(); await a.fill('#amount', '950'); await a.getByRole('button', { name: 'Save entry' }).click(); await now(a); await a2.evaluate(async () => { const y = await import('/js/sync.js'); await y.sync(true); });
  await a2.getByRole('button', { name: 'Save entry' }).click(); await expect(a2.getByRole('alert')).toContainText('changed on another device (now ₹950)'); await a2.getByRole('button', { name: 'Save entry' }).click(); await now(a2); await now(a);
  expect((await s.sql(`select amount::float a from transactions where note='Gas' and user_id='${U1}'`))[0].a).toBe(905); expect((await s.sql(`select count(*)::int n from entry_history`))[0].n).toBe(2);
});
test('new default categories arrive; the ones you changed stay yours', async ({ page }) => {
  await page.goto('/'); await page.waitForSelector('.hero'); await page.evaluate(async () => { const { S, putRaw, save } = await import('/js/store.js'); const old = { ...S.categories.get('parents'), outside_cap: false }; await putRaw('categories', [old]); await save({ categories: { id: 'fuel', name: 'My fuel' } });
    await new Promise(ok => { const o = indexedDB.open('kanakku'); o.onsuccess = () => { const t = o.result.transaction('categories', 'readwrite'); t.objectStore('categories').delete('festivals'); t.oncomplete = () => { o.result.close(); ok(); }; }; }); });
  await page.reload(); await page.waitForSelector('.hero'); expect(await page.evaluate(async () => { const { S } = await import('/js/store.js'); return [S.categories.get('parents').outside_cap, S.categories.get('fuel').name, S.categories.get('festivals')?.name]; })).toEqual([true, 'My fuel', 'Festivals']);
});
test('import: paid bills are not counted twice, and a wrong file deletes nothing', async ({ page }) => {
  await page.goto('/'); const out = await page.evaluate(async () => {
    const { transform, plan } = await import('/js/importer.js'), raw = rows => ({ version: 5, accounts: [{ uid: 'a', name: 'Bank', grp: '1', sort: 0 }], groups: [], cats: [], rows: rows.map((r, i) => ({ uid: 'x' + i, date: '2026-12-03', type: '1', amount: 10 + i, acc: 'a', note: 'n' + i, utime: 1, ...r })) });
    const many = Array.from({ length: 60 }, () => ({})), first = transform(raw([...many, { uid: 'rent', amount: 9000, note: 'Rent', date: '2026-12-04' }])), have = new Map(first.txns.filter(t => t.id !== 'mm:rent').map(t => [t.id, t]));
    have.set('r:b:2026-12-02', { id: 'r:b:2026-12-02', kind: 'expense', amount: 9000, date: '2026-12-02', src: null, deleted_at: null, edited_at: '2026-12-02T00:00:00Z' });
    const a = plan(first, have, 0), b = plan(transform(raw([{ uid: 'other', note: 'someone else' }])), have, 0);
    return [a.add.length, a.twins, b.remove.length, b.missing]; });
  expect(out).toEqual([0, 1, 0, 60]);
});
test('stays quick with 12,000 entries (about 7 years)', async ({ page }) => {
  await page.goto('/'); await page.waitForSelector('.hero'); await page.evaluate(async () => { const { putRaw } = await import('/js/store.js'); const c = ['groceries', 'fuel', 'snacks', 'rent', 'medical']; await putRaw('transactions', Array.from({ length: 12000 }, (_, i) => { const d = new Date(2026, 11, 22 - i / 5); return { id: 'p' + i, kind: 'expense', amount: 10 + i % 700, date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, account_id: 'cash', category_id: c[i % 5], note: 'Shop ' + i % 90, shared: false, flag: null, src: null, edited_at: d.toISOString(), deleted_at: null, dirty: 0 }; })); });
  const t0 = Date.now(); await page.reload(); await page.waitForSelector('.hero .big'); const open = Date.now() - t0;
  const t1 = Date.now(); await add(page, 5, 'Groceries'); const save = Date.now() - t1; const t2 = Date.now(); await page.getByRole('button', { name: 'Insights' }).click(); await page.waitForSelector('.trend'); const ins = Date.now() - t2;
  const t3 = Date.now(); await page.getByRole('button', { name: 'Future' }).click(); await page.waitForSelector('.hund'); const fut = Date.now() - t3; console.log(`open ${open} ms, add an entry ${save} ms, insights ${ins} ms, future ${fut} ms`); expect(fut).toBeLessThan(3000); expect(open).toBeLessThan(4000); expect(save).toBeLessThan(4000);
});

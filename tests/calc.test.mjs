// Checks the calculations behind the Future and Invest pages. Run: node tests/calc.test.mjs
import assert from 'assert';
import { dailyPool, drawPaths, simulate, monthReport, monthEnd, findings, flow, partsOf, isEveryday, selfCheck } from '../js/analysis.js';
import { outcome, needed, paidIn, periods, yearlyRate, holding, FACTS, PLACES } from '../js/invest.js';
import { forecast, addDays, addMonth, monthStats, coverBills, today as now } from '../js/logic.js';
import { CATEGORIES } from '../js/defaults.js';
const cats = new Map(CATEGORIES.map(c => [c.id, c])), close = (a, b, tol, m) => assert(Math.abs(a - b) <= tol, `${m}: ${a} is not near ${b}`);
const spend = (date, amount, category_id = 'groceries', x = {}) => ({ id: date + amount + category_id + Math.random(), kind: 'expense', date, amount, category_id, note: 'x', ...x });

// ---- replaying your own days
const T = '2026-12-10', same = Array.from({ length: 90 }, (_, i) => spend(addDays(T, -i), 1000));
const flat = dailyPool(same, cats, T); assert(flat.enough); close(flat.perDay, 1000, .01, 'one day');
const args = { start: 100000, income: 50000, received: 50000, rules: [], cats, ready: new Set(), has: () => false, months: 13, from: T }, rows = forecast({ ...args, spend: 40000 }), paths = drawPaths(flat, partsOf(rows, T));
let s = simulate({ paths, start: 100000, rows, spend: 40000 });
s.rows.forEach((r, i) => { close(r.mid, rows[i].end, .1, 'equal days give exactly the plain plan'); close(r.lo, r.hi, .1, 'no luck, no band'); }); assert.equal(s.chance, 0);
// uneven days: the middle stays near the plain plan, the band opens, and more spending never lowers the risk
let seed = 5; const rnd = () => (seed = seed * 48271 % 2147483647) / 2147483647, wild = Array.from({ length: 90 }, (_, i) => spend(addDays(T, -i), rnd() < .1 ? 8000 : 300 + rnd() * 600)), wp = dailyPool(wild, cats, T), wpaths = drawPaths(wp, partsOf(rows, T));
let last = -1; for (const sp of [30000, 40000, 50000, 60000, 70000]) { const f = forecast({ ...args, spend: sp }), x = simulate({ paths: wpaths, start: 100000, rows: f, spend: sp }); assert(x.chance >= last, 'risk grows with spending'); last = x.chance; const e = f[f.length - 1].end, m = x.rows[x.rows.length - 1]; close(m.mid, e, sp * .6, 'middle near the plain plan'); assert(m.lo < m.mid && m.mid < m.hi); } assert(last > .9);
s = simulate({ paths: wpaths, start: 100000, rows, spend: 40000, surprise: 5000 }); const s0 = simulate({ paths: wpaths, start: 100000, rows, spend: 40000 }); assert(s.chance >= s0.chance); close(s0.rows[12].mid - s.rows[12].mid, 5000 * 12.7, 16000, 'surprises cost about their average');
assert.deepEqual(simulate({ paths: drawPaths(wp, partsOf(rows, T)), start: 1e5, rows, spend: 4e4 }), simulate({ paths: wpaths, start: 1e5, rows, spend: 4e4 }), 'same data, same answer');
assert.equal(dailyPool(same.slice(0, 20), cats, T).enough, false); assert.equal(dailyPool([], cats, T).enough, false);
// rent, planned costs, one-time things and savings are not everyday spending
for (const [c, x] of [['rent', {}], ['furniture', {}], ['gold', {}], ['untracked', {}], ['groceries', { id: 'p:a:2026-12-01' }]]) assert.equal(isEveryday(spend(T, 5, c, x), cats), false, c);

// ---- one month
const M = [spend('2026-12-01', 500), spend('2026-12-02', 80, 'snacks', { note: 'Tea' }), spend('2026-12-03', 70, 'snacks', { note: 'tea ' }), spend('2026-12-04', 9000, 'rent'), spend('2026-12-20', 999), spend('2026-11-03', 200), spend('2026-10-03', 400), spend('2026-11-25', 5000)];
const rep = monthReport(M, cats, '2026-12', 10); assert.equal(rep.line.length, 10); assert.equal(rep.line[9], 650); assert.equal(rep.usual[9], 300); assert.equal(rep.usual[30], 2800);
assert.deepEqual(rep.items.get('snacks'), [{ key: 'tea', name: 'Tea', n: 2, v: 150 }]); assert.equal(rep.change.find(x => x.id === 'groceries').diff, 200); assert.equal(rep.sizes[0].n, 2);
const full = monthReport(M, cats, '2026-12', 31), st = monthStats(M, cats, '2026-12'); assert.equal(full.line[30], st.capped, 'the running total ends at the month total'); assert.equal([...full.items.values()].flat().reduce((a, x) => a + x.v, 0), st.spent, 'items add up to the month');
assert.equal(monthEnd(flat, 5000, 0).mid, 5000); close(monthEnd(flat, 5000, 10).mid, 15000, 1, 'ten more days');
assert(findings({ rep: full, cats, pool: flat, cap: 1000, end: { mid: 5000 }, cur: true })[0].kind === 'pace');
let f = flow({ income: 100, byCat: { groceries: 150, rent: 50 }, saving: 10, debt: 0 }, cats); assert.equal(f.from.find(x => x.cls === 'gap').v, 110); f = flow({ income: 300, byCat: { groceries: 150 }, saving: 0, debt: 0 }, cats); assert.equal(f.to.at(-1).v, 150);

// ---- investing
for (const k of ['gold', 'nifty']) for (const years of [1, 5, 10, 20]) for (const step of [0, 10]) {
  const p = { monthly: 5000, lump: 20000, step, years }, o = outcome(k, p); assert(o.min <= o.lo && o.lo <= o.mid && o.mid <= o.hi && o.hi <= o.max, 'in order'); assert.equal(o.periods, PLACES[k].series.length - years * 12); assert.equal(o.line.length, years + 1); close(o.line[0].mid, 20000, .01, 'starts with the first payment'); assert(o.before >= o.mid, 'tax never adds');
  const o2 = outcome(k, { ...p, monthly: 10000, lump: 40000 }); close(o2.before, o.before * 2, 1, 'twice the money, twice the result');
}
close(paidIn({ monthly: 100, lump: 50, step: 10, years: 3 }), 50 + 1200 + 1320 + 1452, .001, 'paid in');
close(yearlyRate({ monthly: 0, lump: 100, step: 0, years: 10 }, 200), 2 ** .1 - 1, 1e-6, 'doubling in ten years');
const b = outcome('bank', { monthly: 0, lump: 100000, step: 0, years: 5 }); close(b.mid, 100000 * (1 + .0605 / 4) ** 20, .01, 'five-year deposit'); close(outcome('own', { monthly: 1000, lump: 0, step: 0, years: 2 }, 0).mid, 24000, .001, 'no interest');
for (const k of ['gold', 'nifty', 'bank']) { const m = needed(k, 1000000, { lump: 50000, step: 5, years: 10 }), o = outcome(k, { monthly: m, lump: 50000, step: 5, years: 10 }); assert(o.mid >= 1000000 && o.mid < 1003500, `${k}: ${m} a month gives ${o.mid}`); }
assert.equal(needed('bank', 100, { lump: 1000, step: 0, years: 1 }), 0); assert(needed('gold', 1e6, { years: 10 }, 0, 'lo') > needed('gold', 1e6, { years: 10 }));
const one = periods('gold', 10, 0); assert.equal(one.w, PLACES.gold.series.length - 120); assert.equal(FACTS.tax, .13);
const day = n => addDays(now(), -n), acc = { id: 'f' }, h = holding(acc, [{ kind: 'transfer', amount: 10000, account_id: 'b', to_account_id: 'f', date: day(730) }, { kind: 'adjustment', amount: 2100, account_id: 'f', date: day(1) }], now()); assert.deepEqual([h.put, h.value, h.gain], [10000, 12100, 2100]); close(h.rate, 10, .05, '10% a year for two years');
// a one-year plan is sold within 12 months: gold before tax, equity 20.8% on all of the gain, no free amount
const g1 = outcome('gold', { monthly: 0, lump: 1e6, step: 0, years: 1 }), n1 = outcome('nifty', { monthly: 0, lump: 1e6, step: 0, years: 1 }); close(g1.mid, g1.before, .01, 'gold, one year'); close(n1.before - n1.mid, (n1.before - 1e6) * .208, 1, 'equity, one year');
const r10 = outcome('gold', { monthly: 5000, lump: 0, step: 0, years: 10 }); close(yearlyRate({ monthly: 5000, lump: 0, step: 0, years: 10 }, r10.lo) * 100, r10.rates[1], .001, 'the yearly return belongs to the amount shown');

// ---- reserve: moving money into your own deposit changes nothing in total, only how soon the reserve is needed
const two = r => ({ ...r, items: [] }), R0 = rows.map(two), a0 = simulate({ paths: wpaths, start: 60000, rows: R0, spend: 48000 }), a1 = simulate({ paths: wpaths, start: 60000, rows: R0, spend: 48000, reserve: R0.map((_, i) => 5000 * i) }), a2 = simulate({ paths: wpaths, start: 60000, rows: R0, spend: 48000, reserve: R0.map((_, i) => 9000 * i) });
assert.equal(a0.chance, a1.chance); assert.equal(a0.uses, a0.chance); assert(a1.uses > a1.chance && a2.uses > a1.uses); assert.deepEqual(a0.rows.map(x => x.mid), a2.rows.map(x => x.mid));
// next month's salary paid on the last days of this month is not expected again
const e0 = forecast({ ...args, spend: 0 }), e1 = forecast({ ...args, spend: 0, early: 50000 }); assert.equal(e0[1].income, 50000); assert.equal(e1[1].income, 0); assert.equal(e1[2].income, 50000);
// untracked money is part of the real pace, but not of "everyday" lists
close(dailyPool([...same, spend(T, 9000, 'untracked')], cats, T).perDay, 1100, .01, 'untracked');
// the self-check uses only what was known then
const long = Array.from({ length: 200 }, (_, i) => spend(addDays('2026-11-30', -i), 1000)), sc = selfCheck([...long, spend('2026-11-05', 90000)], cats, '2026-12'); assert.equal(sc.length, 4); assert(sc.slice(0, 3).every(x => x.inside)); assert.equal(sc[3].inside, false); close(sc[3].hi, 30000, 1, 'November was not known');

// ---- bills covered by your own entries
const rule = (id, freq, start, amount, category_id, x = {}) => ({ id, name: id, kind: 'expense', freq, start, amount, category_id, ...x }), own = (id, date, amount, category_id, x = {}) => ({ id, kind: 'expense', date, amount, category_id, note: '', ...x });
const none = () => false, cov = (rules, list, until = '2027-02-15') => coverBills(rules, list, until, none);
const rent = rule('Rent', 'monthly', '2027-01-02', 9000, 'rent');
let v = cov([rent], [own('a', '2027-01-04', 9000, 'rent')]); assert.deepEqual([...v.keys()], ['r:Rent:2027-01-02']);
assert.equal(cov([rent], [own('a', '2027-01-04', 9000, 'groceries')]).size, 0, 'another category'); assert.equal(cov([rent], [own('a', '2027-01-04', 12000, 'rent')]).size, 0, 'another amount'); assert.equal(cov([rent], [own('a', '2027-01-04', 12000, 'rent', { note: 'House rent' })]).size, 1, 'the name decides');
assert.equal(cov([rule('Mother', 'monthly', '2027-01-01', 10000, 'parents')], [own('a', '2026-12-26', 10000, 'parents')]).size, 0, "December's payment does not tick January");
assert.equal(cov([rent], [own('a', '2027-01-04', 9000, 'rent'), own('b', '2027-01-05', 9000, 'rent')]).size, 1, 'one bill, one payment'); assert.equal(cov([rent, { ...rent, id: 'Shop rent', name: 'Shop rent' }], [own('a', '2027-01-04', 9000, 'rent')]).size, 1, 'one payment, one bill');
v = cov([rule('Function', 'once', '2027-01-31', 50000, 'gifts')], [own('a', '2027-01-20', 20000, 'eating_out', { tag: 'function' }), own('b', '2027-01-30', 12000, 'travel', { tag: 'Function ' })]); assert.deepEqual(v.get('p:Function:2027-01-31'), { spent: 32000, done: false, ids: ['a', 'b'] });
v = cov([rule('Function', 'once', '2027-01-31', 50000, 'gifts')], [own('a', '2027-01-20', 49000, 'gifts', { tag: 'Function' })]); assert.equal(v.get('p:Function:2027-01-31').done, true);
const partly = forecast({ ...args, from: '2027-01-10', spend: 0, rules: [rule('Function', 'once', '2027-01-31', 50000, 'gifts')], spent: () => 32000 }); assert.equal(partly[0].items[0].amount, -18000, 'only the rest is still to pay');
v = coverBills([{ id: 'rd', name: 'RD', kind: 'transfer', freq: 'monthly', start: '2027-01-01', amount: 14000, account_id: 'b', to_account_id: 'rd' }], [{ id: 'x', kind: 'transfer', date: '2027-01-02', amount: 14000, account_id: 'c', to_account_id: 'rd' }], '2027-01-31', none); assert.equal(v.size, 1, 'transfers too');
console.log('all calculations are right');

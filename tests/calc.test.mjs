// Checks the calculations behind the Future and Invest pages. Run: node tests/calc.test.mjs
import assert from 'assert';
import { dailyPool, drawPaths, simulate, monthReport, monthEnd, findings, flow, partsOf, isEveryday } from '../js/analysis.js';
import { outcome, needed, paidIn, periods, yearlyRate, holding, FACTS, PLACES } from '../js/invest.js';
import { forecast, addDays, monthStats, today as now } from '../js/logic.js';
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
console.log('all calculations are right');

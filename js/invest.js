// What an investment plan could become. Nothing here predicts a price: a plan is replayed through every past period
// of the same length, month by month, and the page shows how those periods ended.
import { GOLD, NIFTY, CPI, GOLD_FROM, NIFTY_FROM, GOLD_TO, NIFTY_TO } from './history.js';
import { r2, addMonth, effects, daysApart } from './logic.js';
import { quantile } from './analysis.js';

const grow = (list, yearly) => list.map((p, i) => p * (1 + yearly) ** (i / 12));
const skip = (NIFTY_FROM.slice(0, 4) - GOLD_FROM.slice(0, 4)) * 12 + +NIFTY_FROM.slice(5) - +GOLD_FROM.slice(5);
// Costs, tax and rates, each with its date. This is the place to update them.
export const FACTS = {
  asOf: '2026-12-22',
  goldCost: .0081,          // Gold BeES yearly charge, 30 Nov 2026
  niftyCost: .003,          // a little above the 0.10% to 0.29% of direct plans, Nov 2026
  niftyDividend: .013,      // Nifty 50 with dividends 12.74% a year, without 11.23% (NSE, Jan 2026)
  tax: .13,                 // 12.5% plus 4% cess on long-term gains, 2026-27
  equityFree: 125000,       // equity gains free of this tax each year, 2026-27; gold funds have no such amount
  prices: (CPI[CPI.length - 1] / CPI[CPI.length - 121]) ** .1 - 1,      // average price rise of the last 10 years
};
export const BANK = y => y < 2 ? 6.5 : y < 3 ? 6.65 : y < 5 ? 6.3 : 6.05;       // SBI fixed deposits, from 15 Dec 2026
export const PLACES = {
  gold: { name: 'Gold BeES', series: grow(GOLD, -FACTS.goldCost), cpi: CPI, from: GOLD_FROM, to: GOLD_TO, free: 0, cat: 'gold' },
  nifty: { name: 'Nifty 50 fund', series: grow(NIFTY, FACTS.niftyDividend - FACTS.niftyCost), cpi: CPI.slice(skip), from: NIFTY_FROM, to: NIFTY_TO, free: FACTS.equityFree, soon: .208, cat: 'invest' },
  bank: { name: 'Bank deposit', rate: BANK, cat: 'deposit' },
  own: { name: 'Your own rate', cat: 'invest' },
};
const cleaned = p => ({ monthly: +p.monthly || 0, lump: +p.lump || 0, step: +p.step || 0, years: +p.years || 1 });
export const paidIn = p => { let t = p.lump; for (let y = 0; y < p.years; y++) t += p.monthly * 12 * (1 + p.step / 100) ** y; return t; };
/** After tax. A plan of one year is sold within 12 months: equity funds pay 20% plus cess, gold is taxed at your own slab, which the app does not know. */
const inHand = (v, paid, place, years) => years < 2 ? v - Math.max(0, v - paid) * (place.soon || 0) : v - Math.max(0, v - paid - place.free) * FACTS.tax;

/** The slow part, done once per place, length and yearly raise: for every past period, what ₹1 at the start (one)
 *  and ₹1 a month (mon) became, year by year, and what those payments were worth in the prices of the first month. */
const kept = new Map();
export function periods(kind, years, step) {
  const key = `${kind}|${years}|${step}`; if (kept.has(key)) return kept.get(key);
  const { series: p, cpi } = PLACES[kind], n = years * 12, w = p.length - n, one = [], mon = [], buy = new Float64Array(w), real = new Float64Array(w);
  for (let y = 0; y <= years; y++) { one.push(new Float64Array(w)); mon.push(new Float64Array(w)); }
  for (let i = 0; i < w; i++) {
    let units = 0, m = 1;
    for (let k = 0; k < n; k++) {
      if (k % 12 === 0) { one[k / 12][i] = p[i + k] / p[i]; mon[k / 12][i] = units * p[i + k]; if (k) m *= 1 + step / 100; }
      units += m / p[i + k]; buy[i] += m * cpi[i] / cpi[i + k];
    }
    one[years][i] = p[i + n] / p[i]; mon[years][i] = units * p[i + n]; real[i] = cpi[i] / cpi[i + n];
  }
  const out = { w, one, mon, buy, real };
  if (kept.size > 80) kept.clear();
  kept.set(key, out); return out;
}
/** Yearly return that turns these payments into this value. */
export function yearlyRate(plan, value) {
  const { monthly, lump, step, years } = cleaned(plan), n = years * 12;
  const worth = r => { const g = (1 + r) ** (1 / 12); let v = lump * (1 + r) ** years, m = monthly; for (let k = 0; k < n; k++) { if (k && k % 12 === 0) m *= 1 + step / 100; v += m * g ** (n - k); } return v; };
  if (!(value > 0)) return -1;
  let a = -.95, b = 3; for (let i = 0; i < 50; i++) { const c = (a + b) / 2; worth(c) < value ? a = c : b = c; } return (a + b) / 2;
}
const three = a => { const s = Array.from(a).sort((x, y) => x - y); return { min: s[0], lo: quantile(s, .1), mid: quantile(s, .5), hi: quantile(s, .9), max: s[s.length - 1] }; };
/** Poor (1 in 10 did worse), middle and good (1 in 10 did better) results, in hand after costs and tax. */
export function outcome(kind, plan_, ownRate = 0) {
  const plan = cleaned(plan_), { monthly, lump, step, years } = plan, place = PLACES[kind], paid = paidIn(plan);
  if (!place.series) {
    const r = (place.rate ? place.rate(years) : ownRate) / 100, m = (1 + r / 4) ** (1 / 3), line = [lump], p = 1 + FACTS.prices; let v = lump, a = monthly;
    for (let k = 1; k <= years * 12; k++) { v = (v + a) * m; if (k % 12 === 0) { line.push(v); a *= 1 + step / 100; } }
    let buy = lump; for (let k = 0; k < years * 12; k++) buy += monthly * (1 + step / 100) ** Math.floor(k / 12) / p ** (k / 12);
    return { fixed: true, rate: r * 100, paid, lo: v, mid: v, hi: v, real: v / p ** years, buy, line: line.map(x => ({ lo: x, mid: x, hi: x })) };
  }
  const { w, one, mon, buy, real } = periods(kind, years, step), ends = new Float64Array(w), hand = new Float64Array(w), today = new Float64Array(w), cost = new Float64Array(w);
  let below = 0, behind = 0, wi = 0, bi = 0;
  for (let i = 0; i < w; i++) {
    const v = ends[i] = lump * one[years][i] + monthly * mon[years][i]; hand[i] = inHand(v, paid, place, years); today[i] = hand[i] * real[i]; cost[i] = lump + monthly * buy[i];
    if (v < paid) below++; if (v * real[i] < cost[i]) behind++;
    if (v < ends[wi]) wi = i; if (v > ends[bi]) bi = i;
  }
  const at = i => [addMonth(place.from, i), addMonth(place.from, i + years * 12)], e = three(ends), h = three(hand);
  const line = one.map((_, y) => { const { lo, mid, hi } = three(one[y].map((o, i) => lump * o + monthly * mon[y][i])); return { lo, mid, hi }; });
  return { paid, ...h, before: e.mid, real: three(today).mid, buy: three(cost).mid, periods: w, below: below / w, behind: behind / w, worst: at(wi), best: at(bi), line, rates: paid > 0 ? [h.min, h.lo, h.mid, h.hi, h.max].map(v => yearlyRate(plan, v) * 100) : null };       // after costs and tax, like the amounts
}
/** Monthly amount needed to reach a target, in a middle (mid) or poor (lo) past period. */
export function needed(kind, target, plan, ownRate = 0, which = 'mid') {
  const p = cleaned(plan), place = PLACES[kind];
  const at = m => {
    if (!place.series) return outcome(kind, { ...p, monthly: m }, ownRate)[which];
    const { w, one, mon } = periods(kind, p.years, p.step), paid = paidIn({ ...p, monthly: m }), h = new Float64Array(w);
    for (let i = 0; i < w; i++) h[i] = inHand(p.lump * one[p.years][i] + m * mon[p.years][i], paid, place, p.years);
    return quantile(h.sort(), which === 'lo' ? .1 : .5);
  };
  if (at(0) >= target) return 0;
  let a = 0, b = Math.max(100, target); for (let i = 0; i < 40 && b - a > .5; i++) { const c = (a + b) / 2; at(c) < target ? a = c : b = c; }
  return Math.ceil(b / 10) * 10;
}
/** An account you invest through: money put in, value now, and the yearly return once a year has passed. */
export function holding(acc, txns, today) {
  const flows = []; let value = 0, put = 0, changed = null;
  for (const t of txns) if (t.date <= today) for (const [id, v] of effects(t)) if (id === acc.id) {
    value += v;
    if (t.kind === 'adjustment' || t.kind === 'income') { if (!changed || t.date > changed) changed = t.date; }      // growth or loss, not money you added
    else { put += v; flows.push([daysApart(today, t.date) / 365, v]); }
  }
  const age = Math.max(0, ...flows.map(f => f[0])), f = r => flows.reduce((s, [y, v]) => s + v * (1 + r) ** y, 0); let rate = null;
  if (age >= 1 && put > 0 && value > 0 && changed) { let a = -.95, b = 5; for (let i = 0; i < 60; i++) { const c = (a + b) / 2; f(c) < value ? a = c : b = c; } rate = (a + b) / 2 * 100; }
  return { acc, put: r2(put), value: r2(value), gain: r2(value - put), rate, changed };
}

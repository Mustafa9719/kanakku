// Looks for patterns in your spending, and replays your own days to see how the next year could go.
// Pure calculations: no screen, no database.
import { r2, sum, monthOf, addMonth, daysIn, addDays, parse, median, planned, monthStats } from './logic.js';
import { LUMPY } from './defaults.js';

const nat = (t, cats) => t.kind !== 'expense' ? null : (cats.get(t.category_id)?.nature || 'want');
export const isSpend = (t, cats) => { const n = nat(t, cats); return n === 'need' || n === 'want'; };
/** Counts toward the monthly limit. Same rule as monthStats. */
export const isCapped = (t, cats) => isSpend(t, cats) && !cats.get(t.category_id)?.outside_cap && !planned(t);
/** Everyday spending: inside the limit, without one-time things such as furniture, repairs and insurance. */
export const isEveryday = (t, cats) => isCapped(t, cats) && !LUMPY.has(t.category_id) && t.category_id !== 'untracked';
export const quantile = (sorted, p) => { if (!sorted.length) return 0; const k = (sorted.length - 1) * p, f = Math.floor(k), c = Math.min(sorted.length - 1, f + 1); return sorted[f] + (sorted[c] - sorted[f]) * (k - f); };

/** Untracked money was spent too, so it belongs to your real pace even though nobody knows on what. */
const inPace = (t, cats) => isEveryday(t, cats) || (t.category_id === 'untracked' && isCapped(t, cats));
/** One total per day, oldest first, for the last `days` days that have been recorded. */
export function dailyPool(txns, cats, today, days = 90) {
  const rows = txns.filter(t => t.date <= today && inPace(t, cats));
  if (!rows.length) return { days: [], from: null, to: null, perDay: 0, enough: false };
  let first = rows[0].date, to = rows[0].date; const by = new Map();
  for (const t of rows) { if (t.date < first) first = t.date; if (t.date > to) to = t.date; by.set(t.date, (by.get(t.date) || 0) + +t.amount); }
  const back = addDays(to, 1 - days), from = back > first ? back : first, out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(by.get(d) || 0);
  const perDay = sum(out) / out.length;
  return { days: out, from, to, perDay, enough: out.length >= 30 && out.filter(x => x > 0).length >= 10 && perDay > 0 };
}
/** One-time costs that were not in the plan: average of the last full months. */
export function pastSurprises(txns, cats, month, n = 6) {
  const m = Array.from({ length: n }, (_, i) => addMonth(month, i - n)), by = Object.fromEntries(m.map(x => [x, 0])); let first = '9999';
  for (const t of txns) { const k = monthOf(t.date); if (k < first) first = k; if (k in by && isCapped(t, cats) && LUMPY.has(t.category_id)) by[k] += +t.amount; }
  const full = m.filter(x => x > first); return full.length ? r2(sum(full, x => by[x]) / full.length) : 0;
}

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const RUNS = 2000;
/** The slow part, done once. For every run and month: what share of a normal month's spending happens (1 = normal).
 *  Whole weeks are drawn, so weekends and shopping days stay together. Each run first draws its own 13 weeks of
 *  history, because three months of records are only a sample of how you live. Moving a slider only rescales these
 *  numbers, so two plans are always compared on the same luck. */
export function drawPaths(pool, parts, runs = RUNS, seed = 2026) {
  const R = rng(seed), n = pool.days.length, M = parts.length, U = new Float64Array(runs * M), X = new Float64Array(runs * M), mean = pool.perDay || 1;
  const own = new Int32Array(13);
  for (let r = 0; r < runs; r++) {
    for (let k = 0; k < 13; k++) own[k] = Math.floor(R() * n);
    for (let i = 0; i < M; i++) {
      let s = 0, left = parts[i].days;
      while (left > 0) { const at = own[Math.floor(R() * 13)], k = Math.min(7, left); for (let d = 0; d < k; d++) s += pool.days[(at + d) % n]; left -= k; }
      U[r * M + i] = s / mean / parts[i].of;
      X[r * M + i] = R() < .25 * parts[i].days / parts[i].of ? 4 * (.5 + R()) : 0;      // a surprise about every fourth month
    }
  }
  return { U, X, M, runs };
}
/** rows: income and items of each month (items without moves into your own reserve). start: free money plus reserve.
 *  reserve: how much of it is reserve at the end of each month, such as a deposit you can break or an emergency fund.
 *  Returns low / middle / high month ends, the chance of running out, and the chance of needing the reserve. */
export function simulate({ paths, start, rows, spend, surprise = 0, reserve = [] }) {
  const { U, X, M, runs } = paths, pot = new Float64Array(runs).fill(start), low = new Float64Array(runs).fill(Infinity), dead = new Uint8Array(runs), dip = new Uint8Array(runs), out = [];
  let short = 0, uses = 0;
  for (let i = 0; i < M; i++) {
    const fixed = rows[i].income + sum(rows[i].items, x => x.amount), keep = Math.max(0, reserve[i] || 0);
    for (let r = 0; r < runs; r++) {
      const v = pot[r] += fixed - U[r * M + i] * spend - X[r * M + i] * surprise;
      if (v < low[r]) low[r] = v;
      if (v < 0 && !dead[r]) { dead[r] = 1; short++; }
      if (v < keep && !dip[r]) { dip[r] = 1; uses++; }
    }
    const s = Float64Array.from(pot).sort();
    out.push({ month: rows[i].month, lo: quantile(s, .1), mid: quantile(s, .5), hi: quantile(s, .9), short: short / runs, uses: Math.max(short, uses) / runs });
  }
  const ls = Float64Array.from(low).sort();
  return { rows: out, chance: short / runs, uses: Math.max(short, uses) / runs, low: { lo: quantile(ls, .1), mid: quantile(ls, .5) } };
}
/** Marks its own work: stand at the start of each past month, use only what was known then, and compare with what really happened. */
export function selfCheck(txns, cats, month, n = 4) {
  const out = [];
  for (let k = n; k >= 1; k--) {
    const m = addMonth(month, -k), eve = addDays(m + '-01', -1), known = txns.filter(t => t.date <= eve), pool = dailyPool(known, cats, eve), days = daysIn(m);
    if (!pool.enough) continue;
    const once = pastSurprises(known, cats, m), p = drawPaths(pool, [{ days, of: days }], 1000, 11), s = Array.from(p.U, (u, i) => u * pool.perDay * days + p.X[i] * once).sort((a, b) => a - b), real = monthStats(txns, cats, m).capped;
    out.push({ month: m, lo: quantile(s, .1), mid: quantile(s, .5), hi: quantile(s, .9), real, inside: real >= quantile(s, .1) && real <= quantile(s, .9) });
  }
  return out;
}
/** How this month could end, from what is already spent. */
export function monthEnd(pool, spent, daysLeft, runs = 1000) {
  if (!pool.enough) return null;
  if (daysLeft <= 0) return { lo: spent, mid: spent, hi: spent };
  const p = drawPaths(pool, [{ days: daysLeft, of: 1 }], runs, 7), s = Array.from(p.U, u => spent + u * pool.perDay).sort((a, b) => a - b);
  return { lo: quantile(s, .1), mid: quantile(s, .5), hi: quantile(s, .9) };
}
export const chanceText = c => c <= 0 ? 'Almost none' : c < .01 ? 'Under 1 in 100' : c > .99 ? 'Almost certain' : `${Math.round(c * 100)} in 100`;

/** Everything the Spending page shows about one month. `day` limits it to the first days of a month that is still running. */
export function monthReport(txns, cats, month, day) {
  const prev = [1, 2, 3].map(i => addMonth(month, -i)), last = daysIn(month), cum = new Map([month, ...prev].map(m => [m, new Float64Array(32)]));
  const items = new Map(), now = new Map(), was = new Map(), size = [[0, 100, 'Under ₹100'], [100, 300, '₹100 to ₹299'], [300, 1000, '₹300 to ₹999'], [1000, 3000, '₹1,000 to ₹2,999'], [3000, Infinity, '₹3,000 and more']].map(([lo, hi, name]) => ({ lo, hi, name, n: 0, v: 0 }));
  const seen = new Set(); let biggest = null;
  for (const t of txns) {
    const m = monthOf(t.date); if (!cum.has(m) || !isSpend(t, cats)) continue;
    const d = +t.date.slice(8), a = +t.amount, cap = isCapped(t, cats), ev = isEveryday(t, cats), id = cats.has(t.category_id) ? t.category_id : 'other';
    if (cap) cum.get(m)[d] += a;
    if (m === month) {
      const k = (t.note || '').trim().toLowerCase(), c = items.get(id) || items.set(id, new Map()).get(id), x = c.get(k) || c.set(k, { key: k, name: t.note?.trim() || 'No note', n: 0, v: 0 }).get(k);
      x.n++; x.v += a;
      if (d > day) continue;                    // dated later, such as a bill entered early
      if (ev) { now.set(id, (now.get(id) || 0) + a); const z = size.find(s => a >= s.lo && a < s.hi); z.n++; z.v += a; if (!biggest || a > biggest.amount) biggest = t; }
    } else { seen.add(m); if (ev && d <= day) was.set(id, (was.get(id) || 0) + a); }
  }
  const have = prev.filter(m => seen.has(m));
  for (const a of cum.values()) for (let d = 1; d < 32; d++) a[d] += a[d - 1];
  const line = Array.from(cum.get(month).slice(1, day + 1)), usual = have.length ? Array.from({ length: last }, (_, i) => median(have.map(m => cum.get(m)[Math.min(i + 1, 31)]))) : null;
  const change = have.length ? [...new Set([...now.keys(), ...was.keys()])].map(id => ({ id, now: r2(now.get(id) || 0), was: r2((was.get(id) || 0) / have.length) })).map(x => ({ ...x, diff: r2(x.now - x.was) })).filter(x => Math.abs(x.diff) >= 100).sort((a, b) => b.diff - a.diff) : [];
  const list = new Map([...items].map(([id, m]) => [id, [...m.values()].map(x => ({ ...x, v: r2(x.v) })).sort((a, b) => b.v - a.v)]));
  return { month, day, last, prev: have, line, usual, change, items: list, sizes: size, biggest, everyday: r2(sum([...now.values()])) };
}
/** Average for each weekday, Sunday first, over the days in the pool. */
export function weekdays(pool) {
  const s = Array.from({ length: 7 }, () => ({ v: 0, n: 0 })); if (!pool.from) return [];
  const d = parse(pool.from).getDay(); pool.days.forEach((v, i) => { const x = s[(d + i) % 7]; x.v += v; x.n++; });
  return s.map(x => x.n ? x.v / x.n : 0);
}
/** The few things worth knowing, biggest rupee effect first. */
export function findings({ rep, cats, pool, cap, end, cur }) {
  const out = [], name = id => cats.get(id)?.name || 'Other', R = n => Math.round(n / 10) * 10;
  if (cur && cap && end && end.mid > cap * 1.02) out.push({ kind: 'pace', v: R(end.mid - cap), rank: 1e9, end: R(end.mid) });
  const up = rep.change[0], down = rep.change[rep.change.length - 1];
  if (up?.diff >= 500) out.push({ kind: 'up', id: up.id, name: name(up.id), v: up.diff, now: up.now, was: up.was, rank: up.diff });
  if (down?.diff <= -500) out.push({ kind: 'down', id: down.id, name: name(down.id), v: -down.diff, now: down.now, was: down.was, rank: -down.diff * .8 });
  const small = rep.sizes.slice(0, 2), sn = sum(small, x => x.n), sv = sum(small, x => x.v);
  if (sn >= 12 && sv >= rep.everyday * .1) out.push({ kind: 'small', n: sn, v: r2(sv), rank: sv * .5 });
  const w = pool.enough ? weekdays(pool) : [], top = w.length ? w.indexOf(Math.max(...w)) : -1, rest = top >= 0 ? sum(w.filter((_, i) => i !== top)) / 6 : 0;
  if (top >= 0 && rest > 0 && w[top] > rest * 1.6 && pool.days.length >= 56) out.push({ kind: 'day', day: ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][top], v: r2(w[top]), rest: r2(rest), rank: (w[top] - rest) * 4 * .6 });
  if (rep.biggest && +rep.biggest.amount >= rep.everyday * .15 && rep.everyday > 2000) out.push({ kind: 'big', t: rep.biggest, v: +rep.biggest.amount, rank: +rep.biggest.amount * .4 });
  return out.sort((a, b) => b.rank - a.rank).slice(0, 3);
}
/** Where the money that came in went. */
export function flow(s, cats) {
  const g = {}; for (const [id, v] of Object.entries(s.byCat)) { const k = cats.get(id)?.grp || 'Other'; g[k] = (g[k] || 0) + v; }
  const to = Object.entries(g).map(([name, v]) => ({ name, v: r2(v), cls: 'need' })).sort((a, b) => b.v - a.v);
  if (s.saving > 0) to.push({ name: 'Saved', v: s.saving, cls: 'saving' });
  if (s.debt > 0) to.push({ name: 'Loan repaid', v: s.debt, cls: 'debt' });
  const out = sum(to, x => x.v), gap = r2(s.income - out);
  if (gap > 0) to.push({ name: 'Not spent', v: gap, cls: 'kept' });
  return { from: [...(s.income > 0 ? [{ name: 'Money in', v: s.income, cls: 'in' }] : []), ...(gap < 0 ? [{ name: 'From your savings', v: -gap, cls: 'gap' }] : [])], to, total: Math.max(s.income, out) };
}
/** Categories against months, biggest first; the rest together in one row. */
export function grid(list, cats, top = 12) {
  const tot = {}; for (const s of list) for (const [id, v] of Object.entries(s.byCat)) tot[id] = (tot[id] || 0) + v;
  const ids = Object.keys(tot).sort((a, b) => tot[b] - tot[a]), main = ids.slice(0, top), rest = ids.slice(top);
  const rows = main.map(id => ({ id, name: cats.get(id)?.name || 'Other', v: list.map(s => s.byCat[id] || 0) }));
  if (rest.length) rows.push({ id: null, name: `${rest.length} smaller ones`, v: list.map(s => sum(rest, id => s.byCat[id] || 0)) });
  return { rows, max: Math.max(1, ...rows.flatMap(r => r.v)) };
}
/** Days left in each forecast month, for the simulation. */
export const partsOf = (rows, today) => rows.map((x, i) => ({ of: daysIn(x.month), days: i ? daysIn(x.month) : daysIn(x.month) - +today.slice(8) + 1 }));

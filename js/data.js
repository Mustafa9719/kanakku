// Shared answers built from the stored entries. Each is worked out once and kept until something changes.
import { S, txns, cats, accounts, list, prefs, memo } from './store.js';
import { sum, r2, today, monthOf, monthName, addMonth, monthStats, balances, dueDates, forecast, lowest, median, daysApart } from './logic.js';
import { dailyPool, drawPaths, partsOf, pastSurprises, simulate } from './analysis.js';
import { READY } from './defaults.js';

export const stats = (m, d) => memo(`st${m}${d || ''}`, () => monthStats(txns(), cats(), m, d));
export const bal = () => memo('bal', () => balances(txns()));
export const has = id => S.transactions.has(id);
export const due = until => list('recurring').filter(r => !r.auto).flatMap(r => dueDates(r, until, has).map(date => ({ r, date }))).sort((a, b) => a.date.localeCompare(b.date));
export const other = () => (S.meta.members || []).find(m => m.user_id !== S.meta.user?.id)?.name;
export const flagged = () => txns().filter(t => t.flag);
export const mon = m => monthName(m, { month: 'long', ...(m.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) });

/** Entries may stop some days ago, for example between two imports. Then the last entry is the day to count from,
 *  or seven days of entries would be compared with three weeks of "usual". Bills added by the app do not count. */
export const asOf = () => memo('asof', () => {
  const t = today(), l = txns().find(x => x.date <= t && !/^[pr]:/.test(x.id))?.date, first = monthOf(t) + '-01';
  return !l || daysApart(t, l) < 3 ? t : l < first ? first : l;
});

export const MONTHS = 13;                                     // the rest of this month and the 12 after it
/** Everything the Future page works from. */
export const planData = () => memo('plan', () => {
  const t = today(), m = monthOf(t), b = bal(), acc = accounts().filter(a => READY.includes(a.type)), full = [-1, -2, -3].map(i => stats(addMonth(m, i))).filter(x => x.spent > 0);
  const recent = full.map(x => x.capped), usual = r2(median(recent)), cap = +prefs().cap || 0;
  const income = +(prefs().plan_income ?? median(full.map(x => x.income))) || 0, spend = +(prefs().plan_spend ?? (cap || usual)) || 0;
  const start = sum(acc, a => b[a.id]), look = spend => forecast({ start, income, spend, received: stats(m).income, rules: list('recurring'), cats: cats(), ready: new Set(acc.map(a => a.id)), has, months: MONTHS, from: asOf() });
  const rows = look(spend), real = usual > spend * 1.05 ? look(usual) : null;
  return { look, real, realShort: real?.find(x => x.end < 0), start, income, spend, usual, recent, rows, low: lowest(rows), short: rows.find(x => x.end < 0), deposits: sum(accounts().filter(a => a.type === 'deposit'), a => b[a.id]) };
});
/** Your own days, drawn into 2,000 possible years. Null while there are too few entries. */
export const pool = () => memo('pool', () => dailyPool(txns(), cats(), today()));
const paths = () => memo('paths', () => pool().enough ? drawPaths(pool(), partsOf(planData().rows, asOf())) : null);
export const pace = () => memo('pace', () => pool().enough ? Math.round(pool().perDay * 365 / 12 / 100) * 100 : 0);
export const surprises = () => memo('surp', () => pastSurprises(txns(), cats(), monthOf(today())));
export const usualSurprise = () => Math.min(5000, Math.round(surprises() / 1000) * 1000);

/** A possible future. w: { spend, surprise, off: ids of planned costs left out, invest, from }, cost: { amount, month } */
export function future(w = {}, cost = null) {
  const p = planData(), spend = w.spend ?? p.spend, surprise = pool().enough ? w.surprise ?? usualSurprise() : 0, off = w.off || [];
  let end = p.start;
  const rows = p.look(spend).map((x, i) => {
    const items = x.items.filter(k => !off.includes(k.id));
    if (w.invest > 0 && x.month >= (w.from || '')) items.push({ id: 'invest', name: 'New investment', amount: -w.invest });
    if (cost && x.month === cost.month) items.push({ id: 'cost', name: 'This purchase', amount: -cost.amount });
    const part = i ? 1 : x.spend / (spend || 1), s = r2(surprise * part);
    end = r2(end + x.income - x.spend - s + sum(items, k => k.amount));
    return { ...x, items, surprise: s, end };
  });
  const sim = paths() && simulate({ paths: paths(), start: p.start, rows, spend, surprise });
  return { rows, sim, spend, surprise, low: lowest(rows), short: rows.find(x => x.end < 0) };
}
/** The plan as it is saved, without any "what if". */
export const base = () => memo('base', () => future());

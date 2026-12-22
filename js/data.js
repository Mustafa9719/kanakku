// Shared answers built from the stored entries. Each is worked out once and kept until something changes.
import { S, txns, cats, accounts, list, prefs, memo, has, spentOn } from './store.js';
import { sum, r2, today, monthOf, monthName, addMonth, daysIn, monthStats, balances, dueDates, forecast, lowest, median, daysApart, occId, goalStats, isPlan } from './logic.js';
import { dailyPool, drawPaths, partsOf, pastSurprises, simulate, selfCheck } from './analysis.js';
import { READY } from './defaults.js';

export { has };
export const stats = (m, d) => memo(`st${m}${d || ''}`, () => monthStats(txns(), cats(), m, d));
export const bal = () => memo('bal', () => balances(txns()));
export const due = until => list('recurring').filter(r => !r.auto).flatMap(r => dueDates(r, until, has).map(date => ({ r, date, spent: spentOn(occId(r, date)), like: isPlan(r) && r.kind === 'expense' ? alike(r, date) : [] }))).sort((a, b) => a.date.localeCompare(b.date));
/** Entries near a planned cost whose note names it, such as "Function hall" for "Big function". Only a suggestion: you decide. */
export const alike = (r, date) => {
  const tags = new Set(txns().map(t => (t.tag || '').toLowerCase())), words = r.name.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 4 && !tags.has(w) && !['after', 'before', 'first', 'monthly', 'yearly', 'insurance', 'service'].includes(w));
  return words.length ? txns().filter(t => t.kind === 'expense' && !t.tag && !/^[rp]:/.test(t.id) && t.note && daysApart(t.date, date) <= 60 && words.some(w => t.note.toLowerCase().includes(w))) : [];
};
export const other = () => (S.meta.members || []).find(m => m.user_id !== S.meta.user?.id)?.name;
export const flagged = () => txns().filter(t => t.flag);
export const mon = m => monthName(m, { month: 'long', ...(m.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) });

/** Entries may stop some days ago, for example between two imports. Then the last entry is the day to count from,
 *  or seven days of entries would be compared with three weeks of "usual". Bills added by the app do not count. */
export const lastEntry = () => memo('laste', () => txns().find(x => x.date <= today() && !/^[pr]:/.test(x.id))?.date);
export const asOf = () => memo('asof', () => {
  const t = today(), l = lastEntry(), first = monthOf(t) + '-01';
  return !l || daysApart(t, l) < 3 ? t : l < first ? first : l;
});

export const MONTHS = 13;                                     // the rest of this month and the 12 after it
const lastThree = () => [-1, -2, -3].map(i => addMonth(monthOf(today()), i));

// ---- money you keep apart
/** A deposit you could break if you had to. An advance for a house is not one. You can change this on the Future page. */
export const isReserve = a => a.type === 'deposit' && ((S.meta.reserve || {})[a.id] ?? !/advance|rent|security|lease/i.test(a.name));
export const deposits = () => accounts().filter(a => a.type === 'deposit' && (bal()[a.id] || 0) >= 1);
export const emergency = () => list('goals').find(g => /emergen/i.test(g.name) && g.target > 0);
/** Money you move into a deposit or an investment every month without a bill for it, seen in at least 2 of the last 3 full months. */
export const savers = () => memo('savers', () => {
  const ready = new Set(accounts().filter(a => READY.includes(a.type)).map(a => a.id)), three = lastThree(), now = monthOf(today()), ruled = new Set(list('recurring').filter(r => r.kind === 'transfer').map(r => r.to_account_id));
  return accounts().filter(a => ['deposit', 'investment'].includes(a.type) && !a.hidden && !ruled.has(a.id)).map(a => {
    const m = {}; for (const t of txns()) if (t.kind === 'transfer' && t.to_account_id === a.id && ready.has(t.account_id)) m[monthOf(t.date)] = (m[monthOf(t.date)] || 0) + +t.amount;
    return { id: a.id, name: a.name, reserve: isReserve(a), amount: Math.round(median(three.map(x => m[x] || 0)) / 500) * 500, paid: m[now] || 0 };
  }).filter(x => x.amount > 0);
});
/** Categories outside the limit, such as rent, that you pay most months but have no bill for. */
const unbilled = () => memo('unbilled', () => {
  const ruled = new Set(list('recurring').map(r => r.category_id)), now = stats(monthOf(today()));
  return [...cats().values()].filter(c => c.outside_cap && ['need', 'want'].includes(c.nature) && !ruled.has(c.id)).map(c => ({ id: 'usual:' + c.id, name: `${c.name}, your usual`, amount: r2(median(lastThree().map(m => stats(m).byCat[c.id] || 0))), paid: now.byCat[c.id] || 0 })).filter(x => x.amount > 0);
});
/** Next month's salary that arrived in the last days of this month, so it is not counted twice. */
const early = () => {
  const m = monthOf(today()), sal = txns().filter(t => t.kind === 'income' && t.category_id === 'salary' && monthOf(t.date) === m).sort((a, b) => a.date.localeCompare(b.date));
  return sal.length > 1 && +sal[0].date.slice(8) <= 12 ? sum(sal.slice(1).filter(t => +t.date.slice(8) > daysIn(m) - 7 && t.amount > sal[0].amount * .5), t => t.amount) : 0;
};

/** Everything the Future page works from. */
export const planData = () => memo('plan', () => {
  const t = today(), m = monthOf(t), b = bal(), acc = accounts().filter(a => READY.includes(a.type)), full = lastThree().map(x => stats(x)).filter(x => x.spent > 0);
  const recent = full.map(x => x.capped), usual = r2(median(recent)), cap = +prefs().cap || 0, autoIncome = r2(median(full.map(x => x.income)));
  const income = +(prefs().plan_income ?? autoIncome) || 0, spend = +(prefs().plan_spend ?? (cap || usual)) || 0, soon = early();
  const start = sum(acc, a => b[a.id]), em = emergency(), aside = em ? Math.max(0, Math.min(goalStats(em, list('goal_entries')).saved, Math.max(0, start))) : 0;
  const look = spend => forecast({ start, income, spend, received: r2(stats(m).income - soon), early: soon, spent: spentOn, rules: list('recurring'), cats: cats(), ready: new Set(acc.map(a => a.id)), has, months: MONTHS, from: asOf() });
  return { look, start, aside, income, autoIncome, spend, usual, recent, rows: look(spend) };
});
/** Your own days, drawn into 2,000 possible years. Null while there are too few entries. */
export const pool = () => memo('pool', () => dailyPool(txns(), cats(), today()));
const paths = () => memo('paths', () => pool().enough ? drawPaths(pool(), partsOf(planData().rows, asOf())) : null);
export const pace = () => memo('pace', () => pool().enough ? Math.round(pool().perDay * 365 / 12 / 100) * 100 : 0);
export const surprises = () => memo('surp', () => Math.round(pastSurprises(txns(), cats(), monthOf(today())) / 100) * 100);
export const usualSurprise = () => Math.min(5000, Math.round(surprises() / 1000) * 1000);
export const graded = () => memo('graded', () => selfCheck(txns(), cats(), monthOf(today())));

/** A possible future. w: { spend, surprise, save (into deposits), off: ids of planned costs left out, invest, from }, cost: { amount, month }.
 *  Each row: end = free money, kept = reserve. Moving money into your own deposit makes free money smaller and the reserve bigger. */
export function future(w = {}, cost = null, { sim: want = true } = {}) {
  const p = planData(), spend = w.spend ?? p.spend, surprise = pool().enough ? w.surprise ?? usualSurprise() : 0, off = w.off || [], res = new Set(deposits().filter(isReserve).map(a => a.id)), ready = a => !!a && READY.includes(S.accounts.get(a)?.type);
  const sv = savers(), all = sum(sv, x => x.amount), scale = w.save == null || !all ? 1 : w.save / all;
  for (const x of sv) if (x.reserve) res.add(x.id);
  const kept0 = r2(sum(deposits().filter(isReserve), a => bal()[a.id]) + p.aside), months = p.look(spend);
  let end = r2(p.start - p.aside), kept = kept0;
  const rows = months.map((x, i) => {
    const items = x.items.filter(k => !off.includes(k.id)).map(k => ({ ...k, move: (res.has(k.to) && ready(k.from)) || (res.has(k.from) && ready(k.to)) }));
    for (const u of unbilled()) { const v = i ? u.amount : r2(u.amount - u.paid); if (v > 0) items.push({ id: u.id, name: u.name, amount: -v }); }
    for (const k of sv) { const v = Math.round((k.amount * scale) - (i ? 0 : k.paid)); if (v > 0) items.push({ id: 'save:' + k.id, name: `Into ${k.name}`, amount: -v, move: k.reserve }); }
    if (w.invest > 0 && x.month >= (w.from || '')) items.push({ id: 'invest', name: 'New investment', amount: -w.invest });
    if (cost && x.month === cost.month) items.push({ id: 'cost', name: 'This purchase', amount: -cost.amount });
    const part = i ? 1 : x.spend / (spend || 1), s = r2(surprise * part), moved = -sum(items.filter(k => k.move), k => k.amount);
    kept = r2(kept + moved); end = r2(end + x.income - x.spend - s + sum(items, k => k.amount));
    return { ...x, items, surprise: s, end, kept };
  });
  const sim = want && paths() && simulate({ paths: paths(), start: r2(p.start - p.aside + kept0), rows: rows.map(x => ({ ...x, items: x.items.filter(k => !k.move) })), spend, surprise, reserve: rows.map(x => x.kept) });
  return { rows, sim, spend, surprise, save: r2(all * scale), start: r2(p.start - p.aside), kept: kept0, low: lowest(rows), short: rows.find(x => x.end + x.kept < 0), dips: rows.find(x => x.end < 0) };
}
/** The plan as it is saved, without any "what if". */
export const base = () => memo('base', () => future());
/** The same without the 2,000 years: quick enough for the Home screen. */
export const outlook = () => memo('outlook', () => future({}, null, { sim: false }));

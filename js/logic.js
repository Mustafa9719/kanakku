// Pure calculations: no screen, no database. Easy to test.
export const r2 = n => Math.round((+n || 0) * 100) / 100;
export const sum = (list, f = x => x) => r2(list.reduce((s, x) => s + (+f(x) || 0), 0));

const f0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const f2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function rs(n, exact = false) {
  n = r2(n);
  const a = Math.abs(n), body = exact && a % 1 ? f2.format(a) : f0.format(a);
  return (n < 0 && body !== '0' ? '−' : '') + '₹' + body;
}

const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
export const monthOf = s => s.slice(0, 7);
export const daysIn = m => { const [y, k] = m.split('-').map(Number); return new Date(y, k, 0).getDate(); };
export const addMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return ymd(new Date(y, k - 1 + n, 1)).slice(0, 7); };
export const monthName = (m, o = { month: 'long', year: 'numeric' }) => parse(m + '-01').toLocaleDateString('en-IN', o);
export function dayName(s) {
  const t = today();
  if (s === t) return 'Today';
  if (s === addDays(t, -1)) return 'Yesterday';
  if (s === addDays(t, 1)) return 'Tomorrow';
  const o = { weekday: 'short', day: 'numeric', month: 'short' };
  if (s.slice(0, 4) !== t.slice(0, 4)) o.year = 'numeric';
  return parse(s).toLocaleDateString('en-IN', o);
}

export const KINDS = {
  expense: 'Expense', income: 'Income', transfer: 'Transfer', person_out: 'Gave money',
  person_in: 'Got money', adjustment: 'Balance correction', opening: 'Opening balance', settle: 'Marked settled',
};

/** How one entry changes each account: [[accountId, +/-amount], ...] */
export function effects(t) {
  const a = +t.amount;
  switch (t.kind) {
    case 'expense': case 'person_out': return [[t.account_id, -a]];
    case 'income': case 'person_in': case 'adjustment': case 'opening': return [[t.account_id, a]];
    case 'transfer': return [[t.account_id, -a], [t.to_account_id, a]];
    default: return [];
  }
}
export function balances(txns) {
  const b = {};
  for (const t of txns) for (const [id, v] of effects(t)) if (id) b[id] = (b[id] || 0) + v;
  for (const k in b) b[k] = r2(b[k]);
  return b;
}

/** Positive = they owe you. Negative = you owe them. */
export function people(txns, from) {
  const p = {};
  for (const t of txns) {
    if (!t.person || (from && t.date < from)) continue;
    const s = t.kind === 'person_out' ? 1 : t.kind === 'person_in' ? -1 : t.kind === 'settle' ? 1 : 0;
    if (!s) continue;
    const k = t.person.trim().toLowerCase();
    (p[k] ||= { name: t.person.trim(), balance: 0, last: '', count: 0 });
    p[k].balance = r2(p[k].balance + s * t.amount); p[k].count++;
    if (t.date > p[k].last) p[k].last = t.date;
  }
  return Object.values(p).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
}

/** Part of a planned cost: added with its Paid button, or marked with its name (see txns in store.js). */
export const planned = t => !!t.plan || !!t.id?.startsWith('p:');
/** Month totals. Only "need" and "want" count as spending. uptoDay limits to the first N days. */
export function monthStats(txns, cats, month, uptoDay = 31) {
  const s = { month, income: 0, need: 0, want: 0, saving: 0, debt: 0, spent: 0, capped: 0, corrections: 0, count: 0, byCat: {}, byTag: {} };
  for (const t of txns) {
    if (monthOf(t.date) !== month || +t.date.slice(8) > uptoDay) continue;
    const a = +t.amount;
    if (t.kind === 'income') s.income += a;
    else if (t.kind === 'adjustment') s.corrections += a;
    else if (t.kind === 'expense') {
      const c = cats.get(t.category_id), n = c?.nature || 'want';
      if (n === 'saving' || n === 'debt') { s[n] += a; continue; }
      const k = n === 'need' ? 'need' : 'want';
      s[k] += a; s.spent += a; s.count++;
      if (!c?.outside_cap && !planned(t)) s.capped += a;     // planned big costs have their own page
      const id = c ? c.id : 'other';
      s.byCat[id] = (s.byCat[id] || 0) + a;
      if (t.tag) s.byTag[t.tag] = (s.byTag[t.tag] || 0) + a;
    }
  }
  for (const k of ['income', 'need', 'want', 'saving', 'debt', 'spent', 'capped', 'corrections']) s[k] = r2(s[k]);
  for (const m of [s.byCat, s.byTag]) for (const k in m) m[k] = r2(m[k]);
  return s;
}

/** n-th date of a repeating bill. 31 Jan monthly -> 28 Feb -> 31 Mar. */
export function occurrence(rule, n) {
  if (rule.freq === 'once') return rule.start;
  if (rule.freq === 'weekly') return addDays(rule.start, 7 * n);
  const step = { monthly: 1, quarterly: 3, yearly: 12 }[rule.freq] * n;
  const m = addMonth(monthOf(rule.start), step);
  return `${m}-${pad(Math.min(+rule.start.slice(8), daysIn(m)))}`;
}
export const isPlan = rule => !['weekly', 'monthly'].includes(rule.freq);      // one-time, quarterly and yearly costs
export const occId = (rule, date) => `${isPlan(rule) ? 'p' : 'r'}:${rule.id}:${date}`;
/** Dates up to `until` with no entry yet (a deleted entry counts as skipped). */
export function dueDates(rule, until, hasEntry) {
  const out = [];
  for (let n = 0; n < 600; n++) {
    const d = occurrence(rule, n);
    if (d > until) break;
    if (!hasEntry(occId(rule, d))) out.push(d);
    if (rule.freq === 'once') break;
  }
  return out;
}
const NEAR = { weekly: [1, 3], monthly: [4, 14], quarterly: [10, 30], yearly: [30, 45], once: [30, 45] };      // days before and after the due date
const low = x => String(x || '').trim().toLowerCase();
/** Bills and planned costs that your own entries already cover, typed or imported, so nothing is counted twice.
 *  Returns Map: occurrence id -> { spent, done, ids }. A planned cost can be paid in parts: entries marked with its name add up. */
export function coverBills(rules, txns, until, exists) {
  const out = new Map(), used = new Set(), pairs = [], by = new Map(), tags = new Map();
  const key = t => t.kind === 'transfer' ? 'to:' + t.to_account_id : t.kind + ':' + t.category_id;
  for (const t of txns) {
    if (/^[rp]:/.test(t.id) || !['expense', 'income', 'transfer'].includes(t.kind)) continue;
    const k = key(t); by.has(k) ? by.get(k).push(t) : by.set(k, [t]);
    if (t.tag) { const g = low(t.tag); tags.has(g) ? tags.get(g).push(t) : tags.set(g, [t]); }
  }
  for (const r of rules) {
    const [before, after] = NEAR[r.freq] || NEAR.monthly, parts = isPlan(r) && r.kind === 'expense' ? tags.get(low(r.name)) || [] : [], name = low(r.name);
    for (const d of dueDates(r, until, exists)) {
      const id = occId(r, d), from = addDays(d, -before), to = addDays(d, after), mine = parts.filter(t => !used.has(t.id) && t.date >= addDays(from, -45) && t.date <= addDays(to, 45));
      if (mine.length) { const spent = sum(mine, t => t.amount); mine.forEach(t => used.add(t.id)); out.set(id, { spent, done: spent >= r.amount * .95, ids: mine.map(t => t.id) }); continue; }
      for (const t of by.get(key(r)) || []) {
        if (t.date < from || t.date > to) continue;
        const off = Math.abs(t.amount - r.amount) / r.amount, n = low(t.note), same = n.length > 2 && (n.includes(name) || name.includes(n));
        if (off <= .1 || (same && t.amount >= r.amount * .5 && t.amount <= r.amount * 2)) pairs.push({ id, t, cost: Math.min(off, 1) * 20 + daysApart(d, t.date) - (same ? 5 : 0) });
      }
    }
  }
  for (const { id, t } of pairs.sort((a, b) => a.cost - b.cost)) if (!used.has(t.id) && !out.has(id)) { used.add(t.id); out.set(id, { spent: +t.amount, done: true, ids: [t.id] }); }
  return out;
}
export function nextDate(rule, hasEntry) {
  for (let n = 0; n < 600; n++) { const d = occurrence(rule, n); if (!hasEntry(occId(rule, d))) return d; if (rule.freq === 'once') return; }
}

export const median = a => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return !s.length ? 0 : s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

/** Month-by-month look ahead. Day-to-day spending already covers weekly and monthly bills inside the limit,
 *  so only planned costs, and monthly bills outside the limit, are taken off separately. */
export function forecast({ start, income, spend, received = 0, early = 0, spent = () => 0, rules, cats, ready, has, months = 12, from = today() }) {
  const out = [], day = +from.slice(8); let bal = start;
  for (let i = 0; i < months; i++) {
    const m = addMonth(monthOf(from), i), end = `${m}-${daysIn(m)}`, items = [];
    for (const r of rules) {
      const n = cats.get(r.category_id)?.nature, out_ = cats.get(r.category_id)?.outside_cap || n === 'saving' || n === 'debt';
      let v = 0;
      if (r.kind === 'expense' && (isPlan(r) || out_)) v = -r.amount;
      else if (r.kind === 'income' && r.freq === 'once') v = +r.amount;
      else if (r.kind === 'transfer') v = (ready.has(r.to_account_id) ? r.amount : 0) - (ready.has(r.account_id) ? r.amount : 0);
      if (v) for (const d of dueDates(r, end, has)) if (i === 0 || monthOf(d) === m) {
        const part = r.kind === 'expense' ? Math.min(r.amount, spent(occId(r, d))) : 0;         // already paid in parts
        items.push({ id: r.id, name: r.name, date: d, amount: r2(v + part), freq: r.freq, ...(r.kind === 'transfer' ? { from: r.account_id, to: r.to_account_id } : {}) });
      }
    }
    const inc = i === 0 ? Math.max(0, income - received) : i === 1 ? Math.max(0, income - early) : income, sp = i ? spend : spend * (daysIn(m) - day + 1) / daysIn(m);
    bal = r2(bal + inc - sp + sum(items, x => x.amount));
    out.push({ month: m, income: r2(inc), spend: r2(sp), items: items.sort((a, b) => a.date.localeCompare(b.date)), end: bal });
  }
  return out;
}
export const daysApart = (a, b) => Math.round(Math.abs(parse(a) - parse(b)) / 864e5);
/** The same money typed twice? Same kind and amount, at most `days` apart. */
export const twin = (t, list, days = 0) => list.find(x => x.id !== t.id && x.kind === t.kind && r2(x.amount) === r2(t.amount) && daysApart(x.date, t.date) <= days && (!t.category_id || !x.category_id || x.category_id === t.category_id));
/** Everything you have minus everything you owe, at the end of a month. */
export const worthAt = (txns, month) => sum(Object.values(balances(txns.filter(t => monthOf(t.date) <= month))));

export const lowest = f => f.reduce((a, b) => b.end < a.end ? b : a);
/** The same forecast with one more purchase in it. */
export const withCost = (f, amount, month) => f.map(x => x.month >= month ? { ...x, end: r2(x.end - amount) } : x);

export function goalStats(goal, entries) {
  const saved = sum(entries.filter(e => e.goal_id === goal.id), e => e.amount);
  const left = Math.max(0, r2(goal.target - saved));
  let perMonth = null;
  if (goal.by_date && left > 0) {
    const [y, m] = today().split('-').map(Number), [gy, gm] = goal.by_date.split('-').map(Number);
    perMonth = Math.ceil(left / Math.max(1, (gy - y) * 12 + gm - m));
  }
  return { saved, left, pct: goal.target > 0 ? Math.min(100, Math.max(0, saved / goal.target * 100)) : 0, perMonth };
}

/** Plain-text monthly review, ready to paste into a chat. */
export function reviewText(txns, cats, month, prefs) {
  const now = today(), partial = monthOf(now) === month, day = partial ? +now.slice(8) : 31;
  const a = monthStats(txns, cats, month, day), b = monthStats(txns, cats, addMonth(month, -1), day);
  const L = [`Money review: ${monthName(month)}${partial ? ` (first ${day} days)` : ''}`, '',
    `Income: ${rs(a.income)}`, `Spent: ${rs(a.spent)} (needs ${rs(a.need)}, wants ${rs(a.want)})`,
    `Saved or invested: ${rs(a.saving)}`, `Loan repayment: ${rs(a.debt)}`,
    `Kept from income: ${rs(a.income - a.spent - a.debt)}${a.income > 0 ? ` (${Math.round((a.income - a.spent - a.debt) / a.income * 100)}%)` : ''}`,
    `Balance corrections: ${rs(a.corrections)}`];
  if (prefs.cap) L.push(`Monthly limit: ${rs(a.capped)} used of ${rs(prefs.cap)}`);
  L.push(`${partial ? 'Same days last month' : 'Last month'}: ${rs(b.spent)}`, '', 'By category (last month in brackets):');
  for (const [id, v] of Object.entries(a.byCat).sort((x, y) => y[1] - x[1]))
    L.push(`- ${cats.get(id)?.name || 'Other'}: ${rs(v)} (${rs(b.byCat[id] || 0)})`);
  return L.join('\n');
}

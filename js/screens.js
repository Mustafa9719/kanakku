import { html, useState, useEffect, num, A, Icon, Top, Tabs, Switch, Field, Entry, CatIcon, openSheet, set, go, toast, fail, saveFile, titleOf } from './ui.js';
import { S, TABLES, txns, cats, accounts, list, prefs, save, putRaw, done, setMeta, memo, fromRule, backup, restore, csv, eraseDevice, uid } from './store.js';
import { rs, sum, today, monthOf, monthName, addMonth, daysIn, dayName, monthStats, balances, people, goalStats, dueDates, nextDate, reviewText, addDays, r2, KINDS, forecast, lowest, withCost, median, isPlan, twin, worthAt } from './logic.js';
import { ACCOUNT_TYPES, READY } from './defaults.js';
import { configured, signIn, signOut, sync } from './sync.js';
import { setPin, checkPin, bioPossible, bioAdd } from './lock.js';

const stats = (m, d) => memo(`st${m}${d || ''}`, () => monthStats(txns(), cats(), m, d));
const bal = () => memo('bal', () => balances(txns()));
const has = id => S.transactions.has(id);
const due = until => list('recurring').filter(r => !r.auto).flatMap(r => dueDates(r, until, has).map(date => ({ r, date }))).sort((a, b) => a.date.localeCompare(b.date));
const other = () => (S.meta.members || []).find(m => m.user_id !== S.meta.user?.id)?.name;
export const flagged = () => txns().filter(t => t.flag);

const SYNC = { off: ['cloud-off', 'This device only'], signedout: ['cloud-off', 'Not signed in'], idle: ['cloud', 'Synced'], syncing: ['refresh-cw', 'Syncing'], offline: ['cloud-off', 'Offline'], error: ['cloud-alert', 'Sync problem'] };
export function SyncButton() {
  const s = S.sync, [ic, tx] = SYNC[s.state] || SYNC.off;
  return html`<button class="row" style="min-height:44px;gap:7px;font-size:15px" onClick=${() => go('sync')}><${Icon} n=${ic}/>${s.state === 'signedout' ? 'Sign in to sync' : s.pending && s.state !== 'off' && s.state !== 'syncing' ? `${s.pending} waiting` : tx}</button>`;
}

/** Everything the Plan page works from. */
const planData = () => memo('plan', () => {
  const t = today(), m = monthOf(t), b = bal(), acc = accounts().filter(a => READY.includes(a.type)), full = [-1, -2, -3].map(i => stats(addMonth(m, i))).filter(x => x.spent > 0);
  const recent = full.map(x => x.capped), usual = r2(median(recent)), cap = +prefs().cap || 0;
  const income = +(prefs().plan_income ?? median(full.map(x => x.income))) || 0, spend = +(prefs().plan_spend ?? (cap || usual)) || 0;
  const start = sum(acc, a => b[a.id]), look = spend => forecast({ start, income, spend, received: stats(m).income, rules: list('recurring'), cats: cats(), ready: new Set(acc.map(a => a.id)), has });
  const rows = look(spend), real = usual > spend * 1.05 ? look(usual) : null;
  return { real, realShort: real?.find(x => x.end < 0), start, income, spend, usual, recent, rows, low: lowest(rows), short: rows.find(x => x.end < 0), deposits: sum(accounts().filter(a => a.type === 'deposit'), a => b[a.id]) };
});
const mon = m => monthName(m, { month: 'long', ...(m.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) });

function Notes({ left, cap, kept }) {
  const n = 40, each = cap / n, f = Math.max(0, left) / each, k = Math.max(0, left - kept) / each;
  return html`<div class="notes" role="img" aria-label=${`${rs(Math.max(0, left))} of ${rs(cap)} left`}>${Array.from({ length: n }, (_, i) => { const p = Math.min(1, Math.max(0, f - i)); return html`<i class=${(p === 1 ? 'full' : p > 0 ? 'part' : '') + (p > 0 && i >= Math.ceil(k) ? ' kept' : '')}><b style=${`width:${p * 100}%`}></b></i>`; })}</div>`;
}
export function Home() {
  const m = monthOf(today()), s = stats(m), cap = +prefs().cap || 0, left = r2(cap - s.capped), days = daysIn(m) - +today().slice(8) + 1;
  const dues = due(addDays(today(), 7)), fl = flagged().length, recent = txns().filter(t => t.date <= today()).slice(0, 6), goals = list('goals');
  const kept = sum(list('recurring').filter(r => r.kind === 'expense' && !isPlan(r) && !cats().get(r.category_id)?.outside_cap && ['need', 'want'].includes(cats().get(r.category_id)?.nature)), r => r.amount * dueDates(r, `${m}-${daysIn(m)}`, has).length), free = r2(left - kept);
  const over = Object.entries(s.byCat).map(([id, v]) => ({ c: cats().get(id), v })).filter(x => x.c?.budget && x.v >= x.c.budget * .9), pl = list('recurring').length ? planData() : null;
  const stale = ['off', 'signedout'].includes(S.sync.state) && txns().length > 20 && (!S.meta.backed || S.meta.backed < addDays(today(), -30)) && !self.PREVIEW;
  const b = bal(), ready = sum(accounts().filter(a => READY.includes(a.type)), a => b[a.id]);
  const need = median([-1, -2, -3].map(i => stats(addMonth(m, i))).filter(x => x.need > 0).map(x => x.need)), partner = other() || 'Partner';
  const latest = [...recent.map(t => ({ t })), ...S.partner.filter(t => t.date <= today()).map(t => ({ t, p: partner }))].sort((a, b) => b.t.date.localeCompare(a.t.date) || Date.parse(b.t.edited_at) - Date.parse(a.t.edited_at)).slice(0, 6);
  const pay = async (d, skip, sure) => {
    const row = fromRule(d.r, d.date), old = !skip && !sure && twin(row, txns(), 7);
    if (old) return toast(`${rs(old.amount)} is already saved on ${dayName(old.date)}`, 'Add anyway', () => pay(d, false, true));
    try { await save({ transactions: { ...row, date: skip ? d.date : (d.date > today() ? today() : d.date), deleted_at: skip ? new Date().toISOString() : null } }); toast(skip ? `${d.r.name} skipped this time` : `${d.r.name}: ${rs(d.r.amount)} saved`, skip ? 'Undo' : 'Change amount', () => skip ? save({ transactions: { id: row.id, deleted_at: null } }).then(() => openSheet('entry', S.transactions.get(row.id))).catch(fail) : openSheet('entry', S.transactions.get(row.id))); } catch (e) { fail(e); }
  };
  return html`<div class=${'hero' + (cap && left < 0 ? ' over' : '')}><div class="top"><h1>${monthName(m)}</h1><${SyncButton}/></div>
    ${cap ? html`<p>${left >= 0 ? 'Left to spend' : 'Over your limit by'}</p><p class="big">${rs(Math.abs(left))}</p><${Notes} left=${left} cap=${cap} kept=${kept}/>
      <div class="row between wrap" style="gap:4px 16px"><span>${rs(s.capped)} spent of ${rs(cap)}</span><span>${free > 0 ? `${rs(free / days)} a day for ${days} more ${days === 1 ? 'day' : 'days'}` : `${days} ${days === 1 ? 'day' : 'days'} left this month`}</span></div>
      ${kept > 0 && left > 0 && html`<p class="keptline"><i></i>${rs(Math.min(kept, left))} of this is for bills still due</p>`}`
      : html`<p>Spent this month</p><p class="big">${rs(s.spent)}</p><button class="btn" style="margin-top:16px" onClick=${() => openSheet('cap')}>Set a monthly limit</button>`}</div>
  ${fl > 0 && html`<button class="notice" onClick=${() => go('check')}><${Icon} n="circle-alert"/><span class="grow"><b>${fl} ${fl === 1 ? 'entry needs' : 'entries need'} checking</b></span><${Icon} n="chevron-right"/></button>`}
  ${over.map(({ c, v }) => html`<button class="notice" onClick=${() => go('entries', { filter: { kind: 'expense', category_id: c.id, from: m + '-01' } })}><${Icon} n="circle-alert"/><span class="grow"><b>${c.name}: ${v > c.budget ? `${rs(v - c.budget)} over budget` : `${rs(c.budget - v)} left`}</b>, ${rs(v)} of ${rs(c.budget)}</span><${Icon} n="chevron-right"/></button>`)}
  ${pl?.short && html`<button class="notice" onClick=${() => go('plan')}><${Icon} n="calendar-clock"/><span class="grow"><b>Your plan runs short in ${mon(pl.short.month)}</b>, by ${rs(-pl.short.end)}</span><${Icon} n="chevron-right"/></button>`}
  ${stale && html`<button class="notice" onClick=${() => go('backup')}><${Icon} n="download"/><span class="grow"><b>Save a backup.</b> These entries are only on this device.</span><${Icon} n="chevron-right"/></button>`}
  <div class="cols">
  ${dues.length > 0 && html`<section><h2>Due soon</h2><div class="list">${dues.map(d => html`<div style="flex-wrap:wrap"><${CatIcon} t=${d.r}/><span class="grow"><div class="t">${d.r.name}</div><div class=${'s' + (d.date < today() ? ' bad' : '')}>${rs(d.r.amount)}, ${d.date < today() ? 'was due ' : ''}${dayName(d.date)}</div></span>
      <button class="btn" style="min-height:44px" onClick=${() => pay(d)}>${d.r.kind === 'income' ? 'Received' : 'Paid'}</button><button class="ib" aria-label=${'Skip ' + d.r.name + ' this time'} onClick=${() => pay(d, true)}><${Icon} n="x"/></button></div>`)}</div></section>`}
  <section><div class="row between head"><h2>Latest entries</h2>${latest.length > 0 && html`<button class="row" style="color:var(--teal-ink);font-weight:600;min-height:44px;gap:2px" onClick=${() => go('entries')}>All entries<${Icon} n="chevron-right"/></button>`}</div>
    ${latest.length ? html`<div class="list">${latest.map(({ t, p }) => html`<${Entry} key=${(p || '') + t.id} t=${t} partner=${p}/>`)}</div>` : html`<div class="empty"><p>No entries yet. Tap Add to save your first one, or bring in your Money Manager history.</p><button class="btn" onClick=${() => go('import')}><${Icon} n="upload"/>Import from Money Manager</button></div>`}</section>
  <section><div class="row between head"><h2>Money you can use</h2><button class="num" style="font-size:20px;min-height:44px" onClick=${() => go('accounts')}>${rs(ready)}</button></div>
    ${need > 0 && ready > 0 && html`<p class="dim">Enough for ${(ready / need).toFixed(1)} months of your needs.</p>`}
    <div class="list">${accounts().filter(a => !a.hidden && READY.includes(a.type) && b[a.id]).slice(0, 5).map(a => html`<button onClick=${() => go('entries', { filter: { account_id: a.id } })} style="min-height:48px"><span class="grow t">${a.name}</span><span class=${'num' + (b[a.id] < 0 ? ' bad' : '')}>${rs(b[a.id])}</span></button>`)}</div></section>
  ${goals.length > 0 && html`<section><div class="row between head"><h2>Goals</h2><button style="color:var(--teal-ink);font-weight:600;min-height:44px" onClick=${() => go('goals')}>Open goals</button></div>${goals.slice(0, 4).map(g => html`<${GoalLine} g=${g}/>`)}</section>`}
  </div>`;
}
function GoalLine({ g }) {
  const s = goalStats(g, list('goal_entries'));
  return html`<button style="display:block;width:100%;padding:8px 0" onClick=${() => openSheet('goalMoney', g)}><div class="row between"><b>${g.name}</b><span class="num">${rs(s.saved)}${g.target > 0 ? html` <span class="dim" style="font-weight:400">of ${rs(g.target)}</span>` : ''}</span></div>
    ${g.target > 0 && html`<div class="prog"><i style=${`width:${s.pct}%`}></i></div>`}
    <div class="dim small">${g.target > 0 && s.left === 0 ? 'Target reached' : s.perMonth ? `Set aside ${rs(s.perMonth)} a month to reach it by ${monthName(monthOf(g.by_date))}` : g.target > 0 ? `${rs(s.left)} to go` : 'No target set'}</div></button>`;
}

export function Entries() {
  const [q, setQ] = useState(''), [n, setN] = useState(80), f = A.filter || {};
  const setF = v => set({ filter: v }), w = q.trim().toLowerCase();
  const rows = txns().filter(t => (!f.kind || t.kind === f.kind || (f.kind === 'person' && /^person|settle/.test(t.kind))) && (!f.category_id || t.category_id === f.category_id || (f.category_id === 'other' && t.kind === 'expense' && !cats().has(t.category_id)))
    && (!f.account_id || t.account_id === f.account_id || t.to_account_id === f.account_id) && (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) && (!f.min || Math.abs(t.amount) >= +f.min) && (!f.max || Math.abs(t.amount) <= +f.max) && (!f.tag || t.tag === f.tag) && (!f.person || (t.person || '').toLowerCase() === f.person)
    && (!w || [titleOf(t), t.note, t.person, t.tag, cats().get(t.category_id)?.name, String(Math.abs(t.amount))].some(x => x && String(x).toLowerCase().includes(w))));
  const spent = sum(rows.filter(t => t.kind === 'expense'), t => t.amount), got = sum(rows.filter(t => t.kind === 'income'), t => t.amount);
  const days = []; for (const t of rows.slice(0, n)) { if (!days.length || days[days.length - 1][0] !== t.date) days.push([t.date, []]); days[days.length - 1][1].push(t); }
  const label = { kind: v => v === 'person' ? 'Person' : KINDS[v], category_id: v => cats().get(v)?.name || 'Other', account_id: v => S.accounts.get(v)?.name, from: v => 'From ' + dayName(v), to: v => 'To ' + dayName(v), min: v => 'Over ' + rs(v), max: v => 'Under ' + rs(v), tag: v => 'For ' + v, person: v => v };
  const on = Object.keys(f).filter(k => f[k]);
  return html`<${Top} title="Entries" back=${null}><button class="ib" aria-label="Filter" onClick=${() => openSheet('filter', { value: f, apply: setF })}><${Icon} n="settings-2"/></button><//>
    <input id="search" type="search" aria-label="Search entries" placeholder="Search notes, people, amounts" value=${q} onInput=${e => { setQ(e.target.value); setN(80); }}/>
    ${on.length > 0 && html`<div class="chips w" style="margin:10px 0 0;padding:0">${on.map(k => html`<button class="chip" aria-label=${'Remove filter ' + label[k](f[k])} onClick=${() => { const g = { ...f }; delete g[k]; setF(g); }}>${label[k](f[k])}<${Icon} n="x"/></button>`)}</div>`}
    ${(w || on.length > 0) && html`<p class="dim" style="margin-top:12px">${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}${spent ? `, ${rs(spent)} spent` : ''}${got ? `, ${rs(got)} received` : ''}</p>`}
    ${days.map(([d, ts]) => { const s = sum(ts.filter(t => t.kind === 'expense'), t => t.amount); return html`<div key=${d}><div class="day"><span>${dayName(d)}</span>${s > 0 && html`<span class="num">${rs(s)}</span>`}</div><div class="list">${ts.map(t => html`<${Entry} key=${t.id} t=${t}/>`)}</div></div>`; })}
    ${!rows.length && html`<div class="empty">${txns().length ? 'Nothing matches. Try another word or remove a filter.' : 'No entries yet. Tap Add to save your first one.'}</div>`}
    ${rows.length > n && html`<button class="btn wide" style="margin-top:16px" onClick=${() => setN(n + 200)}>Show more</button>`}`;
}

export function Insights() {
  const now = monthOf(today()), m = A.month || now, cur = m === now, day = cur ? +today().slice(8) : 31;
  const s = stats(m), p = stats(addMonth(m, -1), day), cap = +prefs().cap || 0;
  const by = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]), top = Math.max(1, ...by.map(x => x[1]), ...by.map(x => p.byCat[x[0]] || 0));
  const six = Array.from({ length: 6 }, (_, i) => stats(addMonth(m, i - 5))), hi = Math.max(1, ...six.map(x => x.spent)), diff = r2(s.spent - p.spent), kept = r2(s.income - s.spent - s.debt);
  const worth = six.map(x => ({ m: x.month, v: memo('w' + x.month, () => worthAt(txns(), x.month)) })), wTop = Math.max(1, ...worth.map(x => Math.abs(x.v))), wNeg = worth.some(x => x.v < 0);
  const tags = Object.entries(s.byTag).sort((a, b) => b[1] - a[1]), total = s.need + s.want + s.saving + s.debt;
  const copy = async () => { const t = reviewText(txns(), cats(), m, prefs()); try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); toast('Review copied. Paste it into your chat.'); } } catch (e) { if (e.name !== 'AbortError') toast('Could not copy on this device.'); } };
  return html`<div class="top"><button class="ib" style="margin-left:-10px" aria-label="Previous month" onClick=${() => set({ month: addMonth(m, -1) })}><${Icon} n="chevron-left"/></button><h1 style="text-align:center">${monthName(m)}</h1><button class="ib" aria-label="Next month" disabled=${cur} style=${cur ? 'opacity:.25' : ''} onClick=${() => set({ month: addMonth(m, 1) })}><${Icon} n="chevron-right"/></button></div>
  ${!total && !s.income ? html`<div class="empty">No spending saved for ${monthName(m)}.</div>` : html`
  <p style="font-size:44px;font-weight:750;font-stretch:80%;line-height:1" class="num">${rs(s.spent)}</p>
  <p class="dim" style="margin-top:4px">spent. ${p.spent > 0 && `That is ${rs(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${cur ? `the first ${day} days of ` : ''}${monthName(addMonth(m, -1), { month: 'long' })}.`}</p>
  <div class="split" role="img" aria-label=${`Needs ${rs(s.need)}, wants ${rs(s.want)}, savings ${rs(s.saving)}, loan repayment ${rs(s.debt)}`}>${['need', 'want', 'saving', 'debt'].map(k => s[k] > 0 && html`<i class=${k} style=${`flex:${s[k] / total}`}></i>`)}</div>
  <div class="key">${[['need', 'Needs'], ['want', 'Wants'], ['saving', 'Saved'], ['debt', 'Loan repaid']].filter(([k]) => s[k] > 0 || k === 'need' || k === 'want').map(([k, t]) => html`<div><i class=${k}></i><span>${t}</span><span class="num">${rs(s[k])}</span></div>`)}<div><span></span><span>Income</span><span class="num in">${rs(s.income)}</span></div>${s.income > 0 && html`<div><span></span><span>Kept${cur ? ' so far' : ''}</span><span class=${'num ' + (kept < 0 ? 'bad' : 'in')}>${rs(kept)} (${Math.round(kept / s.income * 100)}%)</span></div>`}</div>
  ${s.corrections !== 0 && html`<p class="dim small" style="margin-top:12px">Not included: balance corrections of ${rs(s.corrections)}. That is money that moved without a proper entry.</p>`}
  <div class="cols"><section><h2>Where it went</h2><p class="dim small">The thin line marks ${cur ? 'the same days ' : ''}last month.</p>
    <div class="bars">${by.map(([id, v]) => { const c = cats().get(id), over = c?.budget && v > c.budget; return html`<button onClick=${() => go('entries', { filter: { kind: 'expense', category_id: id, from: m + '-01', to: `${m}-${daysIn(m)}` } })}><span>${c?.name || 'Other'}${c?.budget ? html`<span class=${over ? 'bad' : 'dim'}> ${over ? 'over' : 'of'} ${rs(c.budget)}</span>` : ''}</span><span class="num">${rs(v)}</span>
      <span class="track"><i class=${c?.nature === 'need' ? 'need' : 'want'} style=${`width:${v / top * 100}%`}></i>${p.byCat[id] > 0 && html`<u style=${`left:calc(${p.byCat[id] / top * 100}% - 2px)`}></u>`}</span></button>`; })}</div></section>
  <div><section style="margin-top:28px"><h2>Six months</h2><div class="trend">${six.map(x => html`<button aria-pressed=${x.month === m} aria-label=${`${monthName(x.month)}: ${rs(x.spent)}`} onClick=${() => set({ month: x.month })}><span class="num" style="font-weight:500">${x.spent ? `${(x.spent / 1000).toFixed(x.spent < 9950 ? 1 : 0)}k` : ''}</span><span class="col"><i class="want" style=${`height:${x.want / hi * 135}px`}></i><i class="need" style=${`height:${x.need / hi * 135}px`}></i></span><span>${monthName(x.month, { month: 'short' })}</span></button>`)}</div></section>
  <section style="margin-top:28px"><h2>What you have, minus what you owe</h2><p class="dim small">All accounts, deposits, cards and loans, at the end of each month.</p><div class="plan">${worth.map(x => html`<div class="wrow"><span>${monthName(x.m, { month: 'short' })}</span><span class=${'pbar' + (wNeg ? ' neg' : '')}><i class=${x.v < 0 ? 'minus' : ''} style=${`width:${Math.abs(x.v) / wTop * (wNeg ? 50 : 100)}%`}></i></span><span class=${'num' + (x.v < 0 ? ' bad' : '')}>${rs(x.v)}</span></div>`)}</div></section>
  ${tags.length > 0 && html`<section style="margin-top:28px"><h2>By person or vehicle</h2><div class="list">${tags.map(([t, v]) => html`<button style="min-height:48px" onClick=${() => go('entries', { filter: { tag: t, from: m + '-01', to: `${m}-${daysIn(m)}` } })}><span class="grow t">${t}</span><span class="num">${rs(v)}</span></button>`)}</div></section>`}</div></div>
  <button class="btn wide" style="margin-top:28px" onClick=${copy}><${Icon} n="copy"/>Share monthly review</button>`}`;
}

export function More() {
  const b = bal(), fl = flagged().length, item = (p, ic, t, s) => html`<button onClick=${() => go(p)}><span class="ci"><${Icon} n=${ic}/></span><span class="grow"><div class="t">${t}</div>${s && html`<div class="s">${s}</div>`}</span><${Icon} n="chevron-right"/></button>`;
  const th = S.meta.theme || 'auto';
  return html`<${Top} title="More" back=${null}/><div class="cols"><div class="list">
    ${fl > 0 && item('check', 'circle-alert', 'Needs checking', `${fl} entries`)}
    ${item('goals', 'target', 'Goals', `${rs(sum(list('goal_entries'), e => e.amount))} set aside`)}
    ${item('plan', 'trending-up', 'Plan', 'The next 12 months, and can I afford it?')}
    ${item('bills', 'calendar-clock', 'Bills and planned costs', `${list('recurring').length} set up`)}
    ${item('people', 'users-round', 'People', 'Who owes whom')}
    ${configured && item('shared', 'link-2', 'Shared spending', other() ? `You and ${other()}` : 'Entries marked as shared')}
    ${item('accounts', 'wallet', 'Accounts', `${rs(sum(accounts(), a => b[a.id]))} in total`)}
    ${item('categories', 'tags', 'Categories')}
    <button onClick=${() => openSheet('cap')}><span class="ci"><${Icon} n="banknote"/></span><span class="grow"><div class="t">Monthly limit</div><div class="s">${prefs().cap ? rs(prefs().cap) : 'Not set'}</div></span><${Icon} n="chevron-right"/></button></div>
    <div class="list">
    ${item('sync', 'cloud', 'Sync', SYNC[S.sync.state]?.[1])}
    ${item('import', 'upload', 'Import from Money Manager')}
    ${item('backup', 'download', 'Backup and export', S.meta.backed ? `Last backup ${dayName(S.meta.backed)}` : 'No backup saved yet')}
    ${item('lock', 'lock', 'App lock', S.meta.pin ? 'On' : 'Off')}
    ${item('bin', 'trash-2', 'Deleted entries', 'Kept for 30 days')}</div></div>
    <section><h2>Colours</h2><${Tabs} label="Colours" items=${[['auto', 'Same as phone'], ['light', 'Light'], ['dark', 'Dark']]} value=${th} set=${v => { setMeta('theme', v); applyTheme(v); }}/></section>`;
}
export function applyTheme(v = S.meta.theme || 'auto') {
  if (self.PREVIEW) return;
  const dark = v === 'dark' || (v === 'auto' && matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

export function Goals() {
  const gs = list('goals'), set_ = sum(list('goal_entries').filter(e => S.goals.get(e.goal_id) && !S.goals.get(e.goal_id).deleted_at), e => e.amount), b = bal(), ready = sum(accounts().filter(a => [...READY, 'deposit'].includes(a.type)), a => b[a.id]);
  return html`<${Top} title="Goals"><button class="btn" onClick=${() => openSheet('goal')}><${Icon} n="plus"/>New goal</button><//>
    ${gs.length > 0 && html`<p class=${set_ > ready ? 'bad' : 'dim'}>${rs(set_)} set aside. Your accounts and deposits hold ${rs(ready)}.${set_ > ready ? ' You have set aside more than you have.' : ''}</p>`}
    ${gs.map(g => html`<div class="row" style="border-bottom:1px solid var(--line);padding:8px 0"><div class="grow"><${GoalLine} g=${g}/></div><button class="ib" aria-label=${'Edit ' + g.name} onClick=${() => openSheet('goal', g)}><${Icon} n="pencil"/></button></div>`)}
    ${!gs.length && html`<div class="empty">Name something you are saving for, such as an emergency fund, and set money aside each month.</div>`}`;
}
function ics(r) {
  const d = nextDate(r, has), z = s => s.replace(/-/g, ''), e = s => String(s).replace(/([\\;,])/g, '\\$1').replace(/\n/g, ' ');
  const rule = { weekly: 'FREQ=WEEKLY', monthly: +d.slice(8) > 28 ? 'FREQ=MONTHLY;BYMONTHDAY=-1' : 'FREQ=MONTHLY', quarterly: 'FREQ=MONTHLY;INTERVAL=3', yearly: 'FREQ=YEARLY' }[r.freq];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kanakku//EN', 'BEGIN:VEVENT', `UID:${r.id}@kanakku`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART;VALUE=DATE:${z(d)}`, rule && `RRULE:${rule}`, `SUMMARY:${e(r.name)} ${rs(r.amount)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Bill due', 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].filter(x => x != null).join('\r\n');
}
export function Bills() {
  const rs_ = list('recurring').map(r => ({ r, d: nextDate(r, has) })).filter(x => x.d).sort((a, b) => a.d.localeCompare(b.d));
  const per = { once: 0, weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 }, tot = sum(rs_.filter(x => x.r.kind === 'expense'), x => x.r.amount * per[x.r.freq]);
  return html`<${Top} title="Bills"><button class="btn" onClick=${() => openSheet('bill')}><${Icon} n="plus"/>New</button><//>
    ${tot > 0 && html`<p class="dim">Repeating bills come to about ${rs(tot)} a month.</p>`}
    <div class="list">${rs_.map(({ r, d }) => html`<div><button class="row grow" onClick=${() => openSheet('bill', r)}><${CatIcon} t=${r}/><span class="grow"><div class="t">${r.name}</div><div class="s">${d ? dayName(d) : ''}, ${{ once: 'once', weekly: 'weekly', monthly: 'monthly', quarterly: 'every 3 months', yearly: 'yearly' }[r.freq]}${r.auto ? ', automatic' : ''}</div></span><span class="num">${rs(r.amount)}</span></button>
      ${d && !self.PREVIEW && html`<button class="ib" aria-label=${'Add ' + r.name + ' to your phone calendar'} onClick=${() => saveFile(`${r.name.replace(/[^\w -]/g, '')}.ics`, ics(r), 'text/calendar')}><${Icon} n="calendar-clock"/></button>`}</div>`)}</div>
    ${rs_.length ? html`<p class="dim small" style="margin-top:14px">Reminders show on the Home screen. For an alert when the app is closed, tap the calendar button and open the file: your phone's calendar will remind you.</p>` : html`<div class="empty">Add rent, insurance or a big cost you know is coming. The app reminds you, or adds the entry by itself.</div>`}`;
}
export function Plan() {
  const p = planData(), [amt, setAmt] = useState(''), [mth, setMth] = useState(p.rows[1].month), a = num(amt), try_ = a > 0 ? withCost(p.rows, a, mth) : null;
  const rows = try_ || p.rows, low = lowest(rows), top = Math.max(1, p.start, ...rows.map(x => Math.abs(x.end))), neg = rows.some(x => x.end < 0);
  const say = () => {
    const bad = try_.find(x => x.end < 0);
    if (p.short && p.short.month <= (bad?.month || '')) return ['bad', `No. The plan already runs short in ${mon(p.short.month)}, before this cost.`];
    if (bad) return ['bad', `No. You would be short by ${rs(-low.end)} in ${mon(low.month)}.`];
    if (low.end < p.spend) return ['', `Only just. You would be down to ${rs(low.end)} in ${mon(low.month)}, which is less than one month of day-to-day spending.`];
    return ['in', `Yes. Your lowest point would be ${rs(low.end)}, in ${mon(low.month)}.`];
  };
  const v = try_ && say(), edit = () => openSheet('plan', { income: p.income, spend: p.spend, recent: p.recent });
  return html`<${Top} title="Plan"><button class="btn" onClick=${() => openSheet('bill', { freq: 'once', start: null })}><${Icon} n="plus"/>Add cost</button><//>
    <p style="font-size:22px;line-height:1.25;font-weight:650" class=${p.short ? 'bad' : ''}>${p.short ? `Money runs short in ${mon(p.short.month)}, by ${rs(-p.short.end)}.` : `You stay above zero all year. The lowest point is ${rs(p.low.end)}, in ${mon(p.low.month)}.`}</p>
    <div class="key" style="margin-top:14px"><div><span></span><span>Usable now</span><span class="num">${rs(p.start)}</span></div><div><span></span><span>In each month</span><span class="num in">${rs(p.income)}</span></div><div><span></span><span>Day-to-day out</span><span class="num">${rs(p.spend)}</span></div></div>
    <button class="btn" style="margin-top:12px" onClick=${edit}><${Icon} n="pencil"/>Change amounts</button>
    ${p.real && html`<div class="notice" style="align-items:start"><${Icon} n="circle-alert"/><span><b>Only if you keep to ${rs(p.spend)}.</b> Your recent months were about ${rs(p.usual)}, one-time costs included. At that rate ${p.realShort ? `money runs short in ${mon(p.realShort.month)}` : `your lowest point is ${rs(lowest(p.real).end)}, in ${mon(lowest(p.real).month)}`}.</span></div>`}
    <section class="afford"><h2>Can I afford it?</h2><div class="two" style="margin-top:10px"><${Field} label="Price"><input id="afford" inputmode="decimal" placeholder="0" value=${amt} onInput=${e => setAmt(e.target.value)}/><//><${Field} label="Month"><select id="affordm" value=${mth} onChange=${e => setMth(e.target.value)}>${p.rows.map(x => html`<option value=${x.month} selected=${x.month === mth}>${monthName(x.month, { month: 'short', year: 'numeric' })}</option>`)}</select><//></div>
      ${v && html`<p role="status" class=${v[0]} style="margin-top:12px;font-weight:650">${v[1]}</p><button class="btn" style="margin-top:12px" onClick=${() => openSheet('bill', { freq: 'once', amount: a, start: mth === monthOf(today()) ? today() : mth + '-01' })}>Add to plan</button>`}</section>
    <section><h2>Month by month</h2><p class="dim small">Money you can use at the end of each month${try_ ? ', with this purchase' : ''}.</p>
      <div class="plan">${rows.map(x => html`<details key=${x.month}><summary><span>${monthName(x.month, { month: 'short', year: '2-digit' })}</span><span class=${'pbar' + (neg ? ' neg' : '')}><i class=${x.end < 0 ? 'minus' : ''} style=${`width:${Math.abs(x.end) / top * (neg ? 50 : 100)}%`}></i></span><span class=${'num' + (x.end < 0 ? ' bad' : '')}>${rs(x.end)}</span></summary>
        <div class="pd"><div><span>Money in</span><span class="num">${rs(x.income)}</span></div><div><span>Day-to-day</span><span class="num">${rs(-x.spend)}</span></div>${x.items.map(i => html`<div><span>${i.name}</span><span class="num">${rs(i.amount)}</span></div>`)}${try_ && x.month === mth ? html`<div><span>This purchase</span><span class="num">${rs(-a)}</span></div>` : ''}</div></details>`)}</div></section>
    <p class="dim small" style="margin-top:18px">An estimate, not a promise: it assumes the same income and day-to-day spending every month. ${p.deposits > 0 ? `Deposits of ${rs(p.deposits)} are not counted, because you can't spend them straight away. ` : ''}Tap a month to see what is in it.</p>`;
}
export function People() {
  const from = prefs().people_from, ps = people(txns(), from), open = ps.filter(p => Math.abs(p.balance) >= 1), rest = ps.filter(p => Math.abs(p.balance) < 1);
  const settle = async p => { try { await save({ transactions: { id: uid(), kind: 'settle', amount: -p.balance, date: today(), account_id: null, to_account_id: null, category_id: null, person: p.name, tag: null, note: null, shared: false, flag: null, src: null } }); toast(`${p.name} marked settled`); } catch (e) { fail(e); } };
  return html`<${Top} title="People"><button class="btn" onClick=${() => openSheet('entry', { kind: 'person_out' })}><${Icon} n="plus"/>New</button><//>
    <div class="list">${open.map(p => html`<div style="flex-wrap:wrap"><button class="grow" onClick=${() => go('entries', { filter: { person: p.name.toLowerCase(), ...(from ? { from } : {}) } })}><div class="t">${p.name}</div><div class="s">${p.balance > 0 ? 'owes you' : 'you owe'}, last ${dayName(p.last)}</div></button><span class=${'num ' + (p.balance > 0 ? 'in' : 'bad')}>${rs(Math.abs(p.balance))}</span><button class="btn" style="min-height:44px" onClick=${() => settle(p)}>Settle</button></div>`)}</div>
    ${!open.length && html`<div class="empty">Nobody owes you and you owe nobody. When you pay for a friend or borrow, add it here.</div>`}
    ${rest.length > 0 && html`<p class="dim">Settled: ${rest.map(p => p.name).join(', ')}</p>`}
    ${from && html`<p class="dim small" style="margin-top:14px">Counting from ${dayName(from)}. Older imported entries are in your history but not in these balances.</p>`}
    <p class="dim small" style="margin-top:8px">Settle only clears the balance here. If money changed hands, add it as an entry instead.</p>`;
}
export function Accounts() {
  const b = bal(), all = accounts(), groups = Object.keys(ACCOUNT_TYPES).map(k => [k, all.filter(a => a.type === k && !a.hidden)]).filter(x => x[1].length), hid = all.filter(a => a.hidden);
  const line = a => html`<button onClick=${() => openSheet('account', a)}><span class="grow t">${a.name}</span><span class=${'num' + (b[a.id] < 0 ? ' bad' : '')}>${rs(b[a.id] || 0, true)}</span><${Icon} n="pencil"/></button>`;
  return html`<${Top} title="Accounts"><button class="btn" onClick=${() => openSheet('account')}><${Icon} n="plus"/>New</button><//>
    <p class="dim">Everything you have, minus what you owe: <b class="num">${rs(sum(all, a => b[a.id]))}</b></p>
    ${groups.map(([k, as]) => html`<section style="margin-top:20px"><div class="row between"><h2>${ACCOUNT_TYPES[k]}</h2><span class="num dim">${rs(sum(as, a => b[a.id]))}</span></div><div class="list">${as.map(line)}</div></section>`)}
    ${hid.length > 0 && html`<section><h2>Hidden</h2><div class="list">${hid.map(line)}</div></section>`}`;
}
export function Categories() {
  const g = {}; for (const c of cats().values()) (g[c.grp] ||= []).push(c);
  return html`<${Top} title="Categories"><button class="btn" onClick=${() => openSheet('category')}><${Icon} n="plus"/>New</button><//><div class="cols">
    ${Object.entries(g).map(([k, cs]) => html`<section><h2>${k}</h2><div class="list">${cs.map(c => html`<button onClick=${() => openSheet('category', c)} style=${c.hidden ? 'opacity:.55' : ''}><${CatIcon} c=${c}/><span class="grow"><div class="t">${c.name}</div><div class="s">${{ need: 'Need', want: 'Want', saving: 'Saving', debt: 'Loan repayment', income: 'Income' }[c.nature]}${c.outside_cap ? ', outside the limit' : ''}${c.hidden ? ', hidden' : ''}</div></span>${c.budget && html`<span class="num dim">${rs(c.budget)}</span>`}</button>`)}</div></section>`)}</div>`;
}
export function Check() {
  const fl = flagged();
  return html`<${Top} title="Needs checking" back="home"/><p class="dim">${fl.length ? 'Imported entries the app was not sure about. Open one to correct it, or confirm it as it is.' : 'All done. Nothing needs checking.'}</p>
    ${fl.map(t => html`<div key=${t.id} style="border-bottom:1px solid var(--line);padding:14px 0"><div class="dim small">${dayName(t.date)}</div><div class="list"><${Entry} t=${t}/></div><p style="margin-bottom:10px">${t.flag}</p>
      <div class="row"><button class="btn grow" onClick=${() => save({ transactions: { id: t.id, flag: null } }).then(() => toast('Marked as correct', 'Undo', () => save({ transactions: { id: t.id, flag: t.flag } }))).catch(fail)}><${Icon} n="check"/>It's right</button><button class="btn grow" onClick=${() => openSheet('entry', t)}><${Icon} n="pencil"/>Correct it</button></div></div>`)}`;
}
export function Shared() {
  const m = A.month || monthOf(today()), mine = txns().filter(t => t.shared && monthOf(t.date) === m), theirs = S.partner.filter(t => monthOf(t.date) === m), name = other() || 'Partner';
  const a = sum(mine, t => t.amount), b = sum(theirs, t => t.amount), all = [...mine.map(t => ({ t })), ...theirs.map(t => ({ t, p: name }))].sort((x, y) => y.t.date.localeCompare(x.t.date));
  return html`<${Top} title="Shared spending"/><div class="row between"><button class="ib" aria-label="Previous month" onClick=${() => set({ month: addMonth(m, -1) })}><${Icon} n="chevron-left"/></button><b>${monthName(m)}</b><button class="ib" aria-label="Next month" disabled=${m >= monthOf(today())} onClick=${() => set({ month: addMonth(m, 1) })}><${Icon} n="chevron-right"/></button></div>
    <p style="font-size:40px;font-weight:750;font-stretch:80%" class="num">${rs(a + b)}</p><p class="dim">You paid ${rs(a)}. ${name} paid ${rs(b)}.</p>
    <div class="list" style="margin-top:14px">${all.map(({ t, p }) => html`<${Entry} key=${(p || '') + t.id} t=${t} partner=${p}/>`)}</div>
    ${!all.length && html`<div class="empty">No shared entries this month. Turn on Shared when you add an entry.</div>`}`;
}
export function Bin() {
  const from = new Date(Date.now() - 30 * 864e5).toISOString(), rows = [...S.transactions.values()].filter(t => t.deleted_at && Date.parse(t.deleted_at) > Date.parse(from) && t.src !== 'matched').sort((a, b) => b.deleted_at.localeCompare(a.deleted_at));
  return html`<${Top} title="Deleted entries"/><div class="list">${rows.map(t => html`<div><${CatIcon} t=${t}/><span class="grow"><div class="t">${titleOf(t)}</div><div class="s">${rs(Math.abs(t.amount), true)}, ${dayName(t.date)}</div></span><button class="btn" style="min-height:44px" onClick=${() => save({ transactions: { id: t.id, deleted_at: null } }).then(() => toast('Entry restored')).catch(fail)}>Restore</button></div>`)}</div>
    ${!rows.length && html`<div class="empty">Nothing deleted in the last 30 days.</div>`}`;
}
export function Backup() {
  const made = () => setMeta('backed', today());
  const load = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const n = await restore(await f.text()); toast(n ? `${n} items restored` : 'Everything in this backup is already here'); } catch (x) { fail(x); } };
  if (self.PREVIEW) return html`<${Top} title="Backup and export"/><p>This works in your own copy of the app, not in this preview.</p>`;
  return html`<${Top} title="Backup and export"/><section><h2>Backup file</h2><p class="dim">Holds everything: entries, accounts, categories, bills and goals. Save one each month to Google Drive.</p><button class="btn main wide" style="margin-top:12px" onClick=${() => { saveFile(`kanakku-backup-${today()}.json`, backup(), 'application/json'); made(); }}><${Icon} n="download"/>Save backup file</button></section>
    <section><h2>Restore</h2><p class="dim">Brings entries back to how they were in the backup. Entries added after the backup stay.</p><label class="btn wide" style="margin-top:12px;cursor:pointer"><${Icon} n="history"/>Choose backup file<input type="file" hidden onChange=${load}/></label></section>
    <section><h2>Open in Excel</h2><p class="dim">A CSV file with every entry. Excel, Google Sheets and Power BI can open it.</p><button class="btn wide" style="margin-top:12px" onClick=${() => saveFile(`kanakku-entries-${today()}.csv`, csv(), 'text/csv')}><${Icon} n="download"/>Save CSV file</button></section>`;
}
export function SyncPage() {
  const s = S.sync, [e, setE] = useState(S.meta.user?.email || ''), [p, setP] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const inn = async x => { x.preventDefault(); setBusy(true); setErr(''); try { await signIn(e.trim(), p); setP(''); } catch (z) { setErr(z.message); } setBusy(false); };
  const signed = S.meta.user && !S.meta.signedout && s.state !== 'signedout', bad = TABLES.flatMap(t => [...S[t].values()].filter(r => r.bad).map(r => [t, r]));
  return html`<${Top} title="Sync"/>
    ${self.PREVIEW ? html`<p>This works in your own copy of the app, not in this preview.</p>` : !configured ? html`<p>Sync is not set up yet, so your entries live only on this device. Save a backup file regularly until then.</p><p class="dim" style="margin-top:10px">To turn it on, follow the setup guide and fill in config.js.</p>`
    : signed ? html`<p>Signed in as <b>${S.meta.user.email}</b></p><div class="notice"><${Icon} n=${SYNC[s.state][0]}/><span class="grow"><b>${SYNC[s.state][1]}</b><br/>${s.error || (s.pending ? `${s.pending} changes waiting to upload` : S.meta.synced ? `Last synced ${new Date(S.meta.synced).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}, ${dayName(today()) && new Date(S.meta.synced).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : 'First sync is starting')}</span></div>
      ${bad.length > 0 && html`<div class="notice" style="align-items:start"><${Icon} n="circle-alert"/><span><b>${bad.length} ${bad.length === 1 ? 'item' : 'items'} could not be uploaded.</b> Everything else is synced. Open it, correct it and save.<br/>${bad.slice(0, 5).map(([t, r]) => html`<button style="text-decoration:underline;min-height:36px;display:block" onClick=${() => t === 'transactions' ? openSheet('entry', r) : go(t === 'recurring' ? 'bills' : t === 'goal_entries' ? 'goals' : t)}>${(r.note || r.name || rs(r.amount)).slice(0, 40)}</button>`)}</span></div>`}
      <button class="btn main wide" style="margin-top:16px" disabled=${s.state === 'syncing'} onClick=${() => sync(true)}>Sync now</button><button class="btn wide" style="margin-top:10px" onClick=${signOut}>Sign out</button>`
    : html`<p class="dim">Sign in to back up your entries and see them on your other devices. New logins are made in Supabase, not here.</p><form onSubmit=${inn} style="display:grid;gap:14px;margin-top:16px"><${Field} label="Email"><input id="email" type="email" required autocomplete="username" value=${e} onInput=${x => setE(x.target.value)}/><//><${Field} label="Password"><input id="password" type="password" required autocomplete="current-password" value=${p} onInput=${x => setP(x.target.value)}/><//>${err && html`<p class="err" role="alert">${err}</p>`}<button class="btn main" disabled=${busy}>${busy ? 'Signing in' : 'Sign in'}</button></form>`}
    ${!self.PREVIEW && html`<section><h2>Erase this device</h2><p class="dim">${s.pending || !signed ? 'Removes all entries from this device. Changes that are not synced will be lost, so save a backup file first.' : 'Removes the entries from this device only. They stay in your account.'}</p>
      ${sure ? html`<div class="row" style="margin-top:12px"><button class="btn grow" onClick=${() => setSure(false)}>Keep entries</button><button class="btn warn grow" onClick=${async () => { if (signed) await signOut(); await eraseDevice(); location.replace('./'); }}>Erase now</button></div>` : html`<button class="btn warn" style="margin-top:12px" onClick=${() => setSure(true)}>Erase this device</button>`}</section>`}`;
}
export function LockPage() {
  const [a, setA] = useState(''), [old, setOld] = useState(''), [err, setErr] = useState(''), [bio, setBio] = useState(false);
  useEffect(() => { bioPossible().then(setBio); }, []);
  const ok = async () => { if (S.meta.pin && !(await checkPin(old))) { setErr('The current PIN is wrong.'); return false; } return true; };
  const put = async e => { e.preventDefault(); if (!/^\d{4}$/.test(a)) return setErr('The PIN must be 4 digits.'); if (await ok()) { await setPin(a); setA(''); setOld(''); setErr(''); toast('PIN saved'); } };
  const pin = (id, v, f) => html`<input id=${id} type="password" inputmode="numeric" maxlength="4" autocomplete="off" value=${v} onInput=${e => { f(e.target.value); setErr(''); }}/>`;
  return html`<${Top} title="App lock"/><p class="dim">Asks for a PIN when the app opens, or after 2 minutes in the background. Each device has its own PIN.</p>
    <form onSubmit=${put} style="display:grid;gap:14px;margin-top:16px">${S.meta.pin && html`<${Field} label="Current PIN">${pin('oldpin', old, setOld)}<//>`}<${Field} label=${S.meta.pin ? 'New PIN' : 'Choose a 4-digit PIN'}>${pin('newpin', a, setA)}<//>${err && html`<p class="err" role="alert">${err}</p>`}<button class="btn main">Save PIN</button></form>
    ${S.meta.pin && html`<section>${bio && html`<${Switch} label="Unlock with fingerprint or face" on=${!!S.meta.bio} set=${v => (v ? bioAdd().then(() => toast('Fingerprint is on')) : setMeta('bio', null)).catch(() => toast('Fingerprint was not set up.'))}/>`}<button class="btn warn" style="margin-top:12px" onClick=${async () => { if (await ok()) { await setPin(null); setOld(''); toast('App lock is off'); } }}>Turn off app lock</button></section>`}
    <p class="dim small" style="margin-top:20px">This keeps other people out of the app on an unlocked phone. It does not replace your phone's own screen lock.</p>`;
}

/** Adds goals and bills from the setup file that are not here yet. */
async function applySetup(d) {
  const byName = n => accounts().find(a => a.name.toLowerCase() === String(n || '').toLowerCase())?.id, ch = {}; let n = 0;
  for (const t of ['categories', 'goals', 'recurring']) {
    const rows = (d[t] || []).filter(r => !S[t].has(r.id)).map(({ account, to_account, ...r }) => t === 'recurring' ? { to_account_id: byName(to_account) || null, category_id: null, person: null, auto: false, shared: false, ...r, account_id: byName(account) || accounts()[0]?.id } : r);
    if (rows.length) { ch[t] = rows; n += rows.length; }
  }
  if (n) await save(ch);
  return n;
}
/** A bill that is already in the imported history is not due any more. */
async function matchBills() {
  const pool = txns().filter(t => /^mm/.test(t.src || '')), rows = [];
  for (const r of list('recurring')) for (const d of dueDates(r, addDays(today(), 3), has)) {
    const row = fromRule(r, d), i = pool.findIndex(t => twin(row, [t], r.freq === 'weekly' ? 3 : 7) && t.category_id === row.category_id);
    if (i >= 0) { pool.splice(i, 1); rows.push({ ...row, src: 'matched', deleted_at: new Date().toISOString() }); }
  }
  if (rows.length) await save({ transactions: rows });
}
export function Import() {
  const [st, setSt] = useState({}), [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const setup = S.meta.setup;
  const loadSetup = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; setErr('');
    try { const d = JSON.parse(await f.text()); if (d.app !== 'kanakku-setup') throw 0; await setMeta('setup', d); const n = prefs().mm_version ? await applySetup(d) : 0; toast(n ? `Setup file added, with ${n} new goals and bills` : 'Setup file added'); if (st.raw) await prepare(st.raw, d); }
    catch { setErr('This is not a Kanakku setup file.'); }
  };
  async function prepare(raw, su = S.meta.setup) {
    const { transform, plan } = await import('./importer.js');
    const learned = new Map(); for (const t of txns()) if (t.kind === 'expense' && t.src !== 'mm' && t.note && t.category_id && !learned.has(t.note.toLowerCase())) learned.set(t.note.toLowerCase(), t.category_id);
    const out = transform(raw, su || {}, learned); setSt({ raw, out, p: plan(out, S.transactions, prefs().mm_version || 0) });
  }
  const loadMM = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return; setErr(''); setBusy('Reading the backup'); setSt({});
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (new TextDecoder().decode(bytes.slice(0, 15)) !== 'SQLite format 3') throw new Error('This is not a Money Manager backup. Choose a file ending in .mmbak.');
      if (!self.initSqlJs) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = 'vendor/sql-wasm.js'; s.onload = ok; s.onerror = () => bad(new Error('The file reader could not load. Try again.')); document.head.append(s); });
      const SQL = await self.initSqlJs({ locateFile: x => 'vendor/' + x }), db = new SQL.Database(bytes);
      const { extract } = await import('./importer.js'); const raw = extract(db, bytes); db.close(); await prepare(raw);
    } catch (x) { setErr(x.message || 'The file could not be read.'); }
    setBusy('');
  };
  async function run() {
    setBusy('Importing');
    try {
      const { out, p } = st, now = new Date().toISOString(), dirty = r => ({ ...r, dirty: 1 });
      const known = new Set(S.accounts.keys()), firstTime = !prefs().mm_version, used = new Set(txns().flatMap(t => [t.account_id, t.to_account_id]));
      await putRaw('accounts', out.accounts.filter(a => !known.has(a.id)).map(a => dirty({ ...a, deleted_at: null })));
      if (firstTime) await putRaw('accounts', ['cash', 'bank'].map(id => S.accounts.get(id)).filter(a => a && !used.has(a.id) && !a.deleted_at).map(a => dirty({ ...a, deleted_at: now, edited_at: now })));
      await putRaw('transactions', [...p.add, ...p.change].map(dirty));
      await putRaw('transactions', p.remove.map(t => dirty({ ...t, deleted_at: now, edited_at: now })));
      const ch = { prefs: { id: 'main', mm_version: Math.max(out.version, prefs().mm_version || 0), people_from: prefs().people_from || setup?.prefs?.people_from || today(), cap: prefs().cap ?? setup?.prefs?.cap ?? null } };
      await save(ch); if (setup) await applySetup(setup); await matchBills(); await done();
      const fl = flagged().length; setSt({}); go(fl ? 'check' : 'home'); toast(`${p.add.length + p.change.length} entries imported`);
    } catch (x) { setErr(x.message); }
    setBusy('');
  }
  const p = st.p, need = p && [...p.add, ...p.change].filter(t => t.flag).length, line = (n, t) => n > 0 && html`<div style="min-height:44px"><span class="grow">${t}</span><span class="num">${n}</span></div>`;
  if (self.PREVIEW) return html`<${Top} title="Import"/><p>This works in your own copy of the app, not in this preview.</p>`;
  return html`<${Top} title="Import"/><p>In Money Manager, open Backup and save a backup file. Then choose it here. The file is read on this device and is not uploaded anywhere.</p>
    ${configured && S.sync.state === 'signedout' && html`<button class="notice" onClick=${() => go('sync')}><${Icon} n="cloud-off"/><span class="grow"><b>Sign in first.</b> Then this device knows what your other devices already have.</span><${Icon} n="chevron-right"/></button>`}
    <section><h2>Setup file (optional)</h2><p class="dim">Your own rules for sorting notes into categories, plus goals and bills. Add it before the backup.</p><label class="btn wide" style="margin-top:12px;cursor:pointer"><${Icon} n=${setup ? 'check' : 'upload'}/>${setup ? 'Setup file added. Replace it' : 'Choose setup file'}<input id="setupfile" type="file" hidden onChange=${loadSetup}/></label></section>
    <section><h2>Money Manager backup</h2><label class="btn main wide" style="margin-top:8px;cursor:pointer"><${Icon} n="upload"/>${busy || 'Choose .mmbak file'}<input id="mmfile" type="file" hidden disabled=${!!busy} onChange=${loadMM}/></label></section>
    ${err && html`<p class="err" role="alert" style="margin-top:14px">${err}</p>`}
    ${p && html`<section><h2>Check before importing</h2><div class="list">${line(p.add.length, 'New entries')}${line(p.change.length, 'Changed in Money Manager')}${line(p.remove.length, 'Deleted in Money Manager')}${line(p.same, 'Already here')}${line(p.kept, 'Edited in this app, left alone')}${line(p.twins, 'Already typed in this app, skipped')}${line(need, 'Will need checking')}</div>
      ${p.missing > 0 && html`<p class="err">${p.missing} entries you imported before are not in this file. Is it the right person's backup? They will be kept, not deleted.</p>`}
      ${p.older && html`<p class="err">This backup is older than the last one you imported. Use the newest file if you can.</p>`}
      <h2 style="margin:18px 0 0">Balances after import</h2><p class="dim small">Compare these with Money Manager.</p><div class="list">${(() => { const b = balances(out_(st.out)); return st.out.accounts.map(a => html`<div style="min-height:44px"><span class="grow">${a.name}</span><span class="num">${rs(b[a.id] || 0, true)}</span></div>`); })()}</div>
      ${p.add.length + p.change.length + p.remove.length > 0 ? html`<button id="doimport" class="btn main wide" disabled=${!!busy} onClick=${run}>Import now</button>` : html`<p><b>Nothing new to import.</b></p>`}</section>`}`;
}
const out_ = o => o.txns;

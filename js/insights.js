// The Insights tab: Spending (what happened), Future (what could happen), Invest (what a plan could become).
import { html, useState, num, A, Icon, Tabs, Field, CatIcon, openSheet, set, go, toast, fail } from './ui.js';
import { S, txns, cats, accounts, list, prefs, save, setMeta, memo } from './store.js';
import { rs, r2, sum, today, monthOf, monthName, addMonth, daysIn, dayName, goalStats, reviewText, addDays, nextDate, median, isPlan, worthAt } from './logic.js';
import { stats, bal, has, asOf, planData, pool, pace, surprises, usualSurprise, future, base, mon } from './data.js';
import { monthReport, monthEnd, findings, flow, grid, chanceText } from './analysis.js';
import { PLACES, FACTS, BANK, outcome, needed, holding, paidIn } from './invest.js';
import { Plot, Flow, Hundred, Range, short } from './charts.js';

const PAGES = [['insights', 'Spending'], ['plan', 'Future'], ['invest', 'Invest']];
const Pages = ({ at }) => html`<div class="pages"><${Tabs} label="Insights" items=${PAGES} value=${at} set=${v => go(v)}/></div>`;
const mm = m => monthName(m, { month: 'short', year: '2-digit' });
const Go = () => html`<${Icon} n="chevron-right"/>`;
const Stale = () => asOf() === today() ? '' : html`<button class="notice" onClick=${() => go('import')}><${Icon} n="history"/><span class="grow"><b>Your entries stop on ${dayName(txns().find(x => x.date <= today() && !/^[pr]:/.test(x.id)).date)}.</b> This page counts from there. Import or add the missing days.</span><${Go}/></button>`;
/** A section that starts closed, so the page stays short. */
const Fold = ({ title, note, children }) => { const [on, up] = useState(false); return html`<details class="fold" onToggle=${e => up(e.currentTarget.open)}><summary><h2>${title}</h2><${Icon} n="chevron-right"/></summary>${on && html`${note && html`<p class="dim small">${note}</p>`}${children}`}</details>`; };

// ------------------------------------------------------------------ Spending
const LOOKS = { pace: 'trending-up', up: 'arrow-up-right', down: 'arrow-down-left', small: 'coffee', day: 'calendar-clock', big: 'tag' };
export function Spending() {
  const now = monthOf(today()), m = A.month || now, cur = m === now, day = cur ? +asOf().slice(8) : daysIn(m), last = daysIn(m), [at, pick] = useState(null);
  const s = stats(m), p = stats(addMonth(m, -1), cur ? day : 31), cap = +prefs().cap || 0, total = s.need + s.want + s.saving + s.debt, kept = r2(s.income - s.spent - s.debt);
  const rep = memo(`rep${m}${day}`, () => monthReport(txns(), cats(), m, day)), end = cur ? memo('mend' + day, () => monthEnd(pool(), s.capped, last - day)) : null;
  const fs = memo(`fi${m}${day}`, () => findings({ rep, cats: cats(), pool: pool(), cap, end, cur }));
  const by = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]), top = Math.max(1, ...by.map(x => x[1]), ...by.map(x => p.byCat[x[0]] || 0));
  const usualTotal = rep.prev.length ? sum(rep.prev, x => stats(x, cur ? day : 31).spent) / rep.prev.length : 0, diff = r2(s.spent - usualTotal);
  const span = { kind: 'expense', from: m + '-01', to: `${m}-${last}` }, open = f => go('entries', { filter: { ...span, ...f } });
  const copy = async () => { const t = reviewText(txns(), cats(), m, prefs()); try { if (navigator.share && matchMedia('(pointer:coarse)').matches) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); toast('Review copied. Paste it into your chat.'); } } catch (e) { if (e.name !== 'AbortError') toast('Could not copy on this device.'); } };
  const say = f => ({
    pace: [`At your pace, ${mon(m)} ends near ${rs(f.end)}`, `${rs(f.v)} over your limit of ${rs(cap)}.`, null],
    up: [`${f.name}: ${rs(f.v)} above your usual`, `${rs(f.now)}${cur ? ' so far' : ''}, usually ${rs(f.was)}${cur ? ' by this day' : ''}.`, { category_id: f.id }],
    down: [`${f.name}: ${rs(f.v)} below your usual`, `${rs(f.now)}${cur ? ' so far' : ''}, usually ${rs(f.was)}${cur ? ' by this day' : ''}.`, { category_id: f.id }],
    small: [`${f.n} small buys came to ${rs(f.v)}`, 'Each one was under ₹300.', { max: 299.99 }],
    day: [`${f.day} cost about ${rs(f.v)} each`, `Your other days are about ${rs(f.rest)}. From the last 90 days.`, null],
    big: [`Biggest single buy: ${rs(f.v)}`, f.t && `${f.t.note || cats().get(f.t.category_id)?.name || 'Other'}, ${dayName(f.t.date)}.`, f.t && { from: f.t.date, to: f.t.date }],
  })[f.kind];

  const head = html`<${Pages} at="insights"/><div class="top month"><button class="ib" style="margin-left:-10px" aria-label="Previous month" onClick=${() => { pick(null); set({ month: addMonth(m, -1) }); }}><${Icon} n="chevron-left"/></button><h1 style="text-align:center">${monthName(m)}</h1><button class="ib" aria-label="Next month" disabled=${cur} style=${cur ? 'opacity:.25' : ''} onClick=${() => { pick(null); set({ month: addMonth(m, 1) }); }}><${Icon} n="chevron-right"/></button></div>`;
  if (!total && !s.income) return html`${head}<div class="empty">No spending saved for ${monthName(m)}.</div>`;

  // running total
  const i = at ?? day - 1, line = Array.from({ length: last }, (_, k) => k < rep.line.length ? rep.line[k] : null);
  const band = end && last > day ? { at: day - 1, lo: Array.from({ length: last - day + 1 }, (_, k) => s.capped + (end.lo - s.capped) * k / (last - day)), hi: Array.from({ length: last - day + 1 }, (_, k) => s.capped + (end.hi - s.capped) * k / (last - day)) } : null;
  const ahead = band && Array.from({ length: last }, (_, k) => k < day - 1 ? null : s.capped + (end.mid - s.capped) * (k - day + 1) / (last - day));
  const run = html`<section><h2>Through the month</h2><p class="dim small">Adds up everything that counts toward your limit.</p>
    <p class="read" aria-live="polite"><b>${i + 1} ${monthName(m, { month: 'long' })}</b><span class="num"><i class="k this"></i>${rs(line[i] ?? ahead?.[i] ?? 0)}${line[i] == null ? ' expected' : ''}</span>${rep.usual && html`<span class="num dim"><i class="k usual"></i>${rs(rep.usual[i])} usual</span>`}</p>
    <${Plot} n=${last} sel=${i} onSel=${pick} label=${`Spending added up day by day. ${rs(s.capped)} by day ${day}${rep.usual ? `, usually ${rs(rep.usual[day - 1])}` : ''}${end ? `. Expected at the end: ${rs(end.mid)}` : ''}.`} band=${band} rules=${cap ? [{ y: cap, text: `Limit ${short(cap)}` }] : []}
      lines=${[...(rep.usual ? [{ v: rep.usual, cls: 'usual' }] : []), ...(ahead ? [{ v: ahead, cls: 'ahead' }] : []), { v: line, cls: 'this' }]} names=${[1, 8, 15, 22, last].map(d => ({ i: d - 1, text: d }))}/>
    ${end && last > day ? html`<p class="small">Most likely end: <b class="num">${rs(end.lo)} to ${rs(end.hi)}</b>, going by your last ${pool().days.length} days.</p>` : ''}</section>`;

  // what changed
  const ch = rep.change.length > 8 ? [...rep.change.filter(x => x.diff > 0).slice(0, 4), ...rep.change.filter(x => x.diff < 0).slice(-4)] : rep.change, wide = Math.max(1, ...ch.map(x => Math.abs(x.diff)));
  const changed = ch.length > 0 && html`<section><h2>Changed from your usual</h2><p class="dim small">Against the average of ${rep.prev.length === 1 ? 'the month' : `the ${rep.prev.length} months`} before${cur ? `, first ${day} days` : ''}. One-time things such as furniture are left out.</p>
    <div class="diff">${ch.map(x => html`<button onClick=${() => open({ category_id: x.id })}><span class="t">${cats().get(x.id)?.name || 'Other'}</span><span class="dv"><i class=${x.diff > 0 ? 'more' : 'less'} style=${`width:${Math.abs(x.diff) / wide * 50}%`}></i></span><span class="num">${x.diff > 0 ? '+' : ''}${rs(x.diff)}</span></button>`)}</div></section>`;

  const where = html`<section><h2>Where it went</h2><p class="dim small">Tap one to see what you bought. The thin line marks ${cur ? 'the same days ' : ''}last month.</p>
    <div class="bars">${by.map(([id, v]) => { const c = cats().get(id), over = c?.budget && v > c.budget, it = rep.items.get(id) || []; return html`<details key=${m + id}><summary><span>${c?.name || 'Other'}${c?.budget ? html`<span class=${over ? 'bad' : 'dim'}> ${over ? 'over' : 'of'} ${rs(c.budget)}</span>` : ''}</span><span class="num">${rs(v)}</span>
      <span class="track"><i class=${c?.nature === 'need' ? 'need' : 'want'} style=${`width:${v / top * 100}%`}></i>${p.byCat[id] > 0 && html`<u style=${`left:calc(${p.byCat[id] / top * 100}% - 2px)`}></u>`}</span></summary>
      <div class="its">${it.slice(0, 8).map(x => html`<button onClick=${() => open({ category_id: id, note: x.key || '-' })}><span class="grow">${x.name}${x.n > 1 ? html` <span class="dim">${x.n} times</span>` : ''}</span><span class="num">${rs(x.v)}</span></button>`)}<button class="all" onClick=${() => open({ category_id: id })}>${it.length > 8 ? `All ${it.length} items` : 'Open entries'}<${Go}/></button></div></details>`; })}</div></section>`;

  const fl = flow(s, cats()), path = fl.total > 0 && html`<section><h2>The path your money took</h2><${Flow} ...${fl} fmt=${short} label=${`Money in ${rs(s.income)}. ${fl.to.map(t => `${t.name} ${rs(t.v)}`).join(', ')}.`}/>
    ${fl.from.some(f => f.cls === 'gap') ? html`<p class="small">You used <b class="num">${rs(fl.from.find(f => f.cls === 'gap').v)}</b> of older money${cur ? ' so far' : ''}.</p>` : ''}</section>`;
  const six = Array.from({ length: 6 }, (_, k) => stats(addMonth(m, k - 5))), hi = Math.max(1, ...six.map(x => x.spent)), g = grid(six, cats());
  const worth = six.map(x => ({ m: x.month, v: memo('w' + x.month, () => worthAt(txns(), x.month)) })), wTop = Math.max(1, ...worth.map(x => Math.abs(x.v))), wNeg = worth.some(x => x.v < 0), tags = Object.entries(s.byTag).sort((a, b) => b[1] - a[1]);

  return html`${head}
  <p class="huge num">${rs(s.spent)}</p>
  <p class="dim" style="margin-top:4px">spent${usualTotal > 0 ? `, ${rs(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than your usual${cur ? ` by day ${day}` : ' month'}` : ''}.</p>
  <div class="split" role="img" aria-label=${`Needs ${rs(s.need)}, wants ${rs(s.want)}, loan repayment ${rs(s.debt)}, savings ${rs(s.saving)}`}>${['need', 'want', 'debt', 'saving'].map(k => s[k] > 0 && html`<i class=${k} style=${`flex:${s[k] / total}`}></i>`)}</div>
  <div class="key">${[['need', 'Needs'], ['want', 'Wants'], ['debt', 'Loan repaid'], ['saving', 'Saved']].filter(([k]) => s[k] > 0 || k === 'need' || k === 'want').map(([k, t]) => html`<div><i class=${k}></i><span>${t}</span><span class="num">${rs(s[k])}</span></div>`)}<div><span></span><span>Income</span><span class="num in">${rs(s.income)}</span></div>${s.income > 0 && html`<div><span></span><span>Kept${cur ? ' so far' : ''}</span><span class=${'num ' + (kept < 0 ? 'bad' : 'in')}>${rs(kept)} (${Math.round(kept / s.income * 100)}%)</span></div>`}</div>
  ${cur && html`<${Stale}/>`}
  ${s.corrections !== 0 && html`<p class="dim small" style="margin-top:12px">Not included: balance corrections of ${rs(s.corrections)}. That is money that moved without a proper entry.</p>`}
  ${fs.length > 0 && html`<section><h2>What stands out</h2><div class="list say">${fs.map(f => { const [a, b, to] = say(f); return html`<button disabled=${!to} onClick=${() => to && open(to)}><span class="ci"><${Icon} n=${LOOKS[f.kind]}/></span><span class="grow"><b>${a}</b><span class="dim small">${b}</span></span>${to && html`<${Go}/>`}</button>`; })}</div></section>`}
  <div class="cols two-up"><div>${run}${changed}${path}</div><div>${where}
    <section><h2>Six months</h2><div class="trend">${six.map(x => html`<button aria-pressed=${x.month === m} aria-label=${`${monthName(x.month)}: ${rs(x.spent)}`} onClick=${() => { pick(null); set({ month: x.month }); }}><span class="num" style="font-weight:500">${x.spent ? `${(x.spent / 1000).toFixed(x.spent < 9950 ? 1 : 0)}k` : ''}</span><span class="col"><i class="want" style=${`height:${x.want / hi * 135}px`}></i><i class="need" style=${`height:${x.need / hi * 135}px`}></i></span><span>${monthName(x.month, { month: 'short' })}</span></button>`)}</div></section></div></div>
  <div class="folds">
  ${g.rows.length > 0 && html`<${Fold} title="Month by month" note="A stronger colour means more. Tap a number to see its entries."><div class="heat" role="table" aria-label="Spending by category and month"><div role="row"><span></span>${six.map(x => html`<b role="columnheader">${monthName(x.month, { month: 'short' })}</b>`)}</div>
    ${g.rows.map(r => html`<div role="row"><span role="rowheader">${r.name}</span>${r.v.map((v, k) => { const q = Math.round(Math.sqrt(v / g.max) * 100); return html`<button role="cell" disabled=${!v || !r.id} class=${q > 58 ? 'dark' : ''} style=${`--q:${v ? Math.max(8, q) : 0}%`} aria-label=${`${r.name}, ${monthName(six[k].month)}: ${rs(v)}`} onClick=${() => go('entries', { filter: { kind: 'expense', category_id: r.id, from: six[k].month + '-01', to: `${six[k].month}-${daysIn(six[k].month)}` } })}>${v ? short(v).slice(1) : ''}</button>`; })}</div>`)}</div><//>`}
  ${rep.everyday > 0 && html`<${Fold} title="Big and small buys" note="Everyday buys only, without rent and one-time things."><div class="bars sizes">${rep.sizes.map(z => html`<button disabled=${!z.n} onClick=${() => open({ min: z.lo || 0.01, ...(z.hi < Infinity ? { max: z.hi - .01 } : {}) })}><span>${z.name} <span class="dim">${z.n} ${z.n === 1 ? 'time' : 'times'}</span></span><span class="num">${rs(z.v)}</span><span class="track"><i class="need" style=${`width:${z.v / Math.max(1, ...rep.sizes.map(k => k.v)) * 100}%`}></i></span></button>`)}</div><//>`}
  ${tags.length > 0 && html`<${Fold} title="By person or vehicle"><div class="list">${tags.map(([t, v]) => html`<button style="min-height:48px" onClick=${() => open({ tag: t })}><span class="grow t">${t}</span><span class="num">${rs(v)}</span></button>`)}</div><//>`}
  <${Fold} title="What you have, minus what you owe" note="All accounts, deposits, cards and loans, at the end of each month."><div class="plan">${worth.map(x => html`<div class="wrow"><span>${monthName(x.m, { month: 'short' })}</span><span class=${'pbar' + (wNeg ? ' neg' : '')}><i class=${x.v < 0 ? 'minus' : ''} style=${`width:${Math.abs(x.v) / wTop * (wNeg ? 50 : 100)}%`}></i></span><span class=${'num' + (x.v < 0 ? ' bad' : '')}>${rs(x.v)}</span></div>`)}</div><//></div>
  <button class="btn wide" style="margin-top:28px" onClick=${copy}><${Icon} n="copy"/>Share monthly review</button>`;
}

// ------------------------------------------------------------------ Future
const tries = c => Math.max(0, Math.min(100, c > 0 && c < .01 ? 99 : 100 - Math.round(c * 100)));
export function Future() {
  const p = planData(), w = A.what || {}, up = o => set({ what: { ...w, ...o } }), [amt, setAmt] = useState(''), [mth, setMth] = useState(p.rows[1].month), a = num(amt), [at, pick] = useState(null);
  const b = base(), f = future(w), { rows, sim } = f, touched = ['spend', 'surprise', 'invest'].some(k => w[k] != null && w[k] !== 0) || w.off?.length > 0, last = rows[rows.length - 1].month;
  const cost = a > 0 ? { amount: a, month: mth } : null, c = cost && future(w, cost), top = Math.max(1, p.start, ...rows.map(x => Math.abs(x.end))), neg = rows.some(x => x.end < 0);
  const say = () => {
    if (sim) {
      const x = tries(c.sim.chance), y = tries(sim.chance), drop = y - x;
      if (y < 80) return ['bad', `Not now. Your money already runs short in ${100 - y} of 100 tries. With this it is ${100 - x}.`];
      if (x >= 95) return ['in', `Yes. Your money still lasts in ${x} of 100 tries${drop ? `, down from ${y}` : ''}.`];
      if (x >= 80) return ['', `Possible, but tight. Your money lasts in ${x} of 100 tries, down from ${y}.`];
      return ['bad', `Not safely. Your money would last in only ${x} of 100 tries, down from ${y}. A later month or a smaller price helps.`];
    }
    const bad = c.short, low = c.low;
    if (f.short && f.short.month <= (bad?.month || '')) return ['bad', `No. The plan already runs short in ${mon(f.short.month)}, before this cost.`];
    if (bad) return ['bad', `No. You would be short by ${rs(-low.end)} in ${mon(low.month)}.`];
    if (low.end < p.spend) return ['', `Only just. You would be down to ${rs(low.end)} in ${mon(low.month)}, which is less than one month of day-to-day spending.`];
    return ['in', `Yes. Your lowest point would be ${rs(low.end)}, in ${mon(low.month)}.`];
  };
  const v = c && say(), edit = () => openSheet('plan', { income: p.income, spend: p.spend, recent: p.recent });
  const keep = async () => { try { await save({ prefs: { id: 'main', plan_income: p.income, plan_spend: f.spend } }); up({ spend: null }); toast('Saved to your plan'); } catch (e) { fail(e); } };
  const good = sim && tries(sim.chance), first = sim?.rows.find(x => x.short >= .1), i = at ?? rows.length, spot = i ? sim?.rows[i - 1] : null;
  const costs = list('recurring').filter(r => r.kind === 'expense' && isPlan(r)).map(r => ({ r, d: nextDate(r, has) })).filter(x => x.d && monthOf(x.d) <= last).sort((x, y) => x.d.localeCompare(y.d));
  const real = pace(), past = surprises(), em = list('goals').find(g => /emergen/i.test(g.name) && g.target > 0), need = median([-1, -2, -3].map(k => stats(addMonth(monthOf(today()), k))).filter(x => x.need > 0).map(x => x.need)), target = em ? +em.target : r2(need * 3);
  const full = sim && target > 0 && [p.start, ...sim.rows.map(x => x.mid)].findIndex((x, k, all) => all.slice(k).every(z => z >= target));
  const chip = (t, k, val) => html`<button class="chip" aria-pressed=${f[k] === val} onClick=${() => up({ [k]: val })}>${t}</button>`;
  return html`<${Pages} at="plan"/><${Stale}/>
    ${sim ? html`<p class=${'lead' + (good < 80 ? ' bad' : '')}>${good === 100 ? `Your money lasts until ${mon(last)} in all 100 tries.` : good < 1 ? `Your money runs short before ${mon(last)}.` : `Your money lasts until ${mon(last)} in ${good} of 100 tries.`}</p>
      <${Hundred} bad=${sim.chance} label=${`${good} of 100 tries last`}/>
      <p class="dim small">Each try lives the year again with your own spending weeks in a new order, plus your income, bills and planned costs.${touched ? ` Your saved plan: ${tries(b.sim.chance)} of 100.` : ''}</p>
      ${first && good < 99 && html`<p style="margin-top:8px">The tight time starts in <b>${mon(first.month)}</b>.</p>`}
      ${f.spend < real * .97 && w.spend == null && html`<div class="notice" style="align-items:start"><${Icon} n="circle-alert"/><span><b>Only if you keep to ${rs(f.spend)} a month.</b> Your last ${pool().days.length} days ran at about ${rs(real)}. At that pace your money lasts in ${tries(memo('atreal', () => future({ spend: real })).sim.chance)} of 100 tries.</span></div>`}
      <section><h2>Money you can use</h2><p class="read" aria-live="polite"><b>${i ? `End of ${mon(rows[i - 1].month)}` : 'Today'}</b><span class="num"><i class="k this"></i>${rs(spot ? spot.mid : p.start)}</span>${spot && html`<span class="num dim">${rs(spot.lo)} to ${rs(spot.hi)}</span>`}</p>
        <${Plot} n=${rows.length + 1} sel=${i} onSel=${pick} height=${230} label=${`Money you can use, from ${rs(p.start)} today to about ${rs(sim.rows[sim.rows.length - 1].mid)} at the end of ${mon(last)}. Eight of ten tries end between ${rs(sim.rows[sim.rows.length - 1].lo)} and ${rs(sim.rows[sim.rows.length - 1].hi)}.`}
          band=${{ at: 0, lo: [p.start, ...sim.rows.map(x => x.lo)], hi: [p.start, ...sim.rows.map(x => x.hi)] }} lines=${[{ v: [p.start, ...sim.rows.map(x => x.mid)], cls: 'this' }]} marks=${rows.map((x, k) => x.items.some(t => t.amount <= -10000 && t.id !== 'invest' && ['once', 'yearly', 'quarterly'].includes(t.freq)) ? k + 1 : 0).filter(Boolean)}
          names=${[{ i: 0, text: 'Now' }, ...[3, 6, 9].map(k => ({ i: k, text: monthName(rows[k - 1].month, { month: 'short' }) })), { i: rows.length, text: monthName(last, { month: 'short' }) }]}/>
        <p class="dim small">The line is the middle. The shaded part holds 8 of 10 tries. Orange marks are months with a big planned cost.</p></section>`
    : html`<p class="lead" style="margin-bottom:0"><span class=${p.short ? 'bad' : ''}>${f.short ? `Money runs short in ${mon(f.short.month)}, by ${rs(-f.short.end)}.` : `You stay above zero all year. The lowest point is ${rs(f.low.end)}, in ${mon(f.low.month)}.`}</span></p>
      <div class="key" style="margin-top:14px"><div><span></span><span>Usable now</span><span class="num">${rs(p.start)}</span></div><div><span></span><span>In each month</span><span class="num in">${rs(p.income)}</span></div><div><span></span><span>Day-to-day out</span><span class="num">${rs(p.spend)}</span></div></div>
      <p class="dim small" style="margin-top:10px">After about a month of entries, this page also shows how likely you are to run short.</p>
      ${p.real && html`<div class="notice" style="align-items:start"><${Icon} n="circle-alert"/><span><b>Only if you keep to ${rs(p.spend)}.</b> Your recent months were about ${rs(p.usual)}, one-time costs included. At that rate ${p.realShort ? `money runs short in ${mon(p.realShort.month)}` : `your lowest point is ${rs(p.real.reduce((x, y) => y.end < x.end ? y : x).end)}`}.</span></div>`}`}
    <div class="row wrap" style="margin-top:12px"><button class="btn" onClick=${edit}><${Icon} n="pencil"/>Change amounts</button><button class="btn" onClick=${() => openSheet('bill', { freq: 'once', start: null })}><${Icon} n="plus"/>Add cost</button></div>
    ${sim && html`<section class="panel"><div class="row between"><h2>What if?</h2>${touched && html`<button class="link" onClick=${() => set({ what: {} })}>Reset</button>`}</div>
      <p class="score" aria-live="polite">Lasts in <b class="num">${good} of 100</b>${touched ? html`<span class="dim"> instead of ${tries(b.sim.chance)}</span>` : ''}</p>
      <label class="sl"><span>Day-to-day spending</span><b class="num">${rs(f.spend)}</b><input type="range" id="wspend" min="20000" max="80000" step="1000" value=${f.spend} onInput=${e => up({ spend: +e.target.value })}/></label>
      <div class="chips w" style="margin:0;padding:0">${chip(`Plan ${short(p.spend)}`, 'spend', p.spend)}${real > 0 && chip(`Real pace ${short(real)}`, 'spend', real)}</div>
      <label class="sl"><span>Surprises each month</span><b class="num">${rs(f.surprise)}</b><input type="range" id="wsurp" min="0" max="30000" step="1000" value=${f.surprise} onInput=${e => up({ surprise: +e.target.value })}/></label>
      <p class="dim small">Repairs, gadgets and other one-time costs that are not in your plan. They come about every fourth month, all at once.${past > 0 ? ` Your last full months had about ${rs(Math.round(past / 100) * 100)} a month.` : ''}</p>
      ${costs.length > 0 && html`<h3>Planned costs</h3><div class="sws">${costs.map(({ r, d }) => { const on = !w.off?.includes(r.id); return html`<label class="sw"><span>${r.name}<small class="dim">${rs(r.amount)}, ${mon(monthOf(d))}</small></span><input type="checkbox" role="switch" checked=${on} onChange=${() => up({ off: on ? [...(w.off || []), r.id] : w.off.filter(x => x !== r.id) })}/></label>`; })}</div><p class="dim small">Switch one off to see the year without it. Your plan itself does not change.</p>`}
      ${w.spend != null && w.spend !== p.spend && html`<button class="btn wide" onClick=${keep}>Use ${rs(f.spend)} as my plan</button>`}</section>`}
    <section class="afford"><h2>Can I afford it?</h2><div class="two" style="margin-top:10px"><${Field} label="Price"><input id="afford" inputmode="decimal" placeholder="0" value=${amt} onInput=${e => setAmt(e.target.value)}/><//><${Field} label="Month"><select id="affordm" value=${mth} onChange=${e => setMth(e.target.value)}>${rows.map(x => html`<option value=${x.month} selected=${x.month === mth}>${monthName(x.month, { month: 'short', year: 'numeric' })}</option>`)}</select><//></div>
      ${v && html`<p role="status" class=${v[0]} style="margin-top:12px;font-weight:650">${v[1]}</p><button class="btn" style="margin-top:12px" onClick=${() => openSheet('bill', { freq: 'once', amount: a, start: mth === monthOf(today()) ? today() : mth + '-01' })}>Add to plan</button>`}</section>
    ${sim && target > 0 && html`<section><h2>Emergency fund</h2><p>${full === 0 ? `Your usable money already covers the ${rs(target)}.` : full > 0 ? html`In the middle case your usable money stays above ${rs(target)} from <b>${mon(rows[full - 1].month)}</b>.` : `In the middle case your usable money does not stay above ${rs(target)} this year.`}</p>
      <p class="dim small">${em ? `Set aside so far: ${rs(goalStats(em, list('goal_entries')).saved)}.` : 'Three months of your needs.'}${need > 0 ? ` Today you could cover ${(p.start / need).toFixed(1)} months of needs.` : ''}</p>${em && html`<button class="btn" style="margin-top:10px" onClick=${() => openSheet('goalMoney', em)}>Set money aside</button>`}</section>`}
    <section><h2>Month by month</h2><p class="dim small">Money you can use at the end of each month${c ? ', with this purchase' : ''}. ${sim ? 'This list uses averages, so it can differ from the middle line above.' : ''}</p>
      <div class="plan">${(c || f).rows.map(x => html`<details key=${x.month}><summary><span>${mm(x.month)}</span><span class=${'pbar' + (neg || c?.short ? ' neg' : '')}><i class=${x.end < 0 ? 'minus' : ''} style=${`width:${Math.min(1, Math.abs(x.end) / top) * (neg || c?.short ? 50 : 100)}%`}></i></span><span class=${'num' + (x.end < 0 ? ' bad' : '')}>${rs(x.end)}</span></summary>
        <div class="pd"><div><span>Money in</span><span class="num">${rs(x.income)}</span></div><div><span>Day-to-day</span><span class="num">${rs(-x.spend)}</span></div>${x.surprise > 0 && html`<div><span>Surprises, on average</span><span class="num">${rs(-x.surprise)}</span></div>`}${x.items.map(k => html`<div><span>${k.name}</span><span class="num">${rs(k.amount)}</span></div>`)}</div></details>`)}</div></section>
    <p class="dim small" style="margin-top:18px">An estimate, not a promise: it assumes the same income every month. ${p.deposits > 0 ? `Deposits of ${rs(p.deposits)} are not counted, because you can't spend them straight away. ` : ''}Tap a month to see what is in it.</p>`;
}

// ------------------------------------------------------------------ Invest
const near = n => { const a = Math.abs(n), k = a >= 1e7 ? 1e5 : a >= 1e6 ? 1e4 : a >= 1e5 ? 1e3 : 100; return rs(Math.round(n / k) * k); };        // no false exactness
const pct = (n, d = 1) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}%`;
const FACT = {
  gold: [['What it is', 'A fund that keeps real gold and trades like a share. One unit holds a little under 0.01 gram. You need a demat account.'], ['What it earns', 'No interest and no rent. You gain only if the gold price in rupees goes up.'], ['Recent years', 'On 10 Dec 2026 its last 5 years were 20.6% a year and its last year was −0.1%. Do not plan with 20%: the middle 10 years since 1978 gave about 9%.'], ['Bad times', 'The price has once fallen about 45% from its top, and in the 1990s gold gave almost nothing for 10 years.'], ['Cost', '0.81% a year (30 Nov 2026), already inside the price, plus your broker\'s fee.'], ['Tax', 'Sold after 12 months: 12.5% of the gain plus 4% cess. Sooner: your income tax slab. Rules for 2026-27.'], ['Getting it back', 'You can sell on any market day. The money arrives within a few days.']],
  nifty: [['What it is', 'A fund that owns the 50 biggest companies in India, in the same share as the Nifty 50 index.'], ['What it earns', 'Your part of the growth and dividends of those companies.'], ['Bad times', 'One year in four ended lower. The worst single year since 1999 was about −52% (2008).'], ['Cost', '0.10% to 0.29% a year for direct plans (Nov 2026). The numbers here use 0.3%.'], ['Tax', 'Sold after 12 months: 12.5% plus cess on gains above ₹1.25 lakh a year. Sooner: 20% plus cess. Rules for 2026-27.'], ['Shorter history', 'The numbers start in 1995, so they hold fewer bad decades than the gold numbers.']],
  bank: [['What it is', 'A fixed or recurring deposit. You know the rate on the first day.'], ['Rate used', 'SBI from 15 Dec 2026: 6.5% for 1 year, 6.65% for 2, 6.3% for 3 to 4, 6.05% for 5 to 10 years. Longer plans assume you renew at the same rate.'], ['Safety', 'Deposit insurance covers up to ₹5 lakh in each bank.'], ['Tax', 'Interest is added to your income every year and taxed at your slab. It is not taken off here.']],
  own: [['Use this for', 'PPF, a jeweller\'s scheme or anything with a rate you were told.'], ['Be careful', 'If someone promises a fixed return well above bank rates, it is a common sign of a scam. Check that SEBI or RBI has registered them.']],
};
export function Invest() {
  const q = { kind: 'gold', mode: 'get', monthly: 5000, lump: '', years: 10, step: 0, target: 1000000, own: 7, from: '', ...(S.meta.calc || {}), ...(A.calc || {}) }, up = o => { const c = { ...(A.calc || {}), ...o }; set({ calc: c }); setMeta('calc', { ...(S.meta.calc || {}), ...c }, true).catch(() => {}); };
  const [at, pick] = useState(null), place = PLACES[q.kind], own = Math.max(0, Math.min(100, num(q.own) || 0)), val = v => Math.max(0, num(v) || 0), goal = q.mode === 'need';
  const start = { lump: val(q.lump), step: +q.step, years: +q.years }, month1 = goal ? needed(q.kind, val(q.target), start, own) : val(q.monthly), plan = { ...start, monthly: month1 }, any = plan.monthly > 0 || plan.lump > 0;
  const o = outcome(q.kind, plan, own), i = Math.min(at ?? plan.years, plan.years), spot = o.line[i], put = paidIn({ ...plan, years: i }), yrs = `${plan.years} ${plan.years === 1 ? 'year' : 'years'}`;
  const others = ['bank', 'gold', 'nifty', ...(q.kind === 'own' ? ['own'] : [])].map(k => { const x = outcome(k, plan, own); return { k, name: PLACES[k].name, ...x, note: `${pct(x.rate, 2)} a year, before tax`, on: k === q.kind, go: () => up({ kind: k }) }; });
  // does it fit?
  const b = base(), months = b.rows.slice(1).map(x => x.month), from = months.includes(q.from) ? q.from : months[0], cost = plan.lump > 0 ? { amount: plan.lump, month: from } : null, fit = any && b.sim ? future({ ...(A.what || {}), invest: plan.monthly, from }, cost) : null, was = b.sim ? future(A.what || {}) : null;
  const g0 = fit && tries(was.sim.chance), g1 = fit && tries(fit.sim.chance);
  const addPlan = () => openSheet('bill', { name: place.name, amount: plan.monthly || plan.lump, freq: plan.monthly ? 'monthly' : 'once', category_id: place.cat, start: from + '-05' });
  // ready?
  const t = today(), em = list('goals').find(g => /emergen/i.test(g.name) && g.target > 0), es = em && goalStats(em, list('goal_entries')), tick = S.meta.ready || {}, seen = id => list('recurring').some(r => r.category_id === id) || txns().some(x => x.category_id === id && x.date > addDays(t, -400));
  const loans = -sum(accounts().filter(x => x.type === 'loan'), x => Math.min(0, bal()[x.id] || 0)), safe = b.sim ? b.sim.chance <= .1 : !b.short;
  const steps = [
    { ok: em ? es.left === 0 : false, name: 'Emergency fund is full', note: em ? `${rs(es.saved)} set aside of ${rs(em.target)}` : 'Make a goal named Emergency fund', go: () => go('goals') },
    { ok: tick.life || seen('life_ins'), name: 'Term life insurance', note: 'If your family lives on your income', id: 'life' },
    { ok: !!tick.health, name: 'Health insurance that stays when a job ends', note: 'Company cover stops when you leave', id: 'health' },
    { ok: safe, name: 'The next 12 months are safe', note: b.sim ? `Money lasts in ${tries(b.sim.chance)} of 100 tries. Aim for 90.` : b.short ? `Runs short in ${mon(b.short.month)}` : 'Your plan stays above zero', go: () => go('plan') },
  ], done = steps.filter(x => x.ok).length, next = steps.find(x => !x.ok);
  const held = accounts().filter(x => ['investment', 'deposit'].includes(x.type) && !x.hidden).map(x => holding(x, txns(), t)).filter(x => Math.abs(x.value) >= 1);
  const chance = f => { const n = Math.round(f * 100); return n === 0 ? (f > 0 ? 'fewer than 1 in 100' : 'none') : `${n} in 100`; };

  return html`<${Pages} at="invest"/>
    <h1 style="margin-top:6px">What could it become?</h1>
    <div class="chips w" style="margin:14px 0 0;padding:0" role="group" aria-label="Where">${Object.entries(PLACES).map(([k, x]) => html`<button class="chip" aria-pressed=${q.kind === k} onClick=${() => up({ kind: k })}>${x.name}</button>`)}</div>
    <div class="form"><${Tabs} label="Question" items=${[['get', 'What will I get?'], ['need', 'What do I need?']]} value=${q.mode} set=${v => up({ mode: v })}/>
      <div class="two">${goal ? html`<${Field} label="I want to have"><input id="itarget" inputmode="decimal" value=${q.target} onInput=${e => up({ target: e.target.value })}/><//>` : html`<${Field} label="Each month"><input id="imonthly" inputmode="decimal" placeholder="0" value=${q.monthly} onInput=${e => up({ monthly: e.target.value })}/><//>`}
        <${Field} label="Once, at the start"><input id="ilump" inputmode="decimal" placeholder="0" value=${q.lump} onInput=${e => up({ lump: e.target.value })}/><//></div>
      ${q.kind === 'own' && html`<${Field} label="Rate, % a year"><input id="iown" inputmode="decimal" value=${q.own} onInput=${e => up({ own: e.target.value })}/><//>`}
      <label class="sl"><span>For how long</span><b class="num">${yrs}</b><input type="range" id="iyears" min="1" max="20" step="1" value=${q.years} onInput=${e => { pick(null); up({ years: +e.target.value }); }}/></label>
      <div class="row between wrap" style="gap:8px"><span style="font-weight:600">Raise it every year by</span><div class="chips w" style="margin:0;padding:0">${[0, 5, 10].map(k => html`<button class="chip" aria-pressed=${+q.step === k} onClick=${() => up({ step: k })}>${k}%</button>`)}</div></div></div>
    ${q.kind === 'own' && own > 9 && html`<div class="notice" style="align-items:start"><${Icon} n="circle-alert"/><span><b>${pct(own, own % 1 ? 1 : 0)} is well above bank rates.</b> Nothing safe pays that for certain. If someone promises it, check that SEBI or RBI has registered them.</span></div>`}
    ${!any ? html`<div class="empty">${goal ? 'Enter the amount you want to have.' : 'Enter an amount to see what it could become.'}</div>` : html`
    <section class="result">${goal && html`<p>To reach ${rs(val(q.target))} in ${yrs}, put in</p><p class="huge num">${rs(plan.monthly)}</p><p class="dim">a month, if the period is a middle one.${!o.fixed ? ` To reach it even in a poor period: ${rs(needed(q.kind, val(q.target), start, own, 'lo'))} a month.` : ''}</p>`}
      ${!goal && html`<p>${o.fixed ? `At ${pct(o.rate, 2)} a year, after ${yrs}` : `In a middle ${plan.years}-year period you would have`}</p><p class="huge num">${o.fixed ? rs(o.mid) : `about ${near(o.mid)}`}</p>`}
      <p style="margin-top:6px">You put in <b class="num">${rs(o.paid)}</b>.${o.fixed ? ' Before tax on the interest.' : ' Costs and tax are taken off.'}</p>
      ${!o.fixed && html`<div class="trio"><div><span class="dim small">Poor period</span><b class="num">${near(o.lo)}</b><span class="dim small">${pct(o.rates[1])} a year</span></div><div class="m"><span class="dim small">Middle</span><b class="num">${near(o.mid)}</b><span class="dim small">${pct(o.rates[2])} a year</span></div><div><span class="dim small">Good period</span><b class="num">${near(o.hi)}</b><span class="dim small">${pct(o.rates[3])} a year</span></div></div>
        <p>We ran your plan through all <b>${o.periods} past ${plan.years}-year periods</b> since ${place.from.slice(0, 4)}. In 8 of 10 you ended between the poor and the good number.</p>
        <ul class="facts"><li>Ended with less than you put in: <b>${chance(o.below)}</b></li><li>Grew slower than prices: <b>${chance(o.behind)}</b></li><li>Worst: ${mm(o.worst[0])} to ${mm(o.worst[1])}, <b class="num">${near(o.min)}</b></li></ul>`}
      <p class="dim small">The past is not a promise. ${o.fixed ? '' : 'The next period can be worse than any of these.'}</p></section>
    <section><h2>Year by year</h2><p class="read" aria-live="polite"><b>${i ? `After ${i} ${i === 1 ? 'year' : 'years'}` : 'At the start'}</b><span class="num"><i class="k this"></i>${near(spot.mid)}</span>${!o.fixed && i > 0 && html`<span class="num dim">${near(spot.lo)} to ${near(spot.hi)}</span>`}<span class="num dim"><i class="k put"></i>${near(put)} put in</span></p>
      <${Plot} n=${plan.years + 1} sel=${i} onSel=${pick} height=${230} label=${`Value year by year, up to about ${near(o.line[plan.years].mid)} after ${yrs}, for ${rs(o.paid)} put in.`} band=${o.fixed ? null : { at: 0, lo: o.line.map(x => x.lo), hi: o.line.map(x => x.hi) }}
        lines=${[{ v: o.line.map((_, y) => paidIn({ ...plan, years: y })), cls: 'put' }, { v: o.line.map(x => x.mid), cls: 'this' }]} names=${[...new Set([0, Math.round(plan.years / 2), plan.years])].map(y => ({ i: y, text: y ? `${y} yr` : 'Start' }))}/>
      <p class="dim small">Before tax. ${o.fixed ? '' : 'The shaded part holds 8 of 10 past periods.'}</p></section>
    <section><h2>The same plan elsewhere</h2><p class="dim small">Bar: poor to good. Mark: the middle. Thin line: what you put in. Tap one to use it.</p><${Range} rows=${others} fmt=${near}/></section>
    <${Fold} title="In today's prices"><p>Things will cost more in ${yrs}. ${o.fixed ? `If prices keep rising ${pct(FACTS.prices * 100)} a year, as in the last 10 years,` : 'Measured with the price rise of each past period,'} the ${o.fixed ? 'result' : 'middle result'} buys what <b class="num">${near(o.real)}</b> buys today. Your payments together are worth <b class="num">${near(o.buy)}</b> in the same measure.</p>
      <p class="dim small">So the real gain is ${near(o.real - o.buy)}. In November 2026 prices were 6.17% higher than a year before (MoSPI).</p><//>
    ${fit && html`<section class="panel"><h2>Does it fit your plan?</h2><${Field} label="Start in"><select id="ifrom" value=${from} onChange=${e => up({ from: e.target.value })}>${months.map(x => html`<option value=${x} selected=${x === from}>${monthName(x)}</option>`)}</select><//>
      <p role="status" class=${g1 >= 90 ? 'in' : g1 >= 80 ? '' : 'bad'} style="font-weight:650">${g1 >= 90 ? (next ? 'The money fits. Finish the list below first.' : 'It fits.') : g1 >= 80 ? 'It fits, but the year gets tight.' : g0 < 80 ? 'Not yet. The year is not safe even without it.' : 'Not yet. It makes the year unsafe.'}</p>
      <p>Until ${mon(months[months.length - 1])} your money lasts in <b class="num">${g1} of 100</b> tries, against ${g0} without it.</p>
      <button class="btn" onClick=${addPlan}><${Icon} n="plus"/>Add to my bills</button></section>`}`}
    <section><h2>Before you lock money away</h2><p>${done === steps.length ? 'All four are done. You are ready to start.' : html`<b>${done} of ${steps.length} done.</b> Try any numbers here, but finish these first.`}</p>
      <div class="list ready">${steps.map(x => html`<button aria-pressed=${x.id ? !!x.ok : null} onClick=${x.go || (() => setMeta('ready', { ...tick, [x.id]: !tick[x.id] }).catch(fail))}><span class=${'ck' + (x.ok ? ' on' : '')}>${x.ok && html`<${Icon} n="check"/>`}</span><span class="grow"><b>${x.name}</b><span class="dim small">${x.note}${x.id && !x.ok ? '. Tap when you have it.' : ''}</span></span>${x.go && html`<${Go}/>`}</button>`)}</div>
      ${loans > 0 && html`<p class="small" style="margin-top:10px">You also owe <b class="num">${rs(loans)}</b> on loan accounts. Agree when you will pay it back before you start a long plan.</p>`}</section>
    <section><h2>${place.name}: know this first</h2><dl class="know">${FACT[q.kind].map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl></section>
    ${held.length > 0 && html`<section><h2>What you already have</h2><div class="list">${held.map(h => html`<button onClick=${() => openSheet('account', h.acc)}><span class="grow"><div class="t">${h.acc.name}</div><div class="s">${h.acc.type === 'deposit' ? 'Deposit' : `${rs(h.put)} put in`}${h.changed && h.acc.type !== 'deposit' ? `, ${h.gain < 0 ? 'down' : 'up'} ${rs(Math.abs(h.gain))}${h.rate != null ? ` (${pct(h.rate)} a year)` : ''}` : ''}</div></span><span class="num">${rs(h.value)}</span><${Icon} n="pencil"/></button>`)}</div>
      <p class="dim small" style="margin-top:8px">For a fund or gold, make an account of the type Investment and move money into it. Then tap it now and again and enter its value today: the app shows your gain and yearly return. The app never asks for a login to your broker or bank.</p></section>`}
    <${Fold} title="How this is worked out"><ol class="how"><li>We take the real price of every month since ${o.fixed ? 'the start' : place.from.slice(0, 4)}.</li><li>For each past start month, we buy with your monthly amount for ${yrs}, at the price of that month.</li><li>We take off the fund's yearly cost, then the tax on the gain.</li><li>We sort all results. The poor number is better than only 1 in 10 of them, the good number is beaten by only 1 in 10.</li></ol>
      <p class="small">The periods overlap, so ${o.periods || 'hundreds of'} periods are fewer separate stories than it sounds. Gold is the London price in rupees, without import duty: from March 2007 to November 2026 this gives 12.8% a year after costs, while the real fund gave 14.0%. Broker fees and tax rules of later years are not known.</p>
      <p class="dim small">Sources: gold price and dollar rate, open data to ${monthName(PLACES.gold.to)}. Nifty 50, Reserve Bank of India to ${monthName(PLACES.nifty.to)}. Prices, World Bank and MoSPI. Fund cost, bank rates and tax checked on ${+FACTS.asOf.slice(8)} ${monthName(FACTS.asOf.slice(0, 7))}.</p>
      <p class="small">This is a calculator, not advice. For a real decision, ask a SEBI-registered investment adviser, and a CA about tax${' '}or before you become an NRI.</p><//>`;
}

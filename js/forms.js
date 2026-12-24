// Every pop-up form.
import { html, useState, useEffect, useRef, Icon, Sheet, Field, Switch, Tabs, CatIcon, AccountSelect, openSheet, closeSheet, toast, fail, del, num } from './ui.js';
import { S, save, uid, txns, cats, accounts, list, prefs, memo, has, planNames } from './store.js';
import { today, rs, balances, nextDate, addDays, goalStats, r2, twin, dayName, isPlan, dueDates, daysApart, coverBills } from './logic.js';
import { ACCOUNT_TYPES } from './defaults.js';
import { ICONS } from './icons.js';

/** Categories you use most come first. */
function ranked(income) {
  const n = memo('rank', () => { const m = {}, from = addDays(today(), -90); for (const t of txns()) if (t.date >= from && t.category_id) m[t.category_id] = (m[t.category_id] || 0) + 1; return m; });
  return [...cats().values()].filter(c => !c.hidden && (c.nature === 'income') === income).sort((a, b) => (n[b.id] || 0) - (n[a.id] || 0) || a.sort - b.sort);
}
/** Earlier notes, newest details, most used first: a shop name remembers its category. */
const history_ = () => memo('notes', () => {
  const m = new Map();
  for (const t of txns()) if (t.note && (t.kind === 'expense' || t.kind === 'income') && !t.flag) {
    const k = t.kind + t.note.toLowerCase(), e = m.get(k); if (e) e.n++; else m.set(k, { t, n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
});
const people_ = () => memo('ppl', () => [...new Map(txns().filter(t => t.person).map(t => [t.person.toLowerCase(), t.person])).values()]);

export function EntryForm({ data }) {
  const isNew = !data.id;
  const lastAcc = () => { const t = [...S.transactions.values()].filter(x => !x.deleted_at && x.account_id && x.kind === 'expense').sort((a, b) => b.edited_at.localeCompare(a.edited_at))[0]; const a = accounts().filter(x => !x.hidden); return a.find(x => x.id === t?.account_id)?.id || a[0]?.id; };
  const [f, setF] = useState(() => ({ kind: 'expense', date: today(), account_id: lastAcc(), ...data, shared: !!data.shared, note: data.note || '', person: data.person || '', tag: data.tag || '', amount: data.amount == null ? '' : typeof data.amount === 'string' ? data.amount : String(Math.abs(data.amount)), down: +data.amount < 0 }));
  const [all, setAll] = useState(false), [err, setErr] = useState(''), [touched, setTouched] = useState(!!data.category_id), [busy, setBusy] = useState(false);
  const [who, setWho] = useState(''), [mineAmt, setMine] = useState(null), [split, setSplit] = useState(false);
  const up = o => { setF(x => ({ ...x, ...o })); setErr(''); };
  // Closed by mistake? Offer the half-typed entry back.
  const draft = useRef(); draft.current = isNew && !busy && f.amount ? f : null;
  useEffect(() => () => { const d = draft.current; if (d) setTimeout(() => toast('Entry not saved', 'Keep editing', () => openSheet('entry', { ...d, id: null })), 60); }, []);
  const names = [...new Set(who.split(',').map(x => x.trim()).filter(Boolean))], total = num(f.amount) || 0;
  const share = mineAmt ?? (names.length ? String(r2(total - Math.floor(total / (names.length + 1)) * names.length)) : '');
  const tab = /^person/.test(f.kind) ? 'person' : f.kind;
  const tabs = [['expense', 'Spent'], ['income', 'Received'], ['transfer', 'Moved'], ['person', 'Person']];
  if (!isNew && ['adjustment', 'opening'].includes(data.kind)) tabs.push([data.kind, 'Fix']);
  const choices = ranked(f.kind === 'income'), picked = cats().get(f.category_id);
  let shown = all ? choices : choices.slice(0, 8);
  if (picked && !shown.includes(picked) && choices.includes(picked)) shown = [picked, ...shown.slice(0, 7)];
  const q = f.note.trim().toLowerCase();
  const hints = history_().filter(h => h.t.kind === f.kind && (!q || (h.t.note.toLowerCase().includes(q) && h.t.note.toLowerCase() !== q))).slice(0, 8);
  const useHint = t => { setTouched(true); up({ note: t.note, category_id: t.category_id, tag: t.tag || '' }); };
  const typeNote = v => { const h = !touched && history_().find(h => h.t.kind === f.kind && h.t.note.toLowerCase() === v.trim().toLowerCase()); up({ note: v, ...(h ? { category_id: h.t.category_id, tag: h.t.tag || '' } : {}) }); };
  const same = isNew && num(f.amount) > 0 && f.date && (tab === 'expense' || tab === 'income') && f.category_id ? { ...f, id: '', amount: num(f.amount) } : null;
  const mine2 = same && twin(same, txns()), theirs = same && f.shared && twin(same, S.partner, 1), partner = (S.meta.members || []).find(m => m.user_id !== S.meta.user?.id)?.name || 'The other person';
  const warned = useRef(false);
  const tags = memo('tags', () => [...new Set(txns().map(t => t.tag).filter(x => x && !planNames().has(x.trim().toLowerCase())))]);
  // Planned costs near this date. An entry marked as part of one stays outside the monthly limit.
  const low = x => String(x || '').trim().toLowerCase(), rules = list('recurring').filter(r => r.kind === 'expense' && isPlan(r));
  const near = tab === 'expense' && f.date ? rules.filter(r => low(r.name) === low(f.tag) || dueDates(r, addDays(f.date, 75), () => false).some(d => daysApart(d, f.date) <= 75)) : [], part = near.find(r => low(r.name) === low(f.tag));

  async function submit(e) {
    e?.preventDefault(); if (busy) return;
    const a = num(f.amount), needCat = f.kind === 'expense' || f.kind === 'income';
    if (!(a > 0)) return setErr('Enter an amount above zero.');
    if (a > 999999999) return setErr('That amount is too large.');
    if (needCat && !(picked && (picked.nature === 'income') === (f.kind === 'income'))) return setErr('Pick a category.');
    if (!f.account_id) return setErr('Choose an account.');
    if (f.kind === 'transfer' && (!f.to_account_id || f.to_account_id === f.account_id)) return setErr('Choose two different accounts.');
    if (tab === 'person' && !f.person.trim()) return setErr('Who was it with?');
    if (!/^\d{4}-\d\d-\d\d$/.test(f.date)) return setErr('Choose a date.');
    const row = { id: f.id || uid(), kind: f.kind, amount: ['adjustment', 'opening'].includes(f.kind) && f.down ? -a : a, date: f.date, account_id: f.account_id,
      to_account_id: f.kind === 'transfer' ? f.to_account_id : null, category_id: needCat ? f.category_id : null, person: tab === 'person' ? f.person.trim() : null,
      tag: f.kind === 'expense' && f.tag.trim() || null, note: f.note.trim() || null, shared: f.kind === 'expense' && f.shared, flag: null, src: data.src || null, deleted_at: null };
    const live = !isNew && S.transactions.get(data.id);
    // compare what is in it: syncing alone also touches the row, for example the way its time is written
    if (live && data.edited_at && ['kind', 'amount', 'date', 'account_id', 'to_account_id', 'category_id', 'person', 'tag', 'note', 'shared', 'deleted_at'].some(k => (live[k] ?? null) !== (data[k] ?? null)) && !warned.current) { warned.current = true; return setErr(`This entry was just changed on another device (now ${rs(Math.abs(live.amount), true)}). Save again to keep your version.`); }
    if (isNew && row.kind === 'expense' && !row.tag) for (const id of coverBills(rules, [row], addDays(row.date, 45), has).keys()) row.tag = rules.find(r => id.startsWith(`p:${r.id}:`))?.name || null;      // clearly a planned cost
    let rows = row;
    if (isNew && split && f.kind === 'expense') {
      const s = num(share || 0), rest = r2(a - s);
      if (!names.length) return setErr('Who are you splitting with?');
      if (!(s >= 0) || rest <= 0) return setErr('Your share must be less than the full amount.');
      const each = Math.floor(rest / names.length * 100) / 100;
      rows = names.map((n, i) => ({ ...row, id: uid(), kind: 'person_out', amount: i ? each : r2(rest - each * (names.length - 1)), category_id: null, person: n, tag: null, shared: false, note: row.note || picked.name }));
      if (s > 0) rows.push({ ...row, amount: s });
    }
    const was = data.category_id, note = (row.note || '').toLowerCase();
    const alike = !isNew && was && row.category_id && was !== row.category_id && note ? txns().filter(t => t.id !== row.id && t.kind === row.kind && t.category_id === was && (t.note || '').toLowerCase() === note) : [];
    draft.current = null; setBusy(true);
    try { await save({ transactions: rows }); closeSheet();
      if (alike.length) return toast(`Entry updated. ${alike.length} more ${alike.length === 1 ? 'entry says' : 'entries say'} "${row.note}"`, 'Change all', () => save({ transactions: alike.map(t => ({ id: t.id, category_id: row.category_id, flag: null })) }).then(() => toast(`${alike.length} more moved to ${picked.name}`)).catch(fail));
      toast(isNew ? `${rs(a, true)} saved` : 'Entry updated', isNew ? 'Add another' : null, () => openSheet('entry', { kind: f.kind, date: f.date })); }
    catch (x) { setErr(x.message); setBusy(false); }
  }
  return html`<${Sheet} title=${isNew ? 'New entry' : 'Edit entry'}
    extra=${!isNew && html`<button class="ib" aria-label="Copy as a new entry" onClick=${() => openSheet('entry', { ...data, id: null, src: null, flag: null, date: today() })}><${Icon} n="copy"/></button><button class="ib bad" aria-label="Delete entry" onClick=${() => { closeSheet(); del('transactions', data); }}><${Icon} n="trash-2"/></button>`}
    footer=${html`<button class="btn main wide" disabled=${busy} onClick=${submit}>Save entry</button>`}>
    ${data.flag && html`<div class="notice" style="margin:0"><${Icon} n="circle-alert"/><span>${data.flag}</span></div>`}
    <${Tabs} label="Type of entry" items=${tabs} value=${tab} set=${v => { setTouched(false); up({ kind: v === 'person' ? 'person_out' : v, category_id: null }); }}/>
    <form onSubmit=${submit}><label class="amount"><span aria-hidden="true">₹</span><input id="amount" aria-label="Amount in rupees" data-focus inputmode="decimal" autocomplete="off" placeholder="0" value=${f.amount} onInput=${e => up({ amount: e.target.value })}/></label></form>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    ${(theirs || mine2) && html`<div class="notice" style="margin:0"><${Icon} n="circle-alert"/><span>${theirs ? `${partner} already added ${rs(theirs.amount, true)} for ${theirs.note || theirs.cat_label} (${dayName(theirs.date)}).` : `You already have ${rs(mine2.amount, true)} for ${mine2.note || picked?.name} on this day.`} Save only if this is a different one.</span></div>`}
    ${tab === 'person' && html`<${Tabs} label="Direction" items=${[['person_out', 'I gave money'], ['person_in', 'I got money']]} value=${f.kind} set=${v => up({ kind: v })}/>
      <${Field} label="Person"><input id="person" list="ppl" autocomplete="off" value=${f.person} onInput=${e => up({ person: e.target.value })}/><datalist id="ppl">${people_().map(p => html`<option value=${p}/>`)}</datalist><//>`}
    ${['adjustment', 'opening'].includes(tab) && html`<${Tabs} label="Direction" items=${[[false, 'Balance goes up'], [true, 'Balance goes down']]} value=${f.down} set=${v => up({ down: v })}/>`}
    <div class="f"><${Field} label=${tab === 'expense' ? 'Where or what (optional)' : 'Note (optional)'}><input id="note" autocomplete="off" maxlength="200" value=${f.note} onInput=${e => typeNote(e.target.value)}/><//>
      ${(tab === 'expense' || tab === 'income') && hints.length > 0 && html`<div class="chips" style="margin:2px -16px 0">${hints.map(h => html`<button type="button" class="chip" style="font-weight:400" onClick=${() => useHint(h.t)}>${h.t.note}</button>`)}</div>`}</div>
    ${(tab === 'expense' || tab === 'income') && html`<div class="f"><div class="row between"><span>Category</span>${choices.length > 8 && html`<button type="button" style="color:var(--teal-ink);min-height:32px" onClick=${() => setAll(!all)}>${all ? 'Show fewer' : 'Show all'}</button>`}</div>
      <div class="catg">${shown.map(c => html`<button type="button" key=${c.id} aria-pressed=${c.id === f.category_id} onClick=${() => { setTouched(true); up({ category_id: c.id }); }}><${CatIcon} c=${c}/>${c.name}</button>`)}</div></div>`}
    <div class="two"><${AccountSelect} id="account" label=${tab === 'transfer' ? 'From' : 'Account'} value=${f.account_id} set=${v => up({ account_id: v })}/>
      ${tab === 'transfer' ? html`<${AccountSelect} id="to" label="To" value=${f.to_account_id} set=${v => up({ to_account_id: v })}/>` : html`<${Field} label="Date"><input id="date" type="date" value=${f.date} onInput=${e => up({ date: e.target.value })}/><//>`}</div>
    ${isNew && tab === 'expense' && html`<${Switch} id="split" label="Split with someone" on=${split} set=${v => { setSplit(v); setErr(''); }}/>
      ${split && html`<div class="two"><${Field} label="With whom"><input id="who" autocomplete="off" placeholder="Ravi, Kumar" value=${who} onInput=${e => { setWho(e.target.value); setErr(''); }}/><//><${Field} label="My share"><input id="mine" inputmode="decimal" value=${share} onInput=${e => { setMine(e.target.value); setErr(''); }}/><//></div>
        <p class="dim small">${names.length && total ? `You paid ${rs(total, true)}. ${names.join(', ')} ${names.length === 1 ? 'owes' : 'owe'} you ${rs(total - (num(share) || 0), true)}. Only your share counts as spending.` : 'Enter the full amount you paid at the top.'}</p>`}`}
    ${tab === 'transfer' && html`<${Field} label="Date"><input id="date" type="date" value=${f.date} onInput=${e => up({ date: e.target.value })}/><//>`}
    ${tab === 'expense' && html`${near.length > 0 && html`<${Field} label="Part of a planned cost?"><select id="part" value=${part ? part.name : ''} onChange=${e => up({ tag: e.target.value })}><option value="">No</option>${near.map(r => html`<option value=${r.name} selected=${r === part}>${r.name}</option>`)}</select><//>${part && html`<p class="dim small" style="margin-top:-10px">It stays outside your monthly limit and is taken off the planned ${rs(part.amount)}.</p>`}`}
      <${Field} label="For (a person or vehicle, optional)"><input id="tag" list="tags" autocomplete="off" value=${part ? '' : f.tag} onInput=${e => up({ tag: e.target.value })}/><datalist id="tags">${tags.map(p => html`<option value=${p}/>`)}</datalist><//>
      <${Switch} id="shared" label="Shared: the other person can see this" on=${f.shared} set=${v => up({ shared: v })}/>`}
  <//>`;
}

export function AccountForm({ data }) {
  const isNew = !data.id, now = isNew ? 0 : balances(txns())[data.id] || 0;
  const [f, setF] = useState({ name: '', type: 'bank', hidden: false, ...data, bal: isNew ? '' : String(now), why: '', lost: true }), [err, setErr] = useState('');
  const up = o => { setF(x => ({ ...x, ...o })); setErr(''); };
  const b = f.bal === '' ? 0 : num(f.bal), diff = r2(b - now), lost = !isNew && diff < 0 && f.lost;
  async function go() {
    if (!f.name.trim()) return setErr('Give the account a name.');
    if (Number.isNaN(b)) return setErr('The balance must be a number.');
    if (!isNew && diff && !lost && !f.why.trim()) return setErr('Say why the balance changed, so you remember later.');
    const id = f.id || uid(), ch = { accounts: { id, name: f.name.trim(), type: f.type, hidden: f.hidden, sort: data.sort ?? list('accounts').length } };
    if (lost) ch.transactions = { id: uid(), kind: 'expense', amount: -diff, date: today(), account_id: id, to_account_id: null, category_id: 'untracked', person: null, tag: null, note: null, shared: false, flag: null, src: null };
    else if (diff) ch.transactions = { id: uid(), kind: isNew ? 'opening' : 'adjustment', amount: diff, date: today(), account_id: id, to_account_id: null, category_id: null, person: null, tag: null, note: isNew ? 'Opening balance' : f.why.trim(), shared: false, flag: null, src: null };
    try { await save(ch); closeSheet(); toast('Account saved'); } catch (e) { setErr(e.message); }
  }
  const usedIn = !isNew && txns().some(t => t.account_id === data.id || t.to_account_id === data.id);
  return html`<${Sheet} title=${isNew ? 'New account' : 'Edit account'} footer=${html`${!isNew && !usedIn && html`<button class="btn warn" onClick=${() => { closeSheet(); del('accounts', data, 'Account'); }}>Delete</button>`}<button class="btn main grow" onClick=${go}>Save account</button>`}>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <${Field} label="Name"><input data-focus value=${f.name} onInput=${e => up({ name: e.target.value })}/><//>
    <${Field} label="Type"><select value=${f.type} onChange=${e => up({ type: e.target.value })}>${Object.entries(ACCOUNT_TYPES).map(([k, v]) => html`<option value=${k} selected=${k === f.type}>${v}</option>`)}</select><//>
    <${Field} label=${isNew ? 'Balance today' : 'Real balance now'}><input id="bal" inputmode="text" value=${f.bal} placeholder="0" onInput=${e => up({ bal: e.target.value })}/><//>
    <p class="dim small">For money you owe (cards and loans), put a minus sign first.</p>
    ${!isNew && diff < 0 && html`<div class="f"><span>${rs(-diff, true)} is missing. What happened?</span><${Tabs} label="What happened" items=${[[true, 'I spent it'], [false, 'Something else']]} value=${f.lost} set=${v => up({ lost: v })}/></div>
      ${lost && html`<p class="dim small">Saved as spending in the category Untracked, so your monthly total stays honest.</p>`}`}
    ${!isNew && !!diff && !lost && !Number.isNaN(diff) && html`<${Field} label=${`Why is it ${rs(Math.abs(diff), true)} ${diff > 0 ? 'more' : 'less'}?`}><input id="why" value=${f.why} onInput=${e => up({ why: e.target.value })}/><//><p class="dim small">This is saved as a balance correction. It does not count as spending. If you know what it was, add it as a normal entry instead.</p>`}
    ${!isNew && html`<${Switch} label="Hide from lists" on=${f.hidden} set=${v => up({ hidden: v })}/>`}
  <//>`;
}

export function CategoryForm({ data }) {
  const isNew = !data.id;
  const [f, setF] = useState({ name: '', icon: 'tag', grp: 'Personal', nature: 'want', outside_cap: false, hidden: false, ...data, budget: data.budget ?? '' }), [err, setErr] = useState('');
  const up = o => { setF(x => ({ ...x, ...o })); setErr(''); };
  async function go() {
    const b = f.budget === '' ? null : num(f.budget);
    if (!f.name.trim()) return setErr('Give the category a name.');
    if (b !== null && !(b >= 0)) return setErr('The monthly budget must be a number.');
    try { await save({ categories: { id: f.id || uid(), name: f.name.trim(), icon: f.icon, grp: f.grp.trim() || 'Other', nature: f.nature, outside_cap: f.outside_cap, hidden: f.hidden, budget: b || null, sort: data.sort ?? cats().size } }); closeSheet(); toast('Category saved'); } catch (e) { setErr(e.message); }
  }
  const icons = [...new Set([...[...S.categories.values()].map(c => c.icon), 'heart', 'star', 'plane', 'bike', 'dumbbell', 'camera', 'graduation-cap', 'store'])].filter(i => ICONS[i]);
  return html`<${Sheet} title=${isNew ? 'New category' : 'Edit category'} footer=${html`<button class="btn main wide" onClick=${go}>Save category</button>`}>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <${Field} label="Name"><input data-focus value=${f.name} onInput=${e => up({ name: e.target.value })}/><//>
    <${Field} label="Counts as"><select value=${f.nature} onChange=${e => up({ nature: e.target.value })}>${[['need', 'Need'], ['want', 'Want'], ['saving', 'Saving'], ['debt', 'Loan repayment'], ['income', 'Income']].map(([k, v]) => html`<option value=${k} selected=${k === f.nature}>${v}</option>`)}</select><//>
    ${(f.nature === 'need' || f.nature === 'want') && html`<${Field} label="Monthly budget (optional)"><input inputmode="decimal" value=${f.budget} onInput=${e => up({ budget: e.target.value })}/><//>
      <${Switch} label="Keep outside the monthly limit" on=${f.outside_cap} set=${v => up({ outside_cap: v })}/>`}
    <div class="f"><span>Icon</span><div class="chips w" style="margin:0;padding:0">${icons.map(i => html`<button type="button" class="chip" aria-label=${i} aria-pressed=${i === f.icon} onClick=${() => up({ icon: i })}><${Icon} n=${i}/></button>`)}</div></div>
    ${!isNew && html`<${Switch} label="Hide when adding entries" on=${f.hidden} set=${v => up({ hidden: v })}/>`}
  <//>`;
}

export function BillForm({ data }) {
  const isNew = !data.id;
  const [f, setF] = useState(() => ({ name: '', kind: 'expense', freq: data.freq || 'monthly', auto: false, shared: false, account_id: accounts()[0]?.id, ...data, amount: data.amount ?? '', start: isNew ? data.start || today() : nextDate(data, has) || data.start })), [err, setErr] = useState('');
  const up = o => { setF(x => ({ ...x, ...o })); setErr(''); };
  const list_ = [...cats().values()].filter(c => (c.nature === 'income') === (f.kind === 'income') && !c.hidden);
  async function go() {
    const a = num(f.amount);
    if (!f.name.trim()) return setErr('Give it a name, such as Rent.');
    if (!(a > 0)) return setErr('Enter an amount above zero.');
    if (!f.account_id) return setErr('Choose an account.');
    if (f.kind !== 'transfer' && !f.category_id) return setErr('Choose a category.');
    if (f.kind === 'transfer' && (!f.to_account_id || f.to_account_id === f.account_id)) return setErr('Choose two different accounts.');
    if (!f.start) return setErr('Choose the next date.');
    const nm = f.name.trim(), planned = f.kind === 'expense' && isPlan(f), old = !isNew && isPlan(data) && data.name.trim().toLowerCase() !== nm.toLowerCase() ? data.name.trim().toLowerCase() : null;
    if (planned && !planNames().has(nm.toLowerCase()) && txns().some(t => (t.tag || '').trim().toLowerCase() === nm.toLowerCase())) return setErr(`You already use "${nm}" for a person or vehicle. Add a word, such as "${nm} service".`);
    const moved = old ? txns().filter(t => (t.tag || '').trim().toLowerCase() === old).map(t => ({ id: t.id, tag: nm })) : [];
    try { await save({ ...(moved.length ? { transactions: moved } : {}), recurring: { id: f.id || uid(), name: f.name.trim(), kind: f.kind, amount: a, account_id: f.account_id, to_account_id: f.kind === 'transfer' ? f.to_account_id : null, category_id: f.kind === 'transfer' ? null : f.category_id, person: null, freq: f.freq, start: f.start, auto: f.auto, shared: f.shared } });
      const { postAuto, changed } = await import('./store.js'); if (await postAuto()) changed();
      closeSheet(); toast('Bill saved'); } catch (e) { setErr(e.message); }
  }
  return html`<${Sheet} title=${isNew ? (f.freq === 'once' ? 'New planned cost' : 'New bill') : 'Edit'} footer=${html`${!isNew && html`<button class="btn warn" onClick=${() => { closeSheet(); del('recurring', data, 'Bill'); }}>Delete</button>`}<button class="btn main grow" onClick=${go}>Save</button>`}>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <${Tabs} label="Type" items=${[['expense', 'Spent'], ['income', 'Received'], ['transfer', 'Moved']]} value=${f.kind} set=${v => up({ kind: v, category_id: null })}/>
    <${Field} label="Name"><input id="bname" data-focus value=${f.name} onInput=${e => up({ name: e.target.value })}/><//>
    <div class="two"><${Field} label="Amount"><input id="bamount" inputmode="decimal" value=${f.amount} onInput=${e => up({ amount: e.target.value })}/><//>
      <${Field} label=${f.freq === 'once' ? 'Date' : 'Next date'}><input id="bdate" type="date" value=${f.start} onInput=${e => up({ start: e.target.value })}/><//></div>
    <${Field} label="Repeats"><select id="bfreq" value=${f.freq} onChange=${e => up({ freq: e.target.value })}>${[['once', 'Only once'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['quarterly', 'Every 3 months'], ['yearly', 'Every year']].map(([k, v]) => html`<option value=${k} selected=${k === f.freq}>${v}</option>`)}</select><//>
    ${f.kind !== 'transfer' && html`<${Field} label="Category"><select id="bcat" value=${f.category_id || ''} onChange=${e => up({ category_id: e.target.value })}><option value="" disabled>Choose</option>${list_.map(c => html`<option value=${c.id} selected=${c.id === f.category_id}>${c.name}</option>`)}</select><//>`}
    <${AccountSelect} label=${f.kind === 'transfer' ? 'From' : 'Account'} value=${f.account_id} set=${v => up({ account_id: v })}/>
    ${f.kind === 'transfer' && html`<${AccountSelect} label="To" value=${f.to_account_id} set=${v => up({ to_account_id: v })}/>`}
    <${Switch} id="bauto" label="Add automatically on the date" on=${f.auto} set=${v => up({ auto: v })}/>
    <p class="dim small">${f.auto ? 'The entry is added by itself when you open the app on or after the date.' : 'You get a reminder on the Home screen and tap Paid.'}${['once', 'quarterly', 'yearly'].includes(f.freq) && f.kind === 'expense' ? ' Costs that come once, every 3 months or once a year stay outside your monthly limit, and the Plan page sets them aside instead.' : ''}</p>
  <//>`;
}

export function GoalForm({ data }) {
  const isNew = !data.id;
  const [f, setF] = useState({ name: '', by_date: '', ...data, target: data.target || '' }), [err, setErr] = useState('');
  const up = o => { setF(x => ({ ...x, ...o })); setErr(''); };
  async function go() {
    const t = f.target === '' ? 0 : num(f.target);
    if (!f.name.trim()) return setErr('Give the goal a name.');
    if (!(t >= 0)) return setErr('The target must be a number.');
    try { await save({ goals: { id: f.id || uid(), name: f.name.trim(), target: t, by_date: f.by_date || null, sort: data.sort ?? list('goals').length } }); closeSheet(); toast('Goal saved'); } catch (e) { setErr(e.message); }
  }
  return html`<${Sheet} title=${isNew ? 'New goal' : 'Edit goal'} footer=${html`${!isNew && html`<button class="btn warn" onClick=${() => { closeSheet(); del('goals', data, 'Goal'); }}>Delete</button>`}<button class="btn main grow" onClick=${go}>Save goal</button>`}>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <${Field} label="Name"><input id="gname" data-focus value=${f.name} onInput=${e => up({ name: e.target.value })}/><//>
    <div class="two"><${Field} label="Target amount"><input id="gtarget" inputmode="decimal" value=${f.target} onInput=${e => up({ target: e.target.value })}/><//>
    <${Field} label="Needed by"><input type="date" value=${f.by_date || ''} onInput=${e => up({ by_date: e.target.value })}/><//></div><//>`;
}
export function GoalMoney({ data: g }) {
  const s = goalStats(g, list('goal_entries')), [dir, setDir] = useState(1), [a, setA] = useState(''), [err, setErr] = useState('');
  const past = list('goal_entries').filter(e => e.goal_id === g.id).sort((x, y) => y.date.localeCompare(x.date));
  async function go(e) {
    e?.preventDefault(); const n = num(a);
    if (!(n > 0)) return setErr('Enter an amount above zero.');
    if (dir < 0 && n > s.saved) return setErr(`Only ${rs(s.saved)} is set aside.`);
    try { await save({ goal_entries: { id: uid(), goal_id: g.id, amount: dir * n, date: today(), note: null } }); closeSheet(); toast(dir > 0 ? `${rs(n)} set aside for ${g.name}` : `${rs(n)} taken out of ${g.name}`); } catch (x) { setErr(x.message); }
  }
  return html`<${Sheet} title=${g.name} footer=${html`<button class="btn main wide" onClick=${go}>${dir > 0 ? 'Set aside' : 'Take out'}</button>`}>
    <${Tabs} label="Direction" items=${[[1, 'Set aside'], [-1, 'Take out']]} value=${dir} set=${v => { setDir(v); setErr(''); }}/>
    <form onSubmit=${go}><label class="amount"><span aria-hidden="true">₹</span><input id="amount" aria-label="Amount in rupees" data-focus inputmode="decimal" placeholder="0" value=${a} onInput=${e => { setA(e.target.value); setErr(''); }}/></label></form>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <p class="dim small">Setting money aside is a label on money you already have. Your account balances don't change.</p>
    ${past.length > 0 && html`<div class="list">${past.slice(0, 20).map(e => html`<div><span class="grow">${e.date}</span><span class="num">${rs(e.amount)}</span><button class="ib" aria-label="Delete" onClick=${() => del('goal_entries', e)}><${Icon} n="trash-2"/></button></div>`)}</div>`}
  <//>`;
}
export function CapForm() {
  const [v, setV] = useState(prefs().cap ?? ''), [err, setErr] = useState('');
  const out = [...cats().values()].filter(c => c.outside_cap).map(c => c.name);
  async function go(e) { e?.preventDefault(); const n = v === '' ? null : num(v); if (n !== null && !(n >= 0)) return setErr('Enter a number.'); try { await save({ prefs: { id: 'main', cap: n || null } }); closeSheet(); toast(n ? 'Monthly limit saved' : 'Monthly limit removed'); } catch (x) { setErr(x.message); } }
  return html`<${Sheet} title="Monthly limit" footer=${html`<button class="btn main wide" onClick=${go}>Save limit</button>`}>
    <form onSubmit=${go}><label class="amount"><span aria-hidden="true">₹</span><input id="amount" aria-label="Monthly limit in rupees" data-focus inputmode="decimal" placeholder="0" value=${v} onInput=${e => { setV(e.target.value); setErr(''); }}/></label></form>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <p class="dim">Counts all needs and wants${out.length ? `, except ${out.join(', ')}` : ''}. Savings, loan repayments and transfers never count. Planned costs that come once, every 3 months or once a year don't count either: they are on the Plan page. To leave another category out, edit it under More, Categories.</p><//>`;
}
export function FilterForm({ data }) {
  const [f, setF] = useState({ kind: '', category_id: '', account_id: '', from: '', to: '', min: '', max: '', ...data.value });
  const up = o => setF(x => ({ ...x, ...o }));
  return html`<${Sheet} title="Filter entries" footer=${html`<button class="btn" onClick=${() => { data.apply({}); closeSheet(); }}>Clear</button><button class="btn main grow" onClick=${() => { data.apply(Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''))); closeSheet(); }}>Show entries</button>`}>
    <${Field} label="Type"><select value=${f.kind} onChange=${e => up({ kind: e.target.value })}>${[['', 'All'], ['expense', 'Spent'], ['income', 'Received'], ['transfer', 'Moved'], ['person', 'Person'], ['adjustment', 'Balance corrections']].map(([k, v]) => html`<option value=${k} selected=${k === f.kind}>${v}</option>`)}</select><//>
    <${Field} label="Category"><select value=${f.category_id} onChange=${e => up({ category_id: e.target.value })}><option value="">All</option>${[...cats().values()].map(c => html`<option value=${c.id} selected=${c.id === f.category_id}>${c.name}</option>`)}</select><//>
    <${Field} label="Account"><select value=${f.account_id} onChange=${e => up({ account_id: e.target.value })}><option value="">All</option>${accounts().map(c => html`<option value=${c.id} selected=${c.id === f.account_id}>${c.name}</option>`)}</select><//>
    <div class="two"><${Field} label="From"><input type="date" value=${f.from} onInput=${e => up({ from: e.target.value })}/><//><${Field} label="To"><input type="date" value=${f.to} onInput=${e => up({ to: e.target.value })}/><//></div>
    <div class="two"><${Field} label="Lowest amount"><input inputmode="decimal" value=${f.min} onInput=${e => up({ min: e.target.value })}/><//><${Field} label="Highest amount"><input inputmode="decimal" value=${f.max} onInput=${e => up({ max: e.target.value })}/><//></div><//>`;
}
export function PlanForm({ data }) {
  const [i, setI] = useState(prefs().plan_income ?? ''), [s, setS] = useState(data.spend ?? ''), [err, setErr] = useState('');
  async function go() {
    const a = i === '' ? null : num(i), b = num(s); if ((a !== null && !(a >= 0)) || !(b >= 0)) return setErr('Enter both amounts as numbers.');
    try { await save({ prefs: { id: 'main', plan_income: a, plan_spend: b } }); closeSheet(); toast('Plan updated'); } catch (x) { setErr(x.message); }
  }
  return html`<${Sheet} title="Plan amounts" footer=${html`<button class="btn main wide" onClick=${go}>Save amounts</button>`}>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <${Field} label="Money coming in each month"><input id="pinc" data-focus inputmode="decimal" placeholder=${data.auto ? `Automatic: ${rs(data.auto)}` : '0'} value=${i} onInput=${e => setI(e.target.value)}/><//>
    <p class="dim small" style="margin-top:-10px">Leave it empty to follow your last three full months.</p>
    <${Field} label="Day-to-day spending each month"><input id="pspend" inputmode="decimal" value=${s} onInput=${e => setS(e.target.value)}/><//>
    <p class="dim small">Day-to-day spending includes your monthly bills that count toward the limit. Use what you really spend, not what you hope to spend. Your recent months, one-time costs included: ${data.recent.map(x => rs(x)).join(', ') || 'no full months yet'}.</p><//>`;
}
export const FORMS = { plan: PlanForm, entry: EntryForm, account: AccountForm, category: CategoryForm, bill: BillForm, goal: GoalForm, goalMoney: GoalMoney, cap: CapForm, filter: FilterForm };

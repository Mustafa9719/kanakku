// Small shared pieces: icons, pop-up sheet, message bar, one entry row.
import { html, useState, useEffect, useRef } from '../vendor/preact.js';
import { ICONS } from './icons.js';
import { S, subscribe, cats, accounts, save } from './store.js';
import { rs, KINDS } from './logic.js';
export { html, useState, useEffect, useRef };

export const Icon = ({ n }) => html`<svg class="i" viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: ICONS[n] || ICONS.tag }}></svg>`;
export function useStore() { const [, f] = useState(0); useEffect(() => subscribe(() => f(x => x + 1)), []); }

// ---- app state that is not data: open sheet, message, page
export const A = { sheet: null, toast: null, page: 'home', filter: null, month: null, what: {}, calc: {} };
const subs = new Set(); const ping = () => subs.forEach(f => f());
export function useApp() { const [, f] = useState(0); useEffect(() => { const g = () => f(x => x + 1); subs.add(g); return () => subs.delete(g); }, []); return A; }
export const set = o => { Object.assign(A, o); ping(); };
let tt;
export function toast(text, action, run) { clearTimeout(tt); set({ toast: { text, action, run } }); tt = setTimeout(() => set({ toast: null }), action ? 7000 : 3500); }
export const fail = e => toast(e?.message || 'Something went wrong. Try again.');

let ownBack = 0;
export function openSheet(type, data = {}) { if (!A.sheet) try { history.pushState({ sheet: 1 }, ''); } catch {} set({ sheet: { type, data, key: Math.random() } }); }
export function closeSheet() { if (!A.sheet) return; set({ sheet: null }); try { if (history.state?.sheet) { ownBack++; history.back(); } } catch {} }
export function go(page, extra = {}) {
  if (ownBack) return addEventListener('popstate', () => setTimeout(() => go(page, extra)), { once: true });   // let a closing form finish first
  set({ page, filter: null, ...extra }); scrollTo(0, 0);
  try { if (location.hash.slice(1) !== page) history.pushState(null, '', '#' + page); } catch {}
}
addEventListener('popstate', () => {
  if (ownBack) { ownBack--; return; }
  if (A.sheet) return set({ sheet: null });              // the phone's Back button closes the sheet first
  set({ page: location.hash.slice(1) || 'home', filter: null });
});

export function Sheet({ title, children, footer, extra }) {
  const ref = useRef();
  useEffect(() => {
    const prev = document.activeElement, el = ref.current;
    (el.querySelector('[data-focus]') || el).focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    const key = e => {
      if (e.key === 'Escape') closeSheet();
      if (e.key === 'Tab') {
        const f = [...el.querySelectorAll('button,input,select,textarea')].filter(x => !x.disabled && x.offsetParent);
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    addEventListener('keydown', key);
    return () => { removeEventListener('keydown', key); document.body.style.overflow = ''; prev?.focus?.({ preventScroll: true }); };
  }, []);
  return html`<div class="shade" onClick=${e => e.target === e.currentTarget && closeSheet()}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label=${title} tabindex="-1" ref=${ref}>
      <header><h2>${title}</h2>${extra}<button class="ib" aria-label="Close" onClick=${closeSheet}><${Icon} n="x"/></button></header>
      <div class="body">${children}</div>${footer && html`<footer>${footer}</footer>`}
    </div></div>`;
}
export const Field = ({ label, children }) => html`<label class="f"><span>${label}</span>${children}</label>`;
export const Switch = ({ label, on, set, id }) => html`<label class="sw"><span>${label}</span><input type="checkbox" id=${id} role="switch" checked=${on} onChange=${e => set(e.target.checked)}/></label>`;
export const Tabs = ({ items, value, set, label }) => html`<div class="tabs" role="group" aria-label=${label}>${items.map(([v, t]) => html`<button type="button" aria-pressed=${value === v} onClick=${() => set(v)}>${t}</button>`)}</div>`;
export const Top = ({ title, back = 'more', children }) => html`<div class="top">${back && html`<button class="ib" aria-label="Back" style="margin-left:-10px" onClick=${() => go(back)}><${Icon} n="chevron-left"/></button>`}<h1>${title}</h1>${children}</div>`;

const LOOK = { transfer: ['arrow-right-left', 'move'], person_out: ['arrow-up-right', 'move'], person_in: ['arrow-down-left', 'move'], adjustment: ['settings-2', 'move'], opening: ['wallet', 'move'], settle: ['circle-check', 'move'] };
export function CatIcon({ t, c }) {
  c = c || (t && cats().get(t.category_id));
  const [n, cls] = (t && LOOK[t.kind]) || [c?.icon || 'tag', c?.nature || 'want'];
  return html`<span class=${'ci ' + cls}><${Icon} n=${n}/></span>`;
}
export const accName = id => S.accounts.get(id)?.name || 'No account';
export function titleOf(t) {
  if (t.kind === 'transfer') return t.note || `${accName(t.account_id)} to ${accName(t.to_account_id)}`;
  if (t.person && /person|settle/.test(t.kind)) return t.person;
  return t.note || cats().get(t.category_id)?.name || KINDS[t.kind];
}
export function Entry({ t, partner }) {
  const c = cats().get(t.category_id);
  const plus = t.kind === 'income' || t.kind === 'person_in' || ((t.kind === 'adjustment' || t.kind === 'opening') && t.amount > 0);
  const sub = partner ? [partner, t.cat_label] : [t.kind === 'expense' || t.kind === 'income' ? t.note && (c?.name || 'Other') : KINDS[t.kind], t.kind === 'transfer' && t.note ? `${accName(t.account_id)} to ${accName(t.to_account_id)}` : t.kind !== 'settle' && accName(t.account_id), t.tag && 'for ' + t.tag, t.shared && 'shared'];
  const body = html`<${CatIcon} t=${partner ? { ...t, category_id: t.category_id } : t}/><span class="grow"><div class="t">${partner ? t.note || t.cat_label || KINDS[t.kind] : titleOf(t)}</div><div class="s">${sub.filter(Boolean).join(', ')}</div></span>
    ${t.flag && !partner && html`<span style="color:var(--orange)" title="Needs checking"><${Icon} n="circle-alert"/></span>`}
    <span class=${'num' + (plus ? ' in' : '')}>${plus ? '+' : ''}${rs(Math.abs(t.amount), true)}</span>`;
  return partner ? html`<div>${body}</div>` : html`<button onClick=${() => openSheet('entry', t)}>${body}</button>`;
}
export async function del(table, row, name = 'Entry') {
  try { await save({ [table]: { id: row.id, deleted_at: new Date().toISOString() } }); toast(`${name} deleted`, 'Undo', () => save({ [table]: { id: row.id, deleted_at: null } }).catch(fail)); } catch (e) { fail(e); }
}
export function AccountSelect({ value, set, label = 'Account', id }) {
  const all = accounts().filter(a => !a.hidden || a.id === value);
  return html`<${Field} label=${label}><select id=${id} value=${value || ''} onChange=${e => set(e.target.value)}><option value="" disabled>Choose</option>${all.map(a => html`<option value=${a.id} selected=${a.id === value}>${a.name}</option>`)}</select><//>`;
}
export const num = v => { const n = Number(String(v).replace(/[, ₹]/g, '')); return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
export function saveFile(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

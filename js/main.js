import { render } from '../vendor/preact.js';
import { html, useStore, useApp, A, set, go, openSheet, Icon, toast, useState, useEffect } from './ui.js';
import { S, open, postAuto, changed } from './store.js';
import { start } from './sync.js';
import { FORMS } from './forms.js';
import { Lock } from './lock.js';
import { today } from './logic.js';
import * as P from './screens.js';
import { Spending, Future, Invest } from './insights.js';

const PAGES = { home: P.Home, entries: P.Entries, insights: Spending, plan: Future, invest: Invest, more: P.More, goals: P.Goals, bills: P.Bills, people: P.People, accounts: P.Accounts, categories: P.Categories, check: P.Check, shared: P.Shared, bin: P.Bin, backup: P.Backup, sync: P.SyncPage, lock: P.LockPage, import: P.Import };
const NAV = [['home', 'house', 'Home'], ['entries', 'list', 'Entries'], ['add', 'plus', 'Add'], ['insights', 'chart-column', 'Insights'], ['more', 'menu', 'More']];
let locked = false;
function App() {
  useStore(); useApp();
  const [, tick] = useState(0);
  useEffect(() => {
    let away = 0, day = today();
    const f = async () => {
      if (document.hidden) { away = Date.now(); return; }
      if (S.meta.pin && away && Date.now() - away > 120000) { locked = true; tick(Date.now()); }
      if (day !== today()) { day = today(); await postAuto(); changed(); }     // a new day began while the app was open
    };
    document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f);
  }, []);
  if (locked) return html`<${Lock} open=${() => { locked = false; tick(Date.now()); }}/>`;
  const page = PAGES[A.page] ? A.page : 'home', Page = PAGES[page], Form = A.sheet && FORMS[A.sheet.type];
  const at = NAV.some(n => n[0] === page) ? page : ['plan', 'invest'].includes(page) ? 'insights' : 'more';
  return html`<nav aria-label="Main">${NAV.map(([p, ic, t]) => p === 'add' ? html`<button class="add" onClick=${() => openSheet('entry')}><${Icon} n=${ic}/>${t}</button>` : html`<button aria-current=${at === p ? 'page' : null} onClick=${() => go(p)}><${Icon} n=${ic}/>${t}</button>`)}</nav>
    <main><${Page} key=${page}/></main>${Form && html`<${Form} key=${A.sheet.key} data=${A.sheet.data || {}}/>`}
    ${A.toast && html`<div class="toast" role="status"><span class="grow">${A.toast.text}</span>${A.toast.action && html`<button onClick=${() => { const r = A.toast.run; set({ toast: null }); r(); }}>${A.toast.action}</button>`}</div>`}`;
}

try {
  await open({ memory: !!self.PREVIEW });
  if (self.PREVIEW) await self.PREVIEW();
  P.applyTheme(); matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => P.applyTheme());
  locked = !!S.meta.pin;
  const h = location.hash.slice(1); A.page = PAGES[h] ? h : 'home';
  render(html`<${App}/>`, document.getElementById('app'));
  if (h === 'add') { try { history.replaceState(null, '', '#home'); } catch {} if (!locked) openSheet('entry'); }
  if (!self.PREVIEW) { start(); worker(); }
} catch (e) {
  console.error(e);
  document.getElementById('app').textContent = 'Kanakku could not open its storage on this device. Free some space, leave private browsing, then open it again.';
}

function worker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then(r => {
    if (!r) return;
    const offer = w => toast('A new version is ready', 'Update', () => w.postMessage('update'));
    // Just opened and nothing typed yet: switch to the new version straight away. Otherwise ask.
    if (r.waiting && had) performance.now() < 5000 && !A.sheet && !locked ? r.waiting.postMessage('update') : offer(r.waiting);
    r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && had) offer(w); }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); });
  }).catch(console.error);
  let once = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !once) { once = true; location.reload(); } });
}

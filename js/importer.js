// Money Manager backup (.mmbak = SQLite file) -> Kanakku entries. A small ETL pipeline:
// extract() reads the file, transform() maps every entry, plan() compares with what you already have.
import { RULES, OLD, CATEGORIES } from './defaults.js';
import { r2, addDays, monthOf, daysApart } from './logic.js';

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const bare = s => clean(s).replace(/^[^\p{L}\p{N}]+/u, '');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const iso = ms => new Date(+ms || 0).toISOString();

export function extract(db, bytes) {
  const all = sql => {
    const r = db.exec(sql)[0]; if (!r) return [];
    return r.values.map(v => Object.fromEntries(r.columns.map((c, i) => [c, v[i]])));
  };
  const has = all(`select name from sqlite_master where type='table'`).map(x => x.name);
  for (const t of ['INOUTCOME', 'ASSETS', 'ZCATEGORY']) if (!has.includes(t)) throw new Error('This is not a Money Manager backup. Choose a file ending in .mmbak.');
  return {
    // SQLite counts every change in bytes 24-27 of the file, so a newer backup has a higher number.
    version: bytes ? new DataView(bytes.buffer, bytes.byteOffset).getUint32(24) : 0,
    accounts: all('select uid, NIC_NAME name, groupUid grp, ORDERSEQ sort from ASSETS'),
    groups: all('select uid, TYPE type from ASSETGROUP'),
    cats: all('select uid, NAME name, pUid parent from ZCATEGORY'),
    rows: all(`select uid, WDATE date, DO_TYPE type, cast(ZMONEY as real) amount, ctgUid cat, assetUid acc, toAssetUid toAcc,
      ZCONTENT note, ZDATA memo, UTIME utime from INOUTCOME where IS_DEL = 0 or IS_DEL is null order by WDATE, ZDATE`),
  };
}

const TYPES = { 2: 'card', 4: 'bank', 5: 'loan', 6: 'wallet', 8: 'investment', 9: 'loan', 11: 'cash' };

/** learned: note -> category, taken from entries you corrected yourself. It beats every rule. */
export function transform(raw, setup = {}, learned = new Map()) {
  const rules = [...(setup.rules || []), ...RULES].map(r => ({ ...r, re: new RegExp(`(^|[^\\p{L}\\p{N}])(${r.words.map(esc).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu') }));
  const catName = new Map(CATEGORIES.map(c => [c.id, c.name]));
  const old = new Map(raw.cats.map(c => [c.uid, c]));
  const gType = new Map(raw.groups.map(g => [String(g.uid), +g.type]));
  const used = new Set(raw.rows.map(r => r.acc));
  const accounts = raw.accounts.filter(a => used.has(a.uid)).map(a => {
    const name = clean(a.name) || 'Account';
    let type = TYPES[gType.get(String(a.grp))] || 'bank';
    if (/\bRD\b|deposit|advance/i.test(name)) type = 'deposit';
    else if (/wallet|paytm|phonepe|amazon pay|pluxee|sodexo/i.test(name)) type = 'wallet';
    return { id: 'mm:' + a.uid, name, type, sort: 10 + (+a.sort || 0), hidden: false, edited_at: iso(1) };
  });
  const first = raw.rows.length ? raw.rows[0].date : '';
  const seen = new Map(), txns = [];
  for (const r of raw.rows) {
    if (String(r.type) === '4') continue;               // incoming half of a transfer: the outgoing half covers it
    const note = clean(r.note), low = note.toLowerCase(), memo = clean(r.memo);
    const c = old.get(r.cat), p = c && old.get(c.parent);
    const names = [c && bare(c.name), p && bare(p.name)].filter(Boolean), top = names[names.length - 1] || '';
    const t = { id: 'mm:' + r.uid, kind: 'expense', amount: r2(r.amount), date: r.date, account_id: 'mm:' + r.acc, to_account_id: null,
      category_id: null, cat_label: null, person: null, tag: null, note: [note, memo].filter(Boolean).join(' - ') || null,
      shared: false, flag: null, src: 'mm', edited_at: iso(r.utime), deleted_at: null };
    txns.push(t);
    const isIn = String(r.type) === '0';
    if (String(r.type) === '3') { t.kind = 'transfer'; t.to_account_id = 'mm:' + r.toAcc; continue; }
    if (low === 'difference') {
      t.kind = r.date <= addDays(first, 1) ? 'opening' : 'adjustment';
      if (!isIn) t.amount = -t.amount;
      if (t.kind === 'adjustment' && r.amount >= 5000) t.flag = 'Large balance correction. Was this salary, a bill or something real?';
    } else if (top === 'Credit Card Bill') {
      t.kind = 'adjustment'; t.amount = -t.amount; t.note = note || 'Credit card bill';
      if (low && low !== 'credit card bill') t.flag = 'Saved as a card bill, but the note looks like a purchase.';
    } else if (top === 'Split' || /(^|\s)spl?i?t$/.test(low)) {
      t.kind = isIn ? 'person_in' : 'person_out';
      t.person = note.replace(/\s*\bspl?i?t\b\s*/i, '').trim() || null;
      if (!t.person) t.flag = 'Shared money. Who was it with?';
      else if (r.amount >= 10000) t.flag = 'Large shared amount. Is the person right?';
    } else if (isIn) {
      t.kind = 'income';
      const salary = low === 'salary' || (top === 'Salary' && !low);
      t.category_id = salary ? 'salary' : top === 'Salary' || top === 'Allowance' ? 'benefits' : top === 'Bonus' ? 'gift_in'
        : /interest/.test(low) ? 'interest' : low === 'return' || (top === 'Petty cash' && r.amount < 1000) ? 'refund' : 'other_in';
      if (t.category_id === 'other_in') t.flag = 'What was this income?';
    } else {
      const hit = /^rd$/.test(low) ? { category: 'deposit' } : /foreclosure|\bemi\b/.test(low) ? { category: 'loan' }
        : rules.find(q => (!q.from || q.from.some(n => names.includes(n))) && q.re.test(note));
      t.category_id = hit?.category || (setup.old || {})[names[0]] || OLD[names[0]] || OLD[top] || 'other';
      t.tag = hit?.tag || (setup.tags || []).find(x => new RegExp(`(^|\\W)(${x.words.map(esc).join('|')})(\\W|$)`, 'i').test(note + ' ' + names.join(' ')))?.tag || null;
      const mine = learned.get(low);
      if (mine && mine !== t.category_id) { t.guess = t.category_id; t.category_id = mine; }
      if (mine) t.flag = null;
      else if (t.category_id === 'other') t.flag = 'No category found.';
      else if (!hit && r.amount >= 2000 && (!low || ['home', ...(setup.vague || [])].includes(low))) t.flag = "The note doesn't say what was bought.";
    }
    if (t.category_id) t.cat_label = catName.get(t.category_id) || null;
    const key = [r.type, r.date, r.amount, low, r.cat, r.acc].join('|');
    if (seen.has(key)) t.flag = 'Same day, amount and note as another entry. Is it a duplicate?';
    seen.set(key, 1);
  }
  return { accounts, txns, version: raw.version || 0 };
}

const tagOf = (e, t) => t.tag ?? e.tag ?? null;        // a mark added in the app survives the next import
const FIELDS = ['kind', 'amount', 'date', 'account_id', 'to_account_id', 'category_id', 'person', 'tag', 'note', 'flag'];
/** Compare with existing entries. Entries you edited in the app are never overwritten by an older backup. */
export function plan(out, existing, lastVersion = 0) {
  const res = { add: [], change: [], remove: [], same: 0, kept: 0, twins: 0, missing: 0, older: out.version < lastVersion, months: new Set() };
  const ids = new Set(out.txns.map(t => t.id));
  // Bills you marked Paid here: the same payment in Money Manager may carry a date some days away
  const paid = [...existing.values()].filter(t => !t.deleted_at && !t.src && /^[rp]:/.test(t.id));
  const mine = new Map();                               // entries typed in this app, to avoid double counting
  for (const t of existing.values()) if (!t.deleted_at && !t.src) {
    const k = [t.kind, t.date, r2(t.amount)].join('|'); mine.set(k, (mine.get(k) || 0) + 1);
  }
  for (const t of out.txns) {
    res.months.add(monthOf(t.date));
    const e = existing.get(t.id);
    if (!e) {
      const k = [t.kind, t.date, t.amount].join('|');
      const b = paid.findIndex(p => p.kind === t.kind && r2(p.amount) === t.amount && daysApart(p.date, t.date) <= 7);
      if (b >= 0) { const [p] = paid.splice(b, 1), pk = [p.kind, p.date, r2(p.amount)].join('|'); mine.set(pk, (mine.get(pk) || 1) - 1); res.twins++; continue; }
      if (mine.get(k)) { mine.set(k, mine.get(k) - 1); res.twins++; continue; }
      res.add.push(t);
    } else if (e.src !== 'mm') res.kept++;
    else if (e.deleted_at || FIELDS.some(f => (e[f] ?? null) !== (f === 'tag' ? tagOf(e, t) : t[f] ?? null) && !(t.guess && (f === 'flag' || (f === 'category_id' && e[f] === t.guess))))) 
      res.change.push({ ...t, shared: e.shared, tag: tagOf(e, t), edited_at: e.edited_at > t.edited_at ? e.edited_at : t.edited_at });
    else res.same++;
  }
  // Deleted in Money Manager since the last import, and never edited here
  if (!res.older) for (const e of existing.values())
    if (e.src === 'mm' && !e.deleted_at && !ids.has(e.id)) res.remove.push(e);
  // Many entries gone at once means another person's file or a fresh app, not deletions: keep them
  if (res.remove.length > Math.max(20, out.txns.length * .1)) { res.missing = res.remove.length; res.remove = []; }
  for (const l of [res.add, res.change]) for (const t of l) delete t.guess;
  return res;
}

// Charts drawn as SVG. No chart library, so the app stays small and opens offline.
import { html, useState, useEffect, useRef } from './ui.js';

/** ₹50k, ₹1.2L, ₹3Cr */
export function short(n) {
  const a = Math.abs(n), f = (v, d) => String(+v.toFixed(d)), s = n < 0 ? '−₹' : '₹';
  return s + (a >= 1e7 ? f(a / 1e7, a >= 1e8 ? 0 : 1) + 'Cr' : a >= 1e5 ? f(a / 1e5, a >= 1e6 ? 0 : 1) + 'L' : a >= 1e3 ? f(a / 1e3, a >= 1e4 ? 0 : 1) + 'k' : f(a, 0));
}
export function ticks(lo, hi, n = 4) {
  const raw = (hi - lo || 1) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw * .999), out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * .001; v += step) out.push(Math.abs(v) < step / 1e6 ? 0 : v);
  return out;
}
export function useWidth() {
  const ref = useRef(), [w, set] = useState(0);
  useEffect(() => { const f = () => ref.current && set(Math.round(ref.current.clientWidth)); f(); const o = new ResizeObserver(f); o.observe(ref.current); return () => o.disconnect(); }, []);
  return [ref, w];
}
/** Lines over time. n points along the bottom. lines: [{ v: [], cls }], band: { lo: [], hi: [], at }, rules: [{ y, text }], names: [{ i, text }].
 *  Touch, drag or use the arrow keys to choose a point; the page shows its numbers above the chart, so a finger never hides them. */
export function Plot({ n, lines, band, floor, rules = [], names, marks = [], height = 210, label, sel, onSel, max }) {
  const [ref, w] = useWidth(), all = [0, ...lines.flatMap(l => l.v), ...(band ? [...band.lo, ...band.hi] : []), ...(floor || []), ...rules.map(r => r.y)].filter(v => v != null);
  const hi = max ?? Math.max(1, ...all), lo = Math.min(0, ...all), T = 10, B = 26, L = 46, R = 10, H = height;
  const x = i => L + (n > 1 ? i / (n - 1) : .5) * Math.max(1, w - L - R), y = v => T + (hi - Math.max(lo, Math.min(hi, v))) / (hi - lo || 1) * (H - T - B);
  const path = v => { let d = '', on = false; v.forEach((p, i) => { if (p == null) { on = false; return; } d += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p).toFixed(1)}`; on = true; }); return d; };
  const area = band && band.lo.map((_, i) => `${i ? 'L' : 'M'}${x((band.at || 0) + i).toFixed(1)} ${y(band.hi[i]).toFixed(1)}`).join('') + [...band.lo].map((v, i) => [v, i]).reverse().map(([v, i]) => `L${x((band.at || 0) + i).toFixed(1)} ${y(v).toFixed(1)}`).join('') + 'Z';
  const pick = e => { const b = ref.current.getBoundingClientRect(); onSel?.(Math.max(0, Math.min(n - 1, Math.round((e.clientX - b.left - L) / Math.max(1, w - L - R) * (n - 1))))); };
  const key = e => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s) { e.preventDefault(); onSel?.(Math.max(0, Math.min(n - 1, (sel ?? n - 1) + s))); } };
  return html`<div class="plot" ref=${ref} style=${`height:${H}px`}>${w > 0 && html`<svg width=${w} height=${H} role="img" aria-label=${label} tabindex=${onSel ? 0 : null} onKeyDown=${key} onPointerDown=${pick} onPointerMove=${e => (e.pointerType === 'mouse' || e.buttons) && pick(e)}>
    ${ticks(lo, hi).map(v => html`<g><line class=${v === 0 ? 'zero' : 'grid'} x1=${L} x2=${w - R} y1=${y(v)} y2=${y(v)}/><text x=${L - 6} y=${y(v) + 4} text-anchor="end">${v ? short(v) : '0'}</text></g>`)}
    ${floor && html`<path class="floor" d=${floor.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('') + `L${x(n - 1).toFixed(1)} ${y(0).toFixed(1)}L${x(0).toFixed(1)} ${y(0).toFixed(1)}Z`}/>`}
    ${area && html`<path class="band" d=${area}/>`}
    ${rules.map(r => html`<g><line class="rule" x1=${L} x2=${w - R} y1=${y(r.y)} y2=${y(r.y)}/><text class="onrule" x=${L + 4} y=${y(r.y) - 5}>${r.text}</text></g>`)}
    ${marks.map(m => html`<line class="mark" x1=${x(m)} x2=${x(m)} y1=${H - B} y2=${H - B - 7}/>`)}
    ${lines.map(l => html`<path class=${'ln ' + l.cls} d=${path(l.v)}/>`)}
    ${sel != null && html`<g><line class="cross" x1=${x(sel)} x2=${x(sel)} y1=${T} y2=${H - B}/>${lines.map(l => l.v[sel] != null && html`<circle class=${'dot ' + l.cls} cx=${x(sel)} cy=${y(l.v[sel])} r="5"/>`)}</g>`}
    ${names.map(k => html`<text x=${x(k.i)} y=${H - 7} text-anchor=${k.i === 0 ? 'start' : k.i === n - 1 ? 'end' : 'middle'}>${k.text}</text>`)}
  </svg>`}</div>`;
}
/** Money in on the left, where it went on the right. Band height = rupees. */
export function Flow({ from, to, total, fmt, label }) {
  const [ref, w] = useWidth(), gap = 7, min = 20, H0 = 250, rows = to.map(t => ({ ...t, h: Math.max(3, t.v / total * H0) }));
  let y = 0; for (const r of rows) { r.box = Math.max(r.h, min); r.y = y + (r.box - r.h) / 2; r.mid = y + r.box / 2; y += r.box + gap; }
  const H = y - gap, all = rows.reduce((s, r) => s + r.h, 0), y0 = (H - all) / 2, bar = 12, x1 = 92, x2 = Math.max(x1 + 90, w * .56); let at = y0;
  const left = []; let l = y0; for (const f of from) { const h = f.v / total * all; left.push({ ...f, y: l, h }); l += h; }
  return html`<div ref=${ref} class="flow">${w > 0 && html`<svg width=${w} height=${H} role="img" aria-label=${label}>
    ${rows.map(r => { const a = at; at += r.h; const c = (x1 + x2) / 2; return html`<path class=${'fl ' + r.cls} d=${`M${x1 + bar} ${a}C${c} ${a} ${c} ${r.y} ${x2} ${r.y}V${r.y + r.h}C${c} ${r.y + r.h} ${c} ${a + r.h} ${x1 + bar} ${a + r.h}Z`}/><rect class=${'fb ' + r.cls} x=${x2} y=${r.y} width=${bar} height=${r.h} rx="2"/>
      <text x=${x2 + bar + 8} y=${r.mid + 5}>${r.name}</text><text class="amt" x=${w} y=${r.mid + 5} text-anchor="end">${fmt(r.v)}</text>`; })}
    ${left.map(f => html`<rect class=${'fb ' + f.cls} x=${x1} y=${f.y} width=${bar} height=${Math.max(2, f.h - 2)} rx="2"/><text x=${x1 - 8} y=${f.y + f.h / 2 - 3} text-anchor="end">${f.name.split(' ').length > 2 ? html`<tspan x=${x1 - 8} dy="-14">From your</tspan><tspan x=${x1 - 8} dy="16">savings</tspan>` : f.name}</text><text class="amt" x=${x1 - 8} y=${f.y + f.h / 2 + 15} text-anchor="end">${fmt(f.v)}</text>`)}
  </svg>`}</div>`;
}
/** 100 small notes: of 100 possible years, how many run out of money (bad) and how many at least need the reserve (some). */
export function Hundred({ bad, some = 0, label }) {
  return html`<div class="hund" role="img" aria-label=${label}>${Array.from({ length: 100 }, (_, i) => html`<i class=${i >= 100 - bad ? 'no' : i >= 100 - some ? 'res' : ''}></i>`)}</div>`;
}
/** Poor to good, with the middle marked, on one shared scale. */
export function Range({ rows, fmt, max }) {
  const top = max || Math.max(...rows.map(r => r.hi)), pc = v => `${Math.max(0, v / top * 100)}%`;
  return html`<div class="ranges">${rows.map(r => html`<button type="button" aria-pressed=${r.on} onClick=${r.go}><span class="t">${r.name}</span><span class="num">${fmt(r.mid)}</span><span class="rg">${r.paid && html`<u style=${`left:${pc(r.paid)}`}></u>`}${r.lo === r.hi ? html`<b style=${`left:${pc(r.mid)}`}></b>` : html`<i style=${`left:${pc(r.lo)};width:calc(${pc(r.hi)} - ${pc(r.lo)})`}></i><b style=${`left:${pc(r.mid)}`}></b>`}</span><span class="dim small">${r.lo === r.hi ? r.note : `${fmt(r.lo)} to ${fmt(r.hi)}`}</span></button>`)}</div>`;
}

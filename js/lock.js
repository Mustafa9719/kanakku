// Screen lock: a PIN, and fingerprint if the phone supports it.
// It stops someone who picks up your unlocked phone. It does not encrypt the data on the device.
import { useLayoutEffect } from '../vendor/preact.js';
import { S, setMeta, eraseDevice } from './store.js';
import { html, useState, useEffect, useRef, Icon } from './ui.js';
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), un = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function hash(pin, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: un(salt), iterations: 200000 }, k, 256));
}
export async function setPin(pin) {
  if (!pin) { await setMeta('pin', null); return setMeta('bio', null); }
  const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
  await setMeta('pin', { salt, hash: await hash(pin, salt) });
}
export const checkPin = async pin => (await hash(pin, S.meta.pin.salt)) === S.meta.pin.hash;
export const bioPossible = async () => { try { return !!(await self.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable()); } catch { return false; } };
export async function bioAdd() {
  const c = await navigator.credentials.create({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'Kanakku' }, user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Kanakku', displayName: 'Kanakku' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' }, timeout: 60000 } });
  await setMeta('bio', b64(c.rawId));
}
async function bioCheck() {
  const r = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: un(S.meta.bio) }], userVerification: 'required', timeout: 60000 } });
  return !!r && (new Uint8Array(r.response.authenticatorData)[32] & 4) === 4;     // the "user verified" bit
}
export function Lock({ open }) {
  const now = useRef(''), [p, show] = useState(''), [msg, setMsg] = useState(''), [forgot, setForgot] = useState(false);
  const setP = v => { now.current = v; show(v); };          // a ref, so fast typing never loses a digit
  const bio = () => bioCheck().then(ok => ok && open()).catch(() => setMsg('Use your PIN.'));
  useEffect(() => { if (S.meta.bio) bio(); }, []);
  const press = async d => {
    if (now.current.length >= 4) return;
    const n = now.current + d; setP(n); setMsg('');
    if (n.length === 4) {
      const miss = S.meta.miss || { n: 0, until: 0 };
      if (Date.now() < miss.until) { setP(''); return setMsg(`Too many tries. Wait ${Math.ceil((miss.until - Date.now()) / 1000)} seconds.`); }
      if (await checkPin(n)) { if (miss.n) await setMeta('miss', null); return open(); }
      const c = miss.n + 1; await setMeta('miss', { n: c, until: c % 5 === 0 ? Date.now() + 30000 * (c / 5) : 0 });
      setP(''); setMsg('Wrong PIN. Try again.');
    }
  };
  // Layout effect: the keyboard works from the moment the lock screen is visible
  useLayoutEffect(() => { const k = e => { if (/^\d$/.test(e.key)) press(e.key); if (e.key === 'Backspace') setP(now.current.slice(0, -1)); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); });
  const wait = S.sync.pending;
  return html`<div class="lock"><img src="icons/k-192.png" alt="" width="84" height="84" style="border:3px solid #ffffff55;border-radius:22px"/><h1>Kanakku</h1><div class="dots" role="img" aria-label=${p.length + ' of 4 digits'}>${[0, 1, 2, 3].map(i => html`<i class=${i < p.length ? 'on' : ''}></i>`)}</div>
    <p role="status" style="min-height:25px">${msg || 'Enter your PIN'}</p>
    <div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => html`<button onClick=${() => press(d)}>${d}</button>`)}
      ${S.meta.bio ? html`<button aria-label="Use fingerprint" onClick=${bio}><${Icon} n="fingerprint-pattern"/></button>` : html`<span></span>`}<button onClick=${() => press(0)}>0</button><button aria-label="Delete digit" onClick=${() => setP(now.current.slice(0, -1))}><${Icon} n="delete"/></button></div>
    ${!forgot ? html`<button style="min-height:44px;text-decoration:underline" onClick=${() => setForgot(true)}>Forgot PIN</button>`
      : html`<div style="max-width:320px;display:grid;gap:12px"><p>${S.meta.user ? (wait ? `${wait} changes on this device are not synced yet and will be lost.` : 'Everything is synced. You can erase this device and sign in again.') : 'Sync is not set up, so erasing this device deletes all entries for good.'}</p>
        <button class="btn" onClick=${async () => { await eraseDevice(); location.reload(); }}>Erase this device</button><button style="min-height:44px" onClick=${() => setForgot(false)}>Go back</button></div>`}</div>`;
}

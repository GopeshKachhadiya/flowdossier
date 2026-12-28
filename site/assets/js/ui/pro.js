// Pro state: a licence code checked offline against the public key in the config, kept in this browser only.
import { CONFIG, checkoutReady } from '../config.js';
import { verifyLicense } from '../engine/license.js';
import { h, icon } from './dom.js';

const KEY = 'flowdossier.license';
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* private mode */ } },
};

let state = { pro: false, code: '', payload: null };
const listeners = new Set();
function set(next) { state = next; document.documentElement.classList.toggle('is-pro', state.pro); for (const fn of listeners) fn(state); }

export const isPro = () => state.pro;
export const license = () => state;
export function onProChange(fn) { listeners.add(fn); }

/** Re-check a code saved earlier. A code that no longer verifies is ignored, not deleted. */
export async function restore() {
  const code = store.get(KEY);
  if (code) {
    const res = await verifyLicense(code, CONFIG.licensePublicKey);
    if (res.ok) set({ pro: true, code: res.code, payload: res.payload });
  }
  return state;
}

/** Verify pasted text; on success keep the code in this browser. */
export async function unlock(input) {
  const res = await verifyLicense(input, CONFIG.licensePublicKey);
  if (res.ok) {
    res.saved = store.set(KEY, res.code);
    set({ pro: true, code: res.code, payload: res.payload });
  }
  return res;
}

export function forget() {
  store.del(KEY);
  set({ pro: false, code: '', payload: null });
}

/** The buy control. Until a real checkout link is configured it says so instead of leading nowhere. */
export function buyControl(label = `Buy Pro for ${CONFIG.price}`) {
  if (checkoutReady()) {
    return h('a', { class: 'btn btn-primary', href: CONFIG.checkoutUrl, target: '_blank', rel: 'noopener', 'data-buy': 'ready' }, label, icon('out'));
  }
  return h('button', { class: 'btn', type: 'button', 'aria-disabled': 'true', 'data-buy': 'pending', title: 'The checkout link is not live yet' }, 'Checkout opens shortly');
}

export const PRO_FEATURES = [
  'Branded PDF: your logo, colour and name, the client\'s name, a cover page, and no FlowDossier credit line',
  'Several workflows in one dossier, with an index',
  'Annotated JSON: the walkthrough written back onto the canvas as sticky notes, ready to import',
  'Findings as a CSV file for a tracker or a quote',
];

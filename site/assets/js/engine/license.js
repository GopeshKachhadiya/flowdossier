// license: offline check of a Pro licence code.
// Format: FD1-<base64url JSON payload>.<base64url ECDSA P-256 / SHA-256 signature (r||s, 64 bytes)>
// The signature covers the payload segment exactly as written in the code.
export const LICENSE_PREFIX = 'FD1-';
export const LICENSE_PRODUCT = 'flowdossier-pro';

export function b64urlEncode(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(text) {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('not base64url');
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Pull a licence code out of pasted text (people paste it with spaces, quotes or a "#" in front). */
export function extractCode(text) {
  // Whitespace is dropped first because mail and chat apps wrap long codes across lines.
  const s = String(text == null ? '' : text).replace(/\s+/g, '');
  // A full signature is 64 bytes = 86 characters; taking exactly that many keeps trailing words out.
  const m = s.match(/FD1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{86}/) || s.match(/FD1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
  return m ? m[0] : '';
}

/**
 * @param {string} input pasted code
 * @param {object} publicJwk the public key as a JWK (EC, P-256)
 * @param {SubtleCrypto} [subtle]
 * @returns {Promise<{ok:boolean, code?:string, payload?:object, error?:string}>}
 */
export async function verifyLicense(input, publicJwk, subtle = globalThis.crypto && globalThis.crypto.subtle) {
  try {
    const code = extractCode(input);
    if (!code) return { ok: false, error: 'That does not look like a licence code. A code starts with FD1- and has two parts joined by a dot.' };
    if (!subtle) return { ok: false, error: 'This browser cannot verify codes here. Open the page over https or on localhost.' };
    if (!publicJwk || !publicJwk.x || !publicJwk.y) return { ok: false, error: 'This copy of the site has no licence key configured.' };
    const [payloadPart, sigPart] = code.slice(LICENSE_PREFIX.length).split('.');
    const signature = b64urlDecode(sigPart);
    if (signature.length !== 64) return { ok: false, error: 'This code is incomplete or was changed. Copy it again in full.' };
    const key = await subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: publicJwk.x, y: publicJwk.y, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const valid = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, new TextEncoder().encode(payloadPart));
    if (!valid) return { ok: false, error: 'This code is not valid for this site. Check that you copied all of it.' };
    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(b64urlDecode(payloadPart))); } catch { return { ok: false, error: 'This code is signed but unreadable.' }; }
    if (!payload || payload.p !== LICENSE_PRODUCT) return { ok: false, error: 'This code is for a different product.' };
    return { ok: true, code, payload };
  } catch (e) {
    return { ok: false, error: 'This code is incomplete or was changed. Copy it again in full.' };
  }
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyLicense, extractCode, b64urlEncode, b64urlDecode, LICENSE_PREFIX, LICENSE_PRODUCT } from '../site/assets/js/engine/license.js';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();

async function makeKey() {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await subtle.exportKey('jwk', pair.publicKey);
  return { pair, pub: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y } };
}
async function mint(privateKey, payload) {
  const body = b64urlEncode(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, enc.encode(body)));
  return `${LICENSE_PREFIX}${body}.${b64urlEncode(sig)}`;
}

test('a code signed with the matching key verifies', async () => {
  const { pair, pub } = await makeKey();
  const code = await mint(pair.privateKey, { p: LICENSE_PRODUCT, i: 'T-0001', t: 1767000000 });
  const res = await verifyLicense(code, pub);
  assert.equal(res.ok, true);
  assert.equal(res.code, code);
  assert.equal(res.payload.i, 'T-0001');
});

test('pasted with spaces, quotes, line breaks or a leading # still verifies', async () => {
  const { pair, pub } = await makeKey();
  const code = await mint(pair.privateKey, { p: LICENSE_PRODUCT, i: 'T-0002' });
  for (const pasted of [`  ${code}\n`, `"${code}"`, `#${code}`, `Your code: ${code.slice(0, 30)}\n${code.slice(30)}`, `Here it is: ${code} thanks`]) {
    assert.equal((await verifyLicense(pasted, pub)).ok, true, pasted.slice(0, 20));
  }
  assert.equal(extractCode(`x ${code} y`), code);
});

test('a changed payload, a changed signature or another key is rejected', async () => {
  const { pair, pub } = await makeKey();
  const other = await makeKey();
  const code = await mint(pair.privateKey, { p: LICENSE_PRODUCT, i: 'T-0003' });
  const [body, sig] = code.slice(LICENSE_PREFIX.length).split('.');
  const forgedBody = b64urlEncode(enc.encode(JSON.stringify({ p: LICENSE_PRODUCT, i: 'T-9999' })));
  const flipped = sig.slice(0, 10) + (sig[10] === 'A' ? 'B' : 'A') + sig.slice(11);
  for (const bad of [`${LICENSE_PREFIX}${forgedBody}.${sig}`, `${LICENSE_PREFIX}${body}.${flipped}`, `${LICENSE_PREFIX}${body}.${sig.slice(0, 40)}`, `${LICENSE_PREFIX}${body}.`]) {
    const res = await verifyLicense(bad, pub);
    assert.equal(res.ok, false);
    assert.ok(res.error.length > 10);
  }
  assert.equal((await verifyLicense(code, other.pub)).ok, false);
});

test('a validly signed code for another product is rejected', async () => {
  const { pair, pub } = await makeKey();
  const res = await verifyLicense(await mint(pair.privateKey, { p: 'something-else' }), pub);
  assert.equal(res.ok, false);
  assert.match(res.error, /different product/);
});

test('garbage input and missing key give a readable error and never reject', async () => {
  const { pub } = await makeKey();
  for (const input of ['', null, undefined, 'hello', 'FD1-', 'FD1-abc', 'FD1-abc.def', 'FD2-abc.def', 42, {}, 'FD1-' + '!'.repeat(40) + '.x']) {
    const res = await verifyLicense(input, pub);
    assert.equal(res.ok, false);
    assert.equal(typeof res.error, 'string');
  }
  assert.match((await verifyLicense('FD1-abc.def', null)).error, /no licence key configured/);
  assert.match((await verifyLicense('FD1-abc.def', pub, null)).error, /cannot verify/);
});

test('base64url round trip', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  const text = b64urlEncode(bytes);
  assert.doesNotMatch(text, /[+/=]/);
  assert.deepEqual([...b64urlDecode(text)], [...bytes]);
  assert.throws(() => b64urlDecode('a+b/c='));
});

#!/usr/bin/env node
// Mint a FlowDossier Pro licence code.
//
//   node tools/mint-license.mjs [--id <order id>] [--name <buyer label>]
//
// The private key lives OUTSIDE the repo at ~/.config/flowdossier/license-private.pem (mode 600).
// It is created on first use. The public half is written to site/assets/js/license-public-key.js,
// which is what the site verifies codes against. Standard output carries the code and nothing else,
// so the command can be piped. The private key is never printed.
//
// Options for tests: --key <path> and --pub-out <path> move the two files.
import { generateKeyPairSync, createPrivateKey, createPublicKey, sign, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
if (args.includes('-h') || args.includes('--help')) {
  console.error('Usage: node tools/mint-license.mjs [--id <order id>] [--name <buyer label>]');
  process.exit(0);
}

const keyPath = resolve(opt('key', join(homedir(), '.config', 'flowdossier', 'license-private.pem')));
const pubOut = resolve(opt('pub-out', join(repo, 'site', 'assets', 'js', 'license-public-key.js')));

if ((keyPath + sep).startsWith(repo + sep)) {
  console.error('Refusing to keep the private key inside the repository. Choose a path outside it.');
  process.exit(1);
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

let privateKey;
if (existsSync(keyPath)) {
  privateKey = createPrivateKey(readFileSync(keyPath));
  if (statSync(keyPath).mode & 0o077) chmodSync(keyPath, 0o600);
} else {
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  const pair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  writeFileSync(keyPath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  chmodSync(keyPath, 0o600);
  privateKey = pair.privateKey;
  console.error(`New key pair created. Private key: ${keyPath} (keep a backup; codes cannot be minted without it).`);
}

// Keep the site's public key in step with the private key that signs the codes.
const jwk = createPublicKey(privateKey).export({ format: 'jwk' });
const pubModule = `// Written by tools/mint-license.mjs. Public half of the licence key pair (safe to publish).
export const LICENSE_PUBLIC_KEY = ${JSON.stringify({ kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y })};
`;
if (!existsSync(pubOut) || readFileSync(pubOut, 'utf8') !== pubModule) {
  mkdirSync(dirname(pubOut), { recursive: true });
  writeFileSync(pubOut, pubModule);
  console.error(`Public key written to ${pubOut}. Publish the site again so codes verify.`);
}

const payload = { p: 'flowdossier-pro', i: String(opt('id', `FD-${randomBytes(5).toString('hex').toUpperCase()}`)).slice(0, 64), t: Math.floor(Date.now() / 1000) };
const name = opt('name', '');
if (name) payload.n = String(name).slice(0, 80);

const body = b64url(JSON.stringify(payload));
const signature = sign('sha256', Buffer.from(body), { key: privateKey, dsaEncoding: 'ieee-p1363' });
process.stdout.write(`FD1-${body}.${b64url(signature)}\n`);

// The command line tools: minting a licence, the local server, the dossier CLI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { verifyLicense } from '../site/assets/js/engine/license.js';
import { startServer } from '../tools/serve.mjs';
import { SAMPLES } from '../site/assets/js/samples/index.js';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mint = join(repo, 'tools', 'mint-license.mjs');
const run = (args) => spawnSync(process.execPath, args, { cwd: repo, encoding: 'utf8' });

test('mint-license: makes a key pair once, prints only the code, and the code verifies', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fd-mint-'));
  try {
    const key = join(dir, 'keys', 'private.pem');
    const pub = join(dir, 'public-key.js');
    const first = run([mint, '--id', 'ORDER-1', '--name', 'Test Buyer', '--key', key, '--pub-out', pub]);
    assert.equal(first.status, 0, first.stderr);
    const code = first.stdout.trim();
    assert.match(code, /^FD1-[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    assert.equal(first.stdout.split('\n').filter(Boolean).length, 1, 'stdout carries the code and nothing else');
    assert.ok(!/PRIVATE KEY/.test(first.stdout + first.stderr), 'the private key is never printed');
    assert.equal(statSync(key).mode & 0o777, 0o600, 'private key is readable by its owner only');

    const { LICENSE_PUBLIC_KEY } = await import(`${pathToFileURL(pub).href}?t=${Date.now()}`);
    assert.ok(!('d' in LICENSE_PUBLIC_KEY), 'the published key has no private part');
    const ok = await verifyLicense(code, LICENSE_PUBLIC_KEY);
    assert.equal(ok.ok, true);
    assert.equal(ok.payload.i, 'ORDER-1');
    assert.equal(ok.payload.n, 'Test Buyer');

    // a second run reuses the key, so earlier codes keep working
    const before = readFileSync(key, 'utf8');
    const second = run([mint, '--id', 'ORDER-2', '--key', key, '--pub-out', pub]);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(readFileSync(key, 'utf8'), before);
    assert.equal((await verifyLicense(second.stdout.trim(), LICENSE_PUBLIC_KEY)).ok, true);
    assert.equal((await verifyLicense(code, LICENSE_PUBLIC_KEY)).ok, true);

    // a code signed by another key is refused
    const other = run([mint, '--id', 'ORDER-3', '--key', join(dir, 'other.pem'), '--pub-out', join(dir, 'other-public.js')]);
    assert.equal((await verifyLicense(other.stdout.trim(), LICENSE_PUBLIC_KEY)).ok, false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('mint-license: refuses to keep the private key inside the repository', () => {
  const res = run([mint, '--key', join(repo, '.local', 'never-written.pem'), '--pub-out', join(tmpdir(), 'fd-unused-public.js')]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /Refusing/);
  assert.equal(res.stdout, '');
  assert.throws(() => statSync(join(repo, '.local', 'never-written.pem')));
});

test('no private key and no licence code is tracked in the repository', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: repo, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(tracked.length > 20);
  assert.ok(!tracked.some((f) => /\.pem$|^\.local\/|^test\/real\//.test(f)), 'key, local and fetched files stay untracked');
  for (const f of tracked.filter((name) => /\.(js|mjs|json|md|html|txt|css)$/.test(name))) {
    const text = readFileSync(join(repo, f), 'utf8');
    assert.ok(!/BEGIN (EC |RSA )?PRIVATE KEY/.test(text) || f.startsWith('test/') || f.startsWith('site/assets/js/engine/'), `${f} holds a private key`);
    assert.ok(!/FD1-[A-Za-z0-9_-]{40,}\.[A-Za-z0-9_-]{60,}/.test(text), `${f} holds a licence code`);
  }
});

test('serve: serves the site under the base path, answers 404 with the 404 page, and stays inside its folder', async () => {
  const { server, url } = await startServer(0);
  try {
    assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+\/flowdossier\/$/);
    const home = await fetch(url);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match(await home.text(), /<title>/);
    const js = await fetch(`${url}assets/js/app.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /javascript/);
    assert.equal((await fetch(`${url}checks/`)).status, 200);
    const missing = await fetch(`${url}no-such-page/`);
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /<h1/);
    const origin = new URL(url).origin;
    for (const path of ['/flowdossier/..%2f..%2fpackage.json', '/flowdossier/%2e%2e/%2e%2e/package.json', '/flowdossier/assets/..%2f..%2f..%2fpackage.json']) {
      const res = await fetch(origin + path);
      const body = await res.text();
      assert.ok(res.status === 404 || res.status === 400 || res.status === 403, `${path} answered ${res.status}`);
      assert.ok(!body.includes('"scripts"'), `${path} leaked a file from outside the site`);
    }
  } finally { server.close(); }
});

test('dossier CLI: prints a Markdown dossier for a workflow file and fails clearly on a bad one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fd-cli-'));
  try {
    const file = join(dir, 'lead.json');
    writeFileSync(file, JSON.stringify(SAMPLES[0].workflow));
    const good = run([join(repo, 'tools', 'dossier.mjs'), file]);
    assert.equal(good.status, 0, good.stderr);
    assert.ok(good.stdout.startsWith('# ') && good.stdout.includes(SAMPLES[0].workflow.name));
    for (const part of ['Walkthrough', 'Findings', 'Runbook']) assert.ok(good.stdout.includes(part), part);
    const badFile = join(dir, 'bad.json');
    writeFileSync(badFile, '{"nodes": [');
    const bad = run([join(repo, 'tools', 'dossier.mjs'), badFile]);
    assert.notEqual(bad.status, 0);
    assert.ok(bad.stderr.length > 10 && !/at .*\.m?js:\d+/.test(bad.stderr), 'a plain message, not a stack trace');
    assert.notEqual(run([join(repo, 'tools', 'dossier.mjs'), join(dir, 'missing.json')]).status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

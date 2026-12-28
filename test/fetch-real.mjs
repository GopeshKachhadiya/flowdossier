#!/usr/bin/env node
// Fetches public workflow templates into test/real/ for the smoke test.
// The files are untrusted third-party data: they are only ever JSON.parse'd,
// never executed, never published, and test/real/ is git-ignored.
// Usage: node test/fetch-real.mjs [rows=40] [page=1]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'real');
mkdirSync(outDir, { recursive: true });

const rows = Number(process.argv[2] || 40);
const page = Number(process.argv[3] || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const curl = (url) => execFileSync('curl', ['-sS', '--fail', '--max-time', '40', url], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');

const list = JSON.parse(curl(`https://api.n8n.io/api/templates/search?rows=${rows}&page=${page}`));
const ids = (list.workflows || []).map((w) => w.id).filter((id) => Number.isInteger(id));
let saved = 0, skipped = 0, failed = 0;
for (const id of ids) {
  const file = join(outDir, `${id}.json`);
  if (existsSync(file)) { skipped++; continue; }
  try {
    const body = curl(`https://api.n8n.io/api/templates/workflows/${id}`);
    JSON.parse(body); // must at least be JSON
    writeFileSync(file, body);
    saved++;
  } catch (e) {
    failed++;
  }
  await sleep(900);
}
console.log(`ids=${ids.length} saved=${saved} already=${skipped} failed=${failed}`);

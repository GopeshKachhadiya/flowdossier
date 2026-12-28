#!/usr/bin/env node
// Draws the Open Graph image (site/og.png, 1200 x 630) with a local headless Chrome.
// Nothing is fetched: the picture is a small HTML page written to a temp folder and photographed.
//   node tools/make-og.mjs            (CHROME_PATH overrides the browser location)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIG } from '../site/assets/js/config.js';
import { RULES } from '../site/assets/js/engine/index.js';
import { esc } from './content/html.mjs';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site', 'og.png');
const CHROME = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
if (!CHROME) { console.error('No Chrome found. Set CHROME_PATH.'); process.exit(1); }

const parts = ['Walkthrough', 'Diagram', 'Setup checklist', 'Services and data', `Findings (${RULES.length} checks)`, 'Runbook', 'Node reference'];
const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#f4efe4;color:#1c1a15;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;display:grid;grid-template-columns:1fr 430px;gap:56px;padding:64px 72px;align-items:center;overflow:hidden}
.brand{display:flex;align-items:center;gap:14px;font:600 34px/1 "Iowan Old Style",Palatino,Georgia,serif}
.brand svg{width:48px;height:48px}
h1{font:600 62px/1.1 "Iowan Old Style",Palatino,Georgia,serif;letter-spacing:-0.01em;margin:44px 0 26px}
p{font-size:27px;line-height:1.4;color:#46423a}
.folder{position:relative;margin-top:34px}
.tab{position:absolute;left:0;top:-36px;height:37px;padding:0 20px;display:flex;align-items:center;background:#ead9ae;border:1.5px solid #d6bf85;border-bottom:0;border-radius:9px 9px 0 0;font:600 15px/1 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.09em;text-transform:uppercase;color:#46423a}
.sheet{background:#fffdf7;border:1.5px solid #d6bf85;border-radius:0 8px 8px 8px;padding:10px 26px 14px;box-shadow:0 18px 40px -24px rgba(60,48,20,.55)}
.row{display:grid;grid-template-columns:44px 1fr;align-items:baseline;padding:13px 0;border-bottom:1px solid #d8cdb6;font:600 23px/1.2 "Iowan Old Style",Palatino,Georgia,serif}
.row:last-child{border-bottom:0}
.row span{font:600 15px/1 ui-monospace,Menlo,Consolas,monospace;color:#645e52}
</style>
<div><div class="brand"><svg viewBox="0 0 32 32"><path d="M3.5 8.5a2 2 0 0 1 2-2h7l3 3.5h11a2 2 0 0 1 2 2v13.5a2 2 0 0 1-2 2h-21a2 2 0 0 1-2-2z" fill="#ead9ae" stroke="#1c1a15" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 13.5h16v10.5H8z" fill="#fffdf7" stroke="#1c1a15" stroke-width="1.5" stroke-linejoin="round"/><path d="M11 17h10M11 20.5h6.5" fill="none" stroke="#645e52" stroke-width="1.5" stroke-linecap="round"/></svg>${esc(CONFIG.brand)}</div>
<h1>${esc(CONFIG.tagline)}</h1>
<p>Drop a workflow export, get the document. It runs in your browser; the file is never uploaded.</p></div>
<div class="folder"><div class="tab">Handover dossier</div><div class="sheet">${parts.map((x, i) => `<div class="row"><span>0${i + 1}</span>${esc(x)}</div>`).join('')}</div></div>`;

const dir = mkdtempSync(join(tmpdir(), 'flowdossier-og-'));
try {
  const page = join(dir, 'og.html');
  writeFileSync(page, html);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1200,630', `--user-data-dir=${join(dir, 'profile')}`, `--screenshot=${OUT}`, pathToFileURL(page).href], { stdio: 'ignore', timeout: 60000 });
  console.log(`Wrote ${OUT}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

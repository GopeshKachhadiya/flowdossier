#!/usr/bin/env node
// Print the Markdown dossier for an n8n workflow export.
// Usage: node tools/dossier.mjs <file.json> [more.json ...] > dossier.md
import fs from 'node:fs';
import { analyze, toMarkdown, bulkToMarkdown } from '../site/assets/js/engine/index.js';
import { CONFIG } from '../site/assets/js/config.js';

const files = process.argv.slice(2);
if (!files.length || files.includes('-h') || files.includes('--help')) {
  console.error('Usage: node tools/dossier.mjs <file.json> [more.json ...]');
  process.exit(files.length ? 0 : 2);
}
const analyses = [];
for (const file of files) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`${file}: cannot read file (${e.code || e.message})`); process.exit(1); }
  const res = analyze(text);
  if (!res.ok) { console.error(`${file}: ${res.errors.join(' ')}`); process.exit(1); }
  for (const w of res.warnings) console.error(`${file}: ${w}`);
  analyses.push(...res.workflows);
}
const opts = { brandName: CONFIG.brand, siteUrl: CONFIG.baseUrl };
process.stdout.write(analyses.length === 1 ? toMarkdown(analyses[0], opts) : bulkToMarkdown(analyses, opts));

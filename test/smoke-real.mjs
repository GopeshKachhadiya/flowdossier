#!/usr/bin/env node
// Smoke test over real public workflows kept in test/real/ (git-ignored, fetched with test/fetch-real.mjs).
// The files are untrusted data: they are parsed as JSON and analysed, never executed, never copied into the site.
// Usage: node test/smoke-real.mjs [--min 25] [--verbose]
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, sanitize, annotate, toMarkdown, bulkToMarkdown, findingsCsv } from '../site/assets/js/engine/index.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), 'real');
const args = process.argv.slice(2);
const min = args.includes('--min') ? Number(args[args.indexOf('--min') + 1]) : 25;
const verbose = args.includes('--verbose');

let files = [];
try { files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch { /* no folder */ }
if (files.length < min) {
  console.error(`Need at least ${min} workflows in test/real/, found ${files.length}. Run: node test/fetch-real.mjs`);
  process.exit(2);
}

const t0 = Date.now();
const stats = { files: 0, workflows: 0, nodes: 0, specific: 0, generic: 0, findings: 0, maxNodes: 0, parseErrors: 0 };
const failures = [];
const genericTypes = new Map();
const ruleHits = new Map();
const all = [];

for (const file of files) {
  stats.files++;
  const step = (name, fn) => { try { return fn(); } catch (e) { failures.push(`${file}: ${name} threw: ${e && e.message}`); return null; } };
  const text = readFileSync(join(dir, file), 'utf8');
  const res = step('analyze', () => analyze(text));
  if (!res) continue;
  if (!res.ok) { stats.parseErrors++; failures.push(`${file}: not read: ${res.errors[0]}`); continue; }
  for (const a of res.workflows) {
    stats.workflows++;
    all.push(a);
    stats.nodes += a.nodes.length;
    stats.maxNodes = Math.max(stats.maxNodes, a.nodes.length);
    for (const n of a.nodes) {
      if (!n.text || n.text.length < 6) failures.push(`${file}: node of type ${n.type} has no description`);
      // quoted values and expressions come from the workflow itself; only our own wording is checked
      if (/undefined|\[object Object\]/.test(n.text.replace(/`[^`]*`|"[^"]*"/g, ''))) failures.push(`${file}: description of a ${n.type} node contains a code artefact`);
      if (n.specific) stats.specific++; else { stats.generic++; genericTypes.set(n.type, (genericTypes.get(n.type) || 0) + 1); }
    }
    for (const e of a.checks.errors) failures.push(`${file}: rule error: ${e}`);
    stats.findings += a.checks.findings.length;
    for (const f of a.checks.findings) ruleHits.set(f.id, (ruleHits.get(f.id) || 0) + 1);
    const md = step('toMarkdown', () => toMarkdown(a, { brandName: 'FlowDossier', siteUrl: 'https://example.test/' }));
    if (md !== null && md.length < 200) failures.push(`${file}: Markdown dossier is suspiciously short`);
    const clean = step('sanitize', () => sanitize(a.wf.raw, { creditText: 'note' }));
    if (clean) {
      const again = step('analyze(sanitised)', () => analyze(clean.workflow));
      if (again && !again.ok) failures.push(`${file}: sanitised copy no longer parses`);
      if (again && again.ok) {
        const left = again.workflows[0].checks.findings.filter((f) => ['hardcoded-api-key', 'hardcoded-password', 'hardcoded-private-key', 'pinned-data', 'credential-ids-embedded'].includes(f.id));
        for (const f of left) failures.push(`${file}: ${f.id} still fires on the sanitised copy`);
      }
    }
    const noted = step('annotate', () => annotate(a.wf.raw, a));
    if (noted) {
      const again = step('analyze(annotated)', () => analyze(noted.workflow));
      if (again && (!again.ok || again.workflows[0].nodes.length !== a.nodes.length)) failures.push(`${file}: annotated copy changed the non-sticky nodes`);
    }
    step('findingsCsv', () => findingsCsv([a]));
  }
}
try { bulkToMarkdown(all.slice(0, 10), {}); } catch (e) { failures.push(`bulkToMarkdown threw: ${e && e.message}`); }

const pct = stats.nodes ? ((stats.generic / stats.nodes) * 100).toFixed(1) : '0';
console.log(`files ${stats.files}, workflows ${stats.workflows}, nodes ${stats.nodes} (largest workflow ${stats.maxNodes})`);
console.log(`descriptions: ${stats.specific} specific, ${stats.generic} generic fallback (${pct}%)`);
console.log(`findings ${stats.findings} across ${ruleHits.size} rules; time ${Date.now() - t0} ms`);
if (stats.generic) {
  const top = [...genericTypes].sort((a, b) => b[1] - a[1]);
  const community = top.filter(([t]) => !t.startsWith('n8n-nodes-base.') && !t.startsWith('@n8n/')).reduce((n, [, c]) => n + c, 0);
  console.log(`generic fallback by origin: ${community} community nodes, ${stats.generic - community} built-in nodes`);
  if (verbose) for (const [t, c] of top) console.log(`  ${c}  ${t}`);
}
if (verbose) for (const [id, c] of [...ruleHits].sort((a, b) => b[1] - a[1])) console.log(`  ${c}  ${id}`);
if (failures.length) {
  console.error(`\nFAILED: ${failures.length} problem(s)`);
  for (const f of failures.slice(0, 40)) console.error(`  ${f}`);
  process.exit(1);
}
console.log('OK: no throws, no rule errors, every node has a description');

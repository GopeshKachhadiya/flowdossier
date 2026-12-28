import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, toMarkdown, bulkToMarkdown, findingsCsv } from '../site/assets/js/engine/index.js';
import { node, raw, chain, fake } from './helpers.mjs';
import { richRaw, bigRaw } from './fixtures.mjs';

const an = (input) => analyze(input).workflows[0];
const OPTS = { brandName: 'FlowDossier', siteUrl: 'https://example.test/', date: '28 December 2026' };

test('Markdown dossier has every section, in order', () => {
  const md = toMarkdown(an(richRaw()), OPTS);
  const heads = md.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3));
  assert.deepEqual(heads, ['Overview', 'Walkthrough', 'Setup checklist', 'Services and data', 'Findings', 'Runbook', 'Node reference']);
  assert.match(md, /^# Order intake and nightly summary: workflow handover\n/);
  assert.match(md, /\*\*Date:\*\* 28 December 2026/);
  assert.match(md, /### 1\. Starts at "New order" \(Webhook\)/);
  assert.match(md, /### 2\. Starts at "Nightly" \(Schedule Trigger\)/);
  assert.match(md, /1\. \*\*New order\*\* \(Webhook\):/);
  assert.match(md, /_If the check passes:_/);
  assert.doesNotMatch(md, /undefined|\[object Object\]/);
});

test('credit footer is on by default and off for Pro', () => {
  const a = an(richRaw());
  assert.match(toMarkdown(a, OPTS), /Generated with FlowDossier \(https:\/\/example\.test\/\)/);
  assert.doesNotMatch(toMarkdown(a, { ...OPTS, credit: false }), /Generated with FlowDossier/);
  assert.doesNotMatch(toMarkdown(a, {}), /Generated with/);
});

test('branding fields appear on the cover block', () => {
  const md = toMarkdown(an(richRaw()), { ...OPTS, credit: false, branding: { client: 'Brightlane', preparedBy: 'Studio North', agency: 'Studio North Ltd', confidentiality: 'Confidential: for Brightlane only' } });
  assert.match(md, /\*\*Prepared for:\*\* Brightlane/);
  assert.match(md, /\*\*Prepared by:\*\* Studio North/);
  assert.match(md, /Confidential: for Brightlane only/);
});

test('findings carry severity, why and fix; hard-coded secrets never reach the document', () => {
  const a = an(richRaw());
  const md = toMarkdown(a, OPTS);
  assert.match(md, /API key or token written into a node/);
  assert.match(md, /\*\*Why it matters:\*\*/);
  assert.match(md, /\*\*How to fix:\*\*/);
  assert.ok(!md.includes(fake.bearer()));
  const leaky = an(raw([node('Start', 'manualTrigger'),
    node('Call', 'httpRequest', { url: `https://api.acme.io/v1/items?api_key=${fake.hex()}&page=2` }),
    node('Msg', 'slack', { resource: 'message', operation: 'post', text: `token is ${fake.openai()}` }, { notes: `old key ${fake.slack()}` }),
    node('Agent', '@n8n/n8n-nodes-langchain.agent', { text: `Use key ${fake.openai()} to call` }),
  ], chain('Start', 'Call', 'Msg', 'Agent')));
  const all = toMarkdown(leaky, OPTS) + JSON.stringify([leaky.nodes, leaky.walkthrough, leaky.overview, leaky.setup, leaky.runbook, leaky.checks, leaky.inventory]) + findingsCsv([leaky]);
  for (const secret of [fake.hex(), fake.openai(), fake.slack()]) assert.ok(!all.includes(secret), `${secret.slice(0, 8)}… leaked`);
  assert.match(toMarkdown(leaky, OPTS), /\[secret hidden\]/);
});

test('Markdown table cells escape pipes and line breaks', () => {
  const a = an(raw([node('Start', 'manualTrigger'), node('A | B', 'set', {}, { notes: 'line one\nline two | three' })], chain('Start', 'A | B')));
  const md = toMarkdown(a, OPTS);
  const row = md.split('\n').find((l) => l.startsWith('| A'));
  assert.ok(row, 'node reference row exists');
  assert.match(row, /A \\\| B/);
  assert.equal(row.replace(/\\\|/g, '').split('|').length, 5, row);
});

test('bulk dossier has an index and one section per workflow', () => {
  const list = analyze([richRaw(), bigRaw(20), raw([node('Start', 'manualTrigger')])]).workflows;
  assert.equal(list.length, 3);
  const md = bulkToMarkdown(list, OPTS);
  assert.match(md, /^# Workflow handover dossier\n/);
  assert.match(md, /3 workflows in this dossier\./);
  assert.match(md, /\| 1 \| Order intake and nightly summary \|/);
  assert.deepEqual(md.split('\n').filter((l) => /^## \d+\. /.test(l)).map((l) => l.slice(3, 5)), ['1.', '2.', '3.']);
  assert.equal(md.split('\n').filter((l) => l.startsWith('# ')).length, 1, 'one top-level title');
  assert.equal((md.match(/Generated with FlowDossier/g) || []).length, 1);
});

test('a 150-node workflow exports', () => {
  const md = toMarkdown(an(bigRaw(150)), OPTS);
  assert.ok(md.length > 20000);
  assert.equal(md.split('\n').filter((l) => /^\| \d+\. /.test(l)).length, 149);
});

test('CSV: header, one row per finding, quoting, formula guard', () => {
  const a = an(richRaw());
  const csv = findingsCsv([a]);
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines[0], 'workflow,severity,check,title,nodes,why_it_matters,how_to_fix,evidence');
  assert.equal(lines.length, a.checks.findings.length + 1);
  assert.match(lines[1], /^Order intake and nightly summary,high,/);
  assert.ok(csv.endsWith('\r\n'));
  const evil = an(raw([node('Start', 'manualTrigger'), node('=HYPERLINK("http://x","y")', 'set', {}, { disabled: true })], chain('Start', '=HYPERLINK("http://x","y")'), { name: '=cmd|"/c calc"!A1, "quoted"' }));
  const out = findingsCsv([evil]);
  for (const line of out.trimEnd().split('\r\n').slice(1)) assert.match(line, /^"'=cmd/);
  assert.match(out, /""quoted""/);
  assert.equal(findingsCsv([]), 'workflow,severity,check,title,nodes,why_it_matters,how_to_fix,evidence\r\n');
});

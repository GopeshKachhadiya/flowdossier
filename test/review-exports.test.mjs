// Pre-launch review of the exported documents (CSV and Markdown). Fixtures are written here; no real workflow text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, toMarkdown, bulkToMarkdown, findingsCsv } from '../site/assets/js/engine/index.js';
import { node, raw } from './helpers.mjs';

const one = (r) => { const res = analyze(r); assert.ok(res.ok, res.errors.join(' ')); return res.workflows[0]; };
const hook = () => node('Hook', 'webhook', { path: 'p', httpMethod: 'POST' });

test('csv: a lone carriage return in a name cannot start a new row or a formula', () => {
  const a = one(raw([hook()], [], { name: 'Orders\r=1+1' }));
  assert.ok(a.checks.findings.length > 0);
  const csv = findingsCsv([a]);
  assert.ok(!/\r(?!\n)/.test(csv), 'bare carriage return left in the CSV');
  for (const line of csv.trimEnd().split('\r\n')) assert.ok(!/^[=+\-@]/.test(line), line);
});

test('markdown: line breaks in names cannot start headings or code fences', () => {
  const bad = 'Step\n# Hijack\n```';
  const a = one(raw([hook(), node(bad, 'set', {})], [['Hook', bad]], { name: 'Flow\n# Second title' }));
  for (const md of [toMarkdown(a), bulkToMarkdown([a, a])]) {
    const lines = md.split('\n');
    assert.equal(lines.filter((l) => /^# /.test(l)).length, 1, 'exactly one top heading');
    assert.ok(!lines.some((l) => l.startsWith('```')), 'no code fence opened by a name');
    assert.ok(!md.includes('\r'));
  }
});

test('markdown: workflow text cannot inject HTML, comments, links or images', () => {
  const bad = 'N <script>alert(1)</script> <img src=x onerror=alert(1)> <!-- c --> [x](javascript:alert(1)) ![p](http://t.test/p.png) <javascript:alert(1)>';
  const a = one(raw([hook(), node(bad, 'httpRequest', { url: 'http://example.com/<b>x</b>' })], [['Hook', bad]], { name: 'Flow <b>bold</b>' }));
  for (const md of [toMarkdown(a), bulkToMarkdown([a, a])]) {
    assert.ok(!/<[A-Za-z/!?]/.test(md), 'raw HTML left in the Markdown');
    assert.ok(!md.includes(']('), 'live link or image left in the Markdown');
  }
});

test('markdown: a backtick in one table cell cannot hide HTML from the escaping, and code spans are kept', () => {
  const a = one(raw([hook(), node('A ` <b>x</b>', 'set', {}), node('B ` c', 'set', {})], [['Hook', 'A ` <b>x</b>'], ['A ` <b>x</b>', 'B ` c']]));
  const md = toMarkdown(a);
  assert.ok(!md.includes('<b>'), 'raw HTML left after an unmatched backtick');
  const b = one(raw([hook(), node('Keep `<b>` here', 'set', {})], [['Hook', 'Keep `<b>` here']]));
  assert.ok(toMarkdown(b).includes('Keep `<b>` here'), 'code span changed');
});

test('annotate: running it on its own output replaces the notes instead of stacking them', async () => {
  const { annotate } = await import('../site/assets/js/engine/index.js');
  const mine = node('Dossier: overview', 'stickyNote', { content: 'my own note' });
  const r = raw([hook(), node('Step', 'set', {}), mine], [['Hook', 'Step']]);
  const first = annotate(r, one(r));
  const second = annotate(first.workflow, one(first.workflow));
  const stickies = (w) => w.nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote').map((n) => n.name).sort();
  assert.equal(second.added, first.added);
  assert.deepEqual(stickies(second.workflow), stickies(first.workflow));
  assert.ok(second.workflow.nodes.some((n) => n.parameters.content === 'my own note'), 'the builder\'s own note is kept');
  const names = second.workflow.nodes.map((n) => n.name);
  assert.equal(new Set(names).size, names.length);
});

test('markdown: a workflow with only sticky notes has no empty Node reference section', () => {
  const md = toMarkdown(one(raw([node('Note', 'stickyNote', { content: 'hi' })])), { brandName: 'FlowDossier' });
  const lines = md.split('\n');
  const next = lines.slice(lines.indexOf('## Node reference') + 1).find((l) => l !== '');
  assert.ok(next && next !== '---' && !next.startsWith('#'), `nothing under the heading: ${next}`);
});

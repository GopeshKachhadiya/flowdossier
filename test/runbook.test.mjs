import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../site/assets/js/engine/index.js';
import { node, raw, chain } from './helpers.mjs';
import { richRaw } from './fixtures.mjs';

const an = (input) => analyze(input).workflows[0];

test('overview: one sentence, how it starts, where it ends', () => {
  const a = an(richRaw());
  assert.match(a.overview.sentence, /^This workflow has 9 nodes and 2 triggers\./);
  assert.match(a.overview.sentence, /OpenAI and Slack/);
  assert.deepEqual(a.overview.starts.map((s) => s.node), ['New order', 'Nightly']);
  assert.deepEqual(a.overview.ends.map((e) => e.node).sort(), ['Reply ok', 'Reply unpaid', 'Summarise']);
  assert.deepEqual(a.overview.services, ['OpenAI', 'Slack']);
});

test('setup checklist lists credentials, URLs, schedule and activation in order', () => {
  const a = an(richRaw());
  const titles = a.setup.map((s) => s.title);
  assert.match(titles[0], /Create 3 credentials/);
  assert.ok(titles.some((t) => /incoming URLs/.test(t)));
  assert.ok(titles.some((t) => /schedule and timezone/.test(t)));
  assert.ok(titles.some((t) => /Unpin test data/.test(t)));
  assert.match(titles[titles.length - 1], /Test, then activate/);
  const creds = a.setup[0];
  assert.equal(creds.items.length, 3);
  assert.ok(creds.items.some((i) => /Slack API/.test(i) && /Tell the team/.test(i)));
  for (const s of a.setup) { assert.ok(s.title && Array.isArray(s.items)); assert.doesNotMatch(JSON.stringify(s), /undefined/); }
});

test('setup mentions environment variables, community nodes and sub-workflows when present', () => {
  const a = an(raw([
    node('Start', 'manualTrigger'),
    node('Call', 'httpRequest', { url: '={{ $env.API_BASE }}/v1' }),
    node('Widget', 'n8n-nodes-acme.widget'),
    node('Bill', 'executeWorkflow', { workflowId: { __rl: true, value: 'wf5', cachedResultName: 'Send invoice' } }),
  ], chain('Start', 'Call', 'Widget', 'Bill')));
  const text = JSON.stringify(a.setup);
  assert.match(text, /API_BASE/);
  assert.match(text, /n8n-nodes-acme/);
  assert.match(text, /Send invoice/);
});

test('runbook has the five sections with concrete, node-specific advice', () => {
  const a = an(richRaw());
  assert.deepEqual(a.runbook.map((s) => s.title), ['How it starts', 'When it fails', 'Common causes', 'Where to make common changes', 'Keeping it healthy']);
  for (const s of a.runbook) assert.ok(s.items.length >= 1, s.title);
  const text = JSON.stringify(a.runbook);
  assert.match(text, /An error workflow is set/);
  assert.match(text, /edit \\"Nightly\\"/);
  assert.match(text, /edit \\"Tell the team\\"/);
  assert.doesNotMatch(text, /undefined/);
});

test('a workflow without an error workflow is told so; an error handler is not', () => {
  const plain = an(raw([node('Hook', 'webhook', { path: 'x' }), node('A', 'set')], chain('Hook', 'A')));
  assert.match(JSON.stringify(plain.runbook), /No error workflow is set/);
  assert.ok(plain.setup.some((s) => /Set up failure alerts/.test(s.title)));
  const handler = an(raw([node('On error', 'errorTrigger'), node('Alert', 'slack')], chain('On error', 'Alert')));
  assert.ok(!handler.setup.some((s) => /Set up failure alerts/.test(s.title)));
  assert.ok(handler.setup.some((s) => /Point other workflows at this one/.test(s.title)));
});

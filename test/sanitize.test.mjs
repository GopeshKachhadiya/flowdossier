import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, stickyNode, uniqueName, canvasBounds } from '../site/assets/js/engine/sanitize.js';
import { parseInput } from '../site/assets/js/engine/parse.js';
import { analyze } from '../site/assets/js/engine/index.js';
import { node, raw, chain, fake } from './helpers.mjs';
import { richRaw } from './fixtures.mjs';

test('the share-safe copy drops credentials, pinned data, ids and secrets', () => {
  const input = richRaw();
  const before = JSON.stringify(input);
  const { workflow, changes, total } = sanitize(input, { credit: false });
  assert.equal(JSON.stringify(input), before, 'the original must not be changed');
  const text = JSON.stringify(workflow);
  for (const gone of [fake.bearer(), 'Shopdesk prod key', 'Brightlane Slack', 'OpenAI (client)', 'real.person@brightlane.io', 'maria.keller@brightlane.io', 'a'.repeat(64), 'Wf9xK2', 'ErrWf77', 'aaaa1111-2222-3333-4444-bbbbcccc0000', 'f0e1d2c3-0000-4000-8000-000000000001']) {
    assert.ok(!text.includes(gone), `still contains ${gone.slice(0, 12)}…`);
  }
  assert.deepEqual(workflow.pinData, {});
  assert.equal(workflow.meta && workflow.meta.instanceId, undefined);
  assert.equal(workflow.id, undefined);
  const fetch = workflow.nodes.find((n) => n.name === 'Fetch customer');
  assert.deepEqual(Object.keys(fetch.credentials), ['httpHeaderAuth']);
  assert.equal(fetch.credentials.httpHeaderAuth.id, undefined);
  assert.ok(fetch.credentials.httpHeaderAuth.name.length > 3);
  assert.match(JSON.stringify(fetch.parameters), /REPLACE_WITH_YOUR_/);
  assert.match(JSON.stringify(workflow.nodes.find((n) => n.name === 'Tell the team').parameters), /person@example\.com/);
  assert.deepEqual(workflow.tags, [{ name: 'client-brightlane' }]);
  assert.ok(total > 0);
  const kinds = changes.map((c) => c.kind);
  for (const k of ['credentials', 'pinData', 'meta', 'secrets', 'emails', 'webhookId', 'errorWorkflow']) assert.ok(kinds.includes(k), `change log has no ${k} entry`);
  for (const c of changes) assert.ok(c.text.length > 8 && c.count > 0);
});

test('structure survives: same nodes, same connections, still parses and analyses', () => {
  const input = richRaw();
  const { workflow } = sanitize(input, { credit: false });
  assert.deepEqual(workflow.nodes.map((n) => n.name), input.nodes.map((n) => n.name));
  assert.deepEqual(workflow.connections, input.connections);
  assert.equal(workflow.name, input.name);
  const r = analyze(JSON.stringify(workflow));
  assert.equal(r.ok, true);
  const ids = r.workflows[0].checks.findings.map((f) => f.id);
  for (const id of ['hardcoded-api-key', 'pinned-data', 'credential-ids-embedded', 'personal-data-literal']) assert.ok(!ids.includes(id), `${id} still fires on the sanitised copy`);
  const hook = workflow.nodes.find((n) => n.name === 'New order');
  assert.match(hook.webhookId, /^[0-9a-f-]{36}$/);
  assert.equal(hook.parameters.path, 'orders/new');
});

test('the credit note is opt-out and needs text', () => {
  const withNote = sanitize(richRaw(), { creditText: 'Sanitised with FlowDossier' });
  const added = withNote.workflow.nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote' && /Sanitised with FlowDossier/.test(n.parameters.content));
  assert.equal(added.length, 1);
  assert.ok(withNote.changes.some((c) => c.kind === 'credit'));
  assert.equal(new Set(withNote.workflow.nodes.map((n) => n.name)).size, withNote.workflow.nodes.length);
  const off = sanitize(richRaw(), { credit: false, creditText: 'Sanitised with FlowDossier' });
  assert.equal(off.workflow.nodes.length, richRaw().nodes.length);
  assert.ok(!off.changes.some((c) => c.kind === 'credit'));
  assert.equal(sanitize(richRaw(), {}).workflow.nodes.length, richRaw().nodes.length);
});

test('a clean workflow reports that nothing was found', () => {
  const clean = raw([node('Start', 'manualTrigger'), node('Shape', 'set', { v: '={{ $json.a }}' })], chain('Start', 'Shape'));
  const { changes, total, workflow } = sanitize(clean, { credit: false });
  assert.equal(total, 0);
  assert.equal(changes[0].kind, 'none');
  assert.equal(workflow.nodes.length, 2);
});

test('placeholders and expressions are left alone', () => {
  const input = raw([node('Call', 'httpRequest', { url: '={{ $env.API_BASE }}/v1', headerParameters: { parameters: [{ name: 'X-API-Key', value: 'YOUR_API_KEY' }, { name: 'Authorization', value: '=Bearer {{ $json.token }}' }] } })]);
  const { workflow } = sanitize(input, { credit: false });
  assert.deepEqual(workflow.nodes[0].parameters, input.nodes[0].parameters);
});

test('several credentials of one type get distinct neutral names', () => {
  const input = raw([
    node('A', 'slack', {}, { credentials: { slackApi: { id: '1', name: 'Client A Slack' } } }),
    node('B', 'slack', {}, { credentials: { slackApi: { id: '2', name: 'Client B Slack' } } }),
    node('C', 'slack', {}, { credentials: { slackApi: { id: '1', name: 'Client A Slack' } } }),
  ]);
  const { workflow } = sanitize(input, { credit: false });
  const [a, b, c] = workflow.nodes.map((n) => n.credentials.slackApi.name);
  assert.notEqual(a, b);
  assert.equal(a, c);
  assert.ok(!/Client/.test(a + b));
});

test('never throws on odd input', () => {
  for (const v of [null, undefined, 5, 'x', [], {}, { nodes: 'x' }, { nodes: [null, 5, { parameters: null, credentials: 'x' }] }]) {
    assert.doesNotThrow(() => sanitize(v, { creditText: 'x' }));
  }
});

test('helpers: sticky node shape, unique names, canvas bounds', () => {
  const s = stickyNode('Note', 'hello', [10, 20], 300, 200, 4);
  assert.equal(s.type, 'n8n-nodes-base.stickyNote');
  assert.deepEqual(s.position, [10, 20]);
  assert.equal(s.parameters.content, 'hello');
  assert.equal(s.parameters.width, 300);
  assert.ok(s.id && s.name === 'Note' && s.typeVersion >= 1);
  assert.equal(uniqueName([{ name: 'Note' }, { name: 'Note 2' }], 'Note'), 'Note 3');
  assert.equal(uniqueName([], 'Note'), 'Note');
  const b = canvasBounds([{ position: [0, 0] }, { position: [400, 300] }]);
  assert.ok(b.minX <= 0 && b.maxX >= 400 && b.minY <= 0 && b.maxY >= 300);
  assert.doesNotThrow(() => canvasBounds([]));
  void parseInput;
});

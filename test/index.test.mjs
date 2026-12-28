import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, analyzeWorkflow, parseInput } from '../site/assets/js/engine/index.js';
import { richRaw, bigRaw } from './fixtures.mjs';

test('analyze returns the whole dossier model', () => {
  const r = analyze(JSON.stringify(richRaw()));
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  const a = r.workflows[0];
  assert.equal(a.name, 'Order intake and nightly summary');
  for (const k of ['graph', 'descriptions', 'walkthrough', 'inventory', 'checks', 'overview', 'setup', 'runbook', 'nodes', 'stats']) assert.ok(a[k], k);
  assert.deepEqual(a.stats, { nodes: 9, stickies: 1, triggers: 2, flows: 2, connections: 7, credentials: 3, services: 2, specific: 9, generic: 0 });
  assert.equal(a.nodes.length, 9);
  const fetch = a.nodes.find((n) => n.name === 'Fetch customer');
  assert.deepEqual(fetch.place, { flow: 1, step: 3 });
  assert.ok(fetch.findings.includes('hardcoded-api-key'));
  assert.deepEqual(a.nodes.find((n) => n.name === 'Model').attachedTo, ['Summarise']);
});

test('every node gets a description', () => {
  for (const input of [richRaw(), bigRaw(150)]) {
    const a = analyze(input).workflows[0];
    for (const n of a.nodes) assert.ok(n.text && n.text.length > 5, n.name);
    assert.equal(a.stats.specific + a.stats.generic, a.nodes.length);
  }
});

test('array and wrapped exports give one analysis per workflow', () => {
  assert.equal(analyze([richRaw(), bigRaw(10)]).workflows.length, 2);
  assert.equal(analyze({ data: [richRaw(), bigRaw(10), bigRaw(5)] }).workflows.length, 3);
});

test('never throws: garbage in, readable error out', () => {
  const inputs = ['', '   ', 'not json', '{', '[]', '{}', 'null', '42', '"text"', '{"nodes":[]}', '{"nodes":"x"}', '{"nodes":[1,2,3]}', '[1,2,3]',
    '{"nodes":[{"name":null,"type":null,"parameters":"x","position":"y"}],"connections":[]}', '{"nodes":[{}],"connections":{"a":{"main":[[{"node":null}]]}}}',
    '<html><body>Not found</body></html>', null, undefined, 42, {}, [], { nodes: null }, { nodes: [null] }];
  for (const input of inputs) {
    let r;
    assert.doesNotThrow(() => { r = analyze(input); }, String(input));
    assert.equal(typeof r.ok, 'boolean');
    if (!r.ok) { assert.ok(r.errors.length >= 1); assert.ok(r.errors.every((e) => typeof e === 'string' && e.length > 10)); }
    else for (const a of r.workflows) assert.ok(Array.isArray(a.nodes));
  }
});

test('analyzeWorkflow is deterministic', () => {
  const w = parseInput(richRaw()).workflows[0];
  const pick = (a) => JSON.stringify([a.nodes, a.walkthrough, a.overview, a.setup, a.runbook, a.checks.findings]);
  assert.equal(pick(analyzeWorkflow(w)), pick(analyzeWorkflow(parseInput(richRaw()).workflows[0])));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInput } from '../site/assets/js/engine/parse.js';
import { node, raw } from './helpers.mjs';

const one = () => raw([node('Start', 'manualTrigger'), node('Do', 'set')], [['Start', 'Do']]);

test('single workflow object', () => {
  const r = parseInput(JSON.stringify(one()));
  assert.equal(r.ok, true);
  assert.equal(r.workflows.length, 1);
  assert.equal(r.workflows[0].nodes.length, 2);
  assert.equal(r.workflows[0].name, 'Test workflow');
  assert.equal(r.workflows[0].active, true);
});

test('already parsed objects are accepted', () => {
  assert.equal(parseInput(one()).ok, true);
});

test('array of workflows', () => {
  const r = parseInput(JSON.stringify([one(), { ...one(), name: 'Second' }]));
  assert.equal(r.workflows.length, 2);
  assert.equal(r.workflows[1].name, 'Second');
});

test('{ data: [...] } and { data: {...} } wrappers', () => {
  assert.equal(parseInput({ data: [one(), one(), one()] }).workflows.length, 3);
  assert.equal(parseInput({ data: one() }).workflows.length, 1);
});

test('{ workflow: {...} } wrapper and nested template shape', () => {
  assert.equal(parseInput({ workflow: one() }).workflows.length, 1);
  // a wrapper that carries its own "nodes" metadata list must not be mistaken for the workflow
  const t = parseInput({ workflow: { name: 'Outer name', nodes: [{ id: 1, displayName: 'X' }], workflow: { nodes: one().nodes, connections: one().connections } } });
  assert.equal(t.ok, true);
  assert.equal(t.workflows[0].nodes.length, 2);
  assert.equal(t.workflows[0].nodes[0].type, 'n8n-nodes-base.manualTrigger');
  assert.equal(t.workflows[0].name, 'Outer name');
});

test('byte order mark is ignored', () => {
  assert.equal(parseInput('\ufeff' + JSON.stringify(one())).ok, true);
});

test('tolerates missing fields', () => {
  const r = parseInput({ nodes: [{}, { name: 'B' }, 'junk', null, { name: 'C', type: 'n8n-nodes-base.set', position: { x: 5, y: 6 }, parameters: 'bad', credentials: 3 }] });
  assert.equal(r.ok, true);
  const w = r.workflows[0];
  assert.equal(w.nodes.length, 3);
  assert.equal(w.nodes[0].type, 'unknown');
  assert.match(w.nodes[0].name, /Unnamed node/);
  assert.deepEqual(w.nodes[2].position, [5, 6]);
  assert.deepEqual(w.nodes[2].parameters, {});
  assert.deepEqual(w.nodes[2].credentials, {});
  assert.deepEqual(w.connections, {});
  assert.deepEqual(w.settings, {});
  assert.equal(w.active, undefined);
  assert.equal(w.hasName, false);
  assert.match(w.name, /Untitled/);
  assert.ok(r.warnings.length >= 2);
});

test('readable errors, never throws', () => {
  const cases = ['', '   ', 'hello', '{"nodes": [', '42', 'null', '"text"', '{}', '[]', '{"nodes": []}', '{"nodes": "x"}', '[1,2,3]'];
  for (const c of cases) {
    const r = parseInput(c);
    assert.equal(r.ok, false, `expected failure for ${JSON.stringify(c)}`);
    assert.equal(r.workflows.length, 0);
    assert.ok(r.errors.length >= 1 && r.errors[0].length > 20, `readable error for ${JSON.stringify(c)}`);
  }
  for (const v of [undefined, null, 5, true, () => 1, Symbol('x')]) assert.equal(parseInput(v).ok, false);
});

test('a cut-off file reports where it broke', () => {
  const text = JSON.stringify(one(), null, 2).slice(0, 120);
  assert.match(parseInput(text).errors[0], /could not be read|cut off/i);
});

test('empty workflows in an array are skipped with a warning', () => {
  const r = parseInput([one(), { nodes: [], connections: {} }]);
  assert.equal(r.workflows.length, 1);
  assert.ok(r.warnings.some((w) => /skipped/.test(w)));
});

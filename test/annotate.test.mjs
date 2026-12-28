import test from 'node:test';
import assert from 'node:assert/strict';
import { annotate } from '../site/assets/js/engine/annotate.js';
import { analyze } from '../site/assets/js/engine/index.js';
import { richRaw, bigRaw } from './fixtures.mjs';

const STICKY = 'n8n-nodes-base.stickyNote';
const run = (input) => { const a = analyze(input).workflows[0]; return { a, out: annotate(input, a) }; };

test('adds only sticky notes and leaves everything else untouched', () => {
  const input = richRaw();
  const before = JSON.stringify(input);
  const { out } = run(input);
  assert.equal(JSON.stringify(input), before, 'the original must not be changed');
  assert.ok(out.added >= 3, `added ${out.added}`);
  assert.equal(out.workflow.nodes.length, input.nodes.length + out.added);
  const kept = out.workflow.nodes.filter((n) => input.nodes.some((o) => o.id === n.id));
  assert.deepEqual(kept, input.nodes);
  assert.deepEqual(out.workflow.connections, input.connections);
  const added = out.workflow.nodes.filter((n) => !input.nodes.some((o) => o.id === n.id));
  for (const n of added) assert.equal(n.type, STICKY);
});

test('the notes are valid for import: unique names and ids, numeric positions and sizes', () => {
  const { out } = run(richRaw());
  const names = out.workflow.nodes.map((n) => n.name);
  const ids = out.workflow.nodes.map((n) => n.id);
  assert.equal(new Set(names).size, names.length);
  assert.equal(new Set(ids).size, ids.length);
  for (const n of out.workflow.nodes.filter((x) => x.type === STICKY)) {
    assert.ok(Array.isArray(n.position) && n.position.length === 2 && n.position.every(Number.isFinite), n.name);
    assert.ok(Number.isFinite(n.parameters.width) && n.parameters.width >= 150, n.name);
    assert.ok(Number.isFinite(n.parameters.height) && n.parameters.height >= 80, n.name);
    assert.equal(typeof n.parameters.content, 'string');
    assert.ok(n.parameters.content.length > 10);
    assert.ok(n.typeVersion >= 1);
  }
  assert.equal(analyze(JSON.stringify(out.workflow)).ok, true);
});

test('there is an overview note, one note per flow and a setup note', () => {
  const { a, out } = run(richRaw());
  const added = out.workflow.nodes.filter((n) => n.type === STICKY && n.name !== 'Section note');
  const text = added.map((n) => n.parameters.content);
  assert.equal(text.filter((c) => c.startsWith('# Order intake and nightly summary')).length, 1, 'one overview note that names the workflow');
  assert.equal(text.filter((c) => /^## \d+\. Starts at/.test(c)).length, a.walkthrough.length, 'one note per flow');
  assert.equal(text.filter((c) => c.startsWith('## Setup')).length, 1);
  assert.ok(!text.join('\n').includes('undefined'));
  assert.ok(text.every((c) => c.length < 2500), 'notes stay short enough to read on the canvas');
});

test('added notes do not cover the existing nodes', () => {
  const input = richRaw();
  const { out } = run(input);
  const added = out.workflow.nodes.filter((n) => n.type === STICKY && n.name !== 'Section note');
  const work = input.nodes.filter((n) => n.type !== STICKY);
  for (const s of added) {
    const [x, y] = s.position;
    const covered = work.filter((n) => n.position[0] >= x && n.position[0] <= x + s.parameters.width && n.position[1] >= y && n.position[1] <= y + s.parameters.height);
    assert.deepEqual(covered.map((n) => n.name), [], `${s.name} covers nodes`);
  }
});

test('works on a 150-node workflow and on one with no positions', () => {
  const big = bigRaw(150);
  assert.ok(run(big).out.added >= 2);
  const bare = { name: 'Bare', nodes: [{ name: 'A', type: 'n8n-nodes-base.manualTrigger' }, { name: 'B', type: 'n8n-nodes-base.set' }], connections: { A: { main: [[{ node: 'B', type: 'main', index: 0 }]] } } };
  const { out } = run(bare);
  assert.ok(out.added >= 1);
  for (const n of out.workflow.nodes.filter((x) => x.type === STICKY)) assert.ok(n.position.every(Number.isFinite));
});

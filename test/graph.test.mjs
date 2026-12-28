import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGraph, outputLabel, opWords, conditionText } from '../site/assets/js/engine/graph.js';
import { node, wf, chain, L } from './helpers.mjs';

test('nodes, edges, triggers and execution order', () => {
  const w = wf([node('Hook', 'webhook'), node('A', 'set'), node('B', 'httpRequest'), node('Note', 'stickyNote', { content: 'hi' })], chain('Hook', 'A', 'B'));
  const g = buildGraph(w);
  assert.equal(g.work.length, 3);
  assert.equal(g.stickies.length, 1);
  assert.deepEqual(g.triggers, ['Hook']);
  assert.equal(g.edges.length, 2);
  assert.equal(g.flows.length, 1);
  assert.equal(g.flows[0].entry, 'Hook');
  assert.equal(g.flows[0].kind, 'trigger');
  assert.deepEqual(g.flows[0].order, ['Hook', 'A', 'B']);
  assert.deepEqual(g.orphans, []);
  assert.deepEqual(g.unreachable, []);
});

test('one flow per trigger', () => {
  const w = wf([node('Hook', 'webhook'), node('Cron', 'scheduleTrigger'), node('A', 'set'), node('B', 'set')], [['Hook', 'A'], ['Cron', 'B']]);
  const g = buildGraph(w);
  assert.equal(g.flows.length, 2);
  assert.deepEqual(g.flows.map((f) => f.entry).sort(), ['Cron', 'Hook']);
});

test('branches: If, Switch and Merge', () => {
  const w = wf([
    node('Start', 'manualTrigger'), node('Check', 'if'), node('Yes', 'set'), node('No', 'set'), node('Join', 'merge'),
  ], [['Start', 'Check'], ['Check', 'Yes', { out: 0 }], ['Check', 'No', { out: 1 }], ['Yes', 'Join', { in: 0 }], ['No', 'Join', { in: 1 }]]);
  const g = buildGraph(w);
  const br = g.branches.find((b) => b.node === 'Check');
  assert.ok(br);
  assert.equal(br.kind, 'if');
  assert.equal(br.outputs.length, 2);
  assert.deepEqual(br.outputs[0].targets, ['Yes']);
  assert.deepEqual(br.outputs[1].targets, ['No']);
  assert.ok(g.branches.some((b) => b.node === 'Join' && b.kind === 'merge'));
});

test('AI sub-nodes attach to their root and are not steps', () => {
  const w = wf([
    node('Chat', L + 'chatTrigger'), node('Agent', L + 'agent'), node('Model', L + 'lmChatOpenAi'), node('Memory', L + 'memoryBufferWindow'), node('Search', L + 'toolWikipedia'),
  ], [['Chat', 'Agent'], ['Model', 'Agent', { type: 'ai_languageModel' }], ['Memory', 'Agent', { type: 'ai_memory' }], ['Search', 'Agent', { type: 'ai_tool' }]]);
  const g = buildGraph(w);
  assert.deepEqual(g.flows[0].order, ['Chat', 'Agent']);
  assert.equal(g.isSubNode('Model'), true);
  assert.equal(g.isSubNode('Agent'), false);
  assert.deepEqual(g.attachedTo.get('Model'), ['Agent']);
  assert.deepEqual(g.attachments.get('Agent').map((a) => a.type).sort(), ['ai_languageModel', 'ai_memory', 'ai_tool']);
  assert.deepEqual(g.orphans, []);
  assert.deepEqual(g.unreachable, []);
  assert.ok(g.flows[0].subNodes.includes('Search'));
});

test('loops: SplitInBatches closed and not closed', () => {
  // typeVersion 3: output 0 = done, output 1 = loop. Older versions are the other way round.
  const closed = buildGraph(wf([node('Start', 'manualTrigger'), node('Loop', 'splitInBatches', { batchSize: 5 }, { typeVersion: 3 }), node('Work', 'set'), node('Done', 'set')],
    [['Start', 'Loop'], ['Loop', 'Done', { out: 0 }], ['Loop', 'Work', { out: 1 }], ['Work', 'Loop']]));
  const old = buildGraph(wf([node('Start', 'manualTrigger'), node('Loop', 'splitInBatches', {}, { typeVersion: 1 }), node('Work', 'set'), node('Done', 'set')],
    [['Start', 'Loop'], ['Loop', 'Work', { out: 0 }], ['Loop', 'Done', { out: 1 }], ['Work', 'Loop']]));
  assert.deepEqual(old.loops[0].loopTargets, ['Work']);
  assert.deepEqual(old.loops[0].doneTargets, ['Done']);
  assert.equal(closed.loops.length, 1);
  assert.equal(closed.loops[0].closed, true);
  assert.deepEqual(closed.loops[0].loopTargets, ['Work']);
  assert.deepEqual(closed.loops[0].doneTargets, ['Done']);
  assert.ok(closed.cycles.length >= 1 && closed.cycles[0].hasBatch && closed.cycles[0].hasExit);

  const open = buildGraph(wf([node('Start', 'manualTrigger'), node('Loop', 'splitInBatches', {}, { typeVersion: 3 }), node('Work', 'set')], [['Start', 'Loop'], ['Loop', 'Work', { out: 1 }]]));
  assert.equal(open.loops[0].closed, false);
});

test('a cycle with no condition has no exit', () => {
  const g = buildGraph(wf([node('Start', 'manualTrigger'), node('A', 'set'), node('B', 'httpRequest')], [['Start', 'A'], ['A', 'B'], ['B', 'A']]));
  assert.equal(g.cycles.length, 1);
  assert.equal(g.cycles[0].hasExit, false);
});

test('orphans, unreachable nodes, duplicates and dangling connections', () => {
  const w = wf([node('Start', 'manualTrigger'), node('A', 'set'), node('Alone', 'set'), node('X', 'set'), node('Y', 'set'), node('A', 'set')],
    [['Start', 'A'], ['X', 'Y'], ['A', 'Ghost'], ['Phantom', 'A']]);
  const g = buildGraph(w);
  assert.deepEqual(g.orphans, ['Alone']);
  assert.deepEqual(g.unreachable.sort(), ['X', 'Y']);
  assert.deepEqual(g.duplicates, ['A']);
  assert.equal(g.dangling.length, 2);
  assert.deepEqual(g.dangling.map((d) => d.missing).sort(), ['Ghost', 'Phantom']);
});

test('sticky notes know which nodes they cover', () => {
  const nodes = [node('Start', 'manualTrigger'), node('Far', 'set'), node('Note', 'stickyNote', { content: '## Intake\nReads the form', width: 400, height: 300 })];
  nodes[0].position = [100, 100]; nodes[1].position = [2000, 2000]; nodes[2].position = [40, 40];
  const g = buildGraph(wf(nodes, [['Start', 'Far']]));
  assert.deepEqual(g.stickies[0].covers, ['Start']);
  assert.equal(g.stickies[0].title, 'Intake');
  assert.equal(g.stickies[0].width, 400);
});

test('a workflow with no trigger still gets a flow from its first node', () => {
  const g = buildGraph(wf([node('A', 'set'), node('B', 'set')], [['A', 'B']]));
  assert.deepEqual(g.triggers, []);
  assert.equal(g.flows.length, 1);
  assert.equal(g.flows[0].entry, 'A');
  assert.notEqual(g.flows[0].kind, 'trigger');
});

test('output labels and condition wording', () => {
  assert.equal(outputLabel({ type: 'n8n-nodes-base.if', parameters: {} }, 0, 2), 'true');
  assert.equal(outputLabel({ type: 'n8n-nodes-base.if', parameters: {} }, 1, 2), 'false');
  assert.equal(opWords('notEquals'), 'does not equal');
  assert.equal(opWords('somethingNew'), 'something new');
  assert.equal(conditionText({ leftValue: '={{ $json.ok }}', rightValue: false, operator: { type: 'boolean', operation: 'true', singleValue: true } }), 'the expression `{{ $json.ok }}` is true');
  assert.match(conditionText({ leftValue: '={{ $json.n }}', rightValue: 5, operator: { type: 'number', operation: 'gt' } }), /is greater than 5$/);
});

test('never throws on broken connection shapes', () => {
  const w = wf([node('A', 'set'), node('B', 'set')]);
  for (const c of [null, 'x', { A: null }, { A: { main: 'x' } }, { A: { main: [null, 'x', [null, {}, { node: 5 }]] } }, { A: { main: [[{ node: 'B' }]] } }]) {
    w.connections = c && typeof c === 'object' ? c : {};
    assert.doesNotThrow(() => buildGraph(w));
  }
});

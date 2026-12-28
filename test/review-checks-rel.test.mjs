// Review fixes for the reliability and structure rules. Fixtures are written by hand.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../site/assets/js/engine/checks.js';
import { node, wf, chain, L } from './helpers.mjs';

const ids = (w) => runChecks(w).findings.map((f) => f.id);
const finding = (w, id) => runChecks(w).findings.find((f) => f.id === id);

test('sub-workflow-dependency: a call to {{ $workflow.id }} is this same workflow, not a dependency', () => {
  const self = { __rl: true, mode: 'id', value: '={{ $workflow.id }}' };
  const w = wf([
    node('Chat', L + 'chatTrigger'), node('Agent', L + 'agent'),
    node('Lookup tool', L + 'toolWorkflow', { workflowId: self }, { typeVersion: 2.2 }),
    node('When called', 'executeWorkflowTrigger'), node('Run self', 'executeWorkflow', { source: 'database', workflowId: self }, { typeVersion: 1.3 }),
    node('Done', 'set'),
  ], [['Chat', 'Agent'], ['Lookup tool', 'Agent', { type: 'ai_tool' }], ['When called', 'Run self'], ['Run self', 'Done']]);
  assert.ok(!ids(w).includes('sub-workflow-dependency'));
});

test('sub-workflow-dependency: other expressions and fixed ids are still reported', () => {
  const w = wf([
    node('Start', 'manualTrigger'),
    node('Pick', 'executeWorkflow', { workflowId: { __rl: true, mode: 'id', value: '={{ $json.workflowId }}' } }),
    node('Fixed', 'executeWorkflow', { workflowId: { __rl: true, mode: 'id', value: '={{ $workflow.id }}' } }),
    node('Other', 'executeWorkflow', { workflowId: { __rl: true, mode: 'list', value: 'wf123', cachedResultName: 'Send invoice' } }),
  ], chain('Start', 'Pick', 'Fixed', 'Other'));
  assert.deepEqual(finding(w, 'sub-workflow-dependency').nodes, ['Pick', 'Other']);
});

const cron = (expression) => wf([node('Cron rule', 'scheduleTrigger', { rule: { interval: [{ field: 'cronExpression', expression }] } }, { typeVersion: 1.2 }), node('A', 'set')], chain('Cron rule', 'A'));

test('schedule-no-timezone: a cron rule that only repeats every few minutes or every hour is quiet', () => {
  for (const e of ['*/5 * * * *', '0 * * * *', '*/30 * * * * *', '0 */10 * * * *']) assert.ok(!ids(cron(e)).includes('schedule-no-timezone'), e);
});

test('schedule-no-timezone: a cron rule tied to an hour or a day is still reported', () => {
  for (const e of ['0 10 * * *', '10 0 * * *', '0 0 10 * * *', '*/5 9-17 * * *', '0 * * * 1', '0 * 1 * *']) assert.ok(ids(cron(e)).includes('schedule-no-timezone'), e);
});

const waitFlow = (waitParams) => wf([
  node('Hook', 'webhook', { path: 'approve', authentication: 'headerAuth' }), node('Ask approver', 'set'),
  node('Wait for approval', 'wait', waitParams, { typeVersion: 1.1 }), node('Answer approver', 'respondToWebhook'),
], chain('Hook', 'Ask approver', 'Wait for approval', 'Answer approver'));

test('respond-node-unused: a Respond to Webhook that answers a Wait node resuming on a webhook is in use', () => {
  assert.ok(!ids(waitFlow({ resume: 'webhook', responseMode: 'responseNode', limitWaitTime: true })).includes('respond-node-unused'));
});

test('respond-node-unused: still reported when neither the Webhook nor a Wait uses the response node', () => {
  assert.deepEqual(finding(waitFlow({ resume: 'webhook', limitWaitTime: true }), 'respond-node-unused').nodes, ['Answer approver']);
  assert.deepEqual(finding(waitFlow({ amount: 5 }), 'respond-node-unused').nodes, ['Answer approver']);
});

test('default-node-name: a default label followed by a spaced number is a chosen name, only n8n\'s own "Label1" numbering is reported', () => {
  const w = wf([
    node('Start', 'manualTrigger'), node('Wait 30', 'wait', { amount: 30 }, { typeVersion: 1.1 }), node('Limit 10', 'limit'), node('Filter 2024', 'filter'),
    node('Merge1', 'merge'), node('Wait2', 'wait', { amount: 5 }, { typeVersion: 1.1 }),
  ], chain('Start', 'Wait 30', 'Limit 10', 'Filter 2024', 'Merge1', 'Wait2'));
  assert.deepEqual(finding(w, 'default-node-name').nodes, ['Merge1', 'Wait2']);
});

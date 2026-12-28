import test from 'node:test';
import assert from 'node:assert/strict';
import { nodeInfo, isTriggerType, isStickyType, toolBase, catalogSize, CATEGORY_LABELS } from '../site/assets/js/engine/catalog.js';

test('known nodes carry label, category and service', () => {
  const slack = nodeInfo('n8n-nodes-base.slack');
  assert.equal(slack.known, true);
  assert.equal(slack.label, 'Slack');
  assert.equal(slack.service, 'Slack');
  assert.equal(nodeInfo('n8n-nodes-base.webhook').category, 'trigger');
  assert.equal(nodeInfo('@n8n/n8n-nodes-langchain.agent').category, 'ai');
  assert.ok(catalogSize >= 200);
  for (const c of ['trigger', 'logic', 'data', 'code', 'flow', 'action', 'ai', 'note']) assert.ok(CATEGORY_LABELS[c]);
});

test('tool variants resolve to their base node', () => {
  assert.equal(toolBase('slackTool'), 'slack');
  assert.equal(toolBase('telegramHitlTool'), 'telegram');
  const t = nodeInfo('n8n-nodes-base.gmailTool');
  assert.equal(t.asTool, true);
  assert.equal(t.category, 'ai');
  assert.match(t.label, /Tool$/);
});

test('unknown and community nodes get a readable label', () => {
  const u = nodeInfo('n8n-nodes-acme.superWidget');
  assert.equal(u.known, false);
  assert.equal(u.label, 'Super Widget');
  assert.equal(nodeInfo('n8n-nodes-acme.acmeTrigger').category, 'trigger');
  assert.doesNotThrow(() => nodeInfo(''));
  assert.doesNotThrow(() => nodeInfo(undefined));
});

test('trigger and sticky detection', () => {
  assert.equal(isTriggerType('n8n-nodes-base.webhook'), true);
  assert.equal(isTriggerType('n8n-nodes-base.gmailTrigger'), true);
  assert.equal(isTriggerType('n8n-nodes-base.gmail'), false);
  assert.equal(isTriggerType('n8n-nodes-base.gmailTool'), false);
  assert.equal(isStickyType('n8n-nodes-base.stickyNote'), true);
  assert.equal(isStickyType('n8n-nodes-base.set'), false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInventory, credentialLabel, isModelNode } from '../site/assets/js/engine/inventory.js';
import { buildGraph } from '../site/assets/js/engine/graph.js';
import { node, wf, L } from './helpers.mjs';

const inv = (w) => buildInventory(w, buildGraph(w));

test('credentials are grouped by type and name', () => {
  const cred = { slackApi: { id: '7', name: 'Acme Slack' } };
  const i = inv(wf([node('A', 'slack', {}, { credentials: cred }), node('B', 'slack', {}, { credentials: cred }), node('C', 'gmail', {}, { credentials: { gmailOAuth2: { id: '9', name: 'Ops mailbox' } } })]));
  assert.equal(i.credentials.length, 2);
  const slack = i.credentials.find((c) => c.type === 'slackApi');
  assert.deepEqual(slack.nodes, ['A', 'B']);
  assert.equal(slack.name, 'Acme Slack');
  assert.equal(slack.id, '7');
  assert.equal(credentialLabel('gmailOAuth2'), 'Gmail OAuth2');
  assert.equal(credentialLabel('slackApi'), 'Slack API');
});

test('environment and n8n variables', () => {
  const i = inv(wf([
    node('A', 'httpRequest', { url: '={{ $env.API_BASE }}/v1', token: "={{ $env['API_TOKEN'] }}" }),
    node('B', 'set', { v: '={{ $vars.region }}' }),
    node('C', 'code', { jsCode: 'return process.env.NODE_REGION;' }),
  ]));
  assert.deepEqual(i.envVars.map((e) => e.name), ['API_BASE', 'API_TOKEN', 'NODE_REGION']);
  assert.deepEqual(i.vars.map((e) => e.name), ['region']);
  assert.deepEqual(i.envVars[0].nodes, ['A']);
});

test('community nodes', () => {
  const i = inv(wf([node('A', 'n8n-nodes-acme.widget'), node('B', '@acme/n8n-nodes-acme.gadget'), node('C', 'set'), node('D', L + 'agent')]));
  assert.deepEqual(i.communityNodes.map((c) => c.package).sort(), ['@acme/n8n-nodes-acme', 'n8n-nodes-acme']);
});

test('sub-workflows', () => {
  const i = inv(wf([
    node('Call fixed', 'executeWorkflow', { workflowId: { __rl: true, value: 'wf123', cachedResultName: 'Send invoice' } }),
    node('Call dynamic', 'executeWorkflow', { workflowId: '={{ $json.target }}' }),
    node('Inline', 'executeWorkflow', { source: 'parameter', workflowJson: '{}' }),
    node('As tool', L + 'toolWorkflow', { workflowId: 'wf9' }),
  ]));
  assert.equal(i.subWorkflows.length, 4);
  assert.equal(i.subWorkflows[0].name, 'Send invoice');
  assert.equal(i.subWorkflows[0].id, 'wf123');
  assert.equal(i.subWorkflows[1].dynamic, true);
  assert.equal(i.subWorkflows[2].inline, true);
  assert.equal(i.subWorkflows[3].asTool, true);
});

test('webhooks: path, methods and authentication', () => {
  const i = inv(wf([
    node('Hook', 'webhook', { path: '/orders/new', httpMethod: 'POST', authentication: 'headerAuth', responseMode: 'responseNode' }),
    node('Open', 'webhook', { path: 'ping' }),
    node('Form', 'formTrigger', { path: 'signup' }),
    node('Chat', L + 'chatTrigger', { public: true }, { webhookId: 'abc-123' }),
  ]));
  assert.equal(i.webhooks.length, 4);
  const [hook, open, form, chat] = i.webhooks;
  assert.equal(hook.path, 'orders/new');
  assert.equal(hook.productionPath, '/webhook/orders/new');
  assert.deepEqual(hook.methods, ['POST']);
  assert.equal(hook.authLabel, 'Header secret');
  assert.equal(hook.responseMode, 'responseNode');
  assert.deepEqual(open.methods, ['GET']);
  assert.equal(open.auth, 'none');
  assert.equal(form.productionPath, '/form/signup');
  assert.equal(chat.public, true);
  assert.equal(chat.productionPath, '/webhook/abc-123/chat');
});

test('schedules and timezone', () => {
  const i = inv(wf([node('Every morning', 'scheduleTrigger', { rule: { interval: [{ field: 'days', triggerAtHour: 8 }] } })], [], { settings: { timezone: 'Europe/Berlin', errorWorkflow: 'wf77' } }));
  assert.equal(i.schedules.length, 1);
  assert.match(i.schedules[0].words[0], /08:00/);
  assert.equal(i.timezone, 'Europe/Berlin');
  assert.equal(i.errorWorkflow, 'wf77');
});

test('external hosts from URLs and from service nodes', () => {
  const i = inv(wf([
    node('Call', 'httpRequest', { url: 'https://api.acme.io/v2/orders' }),
    node('Old', 'httpRequest', { url: 'http://legacy.acme.io/soap' }),
    node('Local', 'httpRequest', { url: 'http://localhost:8080/health' }),
    node('Post', 'slack', {}),
    node('Docs', 'set', { link: 'https://docs.n8n.io/workflows/' }),
    node('Site', 'set', { link: 'https://n8n.io/pricing' }),
  ]));
  const hosts = Object.fromEntries(i.hosts.map((h) => [h.host, h]));
  assert.ok(hosts['api.acme.io']);
  assert.equal(hosts['api.acme.io'].insecure, false);
  assert.equal(hosts['legacy.acme.io'].insecure, true);
  assert.equal(hosts['localhost'].insecure, false);
  assert.equal(hosts['slack.com'].via, 'service');
  assert.equal(hosts['docs.n8n.io'], undefined);
  assert.equal(hosts['n8n.io'], undefined);
  assert.ok(i.services.some((s) => s.service === 'Slack'));
});

test('AI models with provider, model, limit and the node they serve', () => {
  const w = wf([
    node('Agent', L + 'agent'),
    node('Model', L + 'lmChatOpenAi', { model: { __rl: true, value: 'gpt-4o-mini', cachedResultName: 'gpt-4o-mini' }, options: { maxTokens: 800 } }),
    node('Dyn', L + 'lmChatAnthropic', { model: '={{ $json.model }}' }),
  ], [['Model', 'Agent', { type: 'ai_languageModel' }]]);
  const i = inv(w);
  assert.equal(i.aiModels.length, 2);
  assert.equal(i.aiModels[0].model, 'gpt-4o-mini');
  assert.equal(i.aiModels[0].maxTokens, '800');
  assert.deepEqual(i.aiModels[0].usedBy, ['Agent']);
  assert.equal(i.aiModels[1].model, 'set by an expression');
  assert.equal(isModelNode({ type: L + 'lmChatOpenAi' }), true);
  assert.equal(isModelNode({ type: 'n8n-nodes-base.set' }), false);
});

test('pinned data flag and an empty workflow', () => {
  assert.equal(inv(wf([node('A', 'set')], [], { pinData: { A: [{ json: { a: 1 } }] } })).hasPinData, true);
  const i = inv(wf([node('A', 'set')]));
  assert.equal(i.hasPinData, false);
  for (const k of ['credentials', 'envVars', 'vars', 'communityNodes', 'subWorkflows', 'webhooks', 'schedules', 'hosts', 'aiModels']) assert.deepEqual(i[k], []);
});

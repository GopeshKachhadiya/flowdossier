import test from 'node:test';
import assert from 'node:assert/strict';
import { describeNode, describeAll, buildWalkthrough, SPECIFIC_TYPES } from '../site/assets/js/engine/describe.js';
import { buildGraph } from '../site/assets/js/engine/graph.js';
import { parseInput } from '../site/assets/js/engine/parse.js';
import { node, wf, L } from './helpers.mjs';
import { richRaw, bigRaw } from './fixtures.mjs';

const one = (n) => { const w = wf([n]); return describeNode(w.nodes[0], { wf: w, graph: buildGraph(w) }); };

const COMMON = [
  'webhook', 'scheduleTrigger', 'manualTrigger', 'formTrigger', 'emailReadImap', 'errorTrigger', 'executeWorkflowTrigger', 'cron',
  'httpRequest', 'set', 'if', 'switch', 'merge', 'filter', 'code', 'function', 'splitInBatches', 'wait', 'noOp', 'stopAndError',
  'respondToWebhook', 'executeWorkflow', 'executeCommand', 'dateTime', 'crypto', 'html', 'xml', 'markdown', 'itemLists', 'splitOut',
  'aggregate', 'sort', 'limit', 'removeDuplicates', 'summarize', 'compareDatasets', 'renameKeys', 'extractFromFile', 'convertToFile', 'readWriteFile',
  'slack', 'gmail', 'googleSheets', 'googleDrive', 'googleCalendar', 'notion', 'airtable', 'telegram', 'discord', 'hubspot',
  'postgres', 'mySql', 'mongoDb', 'redis', 'supabase', 'stripe', 'github', 'jira', 'trello', 'asana',
  'emailSend', 'microsoftOutlook', 'microsoftTeams', 'twilio', 'salesforce', 'pipedrive', 'mailchimp', 'shopify', 'wooCommerce', 'awsS3',
  'rssFeedRead', 'ftp', 'ssh', 'graphql', 'openAi', 'gmailTrigger', 'telegramTrigger', 'slackTrigger',
  L + 'agent', L + 'chainLlm', L + 'lmChatOpenAi', L + 'lmChatAnthropic', L + 'memoryBufferWindow', L + 'chatTrigger', L + 'outputParserStructured',
  L + 'toolWorkflow', L + 'toolHttpRequest', L + 'embeddingsOpenAi', L + 'vectorStorePinecone', L + 'informationExtractor', L + 'textClassifier',
];

test('at least 60 common node types have their own description', () => {
  assert.ok(SPECIFIC_TYPES.length >= 60, `only ${SPECIFIC_TYPES.length}`);
  const missing = [];
  for (const type of COMMON) {
    const d = one(node('Sample', type));
    if (!d.specific) missing.push(type);
    assert.ok(d.text.length > 10, type);
    assert.match(d.text, /^[A-Z]/, `${type}: ${d.text}`);
    assert.match(d.text, /[.!?)]$/, `${type}: ${d.text}`);
    assert.doesNotMatch(d.text, /undefined|\[object Object\]|NaN|null/, `${type}: ${d.text}`);
  }
  assert.deepEqual(missing, []);
  assert.ok(COMMON.length >= 60);
});

test('descriptions read the node settings', () => {
  assert.match(one(node('Hook', 'webhook', { path: 'orders', httpMethod: 'POST' })).text, /POST request arrives at the path `\/orders`/);
  assert.match(one(node('Daily', 'scheduleTrigger', { rule: { interval: [{ field: 'days', triggerAtHour: 8 }] } })).text, /every day at 08:00/);
  assert.match(one(node('Post', 'slack', { resource: 'message', operation: 'post', channelId: { __rl: true, value: 'C1', cachedResultName: 'ops-alerts' } })).text, /Posts a message in Slack \(channel: "ops-alerts"/);
  assert.match(one(node('Call', 'httpRequest', { method: 'POST', url: 'https://api.acme.io/v1/orders' })).text, /Sends a POST request to "https:\/\/api\.acme\.io\/v1\/orders"/);
  assert.match(one(node('Shape', 'set', { assignments: { assignments: [{ name: 'total', value: 1 }, { name: 'email', value: 'x' }] } })).text, /Sets 2 fields: `total` and `email`/);
  assert.match(one(node('Check', 'if', { conditions: { conditions: [{ leftValue: '={{ $json.total }}', rightValue: 100, operator: { type: 'number', operation: 'gt' } }] } })).text, /is greater than 100/);
  assert.match(one(node('Sheet', 'googleSheets', { operation: 'append', documentId: { __rl: true, value: 'x', cachedResultName: 'Orders 2026' } })).text, /Appends rows to Google Sheets \(document: "Orders 2026"/);
});

test('unknown node types fall back to resource and operation', () => {
  const d = one(node('Widget', 'n8n-nodes-acme.widget', { resource: 'invoice', operation: 'create' }));
  assert.equal(d.specific, false);
  assert.equal(d.text, 'Creates an invoice in Widget.');
  assert.equal(one(node('Odd', 'zzzNotReal', { resource: 'ticket', operation: 'getAll' })).text, 'Lists tickets in Zzz Not Real.');
  assert.match(one(node('Bare', 'n8n-nodes-acme.thing')).text, /Runs the Thing node/);
});

test('describeAll covers every node, sticky notes included', () => {
  const w = parseInput(richRaw()).workflows[0];
  const d = describeAll(w, buildGraph(w));
  assert.equal(d.size, w.nodes.length);
  for (const n of w.nodes) assert.ok(d.get(n).text.length > 5, n.name);
});

test('walkthrough numbers the steps and explains branches', () => {
  const w = wf([
    node('Hook', 'webhook', { path: 'o' }),
    node('Check', 'if', { conditions: { conditions: [{ leftValue: '={{ $json.total }}', rightValue: 100, operator: { type: 'number', operation: 'gt' } }] } }),
    node('Big', 'slack'), node('Small', 'set', {}, { disabled: true }), node('End', 'noOp'),
  ], [['Hook', 'Check'], ['Check', 'Big', { out: 0 }], ['Check', 'Small', { out: 1 }], ['Big', 'End'], ['Small', 'End']]);
  const g = buildGraph(w);
  const [flow] = buildWalkthrough(w, g, describeAll(w, g));
  assert.equal(flow.index, 1);
  assert.equal(flow.entry, 'Hook');
  assert.equal(flow.steps, 5);
  const steps = flow.rows.filter((r) => r.kind === 'step');
  assert.deepEqual(steps.map((r) => r.num), [1, 2, 3, 4, 5]);
  assert.deepEqual(flow.rows.filter((r) => r.kind === 'branch').map((r) => r.text), ['If the check passes:', 'If the check fails:']);
  const jump = flow.rows.find((r) => r.kind === 'jump');
  assert.equal(jump.to, 4);
  assert.match(jump.text, /step 4/);
  const small = steps.find((r) => r.node === 'Small');
  assert.equal(small.disabled, true);
  assert.match(small.notes.join(' '), /disabled/);
});

test('one walkthrough per trigger, AI sub-nodes listed under their root', () => {
  const w = parseInput(richRaw()).workflows[0];
  const g = buildGraph(w);
  const flows = buildWalkthrough(w, g, describeAll(w, g));
  assert.equal(flows.length, 2);
  assert.deepEqual(flows.map((f) => f.index), [1, 2]);
  const second = flows.find((f) => f.entry === 'Nightly');
  assert.ok(JSON.stringify(second).includes('Model'));
});

test('a loop reads as a loop and never recurses forever', () => {
  const w = wf([node('Start', 'manualTrigger'), node('Each', 'splitInBatches', { batchSize: 10 }, { typeVersion: 3 }), node('Send', 'gmail'), node('Finish', 'set')],
    [['Start', 'Each'], ['Each', 'Finish', { out: 0 }], ['Each', 'Send', { out: 1 }], ['Send', 'Each']]);
  const g = buildGraph(w);
  const [flow] = buildWalkthrough(w, g, describeAll(w, g));
  const text = flow.rows.map((r) => r.text).join('\n');
  assert.match(text, /batch|loop|each/i);
  assert.equal(flow.rows.filter((r) => r.kind === 'step').length, 4);
});

test('a 150-node workflow is described in full, quickly', () => {
  const w = parseInput(bigRaw(150)).workflows[0];
  const t = Date.now();
  const g = buildGraph(w);
  const d = describeAll(w, g);
  const flows = buildWalkthrough(w, g, d);
  assert.equal(d.size, 150);
  assert.equal(flows[0].steps, 150);
  assert.ok(Date.now() - t < 2000);
});

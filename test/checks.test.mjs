// One workflow that must trigger each rule and one that must stay quiet, for every rule id.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, RULE_IDS, ruleById, runChecks, referencedNodes } from '../site/assets/js/engine/checks.js';
import { SEVERITIES } from '../site/assets/js/engine/util.js';
import { node, wf, chain, fake, L } from './helpers.mjs';

const hook = (params = {}, extra = {}) => node('Hook', 'webhook', { path: 'orders', httpMethod: 'POST', authentication: 'headerAuth', ...params }, extra);
const start = () => node('Start', 'manualTrigger');
const http = (name, params = {}, extra = {}) => node(name, 'httpRequest', { url: 'https://api.acme.io/v1/items', options: { timeout: 10000 }, ...params }, { retryOnFail: true, ...extra });
const longCode = (lines) => Array.from({ length: lines }, (_, i) => `const v${i} = ${i};`).join('\n') + '\nreturn items;';
const agentFlow = (trigger) => wf([
  trigger, node('Agent', L + 'agent'), node('Model', L + 'lmChatAnthropic'), node('Send mail', 'gmailTool'),
], [[trigger.name, 'Agent'], ['Model', 'Agent', { type: 'ai_languageModel' }], ['Send mail', 'Agent', { type: 'ai_tool' }]]);

const CASES = {
  'hardcoded-api-key': {
    hit: () => wf([start(), http('Call', { headerParameters: { parameters: [{ name: 'Authorization', value: `Bearer ${fake.bearer()}` }] } })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call', { headerParameters: { parameters: [{ name: 'Authorization', value: '=Bearer {{ $env.API_TOKEN }}' }, { name: 'X-API-Key', value: 'YOUR_API_KEY' }] } })], chain('Start', 'Call')),
  },
  'hardcoded-password': {
    hit: () => wf([start(), node('Login', 'set', { password: 'Wint3r!Garden42' })], chain('Start', 'Login')),
    quiet: () => wf([start(), node('Login', 'set', { password: '={{ $json.password }}', note: 'Ask the client for the password' })], chain('Start', 'Login')),
  },
  'hardcoded-private-key': {
    hit: () => wf([start(), node('Sign', 'code', { jsCode: `const key = \`${fake.pem()}\`;\nreturn items;` })], chain('Start', 'Sign')),
    quiet: () => wf([start(), node('Sign', 'code', { jsCode: '// paste the PRIVATE KEY into a credential, not here\nreturn items;' })], chain('Start', 'Sign')),
  },
  'pinned-data': {
    hit: () => wf([start(), node('A', 'set')], chain('Start', 'A'), { pinData: { A: [{ json: { customer: 'Mara' } }] } }),
    quiet: () => wf([start(), node('A', 'set')], chain('Start', 'A'), { pinData: { A: [] } }),
  },
  'personal-data-literal': {
    hit: () => wf([start(), node('Mail', 'emailSend', { toEmail: 'maria.keller@brightlane.io' })], chain('Start', 'Mail')),
    quiet: () => wf([start(), node('Mail', 'emailSend', { toEmail: '={{ $json.email }}', fromEmail: 'user@example.com' })], chain('Start', 'Mail')),
  },
  'credential-ids-embedded': {
    hit: () => wf([start(), node('Post', 'slack', {}, { credentials: { slackApi: { id: '17', name: 'Team Slack' } } })], chain('Start', 'Post')),
    quiet: () => wf([start(), node('Post', 'slack', {}, { credentials: { slackApi: { name: 'Team Slack' } } })], chain('Start', 'Post')),
  },
  'webhook-no-auth': {
    hit: () => wf([hook({ authentication: 'none' }), node('A', 'set')], chain('Hook', 'A')),
    quiet: () => wf([hook({ authentication: 'none' }), node('Verify', 'crypto', { action: 'hmac' }), node('Secured', 'webhook', { path: 'b', authentication: 'basicAuth' })], chain('Hook', 'Verify')),
  },
  'public-chat-no-auth': {
    hit: () => wf([node('Chat', L + 'chatTrigger', { public: true }), node('Agent', L + 'agent')], chain('Chat', 'Agent')),
    quiet: () => wf([node('Chat', L + 'chatTrigger', { public: true, authentication: 'basicAuth' }), node('Private', L + 'chatTrigger', {}), node('Agent', L + 'agent')], [['Chat', 'Agent'], ['Private', 'Agent']]),
  },
  'webhook-response-missing': {
    hit: () => wf([hook({ responseMode: 'responseNode' }), node('A', 'set')], chain('Hook', 'A')),
    quiet: () => wf([hook({ responseMode: 'responseNode' }), node('A', 'set'), node('Reply', 'respondToWebhook')], chain('Hook', 'A', 'Reply')),
  },
  'respond-node-unused': {
    hit: () => wf([hook({ responseMode: 'onReceived' }), node('Reply', 'respondToWebhook')], chain('Hook', 'Reply')),
    quiet: () => wf([hook({ responseMode: 'responseNode' }), node('Reply', 'respondToWebhook')], chain('Hook', 'Reply')),
  },
  'test-webhook-url': {
    hit: () => wf([start(), http('Call', { url: 'https://flows.acme.io/webhook-test/orders' })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call', { url: 'https://flows.acme.io/webhook/orders' })], chain('Start', 'Call')),
  },
  'shell-command-injection': {
    hit: () => wf([hook(), node('Run', 'executeCommand', { command: '=convert {{ $json.body.file }} out.png' })], chain('Hook', 'Run')),
    quiet: () => wf([hook(), node('Run', 'executeCommand', { command: 'df -h /data' })], chain('Hook', 'Run')),
  },
  'shell-command-node': {
    hit: () => wf([start(), node('Run', 'executeCommand', { command: 'df -h /data' })], chain('Start', 'Run')),
    quiet: () => wf([start(), node('Upload', 'ssh', { resource: 'file', operation: 'upload' })], chain('Start', 'Upload')),
  },
  'code-risky-calls': {
    hit: () => wf([start(), node('Calc', 'code', { jsCode: 'const out = eval(items[0].json.formula);\nreturn [{ json: { out } }];' })], chain('Start', 'Calc')),
    quiet: () => wf([start(), node('Calc', 'code', { jsCode: '// evaluate the totals\nconst out = items.map((i) => i.json.total * 2);\nreturn out.map((o) => ({ json: { o } }));' })], chain('Start', 'Calc')),
  },
  'code-hidden-http': {
    hit: () => wf([start(), node('Fetch', 'code', { jsCode: 'const r = await fetch("https://api.acme.io/x");\nreturn [{ json: await r.json() }];' })], chain('Start', 'Fetch')),
    quiet: () => wf([start(), node('Shape', 'code', { jsCode: 'const fetched = items.length;\nreturn [{ json: { fetched } }];' })], chain('Start', 'Shape')),
  },
  'large-code-node': {
    hit: () => wf([start(), node('Big', 'code', { jsCode: longCode(140) })], chain('Start', 'Big')),
    quiet: () => wf([start(), node('Small', 'code', { jsCode: longCode(30) })], chain('Start', 'Small')),
  },
  'sql-expression-interpolation': {
    hit: () => wf([hook(), node('Find', 'postgres', { operation: 'executeQuery', query: "=SELECT * FROM orders WHERE email = '{{ $json.body.email }}'" })], chain('Hook', 'Find')),
    quiet: () => wf([hook(), node('Find', 'postgres', { operation: 'executeQuery', query: 'SELECT * FROM orders WHERE email = $1', options: { queryReplacement: '={{ $json.body.email }}' } }), node('Byid', 'postgres', { operation: 'executeQuery', query: '=SELECT * FROM orders WHERE id = {{ parseInt($json.body.id) }}' })], chain('Hook', 'Find', 'Byid')),
  },
  'ssl-verification-disabled': {
    hit: () => wf([start(), http('Call', { options: { timeout: 5000, allowUnauthorizedCerts: true } })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call', { options: { timeout: 5000, allowUnauthorizedCerts: false } })], chain('Start', 'Call')),
  },
  'plain-http': {
    hit: () => wf([start(), http('Call', { url: 'http://api.acme.io/v1/items' })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Local', { url: 'http://localhost:5678/healthz' }), http('Lan', { url: 'http://192.168.1.20:8080/status' }), http('Safe', { url: 'https://api.acme.io/v1' })], chain('Start', 'Local', 'Lan', 'Safe')),
  },
  'http-url-from-input': {
    hit: () => wf([hook(), http('Call', { url: '={{ $json.body.callbackUrl }}' })], chain('Hook', 'Call')),
    quiet: () => wf([hook(), http('Call', { url: '=https://api.acme.io/v1/items/{{ $json.body.id }}' })], chain('Hook', 'Call')),
  },
  'http-no-retry': {
    hit: () => wf([start(), http('Call', {}, { retryOnFail: false })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call'), http('Soft', {}, { retryOnFail: false, onError: 'continueErrorOutput' }), node('Log', 'set')], [['Start', 'Call'], ['Call', 'Soft'], ['Soft', 'Log', { out: 1 }]]),
  },
  'http-no-timeout': {
    hit: () => wf([start(), http('Call', { options: {} })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call', { options: { timeout: 8000 } })], chain('Start', 'Call')),
  },
  'no-error-workflow': {
    hit: () => wf([hook(), node('A', 'set')], chain('Hook', 'A')),
    quiet: () => wf([hook(), node('A', 'set')], chain('Hook', 'A'), { settings: { errorWorkflow: 'wf42' } }),
    alsoQuiet: [
      () => wf([start(), node('A', 'set')], chain('Start', 'A')),
      () => wf([node('On error', 'errorTrigger'), node('A', 'set')], chain('On error', 'A')),
    ],
  },
  'continue-on-fail': {
    hit: () => wf([start(), http('Call', {}, { onError: 'continueRegularOutput' })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call', {}, { onError: 'stopWorkflow' })], chain('Start', 'Call')),
    alsoHit: [() => wf([start(), http('Call', {}, { continueOnFail: true })], chain('Start', 'Call'))],
  },
  'error-output-unconnected': {
    hit: () => wf([start(), http('Call', {}, { onError: 'continueErrorOutput' }), node('Next', 'set')], chain('Start', 'Call', 'Next')),
    quiet: () => wf([start(), http('Call', {}, { onError: 'continueErrorOutput' }), node('Next', 'set'), node('Log', 'set')], [['Start', 'Call'], ['Call', 'Next'], ['Call', 'Log', { out: 1 }]]),
  },
  'error-executions-not-saved': {
    hit: () => wf([start(), node('A', 'set')], chain('Start', 'A'), { settings: { saveDataErrorExecution: 'none' } }),
    quiet: () => wf([start(), node('A', 'set')], chain('Start', 'A'), { settings: { saveDataErrorExecution: 'all' } }),
  },
  'broken-expression-reference': {
    hit: () => wf([start(), node('Shape', 'set', { v: "={{ $('Fetch order').item.json.id }}" })], chain('Start', 'Shape')),
    quiet: () => wf([start(), node('Fetch order', 'set'), node('Shape', 'set', { v: "={{ $('Fetch order').item.json.id }}", w: '={{ $node["Fetch order"].json.id }}' })], chain('Start', 'Fetch order', 'Shape')),
    alsoHit: [() => wf([start(), node('Calc', 'code', { jsCode: 'return $("Gone node").all();' })], chain('Start', 'Calc'))],
  },
  'broken-connection': {
    hit: () => wf([start(), node('A', 'set')], [['Start', 'A'], ['A', 'Removed node']]),
    quiet: () => wf([start(), node('A', 'set')], chain('Start', 'A')),
  },
  'duplicate-node-name': {
    hit: () => wf([start(), node('Save', 'set'), node('Save', 'airtable')], chain('Start', 'Save')),
    quiet: () => wf([start(), node('Save', 'set'), node('Note', 'stickyNote', { content: 'a' }), node('Note', 'stickyNote', { content: 'b' })], chain('Start', 'Save')),
  },
  'orphan-node': {
    hit: () => wf([start(), node('A', 'set'), node('Left over', 'set')], chain('Start', 'A')),
    quiet: () => wf([start(), node('A', 'set'), node('Note', 'stickyNote', { content: 'x' })], chain('Start', 'A')),
  },
  'unreachable-node': {
    hit: () => wf([start(), node('A', 'set'), node('X', 'set'), node('Y', 'set')], [['Start', 'A'], ['X', 'Y']]),
    quiet: () => wf([start(), node('A', 'set'), node('X', 'set'), node('Y', 'set')], chain('Start', 'A', 'X', 'Y')),
  },
  'disabled-node': {
    hit: () => wf([start(), node('A', 'set', {}, { disabled: true }), node('B', 'set')], chain('Start', 'A', 'B')),
    quiet: () => wf([start(), node('A', 'set', {}, { disabled: false }), node('B', 'set')], chain('Start', 'A', 'B')),
  },
  'default-node-name': {
    hit: () => wf([start(), node('HTTP Request', 'httpRequest', { url: 'https://a.acme.io' }), node('HTTP Request1', 'httpRequest', { url: 'https://b.acme.io' })], chain('Start', 'HTTP Request', 'HTTP Request1')),
    quiet: () => wf([start(), node('Fetch open invoices', 'httpRequest', { url: 'https://a.acme.io' }), node('Code', 'code', { jsCode: 'return items;' })], chain('Start', 'Fetch open invoices', 'Code')),
  },
  'no-documentation': {
    hit: () => wf([start(), ...Array.from({ length: 11 }, (_, i) => node(`Step ${i}`, 'set'))], chain('Start', ...Array.from({ length: 11 }, (_, i) => `Step ${i}`))),
    quiet: () => wf([start(), ...Array.from({ length: 11 }, (_, i) => node(`Step ${i}`, 'set')), node('Note', 'stickyNote', { content: '## What this does\nSyncs orders to the sheet.' })], chain('Start', ...Array.from({ length: 11 }, (_, i) => `Step ${i}`))),
    alsoQuiet: [() => wf([start(), node('A', 'set'), node('B', 'set')], chain('Start', 'A', 'B'))],
  },
  'deprecated-node': {
    hit: () => wf([start(), node('Shape', 'function', { functionCode: 'return items;' })], chain('Start', 'Shape')),
    quiet: () => wf([start(), node('Shape', 'code', { jsCode: 'return items;' })], chain('Start', 'Shape')),
  },
  'community-node': {
    hit: () => wf([start(), node('Widget', 'n8n-nodes-acme.widget')], chain('Start', 'Widget')),
    quiet: () => wf([start(), node('Agent', L + 'agent'), node('Post', 'slack')], chain('Start', 'Agent', 'Post')),
  },
  'sub-workflow-dependency': {
    hit: () => wf([start(), node('Send invoice', 'executeWorkflow', { workflowId: { __rl: true, value: 'wf123', cachedResultName: 'Send invoice' } })], chain('Start', 'Send invoice')),
    quiet: () => wf([start(), node('Inline', 'executeWorkflow', { source: 'parameter', workflowJson: '{"nodes":[],"connections":{}}' })], chain('Start', 'Inline')),
  },
  'env-variables-required': {
    hit: () => wf([start(), http('Call', { url: '={{ $env.API_BASE }}/v1/items' })], chain('Start', 'Call')),
    quiet: () => wf([start(), http('Call', { url: '={{ $json.base }}/v1/items' }), node('Note', 'set', { text: 'The environment is production' })], chain('Start', 'Call', 'Note')),
  },
  'loop-no-exit': {
    hit: () => wf([start(), node('A', 'set'), http('B')], [['Start', 'A'], ['A', 'B'], ['B', 'A']]),
    quiet: () => wf([start(), node('A', 'set'), http('B'), node('More pages?', 'if'), node('Done', 'set')], [['Start', 'A'], ['A', 'B'], ['B', 'More pages?'], ['More pages?', 'A', { out: 0 }], ['More pages?', 'Done', { out: 1 }]]),
  },
  'loop-not-closed': {
    hit: () => wf([start(), node('Loop', 'splitInBatches', {}, { typeVersion: 3 }), node('Work', 'set')], [['Start', 'Loop'], ['Loop', 'Work', { out: 1 }]]),
    quiet: () => wf([start(), node('Loop', 'splitInBatches', {}, { typeVersion: 3 }), node('Work', 'set'), node('Done', 'set')], [['Start', 'Loop'], ['Loop', 'Done', { out: 0 }], ['Loop', 'Work', { out: 1 }], ['Work', 'Loop']]),
  },
  'long-wait': {
    hit: () => wf([start(), node('Pause', 'wait', { amount: 3, unit: 'days' }, { typeVersion: 1.1 })], chain('Start', 'Pause')),
    quiet: () => wf([start(), node('Pause', 'wait', { amount: 30, unit: 'seconds' }, { typeVersion: 1.1 }), node('Approve', 'wait', { resume: 'webhook', limitWaitTime: true }, { typeVersion: 1.1 })], chain('Start', 'Pause', 'Approve')),
    alsoHit: [() => wf([start(), node('Approve', 'wait', { resume: 'webhook' }, { typeVersion: 1.1 })], chain('Start', 'Approve'))],
  },
  'schedule-no-timezone': {
    hit: () => wf([node('Daily', 'scheduleTrigger', { rule: { interval: [{ field: 'days', triggerAtHour: 8 }] } }), node('A', 'set')], chain('Daily', 'A')),
    quiet: () => wf([node('Daily', 'scheduleTrigger', { rule: { interval: [{ field: 'days', triggerAtHour: 8 }] } }), node('A', 'set')], chain('Daily', 'A'), { settings: { timezone: 'Europe/Berlin' } }),
    alsoQuiet: [() => wf([node('Often', 'scheduleTrigger', { rule: { interval: [{ field: 'minutes', minutesInterval: 10 }] } }), node('A', 'set')], chain('Often', 'A'))],
  },
  'ai-no-output-limit': {
    hit: () => wf([start(), node('Agent', L + 'agent'), node('Model', L + 'lmChatOpenAi', { model: 'gpt-4o-mini', options: {} })], [['Start', 'Agent'], ['Model', 'Agent', { type: 'ai_languageModel' }]]),
    quiet: () => wf([start(), node('Agent', L + 'agent'), node('Model', L + 'lmChatOpenAi', { model: 'gpt-4o-mini', options: { maxTokens: 600 } })], [['Start', 'Agent'], ['Model', 'Agent', { type: 'ai_languageModel' }]]),
  },
  'agent-tools-untrusted-input': {
    hit: () => agentFlow(hook()),
    quiet: () => agentFlow(start()),
    alsoQuiet: [() => wf([hook(), node('Agent', L + 'agent'), node('Sum', L + 'toolCalculator')], [['Hook', 'Agent'], ['Sum', 'Agent', { type: 'ai_tool' }]])],
  },
  'no-trigger': {
    hit: () => wf([node('A', 'set'), node('B', 'set')], chain('A', 'B')),
    quiet: () => wf([start(), node('A', 'set')], chain('Start', 'A')),
  },
  'manual-only': {
    hit: () => wf([start(), node('A', 'set')], chain('Start', 'A')),
    quiet: () => wf([start(), hook(), node('A', 'set')], [['Start', 'A'], ['Hook', 'A']]),
  },
  'inactive-workflow': {
    hit: () => wf([hook(), node('A', 'set')], chain('Hook', 'A'), { active: false }),
    quiet: () => wf([hook(), node('A', 'set')], chain('Hook', 'A'), { active: true }),
    alsoQuiet: [() => wf([start(), node('A', 'set')], chain('Start', 'A'), { active: false })],
  },
  'caller-policy-any': {
    hit: () => wf([node('Called', 'executeWorkflowTrigger'), node('A', 'set')], chain('Called', 'A'), { settings: { callerPolicy: 'any' } }),
    quiet: () => wf([node('Called', 'executeWorkflowTrigger'), node('A', 'set')], chain('Called', 'A'), { settings: { callerPolicy: 'workflowsFromSameOwner' } }),
  },
};

test('every rule has a positive and a negative case', () => {
  assert.ok(RULE_IDS.length >= 28, `only ${RULE_IDS.length} rules`);
  for (const id of RULE_IDS) {
    assert.ok(CASES[id], `no test case for rule ${id}`);
    assert.equal(typeof CASES[id].hit, 'function', `${id}: no positive case`);
    assert.equal(typeof CASES[id].quiet, 'function', `${id}: no negative case`);
  }
  for (const id of Object.keys(CASES)) assert.ok(RULE_IDS.includes(id), `test case for unknown rule ${id}`);
});

test('rule metadata is complete and ids are stable and unique', () => {
  assert.equal(new Set(RULE_IDS).size, RULE_IDS.length);
  for (const r of RULES) {
    assert.match(r.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, r.id);
    assert.ok(SEVERITIES.includes(r.severity), `${r.id}: severity ${r.severity}`);
    for (const k of ['title', 'summary', 'why', 'fix', 'detects', 'quiet']) {
      assert.ok(typeof r[k] === 'string' && r[k].trim().length > 12, `${r.id}: ${k} is missing or too short`);
    }
    assert.ok(typeof r.group === 'string' && r.group.length > 1, `${r.id}: group`);
    assert.equal(ruleById(r.id), r);
  }
  assert.equal(ruleById('nope'), undefined);
});

for (const id of RULE_IDS) {
  const c = CASES[id];
  if (!c) continue;
  test(`${id}: fires`, () => {
    for (const make of [c.hit, ...(c.alsoHit || [])]) {
      const res = runChecks(make());
      assert.deepEqual(res.errors, []);
      const f = res.findings.find((x) => x.id === id);
      assert.ok(f, `expected ${id}; got ${res.findings.map((x) => x.id).join(', ') || 'nothing'}`);
      assert.equal(f.severity, ruleById(id).severity);
      assert.ok(Array.isArray(f.nodes) && Array.isArray(f.evidence));
      assert.ok(f.title && f.why && f.fix);
    }
  });
  test(`${id}: stays quiet`, () => {
    for (const make of [c.quiet, ...(c.alsoQuiet || [])]) {
      const res = runChecks(make());
      assert.deepEqual(res.errors, []);
      assert.ok(!res.findings.some((x) => x.id === id), `${id} fired on its negative case: ${JSON.stringify(res.findings.find((x) => x.id === id)?.evidence)}`);
    }
  });
}

test('findings are sorted by severity and counted', () => {
  const res = runChecks(wf([hook({ authentication: 'none' }), node('HTTP Request', 'httpRequest', { url: 'http://api.acme.io' }), node('HTTP Request1', 'httpRequest', { url: 'https://api.acme.io' })], chain('Hook', 'HTTP Request', 'HTTP Request1')));
  const ranks = res.findings.map((f) => SEVERITIES.indexOf(f.severity));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  const total = Object.values(res.counts).reduce((a, b) => a + b, 0);
  assert.equal(total, res.findings.length);
  assert.ok(res.counts.high >= 1);
});

test('evidence never contains the secret itself', () => {
  const res = runChecks(wf([start(), http('Call', { headerParameters: { parameters: [{ name: 'Authorization', value: `Bearer ${fake.bearer()}` }] } }), node('K', 'set', { key: fake.openai() })], chain('Start', 'Call', 'K')));
  const text = JSON.stringify(res.findings);
  assert.ok(!text.includes(fake.bearer()));
  assert.ok(!text.includes(fake.openai()));
});

test('evidence is capped and the rest is counted', () => {
  const names = Array.from({ length: 40 }, (_, i) => `Call ${i}`);
  const nodes = [start(), ...names.map((n, i) => http(n, { url: `http://api${i}.acme.io/v1` }))];
  const f = runChecks(wf(nodes, chain('Start', ...names))).findings.find((x) => x.id === 'plain-http');
  assert.equal(f.nodes.length, 40);
  assert.equal(f.evidence.length + f.more, 40);
  assert.equal(f.evidence.length, 25);
});

test('a clean, documented workflow has no high or medium findings', () => {
  const w = wf([
    hook({ responseMode: 'responseNode' }),
    node('Validate order', 'if', { conditions: { conditions: [{ leftValue: '={{ $json.body.id }}', operator: { type: 'string', operation: 'notEmpty', singleValue: true } }] } }),
    http('Fetch customer', { url: '=https://api.acme.io/v1/customers/{{ $json.body.id }}' }),
    node('Reply ok', 'respondToWebhook'),
    node('Reply bad', 'respondToWebhook'),
    node('Note', 'stickyNote', { content: '## Order intake\nChecks the order and replies.' }),
  ], [['Hook', 'Validate order'], ['Validate order', 'Fetch customer', { out: 0 }], ['Validate order', 'Reply bad', { out: 1 }], ['Fetch customer', 'Reply ok']], { settings: { errorWorkflow: 'wf1', timezone: 'Europe/Berlin' } });
  const res = runChecks(w);
  assert.deepEqual(res.findings.filter((f) => f.severity === 'high' || f.severity === 'medium').map((f) => f.id), []);
});

test('referencedNodes reads the common expression forms', () => {
  const refs = referencedNodes({ parameters: { a: "={{ $('One').item.json.x }}", b: '={{ $node["Two"].json.y }}', c: '={{ $items("Three")[0].json }}', jsCode: "return $('Four').all();" } });
  assert.deepEqual([...refs].sort(), ['Four', 'One', 'Three', 'Two']);
});

test('runChecks never throws on odd input', () => {
  for (const w of [wf([node('A', 'unknown-thing')]), wf([{ name: 'x' }, { type: 5 }]), wf([node('Note', 'stickyNote')])]) {
    const res = runChecks(w);
    assert.deepEqual(res.errors, []);
  }
});

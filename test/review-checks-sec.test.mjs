// Pre-launch review of the security family of checks. Every test here failed before its fix in checks.js.
// Fixtures are written for these tests; nothing is taken from a real workflow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runChecks } from '../site/assets/js/engine/checks.js';
import { node, wf, chain, L } from './helpers.mjs';

const found = (w, id) => runChecks(w).findings.find((f) => f.id === id);
const start = () => node('Start', 'manualTrigger');
const hook = (params = {}) => node('Hook', 'webhook', { path: 'orders', httpMethod: 'POST', ...params });
const nightly = () => node('Nightly', 'scheduleTrigger', { rule: { interval: [{ field: 'hours' }] } });
const call = (url) => wf([start(), node('Call', 'httpRequest', { url })], chain('Start', 'Call'));

test('shell-command-injection: a fixed command typed in expression mode is not built from data', () => {
  const fixed = wf([start(), node('Run', 'executeCommand', { command: '=df -h /data' })], chain('Start', 'Run'));
  assert.equal(found(fixed, 'shell-command-injection'), undefined);
  assert.ok(found(fixed, 'shell-command-node'), 'the node itself is still reported');
  const built = wf([hook(), node('Run', 'executeCommand', { command: '=convert {{ $json.body.file }} out.png' })], chain('Hook', 'Run'));
  assert.ok(found(built, 'shell-command-injection'));
});

test('sql-expression-interpolation: covers the AI tool variants of SQL nodes', () => {
  const tool = (type, query) => wf(
    [hook(), node('Agent', L + 'agent'), node('Lookup', type, { operation: 'executeQuery', query })],
    [['Hook', 'Agent'], ['Lookup', 'Agent', { type: 'ai_tool' }]],
  );
  const pg = found(tool('postgresTool', "=SELECT * FROM orders WHERE email = '{{ $fromAI('email') }}'"), 'sql-expression-interpolation');
  assert.ok(pg, 'postgresTool with $fromAI in the SQL text');
  assert.deepEqual(pg.nodes, ['Lookup']);
  assert.ok(found(tool('mySqlTool', "=SELECT * FROM orders WHERE email = '{{ $json.body.email }}'"), 'sql-expression-interpolation'), 'mySqlTool');
  assert.equal(found(tool('postgresTool', 'SELECT count(*) FROM orders'), 'sql-expression-interpolation'), undefined, 'fixed query stays quiet');
  assert.equal(found(tool('gmailTool', "=SELECT '{{ $json.body.email }}'"), 'sql-expression-interpolation'), undefined, 'other tools stay quiet');
});

test('code-hidden-http: sees this.helpers.httpRequestWithAuthentication.call(this, …)', () => {
  const code = "const r = await this.helpers.httpRequestWithAuthentication.call(this, 'slackApi', { url: 'https://slack.example/api/users' });\nreturn [{ json: r }];";
  assert.ok(found(wf([start(), node('Lookup', 'code', { jsCode: code })], chain('Start', 'Lookup')), 'code-hidden-http'));
  const plain = 'const helpers = { requestCount: items.length };\nreturn [{ json: helpers }];';
  assert.equal(found(wf([start(), node('Count', 'code', { jsCode: plain })], chain('Start', 'Count')), 'code-hidden-http'), undefined);
});

test('code-risky-calls: the word "subprocess" in a comment is not Python process execution', () => {
  const js = wf([start(), node('Group', 'code', { jsCode: '// group the rows into one subprocess list per region\nreturn items;' })], chain('Start', 'Group'));
  assert.equal(found(js, 'code-risky-calls'), undefined);
  const py = (pythonCode) => wf([start(), node('Run', 'code', { language: 'python', pythonCode })], chain('Start', 'Run'));
  assert.ok(found(py('import subprocess\nout = subprocess.run(["ls"], capture_output=True)\nreturn []'), 'code-risky-calls'), 'import and call');
  assert.ok(found(py('from subprocess import run\nrun(["ls"])\nreturn []'), 'code-risky-calls'), 'from-import');
});

test('http-url-from-input: quiet when the flow has no caller (started by a schedule or by hand)', () => {
  const paged = (trigger) => wf(
    [trigger, node('List', 'httpRequest', { url: 'https://api.acme.io/v1/list', options: { response: { response: { fullResponse: true } } } }), node('Next page', 'httpRequest', { url: '={{ $json.body.next }}' })],
    chain(trigger.name, 'List', 'Next page'),
  );
  assert.equal(found(paged(nightly()), 'http-url-from-input'), undefined, 'schedule: body is the previous HTTP response');
  assert.equal(found(paged(start()), 'http-url-from-input'), undefined, 'manual start');
  const redirect = wf([nightly(), node('List', 'httpRequest', { url: 'https://api.acme.io/v1/list' }), node('Follow', 'httpRequest', { url: '={{ $json.headers.location }}' })], chain('Nightly', 'List', 'Follow'));
  assert.equal(found(redirect, 'http-url-from-input'), undefined, 'schedule: headers of the previous HTTP response');
  assert.ok(found(paged(hook()), 'http-url-from-input'), 'a webhook caller still counts');
  const both = wf(
    [nightly(), hook(), node('Fetch', 'httpRequest', { url: '={{ $json.body.callbackUrl }}' })],
    [['Nightly', 'Fetch'], ['Hook', 'Fetch']],
  );
  assert.ok(found(both, 'http-url-from-input'), 'one webhook entry is enough');
  const sub = wf([node('Called', 'executeWorkflowTrigger'), node('Fetch', 'httpRequest', { url: '={{ $json.body.callbackUrl }}' })], chain('Called', 'Fetch'));
  assert.ok(found(sub, 'http-url-from-input'), 'a sub-workflow can be handed a caller body');
});

test('http-url-from-input: quiet when the host comes from the workflow and only a later part from the caller', () => {
  const via = (url) => wf([hook(), node('Config', 'set'), node('Fetch', 'httpRequest', { url })], chain('Hook', 'Config', 'Fetch'));
  assert.equal(found(via("={{ $('Config').first().json.baseUrl + '/items/' + $('Hook').first().json.body.id }}"), 'http-url-from-input'), undefined, 'base URL from a Config node');
  assert.equal(found(via("={{ $json.apiBaseUrl + '/orders?ref=' + $('Hook').item.json.query.ref }}"), 'http-url-from-input'), undefined, 'caller value only in the query string');
  assert.ok(found(via("={{ $('Hook').first().json.body.callbackUrl + '?done=1' }}"), 'http-url-from-input'), 'caller value leads the URL');
  assert.ok(found(via("={{ $('Hook').first().json.body.base + $('Hook').first().json.body.path }}"), 'http-url-from-input'), 'both parts from the caller');
  assert.ok(found(via("={{ $('Hook').first().json['body'].callbackUrl }}"), 'http-url-from-input'), 'bracket access');
});

test('plain-http: carrier-grade NAT (Tailscale) and link-local addresses are not public hosts', () => {
  assert.equal(found(call('http://100.101.102.103:8080/api'), 'plain-http'), undefined, '100.64.0.0/10');
  assert.equal(found(call('http://100.64.0.9/api'), 'plain-http'), undefined, 'start of 100.64.0.0/10');
  assert.equal(found(call('http://169.254.10.20/status'), 'plain-http'), undefined, 'link-local');
  assert.ok(found(call('http://100.20.30.40/api'), 'plain-http'), '100.20.x.x is a public address');
  assert.ok(found(call('http://100.128.0.1/api'), 'plain-http'), '100.128.x.x is a public address');
  assert.ok(found(call('http://api.acme.io/v1/items'), 'plain-http'));
});

test('webhook-no-auth: a webhook limited to an IP allowlist does not accept calls from anyone', () => {
  const listed = wf([hook({ options: { ipWhitelist: '203.0.113.7, 203.0.113.8' } }), node('Keep', 'set')], chain('Hook', 'Keep'));
  assert.equal(found(listed, 'webhook-no-auth'), undefined);
  const empty = wf([hook({ options: { ipWhitelist: ' ' } }), node('Keep', 'set')], chain('Hook', 'Keep'));
  assert.ok(found(empty, 'webhook-no-auth'), 'an empty allowlist allows every address');
  assert.ok(found(wf([hook(), node('Keep', 'set')], chain('Hook', 'Keep')), 'webhook-no-auth'), 'default authentication is none');
});

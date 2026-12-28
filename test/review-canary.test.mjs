// Pre-launch review, last pass: what an independent leak test still found after the other review slices.
// Every secret-shaped value is assembled at run time, like the builders in helpers.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize } from '../site/assets/js/engine/sanitize.js';
import { analyze, toMarkdown, findingsCsv } from '../site/assets/js/engine/index.js';
import { findSecrets, redact } from '../site/assets/js/engine/secrets.js';
import { node, raw, chain, fake } from './helpers.mjs';

const one = (input) => analyze(JSON.stringify(input)).workflows[0];
const found = (text, name) => findSecrets(text, name).length > 0;
const curlPassword = () => 'Zx9' + 'Kq7Lm2Vt';

test('a token inside a shell command is hidden in the finding evidence and in both exports', () => {
  const token = fake.openai();
  const a = one(raw([
    node('Start', 'manualTrigger'),
    node('Call API', 'executeCommand', { command: `curl -H "Authorization: Bearer ${token}" https://api.acme-crm.io/v1/orders` }),
    node('Call legacy', 'executeCommand', { command: `curl -u admin:${curlPassword()} https://legacy.acme-crm.io/export` }),
  ], chain('Start', 'Call API', 'Call legacy')));
  const evidence = a.checks.findings.flatMap((f) => f.evidence).join('\n');
  assert.match(evidence, /"Call API" runs: curl -H "Authorization: Bearer \[secret hidden\]"/);
  assert.match(evidence, /"Call legacy" runs: curl -u admin:\[secret hidden\] /);
  for (const [what, text] of [['findings', JSON.stringify(a.checks.findings)], ['Markdown', toMarkdown(a, {})], ['CSV', findingsCsv([a])]]) {
    assert.ok(!text.includes(token), `the token is printed in the ${what}`);
    assert.ok(!text.includes(curlPassword()), `the curl -u password is printed in the ${what}`);
  }
});

test('a token that the evidence cut-off would split is hidden whole, not printed in part', () => {
  const token = fake.openai();
  const command = `curl ${'-s '.repeat(13)} -H "Authorization: Bearer ${token}" https://api.acme-crm.io/v1/orders`;
  const a = one(raw([node('Start', 'manualTrigger'), node('Call API', 'executeCommand', { command })], chain('Start', 'Call API')));
  const text = JSON.stringify(a.checks.findings);
  assert.ok(!text.includes(token.slice(0, 8)), 'the first characters of the token are printed');
});

test('sanitize replaces a webhook path that is the webhook ID itself and keeps a path somebody chose', () => {
  const id = 'c0ffee11-' + '7a3b-4c2d-9e1f-' + '5b6a7c8d9e0f';
  const input = raw([
    node('Hook', 'webhook', { path: id, httpMethod: 'POST' }, { webhookId: id }),
    node('Orders', 'webhook', { path: 'orders/new', httpMethod: 'POST' }, { webhookId: 'd1e2f3a4-' + '1111-4222-8333-' + '444455556666' }),
  ]);
  const { workflow } = sanitize(input, { credit: false });
  assert.ok(!JSON.stringify(workflow).includes(id), 'the live webhook address survived as the path');
  assert.equal(workflow.nodes[0].parameters.path, workflow.nodes[0].webhookId);
  assert.equal(workflow.nodes[1].parameters.path, 'orders/new');
  assert.equal(input.nodes[0].parameters.path, id, 'the original must not be changed');
});

test('a password under a password name counts from six characters', () => {
  const short = 'Kq7' + 'Lm2x'; // 7 characters
  assert.ok(found(short, 'password'));
  assert.ok(!redact(short, 'password').includes(short));
  assert.ok(!found(short.slice(0, 5), 'password'), 'five characters stay below the limit');
  assert.ok(!found(short, 'label'), 'the same text under an ordinary name is not a secret');
  const input = raw([node('Start', 'manualTrigger'), node('Login', 'httpRequest', { url: 'https://api.acme-crm.io/login', bodyParameters: { parameters: [{ name: 'password', value: short }] } })], chain('Start', 'Login'));
  assert.ok(!JSON.stringify(sanitize(input, { credit: false }).workflow).includes(short), 'the short password survived sanitizing');
});

test('a Stripe test key and an AWS key ID without a digit are keys; their placeholder forms are not', () => {
  const stripeTest = 'sk_' + 'test_' + '51Qw7Zk9Lm3Xv2Rt8Yp5Nb1Hc';
  const awsLetters = 'AKIA' + 'QWERTYUIOPLKJHGF';
  assert.ok(found(`key: ${stripeTest}`));
  assert.ok(!redact(`key: ${stripeTest}`).includes(stripeTest));
  assert.ok(found(`aws ${awsLetters} here`));
  assert.ok(!found('sk_' + 'test_' + 'x'.repeat(24)));
  assert.ok(!found('AKIA' + 'IOSFODNN7' + 'EXAMPLE'), 'the key ID from the AWS documentation is an example');
  assert.ok(!found('AKIA' + 'X'.repeat(16)));
});

test('a fixed value under a header name that ends like a key is found', () => {
  const value = fake.hex();
  for (const name of ['X-RapidAPI-Key', 'xi-api-key', 'X-Shopify-Access-Token', 'X-Auth-Key']) assert.ok(found(value, name), name);
  for (const name of ['Content-Type', 'X-Request-Id', 'sort_key', 'monkey']) assert.ok(!found(value, name), name);
  assert.ok(!found('={{ $env.RAPID_KEY }}', 'X-RapidAPI-Key'), 'an expression is not a fixed value');
  assert.ok(!found('YOUR_RAPIDAPI_KEY', 'X-RapidAPI-Key'), 'a placeholder is not a secret');
  const input = raw([node('Start', 'manualTrigger'), node('Lookup', 'httpRequest', { url: 'https://api.acme-crm.io/v1/lookup', sendHeaders: true, headerParameters: { parameters: [{ name: 'X-RapidAPI-Key', value }] } })], chain('Start', 'Lookup'));
  assert.ok(!JSON.stringify(sanitize(input, { credit: false }).workflow).includes(value), 'the header value survived sanitizing');
});

test('a lower-case "bearer" prefix is read like "Bearer"', () => {
  const token = fake.bearer();
  assert.ok(found(`authorization: bearer ${token}`));
  assert.ok(!redact(`authorization: bearer ${token}`).includes(token));
  assert.ok(!found('the bearer of this letter is welcome here today'));
});

test('the password in "curl -u user:password" is found, a shell variable or an expression is not', () => {
  const p = curlPassword();
  assert.ok(!redact(`curl -u admin:${p} https://legacy.acme-crm.io/export`).includes(p));
  assert.ok(!redact(`curl -s --user "admin:${p}" https://legacy.acme-crm.io/export`).includes(p));
  assert.ok(!found('curl -u "$API_USER:$API_PASS" https://legacy.acme-crm.io/export'));
  assert.ok(!found('curl -u admin:{{$json.pass}} https://legacy.acme-crm.io/export'));
  assert.ok(!found('curl -u admin https://legacy.acme-crm.io:8443/export/all'), 'a port is not a password');
});

test('Zapier, Make and Teams webhook addresses are secrets like the Slack one', () => {
  const zapier = 'https://hooks.zapier.com/hooks/catch/' + '1837264/' + 'b7qk2m9';
  const make = 'https://hook.eu1.make.com/' + 'q7zk9lw3xv2rt8yp5nb1hc6jd4mf0gsa';
  const teams = 'https://acme.webhook.office.com/webhookb2/' + '3f2a9c1e-7b4d-4a6e-9c1f-2d8e5b7a0c3f@' + '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d/IncomingWebhook/' + 'c1e7a93b5d2f60849f3c1a7e5b2d8046/' + '5b6a7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';
  for (const url of [zapier, make, teams]) {
    assert.ok(found(url), url.slice(8, 30));
    const input = raw([node('Start', 'manualTrigger'), node('Notify', 'httpRequest', { method: 'POST', url })], chain('Start', 'Notify'));
    const out = JSON.stringify(sanitize(input, { credit: false }).workflow);
    assert.ok(!out.includes(url.slice(-12)), `${url.slice(8, 30)} survived sanitizing`);
    assert.ok(!toMarkdown(one(input), {}).includes(url.slice(-12)), `${url.slice(8, 30)} is printed in the Markdown`);
  }
  assert.ok(!found('https://hooks.zapier.com/hooks/catch/'));
  assert.ok(!found('https://www.make.com/en/help/tools/webhooks'));
});

test('a workflow that calls itself is not listed as a workflow to import', () => {
  const a = one(raw([
    node('Start', 'manualTrigger'),
    node('Next page', 'executeWorkflow', { workflowId: '={{ $workflow.id }}' }),
    node('Send invoice', 'executeWorkflow', { workflowId: { __rl: true, value: 'wf123', mode: 'list', cachedResultName: 'Send invoice' } }),
  ], chain('Start', 'Next page', 'Send invoice')));
  assert.deepEqual(a.inventory.subWorkflows.map((s) => s.self), [true, false]);
  const step = a.setup.find((s) => /workflows this one calls/.test(s.title));
  assert.equal(step.items.length, 1);
  assert.match(step.items[0], /Send invoice/);
  assert.match(toMarkdown(a, {}), /Next page \| this workflow itself/);
});

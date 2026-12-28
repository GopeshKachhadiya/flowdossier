// Pre-launch review of the sanitizer and the secret scanner: one test per fixed leak.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize } from '../site/assets/js/engine/sanitize.js';
import { analyze } from '../site/assets/js/engine/index.js';
import { findSecrets, redact } from '../site/assets/js/engine/secrets.js';
import { node, raw, chain, fake } from './helpers.mjs';

// Assembled at run time, like the builders in helpers.mjs.
const telegram = () => '7482915360' + ':' + 'AAH' + 'Zk9Qw3Lm7Xv2Rt8Yp5Nb1Hc6Jd4Mf0Gs';
const dbPassword = () => 'Tr0ub4dor' + 'Xk9';

test('sanitize cleans the free-text note on a node, not only its parameters', () => {
  const input = raw([
    node('Start', 'manualTrigger'),
    node('Fetch', 'httpRequest', { url: 'https://api.acme-crm.io/v1/orders' }, { notes: `key is ${fake.openai()}, ask ines.varga@brightlane.io` }),
  ], chain('Start', 'Fetch'));
  const before = JSON.stringify(input);
  const { workflow, changes } = sanitize(input, { credit: false });
  assert.equal(JSON.stringify(input), before, 'the original must not be changed');
  const text = JSON.stringify(workflow);
  assert.ok(!text.includes(fake.openai()), 'the key in node.notes survived');
  assert.ok(!text.includes('ines.varga@brightlane.io'), 'the email in node.notes survived');
  assert.match(workflow.nodes[1].notes, /REPLACE_WITH_YOUR_API_KEY/);
  assert.equal(changes.find((c) => c.kind === 'secrets').count, 1);
  assert.equal(changes.find((c) => c.kind === 'emails').count, 1);
});

test('sanitize cleans the workflow description of an API export', () => {
  const input = raw([node('Start', 'manualTrigger')], [], { description: `Uses ${fake.openai()}. Owner: ines.varga@brightlane.io` });
  const { workflow, changes } = sanitize(input, { credit: false });
  assert.ok(!workflow.description.includes(fake.openai()), 'the key in the description survived');
  assert.ok(!workflow.description.includes('ines.varga@brightlane.io'), 'the email in the description survived');
  assert.equal(changes.find((c) => c.kind === 'secrets').count, 1);
  assert.equal(changes.find((c) => c.kind === 'emails').count, 1);
  assert.equal(sanitize(raw([node('Start', 'manualTrigger')], [], { description: 'Sends the weekly report' }), { credit: false }).workflow.description, 'Sends the weekly report');
});

test('a Telegram bot token is found inside the bot API URL', () => {
  const url = 'https://api.telegram.org/bot' + telegram() + '/sendMessage';
  const hits = findSecrets(url, 'url');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].label, 'Telegram bot token');
  assert.equal(hits[0].value, telegram());
  assert.ok(!redact(url, 'url').includes(telegram().slice(12)));
  const { workflow } = sanitize(raw([node('Send', 'httpRequest', { url })]), { credit: false });
  assert.ok(!JSON.stringify(workflow).includes(telegram().slice(12)), 'the bot token survived sanitize');
  assert.equal(findSecrets('order 1234567890:' + 'a'.repeat(35)).length, 0, 'a placeholder-like run is not a token');
});

test('a connection URL with an empty user name still has its password found', () => {
  const url = 'redis://:' + dbPassword() + '@cache.internal:6379/0';
  const hits = findSecrets(url, 'url');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'url-credentials');
  assert.equal(hits[0].value, dbPassword());
  assert.ok(!hits[0].masked.includes(dbPassword()));
  assert.equal(redact(url), 'redis://:[secret hidden]@cache.internal:6379/0');
});

test('a fixed value written as an expression ("=abc") under a secret name is found', () => {
  assert.equal(findSecrets('=' + fake.hex(), 'X-API-Key')[0].value, fake.hex());
  assert.equal(findSecrets('=Wint3r!Garden42', 'password')[0].kind, 'password');
  // real expressions and placeholders stay quiet
  assert.equal(findSecrets('={{ $json.token }}', 'token').length, 0);
  assert.equal(findSecrets('={{ $env.API_KEY }}', 'X-API-Key').length, 0);
  assert.equal(findSecrets('=YOUR_API_KEY', 'apiKey').length, 0);
  const { workflow } = sanitize(raw([node('Call', 'httpRequest', { url: 'https://api.acme-crm.io/v1', headerParameters: { parameters: [{ name: 'X-API-Key', value: '=' + fake.hex() }] } })]), { credit: false });
  assert.ok(!JSON.stringify(workflow).includes(fake.hex()), 'the header value survived sanitize');
});

test('an AWS secret access key is found under its usual name', () => {
  const secret = 'Zk9Qw3Lm7Xv2Rt8Yp5Nb' + '1Hc6Jd4Mf0GsQ7Wk2Lz9';
  assert.equal(findSecrets(secret, 'aws_secret_access_key')[0].value, secret);
  assert.equal(findSecrets('const aws_secret_access_key = "' + secret + '";', 'jsCode')[0].value, secret);
  assert.equal(findSecrets('AWS_SECRET_ACCESS_KEY', 'aws_secret_access_key').length, 0);
});

test('a token or secret assigned in code is found', () => {
  assert.equal(findSecrets('const cfg = { token: "' + fake.bearer() + '" };', 'jsCode')[0].value, fake.bearer());
  assert.equal(findSecrets("const secret = '" + fake.hex() + "';", 'jsCode')[0].value, fake.hex());
  assert.equal(findSecrets('const token = "YOUR_TOKEN_HERE";', 'jsCode').length, 0);
  assert.equal(findSecrets('const token = $json.token;\nconst secret = "short";', 'jsCode').length, 0);
  const { workflow } = sanitize(raw([node('Run', 'code', { jsCode: 'const token = "' + fake.bearer() + '";\nreturn [];' })]), { credit: false });
  assert.ok(!JSON.stringify(workflow).includes(fake.bearer()), 'the token in the Code node survived sanitize');
});

test('a password written in SQL is found', () => {
  const sql = "ALTER USER app WITH PASSWORD '" + dbPassword() + "';";
  const hits = findSecrets(sql, 'query');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'password');
  assert.equal(hits[0].value, dbPassword());
  assert.equal(redact(sql, 'query'), "ALTER USER app WITH PASSWORD '[secret hidden]';");
  assert.equal(findSecrets("CREATE USER app IDENTIFIED BY '" + dbPassword() + "'", 'query')[0].value, dbPassword());
  assert.equal(findSecrets("ALTER USER app WITH PASSWORD 'changeme';", 'query').length, 0);
});

test('the published-version copy of the nodes in an API export is dropped', () => {
  const call = () => node('Call', 'httpRequest', { url: 'https://api.acme-crm.io/v1?api_key=' + fake.openai() });
  const input = raw([call()], [], { activeVersionId: 'v-77', activeVersion: { versionId: 'v-77', authors: 'Ines Varga', nodes: [call()], connections: {} } });
  const { workflow } = sanitize(input, { credit: false });
  const text = JSON.stringify(workflow);
  assert.ok(!text.includes(fake.openai()), 'the key survived inside activeVersion');
  assert.ok(!text.includes('Ines Varga'), 'the author name survived');
  assert.equal(workflow.activeVersion, undefined);
});

test('a sanitised connection URL is not reported as a password again', () => {
  const input = raw([node('Config', 'set', { values: { string: [{ name: 'dsn', value: 'postgres://appuser:' + dbPassword() + '@db.internal:5432/app' }] } })]);
  const first = sanitize(input, { credit: false });
  assert.ok(!JSON.stringify(first.workflow).includes(dbPassword()));
  const second = sanitize(first.workflow, { credit: false });
  assert.ok(!second.changes.some((c) => c.kind === 'secrets'), 'the second run still counts a secret');
  assert.deepEqual(second.workflow.nodes[0].parameters, first.workflow.nodes[0].parameters);
  const ids = analyze(JSON.stringify(first.workflow)).workflows[0].checks.findings.map((f) => f.id);
  assert.ok(!ids.includes('hardcoded-password'), 'the sanitised copy still raises hardcoded-password');
});

test('a URL password that contains an @ is hidden whole, in the text and in the finding', () => {
  const password = 'Tr0ub4' + '@dor' + 'Xk9';
  const url = 'postgres://appuser:' + password + '@db.internal:5432/app';
  const hits = findSecrets(url, 'url');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].value, password);
  assert.ok(!hits[0].masked.includes('dor' + 'Xk9'), 'the finding prints the end of the password');
  assert.equal(redact(url, 'url'), 'postgres://appuser:[secret hidden]@db.internal:5432/app');
});

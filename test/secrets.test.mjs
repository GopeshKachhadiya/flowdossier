import test from 'node:test';
import assert from 'node:assert/strict';
import { findSecrets, findPersonal, isPlaceholder, mask, nameHint, scanWorkflow } from '../site/assets/js/engine/secrets.js';
import { node, wf, fake } from './helpers.mjs';

test('provider keys are found and masked', () => {
  const key = fake.openai();
  const hits = findSecrets(`use ${key} here`);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'api-key');
  assert.equal(hits[0].value, key);
  assert.ok(!hits[0].masked.includes(key.slice(6, 20)), 'masked text must not contain the key');
  assert.equal(findSecrets(fake.slack())[0].label, 'Slack token');
});

test('Bearer header value', () => {
  const hits = findSecrets(`Bearer ${fake.bearer()}`);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'auth-header');
  assert.equal(hits[0].value, fake.bearer());
});

test('password inside a connection URL', () => {
  const hits = findSecrets('postgres://appuser:' + 'Tr0ub4dor' + 'Xk9' + '@db.internal:5432/app');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'url-credentials');
  assert.ok(!hits[0].masked.includes('Tr0ub4dor'));
});

test('private key block', () => {
  const hits = findSecrets(fake.pem());
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, 'private-key');
});

test('whole value under a secret-looking name', () => {
  assert.equal(findSecrets(fake.hex(), 'X-API-Key')[0].kind, 'api-key');
  assert.equal(findSecrets('Wint3r!Garden42', 'password')[0].kind, 'password');
  assert.equal(findSecrets(fake.hex(), 'description').length, 0);
});

test('inline assignments and query strings', () => {
  assert.equal(findSecrets(`const cfg = { apiKey: "${fake.hex()}" };`).length, 1);
  assert.equal(findSecrets(`https://api.example.com/v1/items?api_key=${fake.hex()}&page=2`).length, 1);
});

test('placeholders, expressions and ordinary text stay quiet', () => {
  for (const v of ['YOUR_API_KEY', 'your-api-key-here', 'xxxxxxxxxxxxxxxxxxxx', '<paste key>', 'sk-xxxxxxxxxxxxxxxxxxxxxxxx', 'Bearer YOUR_TOKEN_HERE', 'changeme', 'REPLACE_WITH_YOUR_API_KEY']) {
    assert.equal(findSecrets(v, 'apiKey').length, 0, v);
  }
  assert.equal(findSecrets('={{ $json.token }}', 'token').length, 0);
  assert.equal(findSecrets('={{ $env.API_KEY }}', 'apiKey').length, 0);
  assert.equal(findSecrets('Bearer {{ $credentials.token }}').length, 0);
  assert.equal(findSecrets('The quarterly report is ready for review by the finance team.').length, 0);
  assert.equal(findSecrets('https://api.example.com/v1/items?page=2&limit=50').length, 0);
  assert.equal(isPlaceholder('YOUR_API_KEY'), true);
  assert.equal(isPlaceholder(fake.hex()), false);
});

test('mask never returns the whole value', () => {
  for (const v of ['abc', 'abcdefghij', fake.hex()]) assert.ok(!mask(v).includes(v) || v.length <= 1);
});

test('personal data: emails and phone numbers', () => {
  const p = findPersonal('Send to maria.keller@brightlane.io or call +44 20 7946 0958.');
  assert.deepEqual(p.map((x) => x.kind).sort(), ['email', 'phone']);
  assert.equal(findPersonal('Contact user@example.com or jane.doe@yourcompany.com').length, 0);
  assert.equal(findPersonal('Order 1234567890 shipped on 2026-01-05').length, 0);
  assert.equal(findPersonal('={{ $json.email }}').length, 0);
});

test('nameHint reads sibling name fields', () => {
  const parent = { name: 'Authorization', value: 'x' };
  assert.equal(nameHint(parent, 'value'), 'Authorization');
  assert.equal(nameHint({ apiKey: 'x' }, 'apiKey'), 'apiKey');
});

test('scanWorkflow reports node and path; sticky notes are scanned for secrets only', () => {
  const w = wf([
    node('Call API', 'httpRequest', { url: 'https://api.example.com', headerParameters: { parameters: [{ name: 'Authorization', value: `Bearer ${fake.bearer()}` }] } }),
    node('Mail', 'emailSend', { toEmail: 'maria.keller@brightlane.io' }),
    node('Note', 'stickyNote', { content: `Ask maria.keller@brightlane.io. Key: ${fake.openai()}` }),
    node('Clean', 'set', { value: 'nothing here' }),
  ]);
  const hits = scanWorkflow(w);
  assert.ok(hits.some((h) => h.type === 'secret' && h.node === 'Call API'));
  assert.ok(hits.some((h) => h.type === 'personal' && h.node === 'Mail' && h.kind === 'email'));
  assert.ok(hits.some((h) => h.type === 'secret' && h.node === 'Note'));
  assert.ok(!hits.some((h) => h.type === 'personal' && h.node === 'Note'));
  assert.ok(!hits.some((h) => h.node === 'Clean'));
});

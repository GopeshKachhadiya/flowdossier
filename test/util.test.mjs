import test from 'node:test';
import assert from 'node:assert/strict';
import * as u from '../site/assets/js/engine/util.js';

test('baseType, typePackage and community detection', () => {
  assert.equal(u.baseType('n8n-nodes-base.httpRequest'), 'httpRequest');
  assert.equal(u.baseType('@n8n/n8n-nodes-langchain.agent'), 'agent');
  assert.equal(u.isCommunityType('n8n-nodes-base.set'), false);
  assert.equal(u.isCommunityType('@n8n/n8n-nodes-langchain.agent'), false);
  assert.equal(u.isCommunityType('n8n-nodes-acme.widget'), true);
  assert.equal(u.isCommunityType('@acme/n8n-nodes-acme.widget'), true);
  assert.equal(u.typePackage('@acme/n8n-nodes-acme.widget'), '@acme/n8n-nodes-acme');
});

test('truncate, plural, joinList, humanize', () => {
  assert.equal(u.truncate('abcdef', 4).length <= 4, true);
  assert.equal(u.truncate('abc', 10), 'abc');
  assert.equal(u.plural(1, 'node'), '1 node');
  assert.equal(u.plural(3, 'node'), '3 nodes');
  assert.equal(u.plural(2, 'address', 'addresses'), '2 addresses');
  assert.equal(u.joinList(['a']), 'a');
  assert.equal(u.joinList(['a', 'b']), 'a and b');
  assert.equal(u.joinList(['a', 'b', 'c']), 'a, b and c');
  assert.equal(u.joinList(['a', 'b'], 'or'), 'a or b');
  assert.equal(u.humanize('splitInBatches'), 'Split In Batches');
});

test('expressions and resource locators', () => {
  assert.equal(u.isExpression('={{ $json.a }}'), true);
  assert.equal(u.isExpression('plain'), false);
  assert.equal(u.hasExpression('Hello {{ $json.a }}'), true);
  assert.equal(u.rlValue({ __rl: true, value: 'abc', cachedResultName: 'My Sheet' }), 'My Sheet');
  assert.equal(u.rlRaw({ __rl: true, value: 'abc', cachedResultName: 'My Sheet' }), 'abc');
  assert.equal(u.rlValue('x'), 'x');
  assert.equal(u.show('={{ $json.a }}'), 'the incoming `a` field');
  assert.equal(u.show('={{ $env.API_BASE }}'), 'the environment variable `API_BASE`');
  assert.equal(u.show('={{ $("Get user").item.json.profile.email }}'), 'the `profile.email` field from "Get user"');
  assert.match(u.show('={{ $json.a.trim() }}'), /^the expression `/);
  assert.match(u.show('=Hello {{ $json.a }}'), /^the expression `/);
  assert.equal(u.show('hello'), '"hello"');
  assert.equal(u.show(''), '');
  assert.equal(u.show({ __rl: true, value: 'id1', cachedResultName: 'Leads' }), '"Leads"');
});

test('walkStrings visits every string with its parent and key', () => {
  const seen = [];
  const obj = { a: 'one', b: { c: ['two', { d: 'three' }] }, n: 5 };
  u.walkStrings(obj, (path, value, parent, key) => { seen.push([u.pathToString(path), value]); assert.equal(parent[key], value); });
  assert.deepEqual(seen.map((s) => s[1]).sort(), ['one', 'three', 'two']);
  assert.ok(seen.some(([p]) => p === 'b.c[1].d'));
});

test('hostOf, escapeMd, uuid, severityRank', () => {
  assert.equal(u.hostOf('https://api.example.com/v1?x=1'), 'api.example.com');
  assert.equal(u.hostOf('not a url'), '');
  assert.equal(u.escapeMd('a|b\nc'), 'a\\|b c');
  assert.match(u.uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-/);
  assert.ok(u.severityRank('high') < u.severityRank('medium'));
  assert.ok(u.severityRank('low') < u.severityRank('info'));
  const o = { a: [1, { b: 2 }] };
  const c = u.clone(o); c.a[1].b = 3;
  assert.equal(o.a[1].b, 2);
});

// Pre-launch robustness review: input shapes, hostile content, schedule wording, inventory.
// Every fixture here is written by hand; no real workflow text.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, parseInput } from '../site/assets/js/engine/index.js';
import { cronToWords } from '../site/assets/js/engine/schedule.js';
import { opWords } from '../site/assets/js/engine/graph.js';

const B = 'n8n-nodes-base.';
const base = () => ({
  name: 'Review',
  nodes: [
    { name: 'Start', type: B + 'manualTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
    { name: 'Next', type: B + 'set', typeVersion: 1, position: [200, 0], parameters: {} },
  ],
  connections: { Start: { main: [[{ node: 'Next', type: 'main', index: 0 }]] } },
});

test('parse: a workflow export stringified twice is unwrapped', () => {
  const r = parseInput(JSON.stringify(JSON.stringify(base())));
  assert.equal(r.ok, true, r.errors.join(' '));
  assert.equal(r.workflows[0].name, 'Review');
  const s = parseInput(JSON.stringify('hello'));
  assert.equal(s.ok, false);
  assert.match(s.errors[0], /single value/);
});

test('schedule: a cron step of 1 reads "every hour", not "every 1 hours"', () => {
  assert.equal(cronToWords('0 */1 * * *'), 'every hour at minute 0');
  assert.equal(cronToWords('*/1 * * * * *'), 'every second');
  assert.equal(cronToWords('*/1 9-17 * * *'), 'every minute between 09:00 and 17:59');
  assert.equal(cronToWords('0 */2 * * *'), 'every 2 hours at minute 0');
});

test('schedule: a 6-field cron with a repeating seconds field is not described as one run', () => {
  assert.equal(cronToWords('*/10 5 * * * *'), 'on the cron schedule `*/10 5 * * * *`');
  assert.equal(cronToWords('* 0 9 * * *'), 'on the cron schedule `* 0 9 * * *`');
  assert.equal(cronToWords('0 0 9 * * *'), 'every day at 09:00');
  assert.equal(cronToWords('*/10 * * * * *'), 'every 10 seconds');
});

test('inventory: a node without a type is not listed as a community package', () => {
  const w = base();
  w.nodes.push({ name: 'Typeless', parameters: {} });
  const r = analyze(w);
  assert.equal(r.ok, true);
  assert.deepEqual(r.workflows[0].inventory.communityNodes.map((c) => c.package), []);
  const w2 = base();
  w2.nodes.push({ name: 'Community', type: 'n8n-nodes-acme.widget', parameters: {} });
  assert.deepEqual(analyze(w2).workflows[0].inventory.communityNodes.map((c) => c.package), ['n8n-nodes-acme']);
});

test('inventory: node types named like Object.prototype members do not invent webhooks', () => {
  for (const t of ['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf']) {
    const w = base();
    w.nodes.push({ name: 'Odd', type: B + t, parameters: {} });
    const r = analyze(w);
    assert.equal(r.ok, true);
    assert.deepEqual(r.workflows[0].inventory.webhooks, [], t);
  }
  const w = base();
  w.nodes.push({ name: 'Hook', type: B + 'webhook', parameters: { path: 'in', authentication: 'constructor' } });
  const hook = analyze(w).workflows[0].inventory.webhooks[0];
  assert.equal(hook.kind, 'Webhook');
  assert.equal(typeof hook.authLabel, 'string');
});

test('graph: opWords never returns an Object.prototype member', () => {
  assert.equal(opWords('constructor'), 'constructor');
  assert.equal(opWords('toString'), 'to string');
  assert.equal(opWords('equals'), 'equals');
});

test('inventory: a host cut short by an expression is not listed as a host', () => {
  const hosts = (url) => {
    const w = base();
    w.nodes.push({ name: 'Call', type: B + 'httpRequest', typeVersion: 4, position: [400, 0], parameters: { url } });
    return analyze(w).workflows[0].inventory.hosts.map((h) => h.host);
  };
  assert.deepEqual(hosts('=https://api-{{ $json.env }}.example.com/v1'), []);
  assert.deepEqual(hosts('=https://eu{{ $json.n }}.example.com/x'), []);
  assert.deepEqual(hosts('=https://shop{{ $json.id }}'), []);
  assert.deepEqual(hosts('=https://example.com{{ $json.path }}'), ['example.com']);
  assert.deepEqual(hosts('http://ntfy:8080/topic'), ['ntfy']);
});

test('inventory: $env?.X and $vars?.X (optional chaining in Code nodes) are listed', () => {
  const w = base();
  w.nodes.push({ name: 'Code', type: B + 'code', typeVersion: 2, position: [400, 0], parameters: { jsCode: 'const a = $env?.REVIEW_KEY; const b = $vars?.REVIEW_VAR; const c = $env.PLAIN_KEY; return [];' } });
  const inv = analyze(w).workflows[0].inventory;
  assert.deepEqual(inv.envVars.map((e) => e.name), ['PLAIN_KEY', 'REVIEW_KEY']);
  assert.deepEqual(inv.vars.map((e) => e.name), ['REVIEW_VAR']);
});

test('schedule: a Schedule Trigger rule set by an expression is not described with default times', () => {
  const words = (rule) => analyze({ name: 'S', nodes: [{ name: 'Timer', type: B + 'scheduleTrigger', typeVersion: 1.2, position: [0, 0], parameters: { rule: { interval: [rule] } } }], connections: {} }).workflows[0].inventory.schedules[0].words;
  assert.deepEqual(words({ field: 'days', triggerAtHour: '={{ $vars.hour }}' }), ['at times set by an expression']);
  assert.deepEqual(words({ field: 'hours', hoursInterval: '={{ $json.every }}' }), ['at times set by an expression']);
  assert.deepEqual(words({ field: 'days', triggerAtHour: 9 }), ['every day at 09:00']);
});

test('parse: a workflow wrapped as an n8n item ([{ json: workflow }]) is found', () => {
  const r = parseInput(JSON.stringify([{ json: base() }]));
  assert.equal(r.ok, true, r.errors.join(' '));
  assert.equal(r.workflows[0].name, 'Review');
  assert.equal(r.workflows[0].nodes.length, 2);
});

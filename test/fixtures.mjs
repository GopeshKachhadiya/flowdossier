// A realistic raw export written for the tests (not taken from any real workflow).
import { node, connect, fake, L } from './helpers.mjs';

export function richRaw() {
  const nodes = [
    node('New order', 'webhook', { path: 'orders/new', httpMethod: 'POST', authentication: 'none', responseMode: 'responseNode' }, { webhookId: 'aaaa1111-2222-3333-4444-bbbbcccc0000', position: [0, 0] }),
    node('Is it paid?', 'if', { conditions: { conditions: [{ leftValue: '={{ $json.body.status }}', rightValue: 'paid', operator: { type: 'string', operation: 'equals' } }] } }, { position: [220, 0] }),
    node('Fetch customer', 'httpRequest', { url: 'https://api.shopdesk.io/v2/customers', headerParameters: { parameters: [{ name: 'Authorization', value: `Bearer ${fake.bearer()}` }] } }, { position: [440, -100], credentials: { httpHeaderAuth: { id: '31', name: 'Shopdesk prod key' } } }),
    node('Tell the team', 'slack', { resource: 'message', operation: 'post', channelId: { __rl: true, value: 'C01', cachedResultName: 'orders' }, text: '=New order from {{ $json.name }}, ask maria.keller@brightlane.io' }, { position: [660, -100], credentials: { slackApi: { id: '12', name: 'Brightlane Slack' } } }),
    node('Reply ok', 'respondToWebhook', {}, { position: [880, -100] }),
    node('Reply unpaid', 'respondToWebhook', { respondWith: 'text', responseBody: 'not paid' }, { position: [440, 120] }),
    node('Nightly', 'scheduleTrigger', { rule: { interval: [{ field: 'days', triggerAtHour: 2 }] } }, { position: [0, 500] }),
    node('Summarise', L + 'agent', { text: 'Summarise the orders of the day.' }, { position: [220, 500] }),
    node('Model', L + 'lmChatOpenAi', { model: { __rl: true, value: 'gpt-4o-mini' } }, { position: [200, 700], credentials: { openAiApi: { id: '44', name: 'OpenAI (client)' } } }),
    node('Section note', 'stickyNote', { content: '## Order intake\nCalled by the shop on every new order.', width: 700, height: 320 }, { position: [-60, -180] }),
  ];
  return {
    id: 'Wf9xK2',
    name: 'Order intake and nightly summary',
    active: true,
    versionId: 'f0e1d2c3-0000-4000-8000-000000000001',
    meta: { instanceId: 'a'.repeat(64), templateCredsSetupCompleted: true },
    tags: [{ id: '5', name: 'client-brightlane', createdAt: '2026-01-01' }],
    nodes,
    connections: connect([
      ['New order', 'Is it paid?'], ['Is it paid?', 'Fetch customer', { out: 0 }], ['Is it paid?', 'Reply unpaid', { out: 1 }],
      ['Fetch customer', 'Tell the team'], ['Tell the team', 'Reply ok'],
      ['Nightly', 'Summarise'], ['Model', 'Summarise', { type: 'ai_languageModel' }],
    ]),
    settings: { executionOrder: 'v1', errorWorkflow: 'ErrWf77' },
    pinData: { 'New order': [{ json: { body: { status: 'paid', email: 'real.person@brightlane.io' } } }] },
    staticData: { lastRun: 123 },
  };
}

/** A long linear-ish workflow for size tests. */
export function bigRaw(count = 150) {
  const nodes = [node('Start here', 'manualTrigger', {}, { position: [0, 0] })];
  const links = [];
  const kinds = ['set', 'httpRequest', 'if', 'code', 'slack', 'googleSheets', 'merge', 'filter'];
  for (let i = 1; i < count; i++) {
    const kind = kinds[i % kinds.length];
    const name = `${i}. ${['Prepare', 'Fetch', 'Check', 'Transform', 'Notify', 'Record', 'Combine', 'Keep'][i % 8]} the batch for region ${i} and hand it on`;
    nodes.push(node(name, kind, kind === 'httpRequest' ? { url: `https://api${i % 5}.acme.io/v1/items` } : kind === 'code' ? { jsCode: 'return items;' } : {}, { position: [(i % 15) * 240, Math.floor(i / 15) * 200] }));
    links.push([nodes[i - 1].name, name]);
    if (kind === 'if' && i + 2 < count) links.push([name, `__skip_${i}`, { out: 1 }]);
  }
  // resolve the skip links to the node two steps ahead, so branches rejoin
  const resolved = links.map(([a, b, o]) => (b.startsWith('__skip_') ? [a, nodes[+b.slice(7) + 2].name, o] : [a, b, o]));
  return { name: 'Regional batch pipeline with a deliberately long workflow name to test wrapping', nodes, connections: connect(resolved), active: false, settings: {} };
}

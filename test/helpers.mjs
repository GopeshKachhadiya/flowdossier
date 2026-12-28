// Small builders for test workflows. Everything here is written by us; no real workflow text.
import { parseInput } from '../site/assets/js/engine/parse.js';

export const B = 'n8n-nodes-base.';
export const L = '@n8n/n8n-nodes-langchain.';

let counter = 0;
/** node('Name', 'webhook', {params}, {extra top-level fields}) */
export function node(name, type, parameters = {}, extra = {}) {
  counter++;
  return {
    id: `id-${counter}`,
    name,
    type: type.includes('.') ? type : B + type,
    typeVersion: 1,
    position: [(counter % 10) * 220, Math.floor(counter / 10) * 180],
    parameters,
    ...extra,
  };
}

/** links: ['A', 'B'] or ['A', 'B', {type, out, in}] */
export function connect(links) {
  const c = {};
  for (const [from, to, o = {}] of links) {
    const type = o.type || 'main';
    const out = o.out || 0;
    c[from] ||= {};
    c[from][type] ||= [];
    while (c[from][type].length <= out) c[from][type].push([]);
    c[from][type][out].push({ node: to, type, index: o.in || 0 });
  }
  return c;
}

/** chain('A','B','C') -> [['A','B'],['B','C']] */
export const chain = (...names) => names.slice(1).map((n, i) => [names[i], n]);

export function raw(nodes, links = [], extra = {}) {
  return { name: 'Test workflow', nodes, connections: connect(links), active: true, settings: { executionOrder: 'v1' }, ...extra };
}

/** Normalised workflow, as the engine sees it. */
export function wf(nodes, links = [], extra = {}) {
  const r = parseInput(raw(nodes, links, extra));
  if (!r.ok) throw new Error(r.errors.join(' '));
  return r.workflows[0];
}

// Secret-shaped test values are assembled at run time so no token-shaped literal sits in the repo.
export const fake = {
  openai: () => 'sk-' + 'proj-' + 'Zk9Qw3Lm7Xv2'.repeat(3),
  slack: () => 'xox' + 'b-' + '4829174650-' + 'Qm7Zk9Lw3Xv2Rt8Yp',
  bearer: () => 'q7Zk9Lw3Xv2Rt8Yp5Nb1Hc6Jd4Mf0Gs',
  hex: () => '9f3c1a7e5b2d8046' + 'c1e7a93b5d2f6084',
  pem: () => ['-----BEGIN ' + 'PRIVATE KEY-----', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC'.repeat(4), '-----END ' + 'PRIVATE KEY-----'].join('\n'),
};

// sanitize: a copy of the workflow that is safe to hand to someone else.
// Works on the raw export so every field n8n needs for import is kept.
import { isObj, str, clone, walkStrings, uuid, plural } from './util.js';
import { isStickyType } from './catalog.js';
import { findSecrets, findPersonal, nameHint } from './secrets.js';
import { credentialLabel } from './inventory.js';

const SECRET_PLACEHOLDER = {
  'api-key': 'REPLACE_WITH_YOUR_API_KEY',
  'auth-header': 'REPLACE_WITH_YOUR_TOKEN',
  password: 'REPLACE_WITH_YOUR_PASSWORD',
  'url-credentials': 'REPLACE_WITH_YOUR_PASSWORD',
  'private-key': 'REPLACE_WITH_YOUR_PRIVATE_KEY',
};
const PERSONAL_PLACEHOLDER = { email: 'person@example.com', phone: '+10000000000' };
const TOP_LEVEL_DROP = ['id', 'versionId', 'shared', 'homeProject', 'sharedWithProjects', 'usedCredentials', 'owner', 'ownedBy', 'scopes', 'parentFolder', 'createdAt', 'updatedAt', 'triggerCount', 'isArchived', 'activeVersionId', 'activeVersion', 'versionCounter'];

function replaceRanges(text, hits, placeholderFor) {
  let out = text;
  for (const h of hits.slice().sort((a, b) => b.start - a.start)) out = out.slice(0, h.start) + placeholderFor(h) + out.slice(h.end);
  return out;
}

export function stickyNode(name, content, position, width, height, color) {
  return {
    parameters: { content, height, width, ...(color ? { color } : {}) },
    type: 'n8n-nodes-base.stickyNote',
    typeVersion: 1,
    position,
    id: uuid(),
    name,
  };
}

export function uniqueName(nodes, wanted) {
  const names = new Set(nodes.map((n) => (isObj(n) ? str(n.name) : '')));
  if (!names.has(wanted)) return wanted;
  for (let i = 2; i < 1000; i++) if (!names.has(`${wanted} ${i}`)) return `${wanted} ${i}`;
  return `${wanted} ${uuid().slice(0, 6)}`;
}

/** Top-left corner of everything on the canvas. */
export function canvasBounds(nodes) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const n of nodes) {
    if (!isObj(n) || !Array.isArray(n.position)) continue;
    const x = +n.position[0]; const y = +n.position[1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const sticky = isStickyType(n.type);
    const w = sticky && isObj(n.parameters) && Number.isFinite(+n.parameters.width) ? +n.parameters.width : sticky ? 240 : 100;
    const h = sticky && isObj(n.parameters) && Number.isFinite(+n.parameters.height) ? +n.parameters.height : sticky ? 160 : 100;
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x + w); maxY = Math.max(maxY, y + h);
  }
  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

/**
 * @param {object} raw one workflow export object
 * @param {{credit?: boolean, creditText?: string}} [opts]
 * @returns {{workflow: object, changes: Array<{kind:string,count:number,text:string}>, total:number}}
 */
export function sanitize(raw, opts = {}) {
  const wf = isObj(raw) ? clone(raw) : {};
  const changes = [];
  const log = (kind, count, text) => { if (count > 0) changes.push({ kind, count, text }); };
  if (!Array.isArray(wf.nodes)) wf.nodes = [];
  if (!isObj(wf.connections)) wf.connections = {};

  // 1. credentials: neutral names, no instance IDs
  const credNames = new Map(); // type + original name -> neutral name
  const perType = new Map();
  let credRefs = 0;
  for (const node of wf.nodes) {
    if (!isObj(node) || !isObj(node.credentials)) continue;
    for (const type of Object.keys(node.credentials)) {
      const c = node.credentials[type];
      const original = isObj(c) ? str(c.name) : str(c);
      const key = `${type}\u0000${original}`;
      if (!credNames.has(key)) {
        const n = (perType.get(type) || 0) + 1;
        perType.set(type, n);
        credNames.set(key, { type, n });
      }
      credRefs++;
    }
  }
  for (const node of wf.nodes) {
    if (!isObj(node) || !isObj(node.credentials)) continue;
    for (const type of Object.keys(node.credentials)) {
      const c = node.credentials[type];
      const original = isObj(c) ? str(c.name) : str(c);
      const { n } = credNames.get(`${type}\u0000${original}`);
      const label = credentialLabel(type) || 'Credential';
      node.credentials[type] = { name: perType.get(type) > 1 ? `${label} ${n}` : label };
    }
  }
  log('credentials', credRefs, `${plural(credRefs, 'credential reference')} (${plural(credNames.size, 'credential')}) renamed to neutral names, instance IDs removed`);

  // 2. pinned and static data
  const pinned = isObj(wf.pinData) ? Object.keys(wf.pinData).length : 0;
  if ('pinData' in wf) wf.pinData = {};
  log('pinData', pinned, `Pinned data removed from ${plural(pinned, 'node')}`);
  if (wf.staticData != null && !(isObj(wf.staticData) && !Object.keys(wf.staticData).length)) { wf.staticData = null; log('staticData', 1, 'Saved static data (polling cursors and similar) removed'); }

  // 3. instance identifiers and ownership
  let metaCount = 0;
  if (isObj(wf.meta)) {
    for (const k of ['instanceId', 'templateId', 'templateCredsSetupCompleted']) if (k in wf.meta) { delete wf.meta[k]; metaCount++; }
    if (!Object.keys(wf.meta).length) delete wf.meta;
  }
  for (const k of TOP_LEVEL_DROP) if (k in wf) { delete wf[k]; metaCount++; }
  if (Array.isArray(wf.tags)) wf.tags = wf.tags.map((t) => (isObj(t) ? { name: str(t.name) } : t)).filter((t) => (isObj(t) ? t.name : t));
  log('meta', metaCount, `${plural(metaCount, 'instance or ownership field')} removed (instance ID, workflow ID, version, owner, timestamps)`);
  if (isObj(wf.settings) && str(wf.settings.errorWorkflow)) { delete wf.settings.errorWorkflow; log('errorWorkflow', 1, 'Link to your error workflow removed (it points at a workflow ID on your instance)'); }

  // 4. webhook IDs
  let hooks = 0;
  for (const node of wf.nodes) {
    if (!isObj(node) || !str(node.webhookId)) continue;
    const fresh = uuid();
    // a path that is the webhook ID itself (what n8n fills in for a new webhook) is the live address, so it changes with it
    if (isObj(node.parameters) && node.parameters.path === node.webhookId) node.parameters.path = fresh;
    node.webhookId = fresh; hooks++;
  }
  log('webhookId', hooks, `${plural(hooks, 'webhook ID')} replaced with new random IDs`);

  // 5. secrets and personal data written into parameters
  let secrets = 0; let emails = 0; let phones = 0;
  const secretNodes = new Set(); const personalNodes = new Set();
  for (const node of wf.nodes) {
    if (!isObj(node)) continue;
    const sticky = isStickyType(node.type);
    const scrub = (path, value, parent, key) => {
      let text = value;
      const s = findSecrets(text, nameHint(parent, key));
      if (s.length) {
        text = replaceRanges(text, s, (h) => SECRET_PLACEHOLDER[h.kind] || 'REPLACE_ME');
        secrets += s.length; secretNodes.add(str(node.name));
      }
      if (!sticky) {
        const p = findPersonal(text);
        if (p.length) {
          text = replaceRanges(text, p, (h) => PERSONAL_PLACEHOLDER[h.kind]);
          for (const h of p) { if (h.kind === 'email') emails++; else phones++; }
          personalNodes.add(str(node.name));
        }
      }
      if (text !== value) parent[key] = text;
    };
    if (isObj(node.parameters)) walkStrings(node.parameters, scrub);
    if (typeof node.notes === 'string') scrub(['notes'], node.notes, node, 'notes'); // the free-text note on the node itself
  }
  // the workflow description (API exports) is free text too
  if (typeof wf.description === 'string') {
    const s = findSecrets(wf.description);
    let text = replaceRanges(wf.description, s, (h) => SECRET_PLACEHOLDER[h.kind] || 'REPLACE_ME');
    const p = findPersonal(text);
    text = replaceRanges(text, p, (h) => PERSONAL_PLACEHOLDER[h.kind]);
    secrets += s.length;
    for (const h of p) { if (h.kind === 'email') emails++; else phones++; }
    wf.description = text;
  }
  log('secrets', secrets, `${plural(secrets, 'hard-coded secret')} replaced with placeholders in ${plural(secretNodes.size, 'node')}`);
  log('emails', emails, `${plural(emails, 'email address', 'email addresses')} replaced with person@example.com`);
  log('phones', phones, `${plural(phones, 'phone number')} replaced with +10000000000`);

  // 6. optional credit note
  if (opts.credit !== false && opts.creditText) {
    const b = canvasBounds(wf.nodes);
    wf.nodes.push(stickyNode(uniqueName(wf.nodes, 'About this copy'), opts.creditText, [Math.round(b.minX), Math.round(b.minY - 220)], 380, 160, 7));
    changes.push({ kind: 'credit', count: 1, text: 'One sticky note added that says this copy was sanitised (switch it off with the checkbox)' });
  }

  const total = changes.filter((c) => c.kind !== 'credit').reduce((n, c) => n + c.count, 0);
  if (!total) changes.unshift({ kind: 'none', count: 0, text: 'Nothing sensitive was found: no credential references, pinned data, hard-coded secrets or personal details' });
  return { workflow: wf, changes, total };
}

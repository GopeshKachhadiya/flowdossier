// parse: turn whatever the user dropped into a list of normalised workflows.
// Never throws. Returns { ok, workflows, errors, warnings }.
import { isObj, str, asArray } from './util.js';

const MAX_WORKFLOWS = 500;

function looksLikeWorkflow(v) {
  return isObj(v) && Array.isArray(v.nodes);
}

/** Find workflow-shaped objects inside the common export wrappers. */
function collect(value, out, depth = 0) {
  if (depth > 6 || out.length >= MAX_WORKFLOWS) return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, out, depth + 1);
    return;
  }
  if (!isObj(value)) return;
  // A wrapper can carry its own "nodes" list of node-type metadata (the template API does),
  // so a nested "workflow" object that looks like a workflow always wins over its wrapper.
  // { workflow: { name, ..., nodes: [metadata], workflow: { nodes, connections } } }
  // { workflow: { nodes, connections } }
  if (isObj(value.workflow)) {
    const inner = value.workflow;
    if (isObj(inner.workflow) && looksLikeWorkflow(inner.workflow)) {
      out.push({ wf: inner.workflow, outer: inner });
      return;
    }
    if (looksLikeWorkflow(inner)) {
      out.push({ wf: inner, outer: value });
      return;
    }
  }
  if (looksLikeWorkflow(value)) {
    out.push({ wf: value, outer: null });
    return;
  }
  for (const key of ['data', 'workflows', 'items', 'results', 'json']) {
    if (key in value && value[key] && typeof value[key] === 'object') {
      const before = out.length;
      collect(value[key], out, depth + 1);
      if (out.length > before) return;
    }
  }
}

function normPosition(p, i) {
  if (Array.isArray(p) && p.length >= 2 && Number.isFinite(+p[0]) && Number.isFinite(+p[1])) return [+p[0], +p[1]];
  if (isObj(p) && Number.isFinite(+p.x) && Number.isFinite(+p.y)) return [+p.x, +p.y];
  // No usable position: lay out on a simple grid so the diagram still works.
  return [(i % 8) * 240, Math.floor(i / 8) * 180];
}

function normNode(raw, i, warnings) {
  const n = isObj(raw) ? raw : {};
  let name = str(n.name).trim();
  if (!name) {
    name = `Unnamed node ${i + 1}`;
    warnings.push(`Node ${i + 1} has no name; called "${name}" in this dossier.`);
  }
  const type = str(n.type).trim() || 'unknown';
  return {
    id: str(n.id),
    name,
    type,
    typeVersion: Number.isFinite(+n.typeVersion) ? +n.typeVersion : 1,
    position: normPosition(n.position, i),
    hasPosition: Array.isArray(n.position) || isObj(n.position),
    parameters: isObj(n.parameters) ? n.parameters : {},
    credentials: isObj(n.credentials) ? n.credentials : {},
    disabled: n.disabled === true,
    notes: str(n.notes).trim(),
    continueOnFail: n.continueOnFail === true,
    onError: str(n.onError),
    retryOnFail: n.retryOnFail === true,
    maxTries: Number.isFinite(+n.maxTries) ? +n.maxTries : undefined,
    waitBetweenTries: Number.isFinite(+n.waitBetweenTries) ? +n.waitBetweenTries : undefined,
    alwaysOutputData: n.alwaysOutputData === true,
    executeOnce: n.executeOnce === true,
    webhookId: str(n.webhookId),
    index: i,
  };
}

function normWorkflow(wf, outer, index, warnings) {
  const rawNodes = Array.isArray(wf.nodes) ? wf.nodes : [];
  const nodes = [];
  rawNodes.forEach((n, i) => {
    if (!isObj(n)) { warnings.push(`Entry ${i + 1} in "nodes" is not an object and was skipped.`); return; }
    nodes.push(normNode(n, i, warnings));
  });
  const meta = isObj(wf.meta) ? wf.meta : {};
  const outerName = outer && typeof outer.name === 'string' ? outer.name : '';
  const name = str(wf.name).trim() || str(outerName).trim() || (isObj(outer) && isObj(outer.meta) ? '' : '') || `Untitled workflow${index ? ' ' + (index + 1) : ''}`;
  const tags = asArray(wf.tags).map((t) => (isObj(t) ? str(t.name) : str(t))).filter(Boolean);
  return {
    name,
    id: str(wf.id),
    active: typeof wf.active === 'boolean' ? wf.active : undefined,
    nodes,
    connections: isObj(wf.connections) ? wf.connections : {},
    settings: isObj(wf.settings) ? wf.settings : {},
    pinData: isObj(wf.pinData) ? wf.pinData : {},
    staticData: wf.staticData,
    meta,
    tags,
    versionId: str(wf.versionId),
    hasName: Boolean(str(wf.name).trim() || str(outerName).trim()),
    raw: wf,
  };
}

function describeJsonError(text, err) {
  const msg = str(err && err.message);
  const m = /position (\d+)/.exec(msg);
  let where = '';
  if (m) {
    const pos = +m[1];
    const before = text.slice(0, pos);
    const line = before.split('\n').length;
    const col = pos - before.lastIndexOf('\n');
    where = ` (line ${line}, column ${col})`;
  }
  const t = text.trimStart();
  if (!t) return 'The input is empty. Paste or drop an n8n workflow export (a .json file).';
  if (t[0] !== '{' && t[0] !== '[') return 'This does not look like JSON. An n8n workflow export starts with "{" (one workflow) or "[" (several).';
  return `The JSON could not be read${where}. It may be cut off or edited by hand. Export the workflow again from n8n (menu > Download) and retry.`;
}

/**
 * @param {string|object} input  raw text or an already-parsed value
 * @returns {{ok:boolean, workflows:Array, errors:string[], warnings:string[]}}
 */
export function parseInput(input) {
  const errors = [];
  const warnings = [];
  let value = input;
  try {
    if (typeof input === 'string') {
      let text = input;
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      if (!text.trim()) return { ok: false, workflows: [], errors: [describeJsonError('', null)], warnings };
      try {
        value = JSON.parse(text);
        // An export that was stringified twice (a JSON string holding the JSON) is unwrapped.
        for (let i = 0; i < 3 && typeof value === 'string' && /^\s*[{[]/.test(value); i++) value = JSON.parse(value);
      } catch (e) {
        return { ok: false, workflows: [], errors: [describeJsonError(text, e)], warnings };
      }
    }
    if (value == null || typeof value !== 'object') {
      return { ok: false, workflows: [], errors: ['The file holds a single value, not a workflow. An n8n export is a JSON object with a "nodes" list.'], warnings };
    }
    const found = [];
    collect(value, found);
    if (!found.length) {
      const keys = isObj(value) ? Object.keys(value).slice(0, 6).join(', ') : '';
      errors.push(
        'No workflow found in this JSON. An n8n export has a "nodes" list and a "connections" object' +
          (keys ? ` (this file has: ${keys}).` : '.'),
      );
      return { ok: false, workflows: [], errors, warnings };
    }
    const workflows = found.map((f, i) => normWorkflow(f.wf, f.outer, i, warnings));
    const usable = workflows.filter((w) => w.nodes.length > 0);
    if (!usable.length) {
      errors.push('The workflow has no nodes, so there is nothing to document.');
      return { ok: false, workflows: [], errors, warnings };
    }
    if (usable.length < workflows.length) warnings.push(`${workflows.length - usable.length} empty workflow(s) were skipped.`);
    return { ok: true, workflows: usable, errors, warnings };
  } catch (e) {
    return { ok: false, workflows: [], errors: [`This file could not be read as an n8n workflow (${str(e && e.message) || 'unknown problem'}).`], warnings };
  }
}

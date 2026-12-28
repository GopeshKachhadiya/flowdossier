// Engine entry point: text in, analysed workflows out. No DOM, no network, no storage.
import { str, baseType } from './util.js';
import { parseInput } from './parse.js';
import { buildGraph } from './graph.js';
import { describeAll, buildWalkthrough } from './describe.js';
import { buildInventory } from './inventory.js';
import { scanWorkflow, redact } from './secrets.js';
import { runChecks } from './checks.js';
import { buildOverview, buildSetup, buildRunbook } from './runbook.js';
import { isStickyType } from './catalog.js';

export { parseInput } from './parse.js';
export { sanitize } from './sanitize.js';
export { annotate } from './annotate.js';
export { toMarkdown, bulkToMarkdown } from './export-md.js';
export { findingsCsv } from './export-csv.js';
export { verifyLicense } from './license.js';
export { RULES, ruleById } from './checks.js';
export { redact } from './secrets.js';

/** Analyse one normalised workflow (from parseInput). Throws only on engine bugs; use analyze() for safety. */
export function analyzeWorkflow(wf) {
  const graph = buildGraph(wf);
  const descriptions = describeAll(wf, graph);
  const walkthrough = buildWalkthrough(wf, graph, descriptions);
  const inventory = buildInventory(wf, graph);
  const hits = scanWorkflow(wf);
  const checks = runChecks(wf, graph, inventory, hits);
  const overview = buildOverview(wf, graph, inventory, descriptions, checks);
  const setup = buildSetup(wf, graph, inventory);
  const runbook = buildRunbook(wf, graph, inventory, descriptions);

  // where each node sits in the walkthrough, for the node reference
  const place = new Map();
  for (const flow of walkthrough) {
    for (const row of flow.rows) if (row.kind === 'step' && !place.has(row.node)) place.set(row.node, { flow: flow.index, step: row.num });
  }
  const findingsByNode = new Map();
  for (const f of checks.findings) for (const n of f.nodes) (findingsByNode.get(n) || findingsByNode.set(n, []).get(n)).push(f.id);

  let specific = 0; let generic = 0;
  const nodes = [];
  for (const node of wf.nodes) {
    if (isStickyType(node.type)) continue;
    const d = descriptions.get(node);
    if (d.specific) specific++; else generic++;
    nodes.push({
      name: node.name,
      type: node.type,
      base: baseType(node.type),
      version: node.typeVersion,
      label: d.label,
      category: d.category,
      service: d.service,
      text: d.text,
      specific: d.specific,
      disabled: node.disabled,
      notes: redact(node.notes),
      credentials: Object.keys(node.credentials || {}),
      attachedTo: graph.attachedTo.get(node.name) || [],
      place: place.get(node.name) || null,
      findings: findingsByNode.get(node.name) || [],
    });
  }

  return {
    name: wf.name,
    hasName: wf.hasName,
    active: wf.active,
    wf,
    graph,
    descriptions,
    walkthrough,
    inventory,
    hits,
    checks,
    overview,
    setup,
    runbook,
    nodes,
    stats: {
      nodes: graph.work.length,
      stickies: graph.stickies.length,
      triggers: graph.triggers.length,
      flows: graph.flows.length,
      connections: graph.edges.length,
      credentials: inventory.credentials.length,
      services: inventory.services.length,
      specific,
      generic,
    },
  };
}

/**
 * Parse and analyse. Never throws.
 * @param {string|object} input JSON text or an already parsed value
 * @returns {{ok:boolean, errors:string[], warnings:string[], workflows:Array}}
 */
export function analyze(input) {
  let parsed;
  try { parsed = parseInput(input); } catch (e) { return { ok: false, errors: [`Could not read the input: ${e && e.message ? e.message : e}`], warnings: [], workflows: [] }; }
  if (!parsed.ok) return { ok: false, errors: parsed.errors, warnings: parsed.warnings || [], workflows: [] };
  const workflows = [];
  const warnings = (parsed.warnings || []).slice();
  for (const wf of parsed.workflows) {
    try { workflows.push(analyzeWorkflow(wf)); } catch (e) { warnings.push(`"${wf.name}" could not be analysed: ${e && e.message ? e.message : e}`); }
  }
  if (!workflows.length) return { ok: false, errors: ['No workflow in this input could be analysed.', ...warnings], warnings: [], workflows: [] };
  return { ok: true, errors: [], warnings, workflows };
}

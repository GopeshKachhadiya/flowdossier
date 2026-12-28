// graph: nodes, edges, triggers, execution order, branches, loops, orphans, sticky notes.
import { isObj, str, baseType, truncate, show } from './util.js';
import { isStickyType, isTriggerType } from './catalog.js';

const LOGIC_BASES = new Set(['if', 'switch', 'filter', 'merge', 'compareDatasets', 'textClassifier']);
const CONDITION_BASES = new Set(['if', 'switch', 'filter', 'compareDatasets', 'removeDuplicates', 'limit', 'textClassifier']);
const NODE_W = 100;
const NODE_H = 100;

function readEdges(wf, byName, dangling) {
  const edges = [];
  const conns = isObj(wf.connections) ? wf.connections : {};
  for (const src of Object.keys(conns)) {
    const byType = conns[src];
    if (!isObj(byType)) continue;
    for (const type of Object.keys(byType)) {
      const outputs = byType[type];
      if (!Array.isArray(outputs)) continue;
      outputs.forEach((targets, outIndex) => {
        if (!Array.isArray(targets)) return;
        for (const t of targets) {
          if (!isObj(t) || !str(t.node)) continue;
          const to = str(t.node);
          if (!byName.has(src) || !byName.has(to)) {
            dangling.push({ from: src, to, type, missing: !byName.has(src) ? src : to });
            continue;
          }
          edges.push({ from: src, to, type, fromIndex: outIndex, toIndex: Number.isFinite(+t.index) ? +t.index : 0 });
        }
      });
    }
  }
  return edges;
}

function conditionText(c) {
  if (!isObj(c)) return '';
  const op = isObj(c.operator) ? str(c.operator.operation) : str(c.operation);
  const left = show(c.leftValue ?? c.value1, 40);
  const unary = (isObj(c.operator) && c.operator.singleValue === true) || UNARY_OPS.has(op);
  const right = unary ? '' : show(c.rightValue ?? c.value2, 30);
  return [left, opWords(op), right].filter(Boolean).join(' ');
}

const UNARY_OPS = new Set(['exists', 'notExists', 'empty', 'notEmpty', 'isEmpty', 'isNotEmpty', 'true', 'false']);
const OP_WORDS = {
  equals: 'equals', equal: 'equals', notEquals: 'does not equal', notEqual: 'does not equal',
  contains: 'contains', notContains: 'does not contain', startsWith: 'starts with', notStartsWith: 'does not start with',
  endsWith: 'ends with', notEndsWith: 'does not end with', regex: 'matches the pattern', notRegex: 'does not match the pattern',
  exists: 'exists', notExists: 'does not exist', empty: 'is empty', notEmpty: 'is not empty', isEmpty: 'is empty', isNotEmpty: 'is not empty',
  gt: 'is greater than', lt: 'is less than', gte: 'is at least', lte: 'is at most',
  larger: 'is greater than', smaller: 'is less than', largerEqual: 'is at least', smallerEqual: 'is at most',
  true: 'is true', false: 'is false', after: 'is after', before: 'is before', afterOrEquals: 'is on or after', beforeOrEquals: 'is on or before',
  lengthEquals: 'has length', lengthGt: 'is longer than', lengthLt: 'is shorter than', lengthGte: 'has length of at least', lengthLte: 'has length of at most',
  between: 'is between',
};
export function opWords(op) {
  if (!op) return 'equals';
  return (Object.prototype.hasOwnProperty.call(OP_WORDS, op) && OP_WORDS[op]) || str(op).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

/** Human label for one output of a node. */
export function outputLabel(node, index, outputCount) {
  const b = baseType(node.type);
  const p = node.parameters || {};
  const errorOut = node.onError === 'continueErrorOutput';
  if (b === 'if') {
    if (index === 0) return 'true';
    if (index === 1) return 'false';
    return errorOut ? 'error' : `output ${index + 1}`;
  }
  if (b === 'filter') return index === 0 ? 'kept' : index === 1 ? 'discarded' : `output ${index + 1}`;
  if (b === 'splitInBatches') {
    if (node.typeVersion >= 3) return index === 0 ? 'done' : index === 1 ? 'loop' : `output ${index + 1}`;
    return index === 0 ? 'loop' : index === 1 ? 'done' : `output ${index + 1}`;
  }
  if (b === 'compareDatasets') return ['in A only', 'same', 'different', 'in B only'][index] || `output ${index + 1}`;
  if (b === 'switch') {
    const rules = isObj(p.rules) ? (Array.isArray(p.rules.values) ? p.rules.values : Array.isArray(p.rules.rules) ? p.rules.rules : []) : [];
    const rule = rules[index];
    if (isObj(rule)) {
      if (rule.renameOutput && str(rule.outputKey)) return str(rule.outputKey);
      if (str(rule.outputKey)) return str(rule.outputKey);
      const conds = isObj(rule.conditions) && Array.isArray(rule.conditions.conditions) ? rule.conditions.conditions : null;
      if (conds && conds.length) return truncate(conds.map(conditionText).filter(Boolean).join(' and '), 70) || `rule ${index + 1}`;
      if ('value2' in rule) return truncate(`${opWords(str(rule.operation) || 'equal')} ${show(rule.value2, 30)}`, 70);
      return `rule ${index + 1}`;
    }
    if (index >= rules.length && rules.length) return 'fallback';
    return `output ${index + 1}`;
  }
  if (b === 'textClassifier') {
    const cats = isObj(p.categories) && Array.isArray(p.categories.categories) ? p.categories.categories : [];
    if (isObj(cats[index]) && str(cats[index].category)) return str(cats[index].category);
    return index >= cats.length && cats.length ? 'other' : `output ${index + 1}`;
  }
  if (b === 'sentimentAnalysis') {
    const list = isObj(p.options) && str(p.options.categories) ? str(p.options.categories).split(',').map((s) => s.trim()).filter(Boolean) : ['Positive', 'Neutral', 'Negative'];
    return list[index] || `output ${index + 1}`;
  }
  if (errorOut && outputCount > 1 && index === outputCount - 1) return 'error';
  if (errorOut && index === 1) return 'error';
  return index === 0 && outputCount <= 1 ? '' : `output ${index + 1}`;
}

/** Strongly connected components (iterative Tarjan) over main edges. */
function sccs(names, outMain) {
  const index = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const result = [];
  let counter = 0;
  for (const root of names) {
    if (index.has(root)) continue;
    const work = [{ v: root, i: 0 }];
    index.set(root, counter); low.set(root, counter); counter++;
    stack.push(root); onStack.add(root);
    while (work.length) {
      const frame = work[work.length - 1];
      const succ = outMain.get(frame.v) || [];
      if (frame.i < succ.length) {
        const w = succ[frame.i++];
        if (!index.has(w)) {
          index.set(w, counter); low.set(w, counter); counter++;
          stack.push(w); onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(frame.v, Math.min(low.get(frame.v), index.get(w)));
        }
      } else {
        work.pop();
        if (work.length) {
          const parent = work[work.length - 1].v;
          low.set(parent, Math.min(low.get(parent), low.get(frame.v)));
        }
        if (low.get(frame.v) === index.get(frame.v)) {
          const comp = [];
          let w;
          do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== frame.v);
          result.push(comp);
        }
      }
    }
  }
  return result;
}

export function buildGraph(wf) {
  const byName = new Map();
  const duplicates = [];
  for (const n of wf.nodes) {
    if (byName.has(n.name)) duplicates.push(n.name);
    else byName.set(n.name, n);
  }
  const dangling = [];
  const edges = readEdges(wf, byName, dangling);
  const out = new Map();
  const inc = new Map();
  for (const name of byName.keys()) { out.set(name, []); inc.set(name, []); }
  for (const e of edges) { out.get(e.from).push(e); inc.get(e.to).push(e); }
  for (const list of out.values()) list.sort((a, b) => a.fromIndex - b.fromIndex || (byName.get(a.to).position[1] - byName.get(b.to).position[1]));

  const stickyNodes = wf.nodes.filter((n) => isStickyType(n.type));
  const work = wf.nodes.filter((n) => !isStickyType(n.type) && byName.get(n.name) === n);
  const workNames = work.map((n) => n.name);

  // Sub-nodes hang off a root node through a non-main connection (model, tool, memory...).
  const attachments = new Map(); // root -> [{name, type}]
  const attachedTo = new Map(); // sub -> [root]
  for (const e of edges) {
    if (e.type === 'main') continue;
    if (!attachments.has(e.to)) attachments.set(e.to, []);
    attachments.get(e.to).push({ name: e.from, type: e.type });
    if (!attachedTo.has(e.from)) attachedTo.set(e.from, []);
    attachedTo.get(e.from).push(e.to);
  }
  const isSubNode = (name) => attachedTo.has(name) && !(out.get(name) || []).some((e) => e.type === 'main') && !(inc.get(name) || []).some((e) => e.type === 'main');

  const outMain = new Map();
  const incMain = new Map();
  for (const name of byName.keys()) {
    outMain.set(name, (out.get(name) || []).filter((e) => e.type === 'main').map((e) => e.to));
    incMain.set(name, (inc.get(name) || []).filter((e) => e.type === 'main').map((e) => e.from));
  }

  const byPos = (a, b) => byName.get(a).position[1] - byName.get(b).position[1] || byName.get(a).position[0] - byName.get(b).position[0];
  const triggers = work.filter((n) => isTriggerType(n.type) && !isSubNode(n.name)).map((n) => n.name).sort(byPos);
  // Without any trigger (a copied fragment), start from nodes nothing leads into.
  let entries = triggers.slice();
  let entryKind = 'trigger';
  if (!entries.length) {
    entryKind = 'start';
    entries = workNames.filter((n) => !isSubNode(n) && incMain.get(n).length === 0 && outMain.get(n).length > 0).sort(byPos);
  }

  // Execution order per entry: depth-first, top branch first (n8n's current default order).
  const reachable = new Set();
  const flows = entries.map((entry) => {
    const order = [];
    const seen = new Set();
    const stack = [entry];
    while (stack.length) {
      const name = stack.pop();
      if (seen.has(name)) continue;
      seen.add(name);
      order.push(name);
      const next = (out.get(name) || []).filter((e) => e.type === 'main').map((e) => e.to);
      for (let i = next.length - 1; i >= 0; i--) if (!seen.has(next[i])) stack.push(next[i]);
    }
    for (const n of order) reachable.add(n);
    return { entry, kind: entryKind, order };
  });
  // Sub-nodes are reached when their root is reached.
  let grew = true;
  while (grew) {
    grew = false;
    for (const [sub, roots] of attachedTo) {
      if (!reachable.has(sub) && roots.some((r) => reachable.has(r))) { reachable.add(sub); grew = true; }
    }
  }
  for (const f of flows) {
    const subs = [];
    const seen = new Set(f.order);
    const queue = f.order.slice();
    while (queue.length) {
      const r = queue.shift();
      for (const a of attachments.get(r) || []) if (!seen.has(a.name)) { seen.add(a.name); subs.push(a.name); queue.push(a.name); }
    }
    f.subNodes = subs;
  }

  const orphans = [];
  const unreachable = [];
  for (const name of workNames) {
    const hasAny = (out.get(name) || []).length + (inc.get(name) || []).length > 0;
    if (triggers.includes(name)) continue;
    if (!hasAny) orphans.push(name);
    else if (triggers.length && !reachable.has(name)) unreachable.push(name);
  }

  // Branches
  const branches = [];
  for (const n of work) {
    const b = baseType(n.type);
    const mainOut = (out.get(n.name) || []).filter((e) => e.type === 'main');
    const usedOutputs = [...new Set(mainOut.map((e) => e.fromIndex))].sort((a, c) => a - c);
    const isLogic = LOGIC_BASES.has(b);
    if (!isLogic && usedOutputs.length < 2) continue;
    if (b === 'splitInBatches') continue;
    const maxOut = usedOutputs.length ? usedOutputs[usedOutputs.length - 1] + 1 : 0;
    branches.push({
      node: n.name,
      kind: isLogic ? b : 'multi-output',
      outputs: usedOutputs.map((i) => ({ index: i, label: outputLabel(n, i, maxOut), targets: mainOut.filter((e) => e.fromIndex === i).map((e) => e.to) })),
      inputs: b === 'merge' ? incMain.get(n.name).slice() : undefined,
    });
  }

  // Cycles and loops
  const comps = sccs(workNames, outMain);
  const cycles = [];
  const inCycle = new Map();
  for (const comp of comps) {
    const self = comp.length === 1 && outMain.get(comp[0]).includes(comp[0]);
    if (comp.length < 2 && !self) continue;
    const set = new Set(comp);
    const hasBatch = comp.some((n) => baseType(byName.get(n).type) === 'splitInBatches');
    const hasCondition = comp.some((n) => CONDITION_BASES.has(baseType(byName.get(n).type)));
    const hasWait = comp.some((n) => baseType(byName.get(n).type) === 'wait');
    const exits = comp.filter((n) => outMain.get(n).some((t) => !set.has(t)));
    const cyc = { nodes: comp.slice().sort(byPos), hasBatch, hasCondition, hasWait, exits, hasExit: hasBatch || hasCondition };
    cycles.push(cyc);
    for (const n of comp) inCycle.set(n, cyc);
  }
  const loops = [];
  for (const n of work) {
    if (baseType(n.type) !== 'splitInBatches') continue;
    const loopIndex = n.typeVersion >= 3 ? 1 : 0;
    const doneIndex = n.typeVersion >= 3 ? 0 : 1;
    const mainOut = (out.get(n.name) || []).filter((e) => e.type === 'main');
    const loopTargets = mainOut.filter((e) => e.fromIndex === loopIndex).map((e) => e.to);
    const doneTargets = mainOut.filter((e) => e.fromIndex === doneIndex).map((e) => e.to);
    const cyc = inCycle.get(n.name);
    loops.push({
      node: n.name,
      loopTargets,
      doneTargets,
      closed: Boolean(cyc),
      body: cyc ? cyc.nodes.filter((x) => x !== n.name) : [],
      batchSize: Number.isFinite(+n.parameters.batchSize) ? +n.parameters.batchSize : n.typeVersion >= 3 ? 1 : 10,
    });
  }

  // Sticky notes and the nodes they frame
  const stickies = stickyNodes.map((s) => {
    const w = Number.isFinite(+s.parameters.width) ? +s.parameters.width : 240;
    const h = Number.isFinite(+s.parameters.height) ? +s.parameters.height : 160;
    const [x, y] = s.position;
    const covers = work
      .filter((n) => {
        const cx = n.position[0] + NODE_W / 2;
        const cy = n.position[1] + NODE_H / 2;
        return cx >= x && cx <= x + w && cy >= y && cy <= y + h;
      })
      .map((n) => n.name);
    const content = str(s.parameters.content);
    const firstLine = content.split('\n').map((l) => l.replace(/^[#>\s*_-]+/, '').replace(/[*_`]+/g, '').trim()).find(Boolean) || '';
    return { name: s.name, x, y, width: w, height: h, content, title: truncate(firstLine, 80), covers, color: s.parameters.color };
  });

  return {
    byName, edges, out, inc, outMain, incMain,
    work, workNames, stickies, triggers, entries, entryKind, flows,
    reachable, orphans, unreachable, branches, cycles, loops,
    attachments, attachedTo, isSubNode, duplicates: [...new Set(duplicates)], dangling,
  };
}

export { conditionText };

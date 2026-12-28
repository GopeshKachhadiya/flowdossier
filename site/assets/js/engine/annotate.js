// annotate: write the dossier back onto the canvas as sticky notes, in a copy of the workflow.
// The copy stays a valid n8n import: only sticky-note nodes are added, nothing else changes.
import { isObj, clone, truncate, plural, joinList, str } from './util.js';
import { isStickyType } from './catalog.js';
import { stickyNode, uniqueName, canvasBounds } from './sanitize.js';

const NODE = 100; // canvas size of a regular node
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function flowText(flow, max = 7) {
  const steps = flow.rows.filter((r) => r.kind === 'step');
  const lines = steps.slice(0, max).map((s) => `${s.num}. **${truncate(s.node, 40)}**: ${truncate(s.text, 110)}`);
  if (steps.length > max) lines.push(`…and ${steps.length - max} more steps.`);
  return lines.join('\n');
}

/**
 * @param {object} raw the original workflow export
 * @param {object} analysis result of analyzeWorkflow() for the same workflow
 * @param {{label?: string}} [opts] label = short prefix for the added notes' names
 * @returns {{workflow: object, added: number}}
 */
export function annotate(raw, analysis, opts = {}) {
  const wf = isObj(raw) ? clone(raw) : {};
  if (!Array.isArray(wf.nodes)) wf.nodes = [];
  const label = opts.label || 'Dossier';
  // Notes written by an earlier run are replaced, not stacked on top of each other.
  const own = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: (?:section \\d+|overview|setup)(?: \\d+)?$`);
  wf.nodes = wf.nodes.filter((n) => !(isObj(n) && isStickyType(n.type) && own.test(str(n.name)) && isObj(n.parameters) && /^#{1,2} /.test(str(n.parameters.content))));
  const { graph, walkthrough, setup, overview, checks, inventory } = analysis;
  const added = [];
  const push = (name, content, pos, w, h, color) => {
    const node = stickyNode(uniqueName(wf.nodes.concat(added), name), content, [Math.round(pos[0]), Math.round(pos[1])], w, h, color);
    added.push(node);
  };

  // One frame per flow, around the nodes that belong to it first.
  const claimed = new Set();
  const frames = walkthrough.map((flow, i) => {
    const f = graph.flows[i];
    const names = f.order.concat(f.subNodes || []).filter((n) => !claimed.has(n));
    names.forEach((n) => claimed.add(n));
    let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
    for (const n of names) {
      const [x, y] = graph.byName.get(n).position;
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x + NODE); maxY = Math.max(maxY, y + NODE);
    }
    if (!names.length) return null;
    const steps = flow.rows.filter((r) => r.kind === 'step').length;
    const head = `## ${i + 1}. ${truncate(flow.title, 80)}\n${plural(steps, 'step')}. ${truncate(flow.rows[0] ? flow.rows[0].text : '', 200)}`;
    return { flow, i, head, trigger: graph.byName.get(f.entry).position, box: { x: minX - 60, y: minY - 190, w: maxX - minX + 140, h: maxY - minY + 290 } };
  }).filter(Boolean);

  for (const fr of frames) {
    const clash = frames.some((o) => o !== fr && overlap(fr.box, o.box));
    if (!clash && fr.box.w <= 6000 && fr.box.h <= 4000) {
      push(`${label}: section ${fr.i + 1}`, fr.head, [fr.box.x, fr.box.y], Math.max(360, fr.box.w), fr.box.h, 7);
    } else {
      // Flows interleave on the canvas: use a compact note left of the trigger instead of a frame.
      push(`${label}: section ${fr.i + 1}`, `${fr.head}\n\n${flowText(fr.flow, 5)}`, [fr.trigger[0] - 420, fr.trigger[1] - 60], 380, 300, 7);
    }
  }

  // Overview and setup notes above everything else.
  const b = canvasBounds(wf.nodes.concat(added));
  const c = checks.counts;
  const findings = c.high + c.medium + c.low + c.info
    ? `**Review:** ${[c.high && `${c.high} high`, c.medium && `${c.medium} medium`, c.low && `${c.low} low`, c.info && `${c.info} info`].filter(Boolean).join(', ')}`
    : '**Review:** nothing to fix';
  const overviewText = [
    `# ${truncate(analysis.name, 90)}`,
    overview.sentence,
    overview.services.length ? `**Services:** ${joinList(overview.services.slice(0, 10))}` : '',
    findings,
    walkthrough.length > 1 ? `**Sections:** ${walkthrough.map((f) => `${f.index}. ${truncate(f.entry, 40)}`).join(' · ')}` : '',
  ].filter(Boolean).join('\n\n');
  const setupText = ['## Setup', ...setup.map((s, i) => `${i + 1}. **${s.title}**${s.items.length ? `: ${truncate(s.items.join('; '), 180)}` : ''}`)].join('\n');
  const ovH = 340; const stH = Math.min(620, 120 + setup.length * 58);
  const top = b.minY - Math.max(ovH, stH) - 60;
  push(`${label}: overview`, overviewText, [b.minX, top], 520, ovH, 4);
  push(`${label}: setup`, setupText, [b.minX + 540, top], 520, stH, 5);
  if (inventory.credentials.length + inventory.envVars.length === 0 && !setup.length) added.pop();

  // Sticky notes first, so n8n draws them behind the nodes they frame.
  wf.nodes = added.concat(wf.nodes);
  return { workflow: wf, added: added.length };
}

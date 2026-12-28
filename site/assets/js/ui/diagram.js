// The workflow diagram: drawn as SVG from the node positions and connections in the file.
import { redact } from '../engine/index.js';
import { CATEGORY_LABELS } from '../engine/catalog.js';
import { h, s, icon, rich, clear } from './dom.js';

const W = 168;        // box width
const H = 58;         // box height for up to two outputs
const N8N = 100;      // n8n draws a node as a 100 x 100 square
const PAD = 32;

const SEVERITY_ORDER = ['high', 'medium', 'low', 'info'];
const AI_LABEL = { ai_languageModel: 'model', ai_memory: 'memory', ai_tool: 'tool', ai_outputParser: 'parser', ai_embedding: 'embeddings', ai_vectorStore: 'vector store', ai_document: 'documents', ai_textSplitter: 'splitter', ai_retriever: 'retriever', ai_reranker: 'reranker' };

function cut(text, max) {
  const t = String(text || '');
  return t.length > max ? `${t.slice(0, Math.max(1, max - 1)).trimEnd()}…` : t;
}

/** Wrap a node name onto at most two lines of about `max` characters. */
export function wrapName(name, max = 22) {
  const words = String(name || '').trim().split(/\s+/);
  const lines = [''];
  for (const word of words) {
    const cur = lines[lines.length - 1];
    if (!cur) lines[lines.length - 1] = word;
    else if ((cur + ' ' + word).length <= max) lines[lines.length - 1] = `${cur} ${word}`;
    else lines.push(word);
  }
  if (lines.length > 2) { lines[1] = `${lines[1]} ${lines.slice(2).join(' ')}`; lines.length = 2; }
  // a single long word: break it across both lines
  if (lines.length === 1 && lines[0].length > max) { lines.push(lines[0].slice(max)); lines[0] = lines[0].slice(0, max); }
  return lines.map((line) => cut(line, max));
}

/**
 * Work out where everything goes. n8n positions are kept, but the canvas is stretched just enough
 * that our wider boxes (which hold the full name) never overlap.
 */
export function layout(a) {
  const g = a.graph;
  const info = new Map(a.nodes.map((n) => [n.name, n]));
  const outLabels = new Map();
  let longest = 0;
  for (const b of g.branches || []) {
    for (const o of b.outputs) {
      const label = cut(o.label, 14);
      outLabels.set(`${b.node}\n${o.index}`, label);
      longest = Math.max(longest, label.length);
    }
  }
  const labelRoom = longest ? Math.min(100, longest * 6.4 + 12) : 0;
  const gapX = 28 + labelRoom;

  const raw = g.work.map((n) => ({ name: n.name, cx: n.position[0] + N8N / 2, cy: n.position[1] + N8N / 2 }));
  let minDx = Infinity; let minDy = Infinity;
  for (let i = 0; i < raw.length; i++) {
    for (let j = i + 1; j < raw.length; j++) {
      const dx = Math.abs(raw[i].cx - raw[j].cx); const dy = Math.abs(raw[i].cy - raw[j].cy);
      if (dy < 70 && dx > 1) minDx = Math.min(minDx, dx);
      if (dx < 150 && dy > 1) minDy = Math.min(minDy, dy);
    }
  }
  const sx = Number.isFinite(minDx) ? Math.min(2.6, Math.max(1, (W + gapX) / minDx)) : 1;
  const sy = Number.isFinite(minDy) ? Math.min(2, Math.max(0.7, (H + 40) / minDy)) : 0.8;

  const outCount = new Map();
  for (const e of g.edges) if (e.type === 'main') outCount.set(e.from, Math.max(outCount.get(e.from) || 0, e.fromIndex + 1));
  for (const b of g.branches || []) outCount.set(b.node, Math.max(outCount.get(b.node) || 0, b.outputs.length));

  const worst = new Map();
  for (const f of a.checks.findings) {
    for (const name of f.nodes) {
      const cur = worst.get(name);
      if (!cur || SEVERITY_ORDER.indexOf(f.severity) < SEVERITY_ORDER.indexOf(cur)) worst.set(name, f.severity);
    }
  }

  const boxes = new Map();
  for (const r of raw) {
    const n = info.get(r.name) || {};
    const outs = outCount.get(r.name) || 1;
    const hgt = Math.max(H, outs * 17 + 14);
    boxes.set(r.name, {
      name: r.name, x: r.cx * sx - W / 2, y: r.cy * sy - hgt / 2, w: W, h: hgt, outs,
      label: n.label || '', category: n.category || 'action', disabled: !!n.disabled, sub: (n.attachedTo || []).length > 0, flag: worst.get(r.name) || '',
    });
  }

  const growX = Math.max(0, (W - N8N * sx) / 2) + 14;
  const stickies = g.stickies.map((st) => ({
    x: st.x * sx - growX, y: st.y * sy - 10, w: Math.max(60, st.width * sx + growX * 2), h: Math.max(40, st.height * sy + 20), title: redact(st.title || ''),
  }));

  const edges = []; const labels = []; const seenLabel = new Set();
  const aiIn = new Map();
  for (const e of g.edges) if (e.type !== 'main' && boxes.has(e.from) && boxes.has(e.to)) aiIn.set(e.to, (aiIn.get(e.to) || 0) + 1);
  const aiSeen = new Map();
  const aiOrder = g.edges.filter((e) => e.type !== 'main' && boxes.has(e.from) && boxes.has(e.to)).sort((p, q) => boxes.get(p.from).x - boxes.get(q.from).x);
  const aiSlot = new Map();
  for (const e of aiOrder) { const k = aiSeen.get(e.to) || 0; aiSeen.set(e.to, k + 1); aiSlot.set(e, k); }

  for (const e of g.edges) {
    const from = boxes.get(e.from); const to = boxes.get(e.to);
    if (!from || !to) continue;
    if (e.type === 'main') {
      const x1 = from.x + from.w; const y1 = from.y + (from.h * (e.fromIndex + 1)) / (from.outs + 1);
      const x2 = to.x; const y2 = to.y + to.h / 2;
      let d;
      if (x2 >= x1 + 16) {
        const c = Math.max(26, (x2 - x1) / 2);
        d = `M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
      } else {
        // going back to an earlier node: loop around underneath
        const drop = Math.max(from.y + from.h, to.y + to.h) + 46;
        d = `M${x1} ${y1} C${x1 + 70} ${y1} ${x1 + 70} ${drop} ${x1 - 10} ${drop} L${x2 + 10} ${drop} C${x2 - 70} ${drop} ${x2 - 70} ${y2} ${x2} ${y2}`;
      }
      edges.push({ d, ai: false, tip: [x2, y2, 'right'] });
      const key = `${e.from}\n${e.fromIndex}`;
      if (outLabels.has(key) && !seenLabel.has(key)) { seenLabel.add(key); labels.push({ x: x1 + 7, y: y1, text: outLabels.get(key), anchor: 'start' }); }
    } else {
      // sub-node (model, memory, tool) attached to a root node: drawn from its top to the root's underside
      const slots = aiIn.get(e.to) || 1; const slot = aiSlot.get(e) || 0;
      const x1 = from.x + from.w / 2; const y1 = from.y;
      const x2 = to.x + (to.w * (slot + 1)) / (slots + 1); const y2 = to.y + to.h;
      const below = y1 >= y2;
      const c = Math.max(24, Math.abs(y1 - y2) / 2);
      const d = below ? `M${x1} ${y1} C${x1} ${y1 - c} ${x2} ${y2 + c} ${x2} ${y2}` : `M${x1} ${y1} C${x1} ${y1 - 40} ${x2} ${y2 + 40} ${x2} ${y2}`;
      edges.push({ d, ai: true, tip: [x2, y2, 'up'] });
      labels.push({ x: (x1 + x2) / 2, y: (y1 + y2) / 2, text: AI_LABEL[e.type] || e.type.replace(/^ai_/, ''), anchor: 'middle' });
    }
  }

  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  const grow = (x, y, w, hh) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + hh); };
  for (const b of boxes.values()) grow(b.x, b.y, b.w, b.h + 50);
  for (const st of stickies) grow(st.x, st.y, st.w, st.h);
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 400; y1 = 200; }
  const bounds = { x: x0 - PAD, y: y0 - PAD, w: x1 - x0 + PAD * 2, h: y1 - y0 + PAD * 2 };
  return { boxes: [...boxes.values()], stickies, edges, labels, bounds };
}

function arrow([x, y, dir], ai) {
  const d = dir === 'right' ? `M${x} ${y} l-8 -4.5 v9 z` : `M${x} ${y} l-4.5 8 h9 z`;
  return s('path', { d, class: ai ? 'dg-arrow-ai' : 'dg-arrow' });
}

function edgeLabel(l) {
  const w = l.text.length * 6.4 + 10;
  const x = l.anchor === 'middle' ? l.x - w / 2 : l.x;
  return s('g', { class: 'dg-edge-label' },
    s('rect', { x, y: l.y - 8, width: w, height: 16, rx: 3 }),
    s('text', { x: x + 5, y: l.y + 3.7 }, l.text));
}

/** Everything inside the canvas, in drawing coordinates. */
function scene(a, onPick) {
  const L = layout(a);
  const root = s('g', { class: 'dg-scene' });
  for (const st of L.stickies) {
    root.append(s('g', { class: 'dg-sticky' },
      s('rect', { x: st.x, y: st.y, width: st.w, height: st.h, rx: 4 }),
      st.title ? s('text', { x: st.x + 12, y: st.y + 22 }, cut(st.title, Math.max(6, Math.floor((st.w - 24) / 7.4)))) : null));
  }
  for (const e of L.edges) root.append(s('path', { d: e.d, class: e.ai ? 'dg-edge is-ai' : 'dg-edge' }), arrow(e.tip, e.ai));
  const groups = new Map();
  for (const b of L.boxes) {
    const lines = wrapName(b.name);
    const top = b.y + (b.h - H) / 2;
    const g = s('g', { class: `dg-node cat-${b.category}${b.disabled ? ' is-disabled' : ''}${b.sub ? ' is-sub' : ''}`, 'data-node': b.name },
      s('title', null, `${b.name} (${b.label}${b.disabled ? ', disabled' : ''})`),
      s('rect', { class: 'box', x: b.x, y: b.y, width: b.w, height: b.h, rx: 5 }),
      s('rect', { class: 'stripe', x: b.x, y: b.y, width: 6, height: b.h, rx: 2 }),
      s('text', { class: 'name', x: b.x + 15, y: top + (lines.length > 1 ? 18 : 24) }, lines[0]),
      lines[1] ? s('text', { class: 'name', x: b.x + 15, y: top + 33 }, lines[1]) : null,
      s('text', { class: 'kind', x: b.x + 15, y: top + 49 }, cut(b.label, 22)),
      b.flag ? s('circle', { class: `dg-flag is-${b.flag}`, cx: b.x + b.w - 3, cy: b.y + 3, r: 6 }) : null);
    if (onPick) g.addEventListener('click', () => onPick(b.name));
    groups.set(b.name, g);
    root.append(g);
  }
  for (const l of L.labels) root.append(edgeLabel(l));
  return { root, bounds: L.bounds, groups };
}

/** A fitted, non-interactive picture for the printed dossier. */
export function staticDiagram(a) {
  const { root, bounds } = scene(a, null);
  return s('svg', { viewBox: `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`, preserveAspectRatio: 'xMidYMin meet', role: 'img', 'aria-label': `Diagram of ${a.name}` }, root);
}

function legend(a) {
  const used = [...new Set(a.nodes.map((n) => n.category))];
  return h('ul', { class: 'diagram-legend', 'aria-label': 'Colour key' },
    used.map((c) => h('li', { class: `cat-${c}` }, h('i'), CATEGORY_LABELS[c] || c)),
    a.graph.edges.some((e) => e.type !== 'main') ? h('li', null, 'Dashed line: a model, memory or tool attached to an AI node') : null,
    a.checks.findings.some((f) => f.nodes.length) ? h('li', null, 'Dot on a corner: the node has a finding') : null);
}

/** The interactive diagram tab. */
export function diagramView(a, ctx = {}) {
  const info = new Map(a.nodes.map((n) => [n.name, n]));
  const card = h('div', { class: 'node-card', hidden: true, 'aria-live': 'polite' });
  let selected = null;
  const { root, bounds, groups } = scene(a, (name) => pick(name));
  const svgEl = s('svg', { role: 'img', 'aria-label': `Diagram of ${a.name}: ${a.stats.nodes} nodes and ${a.stats.connections} connections` }, root);
  const frame = h('div', { class: 'diagram-frame', tabindex: '0', role: 'group', 'aria-label': 'Workflow diagram. Arrow keys move it, plus and minus zoom, 0 fits it to the frame.' }, svgEl);
  const level = h('span', { class: 'zoom-level', 'aria-live': 'polite' });
  let k = 1; let tx = 0; let ty = 0;

  function apply() {
    root.setAttribute('transform', `translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${k.toFixed(4)})`);
    level.textContent = `${Math.round(k * 100)}%`;
    frame.dataset.zoom = k.toFixed(3);
  }
  function size() { const r = frame.getBoundingClientRect(); return [r.width || 800, r.height || 480]; }
  function fit(minimum) {
    const [fw, fh] = size();
    const whole = Math.min(fw / bounds.w, fh / bounds.h, 1.15);
    // a first view shows the whole picture when it stays legible; failing that its full width; failing that a readable corner
    const wide = fw / bounds.w;
    if (minimum && whole < 0.6) k = wide >= 0.6 ? Math.min(wide, minimum) : minimum;
    else k = Math.max(whole, 0.08);
    // whatever does not fit starts at its top left corner
    tx = bounds.w * k <= fw ? (fw - bounds.w * k) / 2 - bounds.x * k : -bounds.x * k;
    ty = bounds.h * k <= fh ? (fh - bounds.h * k) / 2 - bounds.y * k : -bounds.y * k;
    apply();
  }
  function zoomAt(factor, px, py) {
    const [fw, fh] = size();
    const cx = px == null ? fw / 2 : px; const cy = py == null ? fh / 2 : py;
    const next = Math.min(2.5, Math.max(0.08, k * factor));
    tx = cx - ((cx - tx) * next) / k; ty = cy - ((cy - ty) * next) / k; k = next;
    apply();
  }
  function pick(name) {
    if (selected) groups.get(selected)?.classList.remove('is-selected');
    selected = name;
    groups.get(name)?.classList.add('is-selected');
    const n = info.get(name);
    clear(card);
    if (!n) { card.hidden = true; return; }
    card.hidden = false;
    card.className = `node-card cat-${n.category}`;
    const titles = n.findings.map((id) => a.checks.findings.find((f) => f.id === id)).filter(Boolean);
    card.append(...[
      h('h4', null, n.name, ' ', h('span', { class: `step-type cat-${n.category}` }, n.label)),
      h('p', null, rich(n.text)),
      n.place ? h('p', { class: 'small muted' }, `Step ${n.place.step} of flow ${n.place.flow} in the walkthrough.`) : null,
      titles.length ? h('p', { class: 'small' }, 'Findings: ', titles.map((f) => f.title).join('; '), '. ',
        ctx.goTab ? h('button', { class: 'linklike', type: 'button', onClick: () => ctx.goTab('findings') }, 'Open findings') : null) : null,
    ].filter(Boolean));
  }

  // drag to move
  let drag = null; let moved = false;
  frame.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, tx, ty }; moved = false;
  });
  frame.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const dx = ev.clientX - drag.x; const dy = ev.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    if (!moved) { moved = true; frame.classList.add('is-dragging'); try { frame.setPointerCapture(ev.pointerId); } catch { /* pointer already gone */ } }
    tx = drag.tx + dx; ty = drag.ty + dy; apply();
  });
  const end = () => { drag = null; frame.classList.remove('is-dragging'); };
  frame.addEventListener('pointerup', end);
  frame.addEventListener('pointercancel', end);
  // a drag that ends over a node is not a click on it
  frame.addEventListener('click', (ev) => { if (moved) { ev.stopPropagation(); moved = false; } }, true);
  frame.addEventListener('wheel', (ev) => {
    if (!ev.ctrlKey && !ev.metaKey) return; // plain scrolling stays with the page
    ev.preventDefault();
    const r = frame.getBoundingClientRect();
    zoomAt(ev.deltaY < 0 ? 1.12 : 1 / 1.12, ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });
  frame.addEventListener('keydown', (ev) => {
    const step = 60;
    const keys = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (keys[ev.key]) { tx += keys[ev.key][0]; ty += keys[ev.key][1]; apply(); ev.preventDefault(); }
    else if (ev.key === '+' || ev.key === '=') { zoomAt(1.2); ev.preventDefault(); }
    else if (ev.key === '-' || ev.key === '_') { zoomAt(1 / 1.2); ev.preventDefault(); }
    else if (ev.key === '0') { fit(); ev.preventDefault(); }
  });

  const btn = (name, label, fn, id) => h('button', { class: 'btn btn-small', type: 'button', 'aria-label': label, title: label, 'data-zoom': id, onClick: fn }, icon(name));
  const tools = h('div', { class: 'diagram-tools' },
    btn('minus', 'Zoom out', () => zoomAt(1 / 1.25), 'out'),
    level,
    btn('plus', 'Zoom in', () => zoomAt(1.25), 'in'),
    h('button', { class: 'btn btn-small', type: 'button', 'data-zoom': 'fit', onClick: () => fit() }, icon('fit'), 'Fit'),
    h('button', { class: 'btn btn-small', type: 'button', 'data-zoom': 'reset', onClick: () => { const [fw, fh] = size(); zoomAt(1 / k, fw / 2, fh / 2); } }, '100%'),
    h('p', { class: 'hint' }, 'Drag to move. Select a node to read what it does.'));

  const view = h('div', null,
    h('h3', null, 'Diagram'),
    h('p', { class: 'panel-intro' }, 'Drawn from the node positions and connections saved in the file, with names written out in full.'),
    tools, frame, legend(a), card);
  // sized once it is on the page
  requestAnimationFrame(() => fit(0.72));
  return view;
}

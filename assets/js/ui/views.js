// The dossier tabs. Each view takes one analysis and returns an element; the same views fill the printed dossier.
import { CATEGORY_LABELS } from '../engine/catalog.js';
import { h, rich, icon, clear, plural } from './dom.js';

const SEV = ['high', 'medium', 'low', 'info'];
const SEV_WORD = { high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };
const names = (list, max = 8) => list.slice(0, max).map((n) => `"${n}"`).join(', ') + (list.length > max ? ` and ${list.length - max} more` : '');

export const sevChip = (sev) => h('span', { class: `sev sev-${sev}` }, SEV_WORD[sev]);

export function countChips(counts) {
  const parts = SEV.filter((sv) => counts[sv]);
  if (!parts.length) return h('span', { class: 'muted' }, 'none');
  return h('span', { class: 'counts' }, parts.map((sv) => h('span', { class: `sev sev-${sv}` }, `${counts[sv]} ${sv}`)));
}

/** A table that reads as stacked cards on a narrow screen (each cell carries its column name). */
function table(head, rows) {
  return h('div', { class: 'table-wrap' },
    h('table', { class: 'data' },
      h('thead', null, h('tr', null, head.map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', null, rows.map((r) => h('tr', null, r.map((cell, i) => h('td', { 'data-label': head[i] }, cell == null || cell === '' ? '–' : cell)))))));
}

function head(title, intro) {
  return [h('h3', null, title), intro ? h('p', { class: 'panel-intro' }, intro) : null];
}

// ---------- Overview ----------
export function overviewView(a, ctx = {}) {
  const c = a.checks.counts;
  const top = a.checks.findings.filter((f) => f.severity === 'high' || f.severity === 'medium').slice(0, 5);
  return h('div', null,
    head('Overview'),
    h('p', { class: 'summary' }, rich(a.overview.sentence)),
    h('ul', { class: 'tiles' },
      [[a.stats.nodes, 'Nodes'], [a.stats.triggers, a.stats.triggers === 1 ? 'Trigger' : 'Triggers'], [a.stats.credentials, 'Credentials'], [a.stats.services, 'Services'], [c.high, 'High findings'], [c.medium, 'Medium findings']]
        .map(([n, label]) => h('li', null, h('b', null, String(n)), h('span', null, label)))),
    a.overview.starts.length ? [h('h4', null, 'How it starts'), h('ul', { class: 'plain-list' }, a.overview.starts.map((st) => h('li', null, h('strong', null, st.node), ': ', rich(st.text))))] : null,
    a.overview.ends.length ? [h('h4', null, 'Where it ends'), h('ul', { class: 'plain-list' },
      a.overview.ends.map((st) => h('li', null, h('strong', null, st.node), ': ', rich(st.text))),
      a.overview.moreEnds ? h('li', null, `and ${plural(a.overview.moreEnds, 'more end point')}`) : null)] : null,
    a.overview.services.length ? [h('h4', null, 'Services it works with'), h('p', null, a.overview.services.join(', '))] : null,
    top.length ? [h('h4', null, 'Look at these first'),
      h('ul', { class: 'top-findings' }, top.map((f) => h('li', null, sevChip(f.severity), h('span', null, h('strong', null, f.title), f.nodes.length ? ` (${names(f.nodes, 3)})` : '')))),
      ctx.goTab ? h('div', { class: 'jump-row' }, h('button', { class: 'btn btn-small', type: 'button', onClick: () => ctx.goTab('findings') }, `All ${plural(a.checks.findings.length, 'finding')}`)) : null] : null);
}

// ---------- Walkthrough ----------
export function walkthroughView(a) {
  const flows = a.walkthrough.map((flow) => h('section', { class: 'flow' },
    h('h4', { class: 'flow-title' }, `${flow.index}. ${flow.title}`),
    h('ol', { class: 'steps' }, flow.rows.map((row) => {
      const depth = Math.min(row.depth || 0, 4);
      if (row.kind !== 'step') return h('li', { class: `branch${row.kind === 'jump' ? ' is-jump' : ''}`, vars: { '--depth': depth } }, row.text);
      return h('li', { class: `step cat-${row.category}${row.disabled ? ' is-disabled' : ''}`, vars: { '--depth': depth } },
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, `${row.num}.`),
        h('div', null,
          h('span', { class: 'step-name' }, row.node), h('span', { class: 'step-type' }, row.label), row.disabled ? h('span', { class: 'tag tag-flag' }, 'disabled') : null,
          h('p', null, rich(row.text)),
          row.notes && row.notes.length ? h('ul', { class: 'step-notes' }, row.notes.map((n) => h('li', null, rich(n)))) : null));
    }))));
  return h('div', null,
    head('Walkthrough', 'What happens, step by step, from each starting point. Branches are indented under the step that creates them.'),
    flows.length ? flows : h('p', { class: 'empty' }, 'This workflow has no nodes to walk through.'),
    a.graph.orphans.length ? h('p', { class: 'muted' }, `Not connected to anything: ${names(a.graph.orphans)}.`) : null);
}

// ---------- Setup checklist ----------
export function setupView(a, ctx = {}) {
  const done = ctx.done || new Set();
  return h('div', null,
    head('Setup checklist', 'What the person taking this workflow over has to do before it runs on their n8n. Ticks are kept only while this page is open.'),
    h('ol', { class: 'setup' }, a.setup.map((st, i) => h('li', null,
      h('label', null,
        ctx.print ? h('span', { class: 'p-box' }) : h('input', { type: 'checkbox', checked: done.has(i), onChange: (ev) => { if (ev.target.checked) done.add(i); else done.delete(i); } }),
        h('span', null, h('span', { class: 'setup-title' }, st.title), h('span', { class: 'setup-detail' }, rich(st.detail)))),
      st.items.length ? h('ul', null, st.items.map((it) => h('li', null, rich(it)))) : null))));
}

// ---------- Services and data ----------
export function servicesView(a) {
  const inv = a.inventory; const parts = [];
  const add = (title, node) => parts.push(h('h4', null, title), node);
  if (inv.credentials.length) add('Credentials', table(['Credential type', 'Name in the original', 'Used by'], inv.credentials.map((c) => [c.label, c.name, names(c.nodes)])));
  if (inv.envVars.length || inv.vars.length) add('Variables', table(['Variable', 'Kind', 'Read by'], [
    ...inv.envVars.map((e) => [h('code', null, e.name), 'Environment variable', names(e.nodes)]),
    ...inv.vars.map((e) => [h('code', null, e.name), 'n8n variable', names(e.nodes)])]));
  if (inv.webhooks.length) add('Incoming URLs', table(['Node', 'Kind', 'Methods', 'Path', 'Authentication'], inv.webhooks.map((w) => [w.node, w.kind, w.methods.join(', '), h('code', null, w.productionPath), w.authLabel])));
  if (inv.schedules.length || inv.polling.length) add('Schedules', table(['Node', 'Runs'], [
    ...inv.schedules.map((sc) => [sc.node, sc.words.join('; ')]),
    ...inv.polling.map((sc) => [sc.node, `checks for new data ${sc.words.join(' and ')}`])]));
  if (inv.services.length) add('Services', table(['Service', 'Used by'], inv.services.map((sv) => [sv.service, names(sv.nodes)])));
  if (inv.hosts.length) add('External hosts', table(['Host', 'How it is reached', 'Nodes'], inv.hosts.map((x) => [h('code', null, x.host), x.via === 'service' ? `${x.service} node` : x.insecure ? 'URL in a node (not encrypted)' : 'URL in a node', names(x.nodes)])));
  if (inv.aiModels.length) add('AI models', table(['Node', 'Provider', 'Model', 'Output limit', 'Used by'], inv.aiModels.map((m) => [m.node, m.provider, m.model, m.maxTokens || 'not set', names(m.usedBy)])));
  if (inv.subWorkflows.length) add('Workflows it calls', table(['Node', 'Calls'], inv.subWorkflows.map((sw) => [sw.node, sw.inline ? 'workflow JSON stored in the node' : sw.dynamic ? 'chosen at run time by an expression' : sw.name || sw.id || 'not selected'])));
  if (inv.communityNodes.length) add('Community nodes', table(['Package', 'Used by'], inv.communityNodes.map((cn) => [h('code', null, cn.package), names(cn.nodes)])));
  const settings = [];
  if (inv.timezone) settings.push(['Time zone', inv.timezone]);
  settings.push(['Error workflow', inv.errorWorkflow ? 'set' : 'not set']);
  if (inv.hasPinData) settings.push(['Pinned test data', 'present in the file']);
  add('Workflow settings', table(['Setting', 'Value'], settings));
  return h('div', null,
    head('Services and data', 'Every account, address and outside system this workflow depends on, read from the file.'),
    parts);
}

// ---------- Findings ----------
function findingCard(f, ctx) {
  const rest = Math.max(0, f.evidence.length - 10) + (f.more || 0);
  const where = f.nodes.length ? names(f.nodes, 4) : 'The workflow as a whole';
  return h('details', { class: `finding is-${f.severity}`, 'data-severity': f.severity, 'data-check': f.id, open: ctx.print || null },
    h('summary', null, sevChip(f.severity), h('span', null, h('span', { class: 'finding-title' }, f.title), h('span', { class: 'finding-where' }, where))),
    h('div', { class: 'finding-body' },
      h('dl', null,
        h('dt', null, 'Why it matters'), h('dd', null, rich(f.why)),
        h('dt', null, 'How to fix'), h('dd', null, rich(f.fix)),
        f.evidence.length ? [h('dt', null, 'Seen'), h('dd', null, h('ul', null, f.evidence.slice(0, 10).map((e) => h('li', null, rich(e))), rest ? h('li', null, `and ${rest} more`) : null))] : null,
        h('dt', null, 'Check'), h('dd', null, h('code', null, f.id), ` · ${f.group}`)),
      ctx.print ? null : h('p', { class: 'more-link' }, h('a', { href: `checks/${f.id}/` }, 'About this check'))));
}

export function findingsView(a, ctx = {}) {
  const all = a.checks.findings;
  if (!all.length) return h('div', null, head('Findings'), h('p', { class: 'empty' }, 'The review found nothing to fix. That is a statement about the checks that ran, not a guarantee.'));
  const list = h('div', { class: 'findings' }, all.map((f) => findingCard(f, ctx)));
  if (ctx.print) return h('div', null, head('Findings'), list);
  const state = ctx.filter || { value: 'all' };
  const status = h('p', { class: 'small muted', 'aria-live': 'polite' });
  const buttons = [];
  function apply() {
    let shown = 0;
    for (const el of list.children) { const on = state.value === 'all' || el.dataset.severity === state.value; el.hidden = !on; if (on) shown++; }
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.filter === state.value));
    status.textContent = state.value === 'all' ? `Showing all ${plural(all.length, 'finding')}.` : `Showing ${plural(shown, `${state.value} finding`)} of ${all.length}.`;
  }
  const options = [['all', 'All', all.length], ...SEV.map((sv) => [sv, SEV_WORD[sv], a.checks.counts[sv]])];
  for (const [value, label, n] of options) {
    buttons.push(h('button', { class: 'filter-btn', type: 'button', 'data-filter': value, 'aria-pressed': 'false', disabled: n === 0 && value !== 'all' ? true : null, onClick: () => { state.value = value; apply(); } }, label, h('b', null, String(n))));
  }
  apply();
  return h('div', null,
    head('Findings', `${plural(all.length, 'point')} from ${ctx.ruleCount || 'the'} checks, most serious first. Open one to see why it matters and how to fix it.`),
    h('fieldset', { class: 'filter' }, h('legend', null, 'Show'), buttons),
    status, list);
}

// ---------- Runbook ----------
export function runbookView(a) {
  return h('div', null,
    head('Runbook', 'For whoever keeps this workflow running: how it starts, what to check, what to do when it fails.'),
    a.runbook.map((sec) => [h('h4', null, sec.title), h('ul', { class: 'runbook-list' }, sec.items.map((it) => h('li', null, rich(it))))]));
}

// ---------- Node reference ----------
function nodeRow(n) {
  const tags = [];
  if (n.disabled) tags.push(h('span', { class: 'tag tag-flag' }, 'disabled'));
  if (n.place) tags.push(h('span', { class: 'tag' }, `flow ${n.place.flow}, step ${n.place.step}`));
  if (n.attachedTo.length) tags.push(h('span', { class: 'tag' }, `attached to ${names(n.attachedTo, 2)}`));
  for (const c of n.credentials) tags.push(h('span', { class: 'tag' }, `credential: ${c}`));
  if (n.findings.length) tags.push(h('span', { class: 'tag tag-flag' }, plural(n.findings.length, 'finding')));
  if (!n.specific) tags.push(h('span', { class: 'tag' }, 'described from its settings'));
  return h('li', { class: 'node-row', 'data-search': `${n.name} ${n.label} ${n.type} ${n.service} ${CATEGORY_LABELS[n.category] || ''} ${n.text}`.toLowerCase() },
    h('div', null, h('span', { class: 'node-name' }, n.name), h('span', { class: 'node-kind' }, `${n.label} · ${CATEGORY_LABELS[n.category] || n.category}`), h('span', { class: 'node-kind' }, `${n.type}${n.version ? ` v${n.version}` : ''}`)),
    h('div', null, h('p', null, rich(n.text)), n.notes ? h('p', { class: 'small muted' }, `Builder's note: ${n.notes}`) : null, tags.length ? h('div', { class: 'node-tags' }, tags) : null));
}

export function nodesView(a, ctx = {}) {
  const list = h('ul', { class: 'node-list' }, a.nodes.map(nodeRow));
  if (ctx.print) return h('div', null, head('Node reference'), list);
  const status = h('p', { class: 'small muted', 'aria-live': 'polite' }, `${plural(a.nodes.length, 'node')}.`);
  const none = h('p', { class: 'empty', hidden: true }, 'No node matches that search.');
  const input = h('input', { type: 'search', id: 'node-search', autocomplete: 'off', spellcheck: 'false', placeholder: 'Name, type or a word from the description' });
  input.addEventListener('input', () => {
    const terms = input.value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const li of list.children) { const on = terms.every((t) => li.dataset.search.includes(t)); li.hidden = !on; if (on) shown++; }
    none.hidden = shown > 0;
    status.textContent = terms.length ? `${shown} of ${plural(a.nodes.length, 'node')} match.` : `${plural(a.nodes.length, 'node')}.`;
  });
  return h('div', null,
    head('Node reference', 'Every node in the file with what it does. Sticky notes are left out.'),
    h('div', { class: 'search-row' }, h('label', { for: 'node-search' }, 'Search nodes'), h('div', { class: 'search-field' }, icon('search'), input)),
    status, list, none);
}

// ---------- Several workflows: the index (Pro) ----------
export function bulkIndexView(analyses, ctx = {}) {
  return h('div', { class: 'bulk-index' },
    head('Index', `${plural(analyses.length, 'workflow')} in this dossier. Exports and the printed dossier cover all of them.`),
    table(['#', 'Workflow', 'Nodes', 'Triggers', 'Findings'], analyses.map((a, i) => [
      String(i + 1),
      ctx.open ? h('button', { class: 'linklike', type: 'button', onClick: () => ctx.open(i) }, a.name) : a.name,
      String(a.stats.nodes), String(a.stats.triggers), countChips(a.checks.counts)])));
}

export { clear };

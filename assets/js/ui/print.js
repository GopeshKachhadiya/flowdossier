// The printed dossier: built into #print-root, which only the print stylesheet shows.
import { CONFIG } from '../config.js';
import { h, clear, plural } from './dom.js';
import { staticDiagram } from './diagram.js';
import { overviewView, walkthroughView, setupView, servicesView, findingsView, runbookView, nodesView, countChips } from './views.js';
import { applyAccent, formatDate, hasBranding } from './branding.js';

function workflowPart(a, index, many) {
  const ctx = { print: true };
  const section = (node, extra = '') => { node.className = `p-section ${extra}`.trim(); return node; };
  return h('article', { class: 'p-wf' },
    many ? h('h2', { class: 'p-wf-title' }, `${index + 1}. ${a.name}`) : null,
    section(overviewView(a, ctx)),
    a.stats.nodes ? section(h('div', null, h('h3', null, 'Diagram'), h('div', { class: 'p-diagram' }, staticDiagram(a)),
      a.stats.nodes > 40 ? h('p', { class: 'small muted' }, `${a.stats.nodes} nodes are scaled down to fit one page here. The walkthrough that follows lists every step in order.`) : null)) : null,
    section(walkthroughView(a), 'p-break'),
    section(setupView(a, ctx), 'p-break'),
    section(servicesView(a)),
    section(findingsView(a, ctx), 'p-break'),
    section(runbookView(a)),
    section(nodesView(a, ctx), 'p-break'));
}

/**
 * @param {HTMLElement} root the #print-root element
 * @param {Array} analyses one or more analysed workflows
 * @param {{pro:boolean, branding:object}} opts Pro gets the cover page and no credit line
 */
export function buildPrint(root, analyses, opts) {
  clear(root);
  const many = analyses.length > 1;
  const b = opts.pro ? opts.branding : null;
  const title = many ? 'Workflow handover dossier' : analyses[0].name;
  const date = formatDate(b && b.date);
  applyAccent(root, b);
  if (b && hasBranding(b)) {
    root.append(h('section', { class: 'p-cover' },
      h('div', { class: 'p-agency' }, b.logo ? h('img', { src: b.logo, alt: '' }) : null, b.agency || ''),
      h('p', { class: 'p-kicker' }, many ? `${plural(analyses.length, 'workflow')} · handover dossier` : 'Workflow handover dossier'),
      h('h1', null, title),
      h('dl', null,
        b.client ? [h('dt', null, 'Prepared for'), h('dd', null, b.client)] : null,
        b.preparedBy || b.agency ? [h('dt', null, 'Prepared by'), h('dd', null, [b.preparedBy, b.agency].filter(Boolean).join(', '))] : null,
        h('dt', null, 'Date'), h('dd', null, date)),
      b.confidentiality ? h('p', { class: 'p-conf' }, b.confidentiality) : null));
  } else {
    root.append(h('header', { class: 'p-plainhead' }, h('h1', null, many ? title : `${title}: workflow handover`), h('p', null, date)));
  }
  if (many) {
    root.append(h('section', { class: 'p-section' },
      h('h2', null, 'Index'),
      h('table', { class: 'data' },
        h('thead', null, h('tr', null, ['#', 'Workflow', 'Nodes', 'Triggers', 'Findings'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, analyses.map((a, i) => h('tr', null, h('td', null, String(i + 1)), h('td', null, a.name), h('td', null, String(a.stats.nodes)), h('td', null, String(a.stats.triggers)), h('td', null, countChips(a.checks.counts))))))));
  }
  analyses.forEach((a, i) => root.append(workflowPart(a, i, many)));
  if (!opts.pro) root.append(h('p', { class: 'p-credit' }, `Generated with ${CONFIG.brand} (${CONFIG.baseUrl}). Read from the workflow file in the browser; nothing was uploaded.`));
  return root;
}

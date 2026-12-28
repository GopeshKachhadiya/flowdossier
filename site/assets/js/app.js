// FlowDossier: the tool on the home page. Everything here runs in the browser; no request is made after the page has loaded.
import { CONFIG } from './config.js';
import { analyze, toMarkdown, bulkToMarkdown, annotate, findingsCsv, RULES } from './engine/index.js';
import { SAMPLES } from './samples/index.js';
import { h, icon, clear, download, fileSlug, plural } from './ui/dom.js';
import { isPro, restore, onProChange } from './ui/pro.js';
import { proDialog, shareSafeDialog } from './ui/dialogs.js';
import { loadBranding, brandingDialog, applyAccent, formatDate } from './ui/branding.js';
import { diagramView } from './ui/diagram.js';
import { overviewView, walkthroughView, setupView, servicesView, findingsView, runbookView, nodesView, bulkIndexView } from './ui/views.js';
import { buildPrint } from './ui/print.js';

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const $ = (sel) => document.querySelector(sel);

const state = {
  all: [],          // every analysed workflow from the input
  warnings: [],
  source: '',
  current: 0,       // index into `all` of the workflow whose tabs are shown
  tab: 'overview',
  ui: new Map(),    // per-workflow view state (ticks, filter)
  problem: '',      // a failed second input, shown above the open dossier
  branding: loadBranding(),
};
const bulk = () => isPro() && state.all.length > 1;
const scope = () => (bulk() ? state.all : [state.all[state.current]]);
const today = () => new Date().toISOString().slice(0, 10);

const TABS = [
  ['overview', 'Overview'], ['diagram', 'Diagram'], ['walkthrough', 'Walkthrough'], ['setup', 'Setup checklist'],
  ['services', 'Services and data'], ['findings', 'Findings'], ['runbook', 'Runbook'], ['nodes', 'Node reference'],
];

// ---------- Intake ----------
function showError(title, lines) {
  if (state.all.length) { state.problem = `${title} ${lines.slice(0, 3).join(' ')}`; render(); $('[data-notice="problem"]')?.focus(); return; }
  const box = $('#intake-error');
  clear(box);
  box.append(h('strong', null, title), lines.length === 1 ? ` ${lines[0]}` : h('ul', null, lines.slice(0, 6).map((l) => h('li', null, l))));
  box.hidden = false;
  box.focus();
}

function openResults(results, source) {
  const all = []; const warnings = []; const errors = [];
  for (const r of results) {
    const tag = results.length > 1 && r.label ? `${r.label}: ` : '';
    if (r.res.ok) { all.push(...r.res.workflows); warnings.push(...r.res.warnings.map((w) => tag + w)); } else errors.push(...r.res.errors.map((e) => tag + e));
  }
  if (!all.length) { showError('That could not be read as an n8n workflow.', errors.length ? errors : ['The input is empty.']); return; }
  $('#intake-error').hidden = true;
  Object.assign(state, { all, warnings: warnings.concat(errors), problem: '', source, current: 0, tab: isPro() && all.length > 1 ? 'index' : 'overview', ui: new Map() });
  document.body.classList.add('has-dossier');
  $('#dossier').hidden = false;
  render();
  window.scrollTo(0, 0);
  $('#dossier-title')?.focus();
}

async function openFiles(fileList) {
  const files = [...fileList];
  if (!files.length) return;
  const results = [];
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) { results.push({ label: f.name, res: { ok: false, errors: ['This file is larger than 25 MB, which is not a workflow export.'], warnings: [], workflows: [] } }); continue; }
    let text = '';
    try { text = await f.text(); } catch { results.push({ label: f.name, res: { ok: false, errors: ['The browser could not read this file.'], warnings: [], workflows: [] } }); continue; }
    results.push({ label: f.name, res: analyze(text) });
  }
  openResults(results, files.length === 1 ? files[0].name : `${files.length} files`);
}

function closeDossier() {
  document.body.classList.remove('has-dossier');
  $('#dossier').hidden = true;
  clear($('#dossier'));
  clear($('#print-root'));
  state.all = [];
  window.scrollTo(0, 0);
  $('#pick-file')?.focus();
}

function wireIntake() {
  const drop = $('#drop'); const input = $('#file-input'); const paste = $('#paste-box');
  $('#pick-file').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { openFiles(input.files); input.value = ''; });
  $('#toggle-paste').addEventListener('click', (ev) => {
    paste.hidden = !paste.hidden;
    ev.currentTarget.setAttribute('aria-expanded', String(!paste.hidden));
    if (!paste.hidden) $('#paste-text').focus();
  });
  $('#paste-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const text = $('#paste-text').value;
    if (!text.trim()) { showError('Nothing to read yet.', ['Paste the workflow JSON into the box first.']); return; }
    openResults([{ label: '', res: analyze(text) }], 'pasted JSON');
  });
  for (const btn of document.querySelectorAll('[data-sample]')) {
    btn.addEventListener('click', () => {
      const sample = SAMPLES.find((x) => x.id === btn.dataset.sample);
      if (sample) openResults([{ label: '', res: analyze(sample.workflow) }], 'sample workflow');
    });
  }
  // dropping a file anywhere on the page works; the tray shows where
  let depth = 0;
  const hasFiles = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (ev) => { if (hasFiles(ev)) { depth++; drop.classList.add('is-over'); } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('is-over'); });
  window.addEventListener('dragover', (ev) => { if (hasFiles(ev)) ev.preventDefault(); });
  window.addEventListener('drop', (ev) => {
    if (!hasFiles(ev)) return;
    ev.preventDefault(); depth = 0; drop.classList.remove('is-over');
    openFiles(ev.dataTransfer.files);
  });
}

// ---------- Exports ----------
function mdOptions() {
  const pro = isPro(); const b = state.branding;
  return { brandName: CONFIG.brand, siteUrl: CONFIG.baseUrl, credit: !pro, date: today(), branding: pro ? { ...b, date: b.date || today() } : undefined };
}

function printDossier() {
  buildPrint($('#print-root'), scope(), { pro: isPro(), branding: state.branding });
}

const EXPORTS = [
  { id: 'markdown', icon: 'file', label: 'Markdown', note: () => (bulk() ? `All ${state.all.length} workflows in one document` : 'The whole dossier as one .md file'),
    run: () => { const a = state.all[state.current]; if (bulk()) download('workflow-handover-dossier.md', bulkToMarkdown(state.all, mdOptions()), 'text/markdown'); else download(`${fileSlug(a.name)}-handover.md`, toMarkdown(a, mdOptions()), 'text/markdown'); } },
  { id: 'share-safe', icon: 'shield', label: 'Share-safe JSON', note: () => 'A copy with secrets, personal data and IDs replaced',
    run: () => shareSafeDialog(state.all[state.current]) },
  { id: 'print', icon: 'printer', label: 'Print or save as PDF', note: () => (isPro() ? 'With your cover page and branding' : 'Plain layout with a FlowDossier credit line'),
    run: () => { printDossier(); window.print(); } },
  { id: 'annotated', icon: 'note', label: 'Annotated JSON', pro: 'Annotated JSON is part of Pro: the walkthrough, setup steps and findings are written onto the canvas as sticky notes, in a file you can import back into n8n.',
    note: () => 'The workflow with the dossier as sticky notes',
    run: () => { const a = state.all[state.current]; const res = annotate(a.wf.raw, a); download(`${fileSlug(a.name)}-annotated.json`, `${JSON.stringify(res.workflow, null, 2)}\n`, 'application/json'); } },
  { id: 'csv', icon: 'table', label: 'Findings CSV', pro: 'The findings CSV is part of Pro: one row per finding with severity, nodes, reason and fix, ready for a tracker or a quote.',
    note: () => (bulk() ? `Findings of all ${state.all.length} workflows` : 'One row per finding'),
    run: () => download(`${bulk() ? 'workflows' : fileSlug(state.all[state.current].name)}-findings.csv`, findingsCsv(scope()), 'text/csv') },
];

function exportMenu() {
  const list = h('div', { class: 'menu-list', role: 'menu', hidden: true });
  const toggle = h('button', { class: 'btn btn-primary', type: 'button', id: 'export-toggle', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('download'), 'Export', icon('down'));
  const close = (focus) => { list.hidden = true; toggle.setAttribute('aria-expanded', 'false'); if (focus) toggle.focus(); };
  const openMenu = () => {
    clear(list);
    for (const ex of EXPORTS) {
      const locked = ex.pro && !isPro();
      list.append(h('button', { class: 'menu-item', type: 'button', role: 'menuitem', 'data-export': ex.id, 'data-locked': locked ? 'true' : null,
        onClick: () => { close(false); if (locked) proDialog(ex.pro); else ex.run(); } },
        icon(locked ? 'lock' : ex.icon), h('span', null, ex.label), locked ? h('span', { class: 'chip-pro' }, 'Pro') : h('span'), h('small', null, ex.note())));
    }
    list.hidden = false; toggle.setAttribute('aria-expanded', 'true');
    list.firstChild.focus();
  };
  toggle.addEventListener('click', () => (list.hidden ? openMenu() : close(false)));
  list.addEventListener('keydown', (ev) => {
    const items = [...list.children]; const i = items.indexOf(document.activeElement);
    if (ev.key === 'Escape') { close(true); ev.stopPropagation(); }
    else if (ev.key === 'ArrowDown') { items[(i + 1) % items.length].focus(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { items[(i - 1 + items.length) % items.length].focus(); ev.preventDefault(); }
    else if (ev.key === 'Home') { items[0].focus(); ev.preventDefault(); }
    else if (ev.key === 'End') { items[items.length - 1].focus(); ev.preventDefault(); }
  });
  return h('div', { class: 'menu' }, toggle, list);
}

// ---------- The dossier ----------
function uiFor(i) {
  if (!state.ui.has(i)) state.ui.set(i, { done: new Set(), filter: { value: 'all' } });
  return state.ui.get(i);
}

function panelFor(tab, a) {
  const ui = uiFor(state.current);
  const ctx = { goTab, done: ui.done, filter: ui.filter, ruleCount: RULES.length };
  switch (tab) {
    case 'index': return bulkIndexView(state.all, { open: (i) => { state.current = i; state.tab = 'overview'; render(); } });
    case 'diagram': return diagramView(a, ctx);
    case 'walkthrough': return walkthroughView(a);
    case 'setup': return setupView(a, ctx);
    case 'services': return servicesView(a);
    case 'findings': return findingsView(a, ctx);
    case 'runbook': return runbookView(a);
    case 'nodes': return nodesView(a, ctx);
    default: return overviewView(a, ctx);
  }
}

function goTab(tab) {
  state.tab = tab;
  for (const btn of document.querySelectorAll('#tabs [role="tab"]')) {
    const on = btn.dataset.tab === tab;
    btn.setAttribute('aria-selected', String(on)); btn.tabIndex = on ? 0 : -1;
    if (on) { $('#panel').setAttribute('aria-labelledby', btn.id); btn.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }
  const panel = clear($('#panel'));
  panel.append(panelFor(tab, state.all[state.current]));
}

function picker() {
  const select = h('select', { id: 'wf-pick' }, state.all.map((a, i) => h('option', { value: String(i), selected: i === state.current ? true : null }, `${i + 1}. ${a.name}`)));
  select.addEventListener('change', () => { state.current = Number(select.value); if (state.tab === 'index') state.tab = 'overview'; render(); $('#wf-pick')?.focus(); });
  return h('div', { class: 'bulk-pick' }, h('label', { for: 'wf-pick' }, `Workflow (${state.all.length} in this input)`), select);
}

function render() {
  const root = clear($('#dossier'));
  if (!state.all.length) return;
  const a = state.all[state.current];
  const many = state.all.length > 1;
  if (state.tab === 'index' && !bulk()) state.tab = 'overview';
  const c = a.checks.counts;
  const tabs = (bulk() ? [['index', 'Index']] : []).concat(TABS);

  const notices = [];
  if (state.problem) notices.push(h('div', { class: 'notice notice-warn', role: 'alert', tabindex: '-1', 'data-notice': 'problem' }, h('p', null, h('strong', null, 'Not opened. '), state.problem, ' The dossier below is unchanged.')));
  if (many && bulk()) notices.push(h('div', { class: 'notice' }, picker(), h('p', null, 'One dossier for all of them: Markdown, print and the findings CSV cover every workflow. The tabs below show the one selected here.')));
  if (many && !bulk()) notices.push(h('div', { class: 'notice notice-warn', 'data-notice': 'bulk-locked' }, picker(),
    h('p', null, `This input holds ${state.all.length} workflows. The free version opens them one at a time. Pro puts them into one dossier with an index.`),
    h('button', { class: 'btn btn-small', type: 'button', onClick: () => proDialog('Several workflows in one dossier, with an index, is part of Pro.') }, icon('lock'), 'See Pro')));
  if (state.warnings.length) notices.push(h('div', { class: 'notice notice-warn' }, h('p', null, h('strong', null, 'Read with notes. '), plural(state.warnings.length, 'thing'), ' in the input could not be used:'), h('ul', null, state.warnings.slice(0, 5).map((w) => h('li', null, w)))));

  const stamp = c.high
    ? h('div', { class: 'stamp', role: 'img', 'aria-label': `${plural(c.high, 'high severity finding')}` }, h('b', null, String(c.high)), c.high === 1 ? 'high finding' : 'high findings')
    : h('div', { class: 'stamp is-clear', role: 'img', 'aria-label': 'No high severity findings' }, h('b', null, '0'), 'high findings');

  const folder = h('div', { class: 'folder' },
    h('div', { class: 'folder-head' },
      h('div', null,
        h('p', { class: 'label' }, many && bulk() ? `Workflow ${state.current + 1} of ${state.all.length} · handover dossier` : 'Workflow handover dossier'),
        h('h2', { id: 'dossier-title', tabindex: '-1' }, a.name),
        h('ul', { class: 'folder-meta' },
          h('li', null, `From ${state.source}`),
          h('li', null, plural(a.stats.nodes, 'node')),
          h('li', null, a.active ? 'Active in the export' : 'Inactive in the export'),
          h('li', null, formatDate(isPro() ? state.branding.date : '')),
          isPro() && state.branding.client ? h('li', null, `For ${state.branding.client}`) : null)),
      stamp),
    h('div', { class: 'tabs', id: 'tabs', role: 'tablist', 'aria-label': 'Dossier sections' }, tabs.map(([id, label]) => h('button', {
      class: 'tab', type: 'button', role: 'tab', id: `tab-${id}`, 'data-tab': id, 'aria-controls': 'panel', 'aria-selected': 'false', tabindex: '-1', onClick: () => goTab(id),
    }, label, id === 'findings' ? h('span', { class: `count${c.high ? ' has-high' : ''}` }, String(a.checks.findings.length)) : null))),
    h('div', { class: 'panel', id: 'panel', role: 'tabpanel', tabindex: '0' }));
  applyAccent(folder, isPro() ? state.branding : null);

  root.append(
    h('div', { class: 'dossier-bar' },
      h('button', { class: 'btn btn-quiet', type: 'button', id: 'close-dossier', onClick: closeDossier }, icon('back'), 'Another workflow'),
      h('div', { class: 'dossier-actions' },
        h('button', { class: 'btn', type: 'button', id: 'open-branding', onClick: () => (isPro()
          ? brandingDialog((b) => { state.branding = { ...b }; render(); })
          : proDialog('Branding is part of Pro: your logo, colour and name, the client\'s name and a cover page on the printed dossier, without the FlowDossier credit line.')) },
        icon('brush'), 'Branding', h('span', { class: 'chip-pro' }, 'Pro')),
        exportMenu())),
    ...notices, folder);

  $('#tabs').addEventListener('keydown', (ev) => {
    const ids = tabs.map((t) => t[0]); const i = ids.indexOf(state.tab);
    const next = ev.key === 'ArrowRight' ? ids[(i + 1) % ids.length] : ev.key === 'ArrowLeft' ? ids[(i - 1 + ids.length) % ids.length] : ev.key === 'Home' ? ids[0] : ev.key === 'End' ? ids[ids.length - 1] : null;
    if (!next) return;
    ev.preventDefault(); goTab(next); $(`#tab-${next}`).focus();
  });
  goTab(state.tab);
}

// ---------- Page wiring ----------
function syncProLinks() {
  for (const el of document.querySelectorAll('[data-pro-label]')) el.textContent = isPro() ? 'Pro unlocked' : 'Unlock Pro';
  for (const el of document.querySelectorAll('[data-pro-only]')) el.hidden = !isPro();
  for (const el of document.querySelectorAll('[data-free-only]')) el.hidden = isPro();
}

async function start() {
  wireIntake();
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest && ev.target.closest('[data-open="pro"]');
    if (el) { ev.preventDefault(); proDialog(); }
  });
  // a click outside an open menu closes it
  document.addEventListener('pointerdown', (ev) => {
    for (const list of document.querySelectorAll('.menu-list:not([hidden])')) {
      if (!list.parentElement.contains(ev.target)) { list.hidden = true; list.previousElementSibling.setAttribute('aria-expanded', 'false'); }
    }
  });
  window.addEventListener('beforeprint', () => { if (state.all.length) printDossier(); });
  await restore();
  syncProLinks();
  onProChange(() => { syncProLinks(); if (state.all.length) { if (bulk() && state.tab === 'overview' && state.current === 0) state.tab = 'index'; render(); } });
  if (location.hash === '#unlock') { history.replaceState(null, '', location.pathname + location.search); proDialog(); }
  document.documentElement.dataset.ready = 'true';
}

start();

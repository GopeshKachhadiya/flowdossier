// End-to-end test in a real headless Chrome: node test/browser/e2e.mjs
// Serves site/ under /flowdossier/ on a free local port, drives every control, and fails on any
// console error, any network request after load, or any horizontal overflow.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';
import { startServer } from '../../tools/serve.mjs';
import { SAMPLES } from '../../site/assets/js/samples/index.js';
import { CONFIG } from '../../site/assets/js/config.js';
import { RULES } from '../../site/assets/js/engine/index.js';
import { bigRaw } from '../fixtures.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WIDTHS = [375, 768, 1024, 1440];
const TABS = ['overview', 'diagram', 'walkthrough', 'setup', 'services', 'findings', 'runbook', 'nodes'];
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

let passed = 0; const failures = [];
function check(label, cond, detail = '') {
  if (cond) passed += 1; else { failures.push(`${label}${detail ? ` (${detail})` : ''}`); console.log(`  FAIL ${label}${detail ? ` (${detail})` : ''}`); }
}
async function step(name, fn) {
  console.log(`- ${name}`);
  try { await fn(); } catch (err) { failures.push(`${name}: ${err.message}`); console.log(`  FAIL ${err.message}`); }
}

// ---------- files the test feeds to the page ----------
const tmp = mkdtempSync(join(tmpdir(), 'flowdossier-e2e-files-'));
const file = (name, content) => { const p = join(tmp, name); writeFileSync(p, content); return p; };
const sampleFiles = SAMPLES.map((s) => file(`${s.id}.json`, JSON.stringify(s.workflow)));
const arrayFile = file('all-workflows.json', JSON.stringify(SAMPLES.map((s) => s.workflow)));
const bigFile = file('big-150.json', JSON.stringify(bigRaw(150)));
const brokenFile = file('broken.json', '{"nodes": [ {"name": ');
const logoFile = file('logo.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
const lead = SAMPLES.find((s) => s.id === 'lead-intake').workflow;
const plantedKey = lead.nodes.find((n) => n.name === 'Look up the company').parameters.headerParameters.parameters[0].value;

let code = '';
try { code = execFileSync(process.execPath, [join(ROOT, 'tools', 'mint-license.mjs'), '--id', `E2E-${Date.now()}`], { encoding: 'utf8' }).trim(); }
catch (err) { console.error(`Could not mint a licence for the test: ${String(err.stderr || err.message).trim()}`); rmSync(tmp, { recursive: true, force: true }); process.exit(1); }
const tampered = code.slice(0, -3) + (code.endsWith('AAA') ? 'BBB' : 'AAA');

const { server, url } = await startServer(0);
const origin = new URL(url).origin;
const browser = await launch();
const real = (u) => !u.startsWith('data:') && !u.startsWith('blob:') && u !== 'about:blank';

const closeDialog = async (p) => { await p.eval('document.querySelectorAll("dialog[open]").forEach((d) => d.close())'); await p.waitFor('!document.querySelector("dialog")', 'the dialog to go away'); };
const dialogOpen = (p, name) => p.eval(`!!document.querySelector('dialog[open][data-dialog="${name}"]')`);
const openSample = async (p, id) => { await p.click(`.sample[data-sample="${id}"]`); await p.waitFor('!document.querySelector("#dossier").hidden && document.querySelector("#panel") && document.querySelector("#panel").children.length > 0', `sample ${id} to open`); };
const exportItem = async (p, id) => { if (await p.eval('document.querySelector(".menu-list").hidden')) await p.click('#export-toggle'); await p.click(`[data-export="${id}"]`); };
const openFile = async (p, files, until, what) => { await p.setFiles('#file-input', files); await p.waitFor(until, what); };
const visibleCount = (p, sel) => p.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter((e) => !e.hidden).length`);

try {
  await browser.allowClipboard(origin).catch(() => {});
  const p = await browser.newPage({ width: 1280, height: 900 });
  let atLoad = 0;
  const mark = () => { atLoad = p.requests.filter(real).length; };
  const quiet = (label) => check(`no network request after load: ${label}`, p.requests.filter(real).length === atLoad, p.requests.filter(real).slice(atLoad).join(', '));

  await step('home page loads from its own origin only', async () => {
    await p.goto(url);
    mark();
    check('page made requests', atLoad > 5);
    check('every request is same-origin', p.requests.filter(real).every((u) => u.startsWith(url)), p.requests.filter((u) => real(u) && !u.startsWith(url)).join(', '));
    check('title names the product', (await p.eval('document.title')).includes(CONFIG.brand));
    check('one h1', (await p.count('h1')) === 1);
    check('disclaimer shown', (await p.text('.site-foot')).includes(CONFIG.disclaimer));
    check('no email address on the page', !/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(await p.eval('document.body.innerText')));
    check('JSON-LD parses', (await p.eval('JSON.parse(document.querySelector(\'script[type="application/ld+json"]\').textContent)["@type"]')) === 'SoftwareApplication');
    check('buy link opens the checkout in a new tab', await p.eval(`(() => { const a = document.querySelector('#pricing a[data-buy="ready"]'); return !!a && a.href === ${JSON.stringify(CONFIG.checkoutUrl)} && a.target === '_blank' && a.rel.includes('noopener'); })()`));
    check('affiliate line links to Whop', await p.eval(`[...document.querySelectorAll('a')].some((a) => a.href === ${JSON.stringify(CONFIG.affiliateUrl)})`));
  });

  await step('each sample opens and every tab renders', async () => {
    for (const s of SAMPLES) {
      await openSample(p, s.id);
      check(`${s.id}: title`, (await p.text('#dossier-title')) === s.workflow.name);
      check(`${s.id}: intake hidden while a dossier is open`, !(await p.visible('#drop')));
      for (const t of TABS) {
        await p.click(`[data-tab="${t}"]`);
        const state = await p.eval(`({ sel: document.querySelector('#tab-${t}').getAttribute('aria-selected'), len: document.querySelector('#panel').textContent.trim().length, h: !!document.querySelector('#panel h3') })`);
        check(`${s.id}: tab ${t}`, state.sel === 'true' && state.len > 200 && state.h, JSON.stringify(state));
        check(`${s.id}: tab ${t} no overflow`, (await p.overflow()) === 0);
      }
      await p.click('#close-dossier');
      check(`${s.id}: closes`, (await p.visible('#drop')) && (await p.eval('document.querySelector("#dossier").hidden')));
    }
  });

  await step('tabs work from the keyboard', async () => {
    await openSample(p, 'lead-intake');
    await p.eval('document.querySelector("#tab-overview").focus()');
    await p.key('ArrowRight');
    check('arrow right selects the next tab', (await p.eval('document.activeElement.id')) === 'tab-diagram' && (await p.eval('document.querySelector("#tab-diagram").getAttribute("aria-selected")')) === 'true');
    await p.key('End');
    check('End selects the last tab', (await p.eval('document.activeElement.id')) === 'tab-nodes');
  });

  await step('findings: severity filter, expanding, link to the check page', async () => {
    await p.click('[data-tab="findings"]');
    const total = await p.count('#panel .finding');
    check('seven findings in the lead sample', total === 7, String(total));
    await p.click('[data-filter="high"]');
    check('high filter shows two', (await visibleCount(p, '#panel .finding')) === 2 && (await p.eval('document.querySelector(\'[data-filter="high"]\').getAttribute("aria-pressed")')) === 'true');
    check('only high ones are shown', await p.eval('[...document.querySelectorAll("#panel .finding")].every((e) => e.hidden === (e.dataset.severity !== "high"))'));
    await p.click('[data-filter="all"]');
    check('all filter shows every finding', (await visibleCount(p, '#panel .finding')) === total);
    await p.click('#panel .finding summary');
    check('a finding opens', await p.eval('document.querySelector("#panel .finding").open'));
    const body = await p.text('#panel .finding .finding-body');
    check('an open finding explains why and how to fix', /why it matters/i.test(body) && /how to fix/i.test(body));
    check('the planted key is not printed in full', !(await p.text('#panel')).includes(plantedKey));
    const href = await p.eval('document.querySelector("#panel .finding a[href^=\\"checks/\\"]").getAttribute("href")');
    const res = await fetch(new URL(href, url));
    check('the check page exists', res.status === 200 && href === 'checks/hardcoded-api-key/', `${href} ${res.status}`);
  });

  await step('node reference search', async () => {
    await p.click('[data-tab="nodes"]');
    const total = await p.count('#panel .node-row');
    check('one row per node', total === lead.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').length, String(total));
    await p.type('#node-search', 'slack');
    const some = await visibleCount(p, '#panel .node-row');
    check('search narrows the list', some >= 1 && some < total, String(some));
    await p.type('#node-search', 'zzzz-no-such-node');
    check('no match shows a message', (await visibleCount(p, '#panel .node-row')) === 0 && (await p.visible('#panel .empty')));
    await p.type('#node-search', '');
    check('clearing restores the list', (await visibleCount(p, '#panel .node-row')) === total);
  });

  await step('diagram: zoom, fit, drag, keyboard, node details', async () => {
    await p.click('[data-tab="diagram"]');
    await p.waitFor('document.querySelector(".diagram-frame").dataset.zoom', 'diagram to be sized');
    const zoom = () => p.eval('Number(document.querySelector(".diagram-frame").dataset.zoom)');
    const transform = () => p.eval('document.querySelector(".dg-scene").getAttribute("transform")');
    check('one box per node', (await p.count('#panel .dg-node')) === lead.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').length);
    check('sticky notes are drawn', (await p.count('#panel .dg-sticky')) === lead.nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote').length);
    check('names are written out', (await p.text('.dg-node .name')).length > 3);
    const z0 = await zoom();
    await p.click('[data-zoom="in"]'); const z1 = await zoom();
    check('zoom in', z1 > z0, `${z0} -> ${z1}`);
    await p.click('[data-zoom="out"]'); await p.click('[data-zoom="out"]');
    check('zoom out', (await zoom()) < z0);
    await p.click('[data-zoom="reset"]');
    check('100%', (await zoom()) === 1 && (await p.text('.zoom-level')) === '100%');
    await p.click('[data-zoom="fit"]');
    check('fit', (await zoom()) < 1);
    const t0 = await transform();
    await p.drag('.diagram-frame', 120, 40);
    check('drag moves the picture', (await transform()) !== t0);
    await p.eval('document.querySelector(".diagram-frame").focus()');
    const t1 = await transform(); await p.key('ArrowLeft');
    check('arrow keys move the picture', (await transform()) !== t1);
    const z2 = await zoom(); await p.key('+', 'Equal');
    check('plus key zooms', (await zoom()) > z2);
    await p.eval('document.querySelector(".dg-node").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
    check('selecting a node shows what it does', (await p.visible('.node-card')) && (await p.text('.node-card')).length > 40);
    check('no overflow with the diagram open', (await p.overflow()) === 0);
  });

  await step('free exports: Markdown, share-safe JSON, print; locked ones explain Pro', async () => {
    await p.saved();
    await exportItem(p, 'markdown');
    let [md] = await p.saved();
    check('Markdown file', !!md && md.name.endsWith('-handover.md') && md.text.startsWith('# ') && md.text.includes(lead.name), md && md.name);
    check('Markdown has every part', ['Walkthrough', 'Setup', 'Findings', 'Runbook'].every((w) => md.text.includes(w)));
    check('free Markdown carries the credit line', md.text.includes(CONFIG.brand));
    check('Markdown does not contain the planted key', !md.text.includes(plantedKey));

    await exportItem(p, 'share-safe');
    check('share-safe dialog opens', await dialogOpen(p, 'share-safe'));
    check('credit note is on by default, with a visible toggle', (await p.eval('document.querySelector("#credit-toggle").checked')) && (await p.visible('#credit-toggle')));
    await p.click('[data-action="save-safe"]');
    let [safe] = await p.saved();
    const safeWf = JSON.parse(safe.text);
    check('share-safe file', safe.name.endsWith('-share-safe.json') && Array.isArray(safeWf.nodes));
    check('share-safe copy has no planted key', !safe.text.includes(plantedKey));
    check('share-safe copy has no credential ids', safeWf.nodes.every((n) => Object.values(n.credentials || {}).every((c) => !c.id || /^REPLACE|^$/i.test(String(c.id)) || String(c.id).length < 4 || !JSON.stringify(lead).includes(`"id":"${c.id}"`))));
    check('credit sticky note added', safeWf.nodes.some((n) => /stickyNote/.test(n.type) && JSON.stringify(n.parameters).includes(CONFIG.brand)));
    await closeDialog(p);
    await exportItem(p, 'share-safe');
    await p.click('#credit-toggle');
    await p.click('[data-action="save-safe"]');
    [safe] = await p.saved();
    check('credit note can be switched off', !JSON.parse(safe.text).nodes.some((n) => /stickyNote/.test(n.type) && JSON.stringify(n.parameters).includes(CONFIG.brand)));
    await closeDialog(p);

    await exportItem(p, 'print');
    check('print was asked for', (await p.eval('window.__prints')) === 1);
    check('print view is built', (await p.count('#print-root .p-section')) >= 7);
    check('free print has no cover and carries the credit line', (await p.count('#print-root .p-cover')) === 0 && (await p.text('#print-root .p-credit')).includes(CONFIG.brand));

    for (const id of ['annotated', 'csv']) {
      await p.click('#export-toggle');
      check(`${id} is marked as Pro`, (await p.eval(`document.querySelector('[data-export="${id}"]').dataset.locked`)) === 'true');
      await p.click(`[data-export="${id}"]`);
      check(`${id} opens the Pro dialog with a reason`, (await dialogOpen(p, 'pro')) && /part of Pro/.test(await p.text('dialog[open]')));
      await closeDialog(p);
    }
    check('locked exports saved nothing', (await p.saved()).length === 0);
    await p.click('#open-branding');
    check('Branding (free) opens the Pro dialog', (await dialogOpen(p, 'pro')) && /Branding is part of Pro/.test(await p.text('dialog[open]')));
    check('the dialog offers the checkout in a new tab', await p.eval(`(() => { const a = document.querySelector('dialog[open] a[data-buy="ready"]'); return !!a && a.href === ${JSON.stringify(CONFIG.checkoutUrl)} && a.target === '_blank' && a.rel.includes('noopener'); })()`));
  });

  await step('a wrong licence code is refused', async () => {
    for (const [label, bad] of [['nonsense', 'hello there'], ['tampered', tampered], ['wrong prefix', code.replace('FD1-', 'FD9-')]]) {
      await p.type('#license-input', bad);
      await p.click('[data-action="unlock"]');
      await p.waitFor('document.querySelector("dialog[open] .status") && !document.querySelector("dialog[open] .status").hidden && document.querySelector("dialog[open] .status").textContent.length > 5', `refusal of the ${label} code`);
      check(`${label} code: not unlocked`, !(await p.exists('[data-pro-state="unlocked"]')) && !(await p.eval('localStorage.getItem("flowdossier.license")')));
    }
    await p.key('Escape');
    await p.waitFor('!document.querySelector("dialog")', 'Escape to close the dialog');
    await p.click('[data-open="pro"]');
    check('the header link opens the Pro dialog, one at a time', (await dialogOpen(p, 'pro')) && (await p.count('dialog')) === 1);
    await p.click('.dialog-close');
    await p.waitFor('!document.querySelector("dialog")', 'the close button to close the dialog');
    check('Escape and the close button both close the dialog', true);
    check('still free', (await p.text('[data-pro-label]')) === 'Unlock Pro');
  });

  await step('malformed input is explained, not swallowed', async () => {
    await openFile(p, [brokenFile], '!!document.querySelector(\'[data-notice="problem"]\')', 'a notice above the open dossier');
    check('a bad file leaves the open dossier in place', (await p.text('#dossier-title')) === lead.name && /Not opened/.test(await p.text('[data-notice="problem"]')));
    await p.click('#close-dossier');
    await p.click('#toggle-paste');
    await p.type('#paste-text', '{"nodes": [ {"name": ');
    await p.click('#paste-form button[type="submit"]');
    check('broken JSON shows an error', (await p.visible('#intake-error')) && (await p.text('#intake-error')).length > 30 && (await p.eval('document.querySelector("#dossier").hidden')));
    await p.type('#paste-text', '{"hello": "world"}');
    await p.click('#paste-form button[type="submit"]');
    check('JSON that is not a workflow shows an error', (await p.visible('#intake-error')) && (await p.eval('document.querySelector("#dossier").hidden')));
    await p.type('#paste-text', '');
    await p.click('#paste-form button[type="submit"]');
    check('empty paste shows an error', /Nothing to read/.test(await p.text('#intake-error')));
    await p.type('#paste-text', JSON.stringify(SAMPLES[1].workflow));
    await p.click('#paste-form button[type="submit"]');
    await p.waitFor('!document.querySelector("#dossier").hidden', 'pasted workflow to open');
    check('pasted JSON opens', (await p.text('#dossier-title')) === SAMPLES[1].workflow.name && (await p.text('.folder-meta')).includes('pasted JSON'));
  });

  await step('bulk without Pro: one at a time, with a picker', async () => {
    await openFile(p, sampleFiles, '!!document.querySelector(\'[data-notice="bulk-locked"]\')', 'the bulk notice');
    check('three workflows in the picker', (await p.count('#wf-pick option')) === 3);
    check('no index tab without Pro', !(await p.exists('#tab-index')));
    await p.type('#wf-pick', '2');
    await p.waitFor(`document.querySelector('#dossier-title').textContent === ${JSON.stringify(SAMPLES[2].workflow.name)}`, 'the third workflow');
    await p.click('[data-notice="bulk-locked"] button');
    check('See Pro opens the dialog', await dialogOpen(p, 'pro'));
  });

  await step('unlock with a freshly minted code', async () => {
    await p.type('#license-input', `  ${code}\n`);
    await p.click('[data-action="unlock"]');
    await p.waitFor('!!document.querySelector(\'[data-pro-state="unlocked"]\')', 'the unlocked state');
    check('stored in this browser', (await p.eval('localStorage.getItem("flowdossier.license")')) === code);
    check('header says Pro unlocked', (await p.text('[data-pro-label]')) === 'Pro unlocked');
    check('buy buttons are hidden once unlocked', !(await p.visible('#pricing [data-buy]')));
    await closeDialog(p);
    check('the open input became one dossier with an index', await p.exists('#tab-index'));
  });

  await step('bulk with Pro: index, combined exports', async () => {
    await openFile(p, sampleFiles, 'document.querySelector("#tab-index") && document.querySelector("#tab-index").getAttribute("aria-selected") === "true"', 'the index tab');
    check('index lists three workflows', (await p.count('.bulk-index tbody tr')) === 3 || (await p.count('.bulk-index .linklike')) === 3);
    await p.click('.bulk-index .linklike');
    check('index opens a workflow', (await p.eval('document.querySelector("#tab-overview").getAttribute("aria-selected")')) === 'true' && (await p.text('#dossier-title')) === SAMPLES[0].workflow.name);
    await p.saved();
    await exportItem(p, 'markdown');
    const [md] = await p.saved();
    check('combined Markdown', md.name === 'workflow-handover-dossier.md' && SAMPLES.every((s) => md.text.includes(s.workflow.name)));
    check('Pro Markdown has no credit line', !md.text.includes(CONFIG.baseUrl));
    await exportItem(p, 'csv');
    const [csv] = await p.saved();
    const rows = csv.text.trim().split('\n');
    check('findings CSV covers all workflows', csv.name === 'workflows-findings.csv' && /severity/i.test(rows[0]) && SAMPLES.every((s) => csv.text.includes(s.workflow.name)) && rows.length > 15, `${csv.name} ${rows.length}`);
    await exportItem(p, 'annotated');
    const [ann] = await p.saved();
    const annWf = JSON.parse(ann.text);
    const stickies = (wf) => wf.nodes.filter((n) => /stickyNote/.test(n.type)).length;
    check('annotated JSON adds sticky notes and keeps the nodes', ann.name.endsWith('-annotated.json') && stickies(annWf) > stickies(SAMPLES[0].workflow) && annWf.nodes.length - stickies(annWf) === SAMPLES[0].workflow.nodes.length - stickies(SAMPLES[0].workflow));
    await openFile(p, [arrayFile], 'document.querySelector(".folder-meta") && document.querySelector(".folder-meta").textContent.includes("all-workflows.json")', 'the array export');
    check('an array export opens as one dossier', (await p.exists('#tab-index')) && (await p.count('#wf-pick option')) === 3);
  });

  await step('branding panel and the printed dossier', async () => {
    await p.click('#open-branding');
    check('branding dialog opens for Pro', await dialogOpen(p, 'branding'));
    await p.type('#brand-agency', 'Northfield Automation');
    await p.type('#brand-by', 'Sam Carter');
    await p.type('#brand-client', 'Harbour Dental Group');
    await p.type('#brand-date', '2027-01-15');
    await p.type('#brand-conf', 'Confidential. Prepared for the named client only.');
    await p.click('[data-accent]:nth-of-type(2)');
    const accent = await p.eval('document.querySelector(\'[data-accent][aria-pressed="true"]\').dataset.accent');
    await p.setFiles('#brand-logo', [logoFile]);
    await p.waitFor('!document.querySelector(".logo-preview").hidden', 'the logo preview');
    await p.click('[data-action="save-branding"]');
    await p.waitFor('!document.querySelector("dialog[open]")', 'the dialog to close');
    const stored = JSON.parse(await p.eval('localStorage.getItem("flowdossier.branding")'));
    check('branding is saved in this browser', stored.agency === 'Northfield Automation' && stored.client === 'Harbour Dental Group' && stored.accent === accent && String(stored.logo).startsWith('data:image/png'));
    check('the dossier header names the client', (await p.text('.folder-meta')).includes('For Harbour Dental Group'));
    await exportItem(p, 'print');
    const cover = await p.text('#print-root .p-cover');
    check('cover page', ['Northfield Automation', 'Harbour Dental Group', 'Sam Carter', 'Confidential.', '15 January 2027'].every((w) => cover.includes(w)), cover.slice(0, 200));
    check('cover shows the logo', await p.eval('!!document.querySelector("#print-root .p-cover img[src^=\\"data:image/png\\"]")'));
    check('Pro print has an index and no credit line', (await p.text('#print-root')).includes('Index') && (await p.count('#print-root .p-credit')) === 0);
    await p.media({ print: true });
    const printed = await p.eval(`(() => { const cs = (s) => getComputedStyle(document.querySelector(s)); return { head: cs('.site-head').display, foot: cs('.site-foot').display, dossier: document.querySelector('#dossier').getClientRects().length ? 'shown' : 'none', root: cs('#print-root').display, coverBreak: cs('.p-cover').breakAfter, bg: cs('body').backgroundColor }; })()`);
    check('print hides the app and shows the document', printed.head === 'none' && printed.foot === 'none' && printed.dossier === 'none' && printed.root !== 'none', JSON.stringify(printed));
    check('the cover is its own page', printed.coverBreak === 'page', printed.coverBreak);
    const pdf = await p.pdf();
    check('the browser prints it to a PDF', pdf.subarray(0, 5).toString() === '%PDF-' && pdf.length > 30000, String(pdf.length));
    await p.media({});
  });

  await step('a 150-node workflow', async () => {
    const t0 = Date.now();
    await openFile(p, [bigFile], 'document.querySelector(".folder-meta") && document.querySelector(".folder-meta").textContent.includes("150 nodes")', 'the 150-node dossier');
    const ms = Date.now() - t0;
    check('opens in under three seconds', ms < 3000, `${ms} ms`);
    for (const t of TABS) {
      await p.click(`[data-tab="${t}"]`);
      check(`150 nodes: tab ${t}`, (await p.eval('document.querySelector("#panel").textContent.length')) > 200 && (await p.overflow()) === 0);
    }
    await p.click('[data-tab="diagram"]');
    check('150 boxes in the diagram', (await p.count('#panel .dg-node')) === 150);
    await p.click('[data-tab="nodes"]');
    await p.type('#node-search', 'region 149');
    check('search finds one node among 150', (await visibleCount(p, '#panel .node-row')) >= 1 && (await visibleCount(p, '#panel .node-row')) < 10);
    check('a long workflow name wraps instead of overflowing', (await p.overflow()) === 0);
  });

  await step('the whole session made no network request', async () => { quiet('tool session with every export'); });

  await step('Pro survives a reload and can be removed', async () => {
    await p.reload(); mark();
    check('still unlocked after a reload', (await p.text('[data-pro-label]')) === 'Pro unlocked');
    await p.click('.site-head [data-open="pro"]');
    check('the dialog shows the unlocked state', await p.exists('dialog[open] [data-pro-state="unlocked"]'));
    await p.click('[data-action="forget"]');
    check('removed from this browser', (await p.eval('localStorage.getItem("flowdossier.license")')) === null && (await p.text('[data-pro-label]')) === 'Unlock Pro');
    await closeDialog(p);
    await p.goto(`${url}#unlock`);
    check('a link to #unlock opens the dialog', await dialogOpen(p, 'pro'));
    await closeDialog(p);
  });

  await step('four widths, light and dark: no horizontal overflow', async () => {
    await p.eval('localStorage.clear()'); await p.goto(url);
    for (const dark of [false, true]) {
      await p.media({ dark });
      for (const w of WIDTHS) {
        await p.resize(w, 900);
        check(`home ${w}${dark ? ' dark' : ''}`, (await p.overflow()) === 0, String(await p.overflow()));
        await openSample(p, 'support-triage');
        for (const t of TABS) { await p.click(`[data-tab="${t}"]`); const o = await p.overflow(); check(`dossier ${t} ${w}${dark ? ' dark' : ''}`, o === 0, String(o)); }
        await p.click('#export-toggle');
        check(`export menu ${w}${dark ? ' dark' : ''}`, (await p.overflow()) === 0 && await p.eval('(() => { const r = document.querySelector(".menu-list").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5; })()'));
        await p.click('#export-toggle');
        await p.click('#open-branding');
        check(`dialog fits ${w}${dark ? ' dark' : ''}`, await p.eval('(() => { const r = document.querySelector("dialog[open]").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5 && r.width > 200; })()'));
        await closeDialog(p);
        await p.click('#close-dossier');
      }
      const bg = await p.eval('getComputedStyle(document.body).backgroundColor.match(/\\d+/g).slice(0, 3).map(Number)');
      check(dark ? 'dark theme is dark' : 'light theme is light', dark ? bg[0] < 60 : bg[0] > 220, bg.join(','));
    }
    await p.media({}); await p.resize(1280, 900);
  });

  await step('touch targets, focus and reduced motion', async () => {
    await p.resize(375, 800);
    await openSample(p, 'lead-intake');
    const small = [];
    for (const t of ['overview', 'diagram', 'findings', 'setup', 'nodes']) {
      await p.click(`[data-tab="${t}"]`);
      small.push(...await p.eval(`[...document.querySelectorAll('button:not(.linklike), a.btn, select, summary, input[type="search"], input[type="text"]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5); }).map((e) => (e.id || e.className || e.tagName) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))`));
    }
    check('controls are at least 44px', small.length === 0, [...new Set(small)].join('; '));
    check('clickable things show a pointer', await p.eval('[...document.querySelectorAll("button:not([disabled]), a.btn, summary, .dg-node")].filter((e) => e.getBoundingClientRect().width > 0).every((e) => getComputedStyle(e).cursor === "pointer")'), await p.eval('[...document.querySelectorAll("button:not([disabled]), a.btn, summary, .dg-node")].filter((e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).cursor !== "pointer").map((e) => e.id || e.className).slice(0, 5).join(", ")'));
    await p.resize(1280, 900);
    await p.goto('about:blank', ''); await p.goto(url);
    await p.key('Tab');
    const ring = await p.eval('(() => { const e = document.activeElement; const c = getComputedStyle(e); return { tag: e.tagName, cls: e.className, style: c.outlineStyle, width: parseFloat(c.outlineWidth) }; })()');
    check('keyboard focus is visible, starting at the skip link', ring.cls.includes('skip') && ring.style !== 'none' && ring.width >= 2, JSON.stringify(ring));
    await p.key('Tab'); await p.key('Tab');
    const ring2 = await p.eval('(() => { const c = getComputedStyle(document.activeElement); return { style: c.outlineStyle, width: parseFloat(c.outlineWidth) }; })()');
    check('focus ring on links', ring2.style !== 'none' && ring2.width >= 2, JSON.stringify(ring2));
    await p.media({ reduce: true });
    const dur = await p.eval('Math.max(...getComputedStyle(document.querySelector(".btn")).transitionDuration.split(",").map(parseFloat))');
    check('reduced motion switches transitions off', dur <= 0.001, String(dur));
    await p.media({});
    check('no emoji used as icons', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(await p.eval('document.body.innerText')));
  });

  await step('the tool page stayed quiet', async () => {
    check('zero console errors on the tool page', p.problems.length === 0, p.problems.slice(0, 3).join(' | '));
  });
  await p.close();

  // ---------- the other pages ----------
  const other = await browser.newPage({ width: 1280, height: 900 });
  await step('thanks page: no code, a bad code, a good code', async () => {
    await other.goto(`${url}thanks/`);
    await other.eval('localStorage.clear()');
    await other.goto(`${url}thanks/`);
    check('noindex', /noindex/.test(await other.eval('document.querySelector(\'meta[name="robots"]\').content')));
    check('without a code: how to unlock by hand', (await other.eval('document.documentElement.dataset.ready')) === 'manual' && (await other.visible('[data-state="manual"]')) && !(await other.visible('#thanks-problem')));
    const manual = await other.text('[data-state="manual"]');
    check('says where the code is on Whop', /Your licence/.test(manual) && /Unlock Pro/.test(manual));
    check('support goes to the issue tracker', await other.eval(`[...document.querySelectorAll('[data-state="manual"] a')].some((a) => a.href === ${JSON.stringify(CONFIG.issuesUrl)})`));

    await other.goto(`${url}thanks/#FD1-not-a-real-code`);
    check('a bad code: manual steps with a short note, nothing stored', (await other.eval('document.documentElement.dataset.ready')) === 'manual' && (await other.visible('#thanks-problem')) && (await other.eval('localStorage.getItem("flowdossier.license")')) === null);
    await other.goto(`${url}thanks/`);
    await other.goto(`${url}thanks/#${tampered}`);
    check('a tampered code is refused', (await other.eval('document.documentElement.dataset.ready')) === 'manual' && (await other.eval('localStorage.getItem("flowdossier.license")')) === null);

    await other.goto(`${url}thanks/`);
    await other.goto(`${url}thanks/#${code}`);
    check('a good code unlocks', (await other.eval('document.documentElement.dataset.ready')) === 'unlocked' && (await other.visible('[data-state="unlocked"]')));
    const text = await other.text('[data-state="unlocked"]');
    check('says Pro is unlocked on this browser', /Pro is unlocked on this browser/.test(text));
    check('tells the buyer to keep the code', /keep this code/i.test(text) && /other devices/.test(text));
    check('shows the code', (await other.text('#thanks-code')) === code);
    check('stored exactly as the unlock dialog stores it', (await other.eval('localStorage.getItem("flowdossier.license")')) === code);
    check('the code is taken out of the address bar', (await other.eval('location.hash')) === '');
    await other.click('#copy-code');
    await other.waitFor('document.querySelector("#copy-label").textContent !== "Copy"', 'the copy button to answer').catch(() => {});
    const label = await other.text('#copy-label');
    const clip = await other.eval('navigator.clipboard.readText().catch(() => "")');
    check('the copy button copies the code', label === 'Copied' && clip === code, `${label} / clipboard ${clip === code ? 'matches' : 'differs'}`);
    check('a button leads back to the tool', await other.eval('!!document.querySelector(\'[data-state="unlocked"] a.btn[href="../"]\')'));
    await other.reload();
    check('a reload keeps the unlocked view', (await other.eval('document.documentElement.dataset.ready')) === 'unlocked' && (await other.text('#thanks-code')) === code);
    await other.goto(url);
    check('the tool is unlocked afterwards', (await other.text('[data-pro-label]')) === 'Pro unlocked');
    await other.eval('localStorage.clear()');
  });

  await step('reference pages, guides, small print and 404', async () => {
    const firstRule = RULES[0].id;
    const pages = [['checks/', `${RULES.length} checks`], [`checks/${firstRule}/`, 'How to fix it'], ['guides/', 'Guides'], ['guides/client-handover-checklist/', 'handover'], ['privacy/', 'Privacy'], ['terms/', 'refund'], ['no-such-page/', 'not'], ['thanks/', 'Unlock']];
    for (const [path, word] of pages) {
      await other.goto(`${url}${path}`, path === 'thanks/' ? 'document.documentElement.dataset.ready' : '');
      await other.waitFor('document.readyState === "complete"');
      const body = await other.eval('document.body.innerText');
      check(`${path} renders`, body.toLowerCase().includes(word.toLowerCase()) && (await other.eval('[...document.querySelectorAll("h1")].filter((e) => e.getClientRects().length).length')) === 1, word);
      check(`${path} shows the disclaimer and no email address`, body.includes(CONFIG.disclaimer) && !/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(body));
      for (const w of WIDTHS) { await other.resize(w, 900); const o = await other.overflow(); check(`${path} at ${w}`, o === 0, String(o)); }
      await other.resize(1280, 900);
      const links = await other.eval('[...document.querySelectorAll("a[href]")].map((a) => a.href)');
      const here = `${url}${path}`;
      const internal = [...new Set(links.filter((l) => l.startsWith(url)).map((l) => l.split('#')[0]))].filter((l) => l !== here);
      const dead = [];
      for (const l of internal) { const r = await fetch(l); if (r.status !== 200) dead.push(`${l} ${r.status}`); }
      check(`${path} internal links resolve`, dead.length === 0 && internal.length >= 4, dead.join(', '));
      check(`${path} stays under the base path`, links.every((l) => !l.startsWith(origin) || l.startsWith(url)), links.filter((l) => l.startsWith(origin) && !l.startsWith(url)).join(', '));
    }
    check('checks index lists every check', (await (await fetch(`${url}checks/`)).text()).split('class="sev ').length - 1 >= RULES.length);
    await other.goto(`${url}checks/${firstRule}/`, '');
    await other.click('.site-head [data-open="pro"]');
    await other.waitFor('document.documentElement.dataset.ready === "true" && !!document.querySelector(\'dialog[open][data-dialog="pro"]\')', 'Unlock Pro to lead to the dialog on the home page');
    check('Unlock Pro on any page leads to the dialog', (await other.eval('location.pathname')) === new URL(url).pathname);
    check('zero console errors on the other pages', other.problems.filter((x) => !/no-such-page/.test(x)).length === 0, other.problems.slice(0, 3).join(' | '));
    check('requests stay on this origin', other.requests.filter(real).every((u) => u.startsWith(origin)));
  });
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\ne2e: ${passed + failures.length} checks, ${passed} passed, ${failures.length} failed`);
if (failures.length) { for (const f of failures) console.log(`  - ${f}`); process.exit(1); }

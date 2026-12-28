#!/usr/bin/env node
// Writes every HTML page of the site, plus sitemap.xml and robots.txt, from the config, the check
// rules and the content files. The output is committed, so the site needs no build step to be served.
//
//   node tools/build-pages.mjs            write into site/
//   node tools/build-pages.mjs --out DIR  write somewhere else
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIG, checkoutReady } from '../site/assets/js/config.js';
import { analyze, RULES } from '../site/assets/js/engine/index.js';
import { SPECIFIC_TYPES } from '../site/assets/js/engine/describe.js';
import { SAMPLES } from '../site/assets/js/samples/index.js';
import { PRO_FEATURES } from '../site/assets/js/ui/pro.js';
import { GUIDES } from './content/guides.mjs';
import { HOME, PRIVACY, TERMS, UPDATED } from './content/pages.mjs';
import { esc, icon, inline, blocks, rich, sevChip, MARK } from './content/html.mjs';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const BASE = CONFIG.baseUrl.endsWith('/') ? CONFIG.baseUrl : `${CONFIG.baseUrl}/`;
const BASE_PATH = new URL(BASE).pathname;
const SEVERITIES = ['high', 'medium', 'low', 'info'];
const NUMBERS = { rules: RULES.length, types: SPECIFIC_TYPES.length };
const COPY = { ...CONFIG, ...NUMBERS };

export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'self'; form-action 'none'";

const ruleIds = new Set(RULES.map((r) => r.id));
const guideSlugs = new Set(GUIDES.map((g) => g.slug));

/** Turns a content target (check:<id>, guide:<slug>, home#anchor, checks ...) into a href relative to a page. */
function linker(root, isHome = false) {
  const home = root || './';
  return (target) => {
    if (/^https?:\/\//.test(target)) return target;
    const [name, anchor] = target.split('#');
    const hash = anchor ? `#${anchor}` : '';
    if (name === 'home') return isHome && hash ? hash : `${home}${hash}`;
    if (['checks', 'guides', 'privacy', 'terms'].includes(name)) return `${root}${name}/${hash}`;
    const [kind, id] = name.split(':');
    if (kind === 'check' && ruleIds.has(id)) return `${root}checks/${id}/`;
    if (kind === 'guide' && guideSlugs.has(id)) return `${root}guides/${id}/`;
    throw new Error(`Content links to something that does not exist: ${target}`);
  };
}

function layout({ path, root, title, description, body, current = '', noindex = false, app = false, script = '', jsonld = null, fullTitle = false }) {
  const url = BASE + path.replace(/index\.html$/, '');
  const pageTitle = fullTitle ? title : `${title} | ${CONFIG.brand}`;
  const home = root || './';
  const nav = [
    ['tool', home, 'Tool'],
    ['checks', `${root}checks/`, 'Checks'],
    ['guides', `${root}guides/`, 'Guides'],
    ['pricing', `${home}#pricing`, 'Pricing'],
  ].map(([id, href, label]) => `<li><a href="${esc(href)}"${current === id ? ' aria-current="page"' : ''}>${label}</a></li>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${esc(CSP)}">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="${esc(CONFIG.brand)}">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(BASE)}og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(`${CONFIG.brand}: ${CONFIG.tagline}`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f4efe4" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#171511" media="(prefers-color-scheme: dark)">
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${root}assets/css/site.css">
${app ? `<link rel="stylesheet" href="${root}assets/css/app.css">\n` : ''}${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>\n` : ''}</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="site-head">
<div class="wrap">
<a class="brand" href="${home}">${MARK}<span>${esc(CONFIG.brand)}</span></a>
<nav aria-label="Site">
<ul class="site-nav">${nav}<li><a href="${home}#unlock" data-open="pro">${icon('unlock')}<span data-pro-label>Unlock Pro</span></a></li></ul>
</nav>
</div>
</header>
${body}
<footer class="site-foot">
<div class="wrap">
<div class="foot-cols">
<div><h2>Tool</h2><ul>
<li><a href="${home}">Make a dossier</a></li>
<li><a href="${home}#pricing">Pricing</a></li>
<li><a href="${home}#unlock" data-open="pro">Unlock Pro</a></li>
</ul></div>
<div><h2>Reference</h2><ul>
<li><a href="${root}checks/">All ${NUMBERS.rules} checks</a></li>
<li><a href="${root}guides/">Guides</a></li>
</ul></div>
<div><h2>Project</h2><ul>
<li><a href="${esc(CONFIG.repoUrl)}" rel="noopener">Source code</a></li>
<li><a href="${esc(CONFIG.issuesUrl)}" rel="noopener">Support and bug reports</a></li>
<li><a href="${esc(CONFIG.affiliateUrl)}" rel="noopener">Affiliates earn 30% per sale through Whop</a></li>
</ul></div>
<div><h2>Small print</h2><ul>
<li><a href="${root}privacy/">Privacy</a></li>
<li><a href="${root}terms/">Terms and refunds</a></li>
</ul></div>
</div>
<div class="foot-note">
<p>${esc(CONFIG.disclaimer)}</p>
<p>Built by <a href="${esc(CONFIG.makerUrl)}" rel="noopener">${esc(CONFIG.makerName)}</a></p>
</div>
</div>
</footer>
${script ? `<script type="module" src="${root}assets/js/${script}"></script>\n` : ''}</body>
</html>
`;
}

const crumbs = (items) => `<ol class="crumbs" aria-label="Breadcrumb">${items.map(([label, href]) => (href ? `<li><a href="${esc(href)}">${esc(label)}</a></li>` : `<li aria-current="page">${esc(label)}</li>`)).join('')}</ol>`;

const toolCta = (root, line) => `<div class="callout">
<p>${line}</p>
<div class="cta-row"><a class="btn btn-primary" href="${root || './'}">${icon('folder')}Check a workflow</a><a class="btn" href="${root}checks/">All ${NUMBERS.rules} checks</a></div>
</div>`;

// ---------- Home ----------
function buyHtml() {
  if (checkoutReady()) return `<a class="btn btn-primary" href="${esc(CONFIG.checkoutUrl)}" target="_blank" rel="noopener" data-buy="ready" data-free-only>Buy Pro for ${esc(CONFIG.price)}${icon('out')}</a>`;
  return '<button class="btn" type="button" aria-disabled="true" data-buy="pending" data-free-only>Checkout opens shortly</button>';
}

function excerptHtml() {
  const sample = SAMPLES[0];
  const a = analyze(sample.workflow).workflows[0];
  const rows = a.walkthrough[0].rows.slice(0, 5).map((row) => {
    const depth = Math.min(row.depth || 0, 4);
    if (row.kind !== 'step') return `<li class="branch depth-${depth}">${esc(row.text)}</li>`;
    return `<li class="step cat-${esc(row.category)} depth-${depth}"><span class="step-num" aria-hidden="true">${row.num}.</span><div><span class="step-name">${esc(row.node)}</span><span class="step-type">${esc(row.label)}</span><p>${rich(row.text)}</p></div></li>`;
  }).join('\n');
  const findings = a.checks.findings.slice(0, 2).map((f, i) => `<details class="finding is-${esc(f.severity)}"${i === 0 ? ' open' : ''}>
<summary>${sevChip(f.severity)}<span><span class="finding-title">${esc(f.title)}</span><span class="finding-where">${esc(f.nodes.join(', ') || 'The workflow as a whole')}</span></span></summary>
<div class="finding-body"><dl>
<dt>Why it matters</dt><dd>${rich(f.why)}</dd>
<dt>How to fix</dt><dd>${rich(f.fix)}</dd>
</dl>
<p class="more-link"><a href="checks/${esc(f.id)}/">About this check</a></p></div>
</details>`).join('\n');
  return `<div class="sheet excerpt">
<div class="excerpt-head"><h3>${esc(a.name)}</h3><p class="label">Excerpt from a sample dossier</p></div>
<h4>Walkthrough</h4>
<ol class="steps">
${rows}
</ol>
<h4>Findings (${Math.min(2, a.checks.findings.length)} of ${a.checks.findings.length})</h4>
<div class="findings">
${findings}
</div>
<div class="excerpt-note"><p>Made from the sample workflow "${esc(sample.title)}", which was written for this site. Nothing here was edited by hand.</p>
<button class="btn btn-small" type="button" data-sample="${esc(sample.id)}">${icon('folder')}Open the whole sample dossier</button></div>
</div>`;
}

function homePage() {
  const link = linker('', true);
  const samples = SAMPLES.map((s) => `<button class="sample" type="button" data-sample="${esc(s.id)}"><strong>${esc(s.title)}</strong><span>${esc(s.blurb)}</span></button>`).join('\n');
  const body = `<main id="main">
<section class="hero" aria-labelledby="hero-title">
<div class="wrap hero-grid">
<div>
<p class="label">${esc(HOME.label)}</p>
<h1 id="hero-title">${esc(HOME.h1)}</h1>
<p class="lede">${esc(HOME.lede)}</p>
<ul class="hero-points">
${HOME.points.map((p) => `<li>${icon('check')}<span>${esc(p)}</span></li>`).join('\n')}
</ul>
</div>
<div class="intake" id="tool">
<div class="intake-tab">${icon('folder')}Workflow intake</div>
<div class="intake-body">
<div class="drop" id="drop">
${icon('upload')}
<p class="drop-title">Drop an n8n workflow export here</p>
<p class="drop-sub">A .json file exported from n8n, or several at once. It is read in this tab and goes nowhere.</p>
<div class="drop-actions">
<button class="btn btn-primary" type="button" id="pick-file">${icon('file')}Choose a file</button>
<button class="btn" type="button" id="toggle-paste" aria-expanded="false" aria-controls="paste-box">${icon('clipboard')}Paste JSON</button>
</div>
<input type="file" id="file-input" accept=".json,application/json" multiple hidden aria-label="Workflow files">
</div>
<div id="paste-box" hidden>
<form class="paste-box" id="paste-form">
<label for="paste-text">Workflow JSON</label>
<textarea id="paste-text" rows="6" spellcheck="false" autocomplete="off" placeholder='{ "nodes": [ ... ], "connections": { ... } }'></textarea>
<button class="btn btn-primary" type="submit">Make the dossier</button>
</form>
</div>
<div class="intake-error" id="intake-error" role="alert" tabindex="-1" hidden></div>
<div class="samples">
<p class="label">No file to hand? Try a sample</p>
<div class="sample-row">
${samples}
</div>
</div>
<p class="intake-privacy">${icon('shield')}<span>Nothing is uploaded. <a href="#privacy">Four ways to check that yourself</a>.</span></p>
<noscript><p class="intake-error">The tool runs in your browser, so it needs JavaScript to be switched on.</p></noscript>
</div>
</div>
</div>
</section>

<section class="dossier wrap" id="dossier" aria-label="Workflow dossier" hidden></section>

<section class="section" id="what-you-get" aria-labelledby="get-title">
<div class="wrap">
<p class="label">What you get</p>
<h2 id="get-title">One file in, a complete handover document out.</h2>
<p class="section-intro">After a one-page overview the dossier has seven parts. Each one answers a question a client or the next developer will ask.</p>
<div class="get-grid">
<ol class="get-list">
${HOME.get(NUMBERS).map(([t, d]) => `<li><div><strong>${esc(t)}</strong><span>${esc(d)}</span></div></li>`).join('\n')}
</ol>
${excerptHtml()}
</div>
</div>
</section>

<section class="section" id="privacy" aria-labelledby="privacy-title">
<div class="wrap">
<p class="label">Privacy</p>
<h2 id="privacy-title">A client's workflow should not be pasted into someone else's server.</h2>
<p class="section-intro">Workflow files describe a client's systems, and sometimes hold their keys and customer records. ${esc(CONFIG.brand)} reads the file inside your browser tab and has no server to send it to. You do not have to take that on trust: here are four ways to check.</p>
<ol class="proof">
${HOME.proof.map(([t, d]) => `<li><h3>${esc(t)}</h3><p>${inline(d, link)}</p></li>`).join('\n')}
</ol>
<p class="cta-row"><a class="btn" href="privacy/">Read the privacy page</a><a class="btn btn-quiet" href="${esc(CONFIG.repoUrl)}" rel="noopener">Read the source code</a></p>
</div>
</section>

<section class="section" id="pricing" aria-labelledby="pricing-title">
<div class="wrap">
<p class="label">Pricing</p>
<h2 id="pricing-title">Free to use. Pay once if you want your name on it.</h2>
<p class="section-intro">The free version is the whole tool, not a trial. Pro is for people who hand dossiers to clients under their own brand.</p>
<div class="plans">
<div class="plan">
<h3>Free</h3>
<p class="price">$0</p>
<ul>
${HOME.free(NUMBERS).map((x) => `<li>${icon('check')}<span>${esc(x)}</span></li>`).join('\n')}
</ul>
<a class="btn" href="#tool">Use it now</a>
<p class="plan-foot">No account, no time limit.</p>
</div>
<div class="plan plan-pro">
<h3>Pro</h3>
<p class="price">${esc(CONFIG.price)} <small>${esc(CONFIG.priceNote)}, per person</small></p>
<ul>
<li>${icon('check')}<span>Everything in Free</span></li>
${PRO_FEATURES.map((x) => `<li>${icon('check')}<span>${esc(x)}</span></li>`).join('\n')}
</ul>
${buyHtml()}
<p class="status is-ok" data-pro-only hidden>Pro is unlocked on this browser.</p>
<p class="plan-foot">Paid through Whop. ${CONFIG.refundDays}-day refund. <a href="#unlock" data-open="pro">I have a licence code</a></p>
</div>
</div>
</div>
</section>

<section class="section" id="faq" aria-labelledby="faq-title">
<div class="wrap">
<p class="label">Questions</p>
<h2 id="faq-title">Before you drop a client's workflow in</h2>
<div class="faq">
${HOME.faq(COPY).map(([q, ans]) => `<details>
<summary>${esc(q)}</summary>
<div>
${blocks(ans, link)}
</div>
</details>`).join('\n')}
</div>
</div>
</section>
</main>
<div id="print-root"></div>`;
  const price = CONFIG.price.replace(/[^0-9.]/g, '');
  return layout({
    path: 'index.html', root: '', current: 'tool', app: true, script: 'app.js', fullTitle: true,
    title: `${CONFIG.brand}: ${CONFIG.tagline.charAt(0).toLowerCase()}${CONFIG.tagline.slice(1)}`,
    description: CONFIG.description,
    body,
    jsonld: {
      '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: CONFIG.brand, url: BASE, description: CONFIG.description,
      applicationCategory: 'DeveloperApplication', operatingSystem: 'Any (runs in a web browser)',
      offers: [
        { '@type': 'Offer', name: 'Free', price: '0', priceCurrency: 'USD' },
        { '@type': 'Offer', name: 'Pro', price, priceCurrency: 'USD' },
      ],
    },
  });
}

// ---------- Checks ----------
function checkIndexPage() {
  const root = '../';
  const groups = [];
  for (const r of RULES) { let g = groups.find((x) => x.name === r.group); if (!g) groups.push(g = { name: r.group, rules: [] }); g.rules.push(r); }
  const counts = SEVERITIES.map((s) => [s, RULES.filter((r) => r.severity === s).length]).filter(([, n]) => n);
  const body = `<main id="main" class="doc wrap">
${crumbs([[CONFIG.brand, root], ['Checks', '']])}
<div class="doc-body">
<p class="label">Reference</p>
<h1>The ${NUMBERS.rules} checks</h1>
<p class="lede">Every rule ${esc(CONFIG.brand)} runs on a workflow export, in the open: what it looks for, why it matters, how to fix it, and what it deliberately leaves alone.</p>
<p>${counts.map(([s, n]) => `${sevChip(s)} ${n}`).join(' &nbsp; ')}</p>
<p>The checks read the export file only. They cannot see credentials, servers or how a workflow behaves when it runs, so they are a review aid and not a security audit.</p>
</div>
${groups.map((g) => `<section class="index-group" aria-labelledby="g-${slug(g.name)}">
<h2 id="g-${slug(g.name)}">${esc(g.name)}</h2>
<ul class="index-list">
${g.rules.map((r) => `<li><a href="${esc(r.id)}/">${sevChip(r.severity)}<span><strong>${esc(r.title)}</strong><span class="sum">${esc(r.summary)}</span></span></a></li>`).join('\n')}
</ul>
</section>`).join('\n')}
${toolCta(root, `Drop a workflow export into the tool to see which of these apply to it. It runs in your browser; the file is not uploaded.`)}
</main>`;
  return layout({
    path: 'checks/index.html', root, current: 'checks', title: `n8n workflow checks: all ${NUMBERS.rules} rules`,
    description: `The ${NUMBERS.rules} checks ${CONFIG.brand} runs on an n8n workflow export, grouped by topic: secrets, webhooks, error handling, structure, outgoing calls, loops, AI and dependencies.`,
    body,
  });
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function checkPage(rule) {
  const root = '../../';
  const related = RULES.filter((r) => r.group === rule.group && r.id !== rule.id);
  const guides = GUIDES.filter((g) => g.related.includes(rule.id));
  const body = `<main id="main" class="doc wrap">
${crumbs([[CONFIG.brand, root], ['Checks', '../'], [rule.title, '']])}
<article class="doc-body">
<p class="label">Check · ${esc(rule.group)}</p>
<h1>${esc(rule.title)}</h1>
<p class="lede">${rich(rule.summary)}</p>
<dl class="kv">
<dt>Severity</dt><dd>${sevChip(rule.severity)}</dd>
<dt>Check ID</dt><dd><code>${esc(rule.id)}</code></dd>
<dt>Group</dt><dd>${esc(rule.group)}</dd>
</dl>
<h2>Why it matters</h2>
<p>${rich(rule.why)}</p>
<h2>How to fix it</h2>
<p>${rich(rule.fix)}</p>
<h2>What the check looks at</h2>
<p>${rich(rule.detects)}</p>
<h2>What it leaves alone</h2>
<p>${rich(rule.quiet)}</p>
<p class="muted small">The check reads the workflow export only. It cannot see your credentials, your server or your executions.</p>
${toolCta(root, `See whether this applies to your workflow: drop the export into ${esc(CONFIG.brand)}. It runs in your browser and the file is not uploaded.`)}
${guides.length ? `<h2>Guides that cover this</h2>
<ul>
${guides.map((g) => `<li><a href="${root}guides/${esc(g.slug)}/">${esc(g.title)}</a></li>`).join('\n')}
</ul>` : ''}
${related.length ? `<h2>More checks in "${esc(rule.group)}"</h2>
<ul class="index-list">
${related.map((r) => `<li><a href="../${esc(r.id)}/">${sevChip(r.severity)}<span><strong>${esc(r.title)}</strong><span class="sum">${esc(r.summary)}</span></span></a></li>`).join('\n')}
</ul>` : ''}
</article>
</main>`;
  return layout({
    path: `checks/${rule.id}/index.html`, root, current: 'checks', title: `${rule.title}: n8n workflow check`,
    description: `${rule.summary} Why it matters, how to fix it, and what the check ignores.`,
    body,
  });
}

// ---------- Guides ----------
function guideIndexPage() {
  const root = '../';
  const body = `<main id="main" class="doc wrap">
${crumbs([[CONFIG.brand, root], ['Guides', '']])}
<div class="doc-body">
<p class="label">Guides</p>
<h1>Handing over n8n workflows properly</h1>
<p class="lede">Short, practical checklists for people who build workflows for someone else: what to clean up, what to write down, and what the receiving side needs.</p>
<ul class="index-list guide-list">
${GUIDES.map((g) => `<li><a href="${esc(g.slug)}/"><span><strong>${esc(g.title)}</strong><span class="sum">${esc(g.description)}</span></span></a></li>`).join('\n')}
</ul>
${toolCta(root, `${esc(CONFIG.brand)} writes the handover document for a workflow from its export file, in your browser.`)}
</div>
</main>`;
  return layout({
    path: 'guides/index.html', root, current: 'guides', title: 'Guides: handing over n8n workflows',
    description: 'Practical checklists for n8n builders: client handover, documenting a workflow, sharing one safely, webhook security, a pre-launch audit, and what a client needs to run it.',
    body,
  });
}

function guidePage(g) {
  const root = '../../';
  const link = linker(root);
  const related = g.related.map((id) => RULES.find((r) => r.id === id));
  if (related.some((r) => !r)) throw new Error(`Guide ${g.slug} lists a check that does not exist`);
  const others = GUIDES.filter((x) => x.slug !== g.slug);
  const body = `<main id="main" class="doc wrap">
${crumbs([[CONFIG.brand, root], ['Guides', '../'], [g.title, '']])}
<article class="doc-body">
<p class="label">Guide</p>
<h1>${esc(g.title)}</h1>
<p class="lede">${inline(g.lede, link)}</p>
${g.sections.map((sec) => `<h2>${esc(sec.h)}</h2>\n${blocks(sec.body, link)}`).join('\n')}
${toolCta(root, `${esc(CONFIG.brand)} produces the walkthrough, setup checklist, findings and runbook for a workflow from its export file. It runs in your browser; the file is not uploaded.`)}
<h2>Checks mentioned in this guide</h2>
<ul class="index-list">
${related.map((r) => `<li><a href="${root}checks/${esc(r.id)}/">${sevChip(r.severity)}<span><strong>${esc(r.title)}</strong><span class="sum">${esc(r.summary)}</span></span></a></li>`).join('\n')}
</ul>
<h2>More guides</h2>
<ul>
${others.map((x) => `<li><a href="../${esc(x.slug)}/">${esc(x.title)}</a></li>`).join('\n')}
</ul>
</article>
</main>`;
  return layout({ path: `guides/${g.slug}/index.html`, root, current: 'guides', title: g.title, description: g.description, body });
}

// ---------- Privacy, terms, thanks, 404 ----------
function textPage(path, content) {
  const root = '../';
  const link = linker(root);
  const body = `<main id="main" class="doc wrap">
${crumbs([[CONFIG.brand, root], [content.title, '']])}
<article class="doc-body">
<h1>${esc(content.title)}</h1>
<p class="lede">${inline(content.lede, link)}</p>
${content.sections.map((sec) => `<h2>${esc(sec.h)}</h2>\n${blocks(sec.body, link)}`).join('\n')}
<p class="muted small">Last updated ${esc(UPDATED)}.</p>
</article>
</main>`;
  return layout({ path, root, title: content.title, description: content.description, body });
}

function thanksPage() {
  const root = '../';
  const body = `<main id="main" class="doc wrap">
<div class="doc-body">
<p class="label">After checkout</p>
<section data-state="loading">
<h1>Checking your licence code</h1>
<p class="lede">One moment. The code is checked in your browser; nothing is sent anywhere.</p>
<noscript><p class="status is-error">This page needs JavaScript to check the code. You can also paste the code under Unlock Pro on the tool page.</p></noscript>
</section>
<section data-state="unlocked" hidden>
<h1>Pro is unlocked on this browser</h1>
<p class="lede">Thank you for buying ${esc(CONFIG.brand)} Pro. Branding, bulk dossiers, annotated JSON and the findings CSV are now switched on.</p>
<h2>Your licence code</h2>
<p class="code-box" id="thanks-code"></p>
<p class="cta-row"><button class="btn" type="button" id="copy-code">${icon('copy')}<span id="copy-label" aria-live="polite">Copy the code</span></button><a class="btn btn-primary" href="${root}">${icon('folder')}Open the tool</a></p>
<p>Keep this code: paste it under Unlock Pro on your other devices.</p>
<p class="muted small">The code was checked in your browser against a public key built into the page, and is saved in this browser only. There is no account. If you clear this browser's site data, paste the code again.</p>
</section>
<section data-state="manual" hidden>
<h1>Unlock Pro with your licence code</h1>
<p class="status is-error" id="thanks-problem" role="alert" hidden></p>
<p class="lede">This page unlocks Pro by itself when it is opened from the link you get after paying. No working code came with this visit, so here is how to unlock by hand.</p>
<ol>
<li>Open your purchase on Whop and go to the product's "Your licence" section. The code starts with <code>FD1-</code>.</li>
<li>Copy the whole code.</li>
<li>Open the tool, choose <strong>Unlock Pro</strong> and paste it. The code is checked in your browser and saved there.</li>
</ol>
<p class="cta-row"><a class="btn btn-primary" href="${root}#unlock">${icon('unlock')}Unlock Pro</a><a class="btn" href="${esc(CONFIG.issuesUrl)}" rel="noopener">Get help</a></p>
<p class="muted small">Not bought yet? <a href="${root}#pricing">See what Pro adds</a>.</p>
</section>
</div>
</main>`;
  return layout({
    path: 'thanks/index.html', root, noindex: true, app: true, script: 'thanks.js',
    title: 'Pro licence', description: `The page ${CONFIG.brand} Pro buyers land on after paying: it checks the licence code in the link and unlocks Pro in this browser.`, body,
  });
}

function notFoundPage() {
  // served for any unknown path, so its links cannot be relative
  const root = BASE_PATH;
  const body = `<main id="main" class="doc wrap">
<div class="doc-body">
<p class="label">Error 404</p>
<h1>This page is not in the file.</h1>
<p class="lede">The address may be mistyped, or the page may have moved. These are the places that exist:</p>
<ul>
<li><a href="${root}">The tool: turn a workflow export into a handover dossier</a></li>
<li><a href="${root}checks/">All ${NUMBERS.rules} checks</a></li>
<li><a href="${root}guides/">Guides</a></li>
<li><a href="${root}#pricing">Pricing</a></li>
</ul>
<p>If a link on this site brought you here, please <a href="${esc(CONFIG.issuesUrl)}" rel="noopener">report it</a>.</p>
</div>
</main>`;
  return layout({ path: '404.html', root, noindex: true, title: 'Page not found', description: 'This page does not exist.', body });
}

// ---------- Everything ----------
/** Returns a Map of site-relative path -> file content. */
export function renderAll() {
  const out = new Map();
  out.set('index.html', homePage());
  out.set('404.html', notFoundPage());
  out.set('privacy/index.html', textPage('privacy/index.html', PRIVACY(COPY)));
  out.set('terms/index.html', textPage('terms/index.html', TERMS(COPY)));
  out.set('thanks/index.html', thanksPage());
  out.set('checks/index.html', checkIndexPage());
  for (const r of RULES) out.set(`checks/${r.id}/index.html`, checkPage(r));
  out.set('guides/index.html', guideIndexPage());
  for (const g of GUIDES) out.set(`guides/${g.slug}/index.html`, guidePage(g));

  const listed = [...out.keys()].filter((p) => p.endsWith('index.html') && p !== 'thanks/index.html');
  out.set('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map((p) => `  <url><loc>${esc(BASE + p.replace(/index\.html$/, ''))}</loc></url>`).join('\n')}\n</urlset>\n`);
  out.set('robots.txt', `User-agent: *\nAllow: /\nDisallow: ${BASE_PATH}thanks/\n\nSitemap: ${BASE}sitemap.xml\n`);
  out.set('.nojekyll', '');
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--out');
  const dir = i > -1 ? resolve(process.argv[i + 1]) : SITE;
  const pages = renderAll();
  for (const [path, content] of pages) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), content);
  }
  console.log(`Wrote ${pages.size} files to ${dir}`);
}

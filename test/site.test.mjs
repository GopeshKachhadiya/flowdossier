// The published pages: generated output is current, links resolve, claims the pages make about themselves hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderAll, CSP } from '../tools/build-pages.mjs';
import { CONFIG } from '../site/assets/js/config.js';
import { RULES } from '../site/assets/js/engine/index.js';

const SITE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const pages = renderAll();
const html = [...pages].filter(([path]) => path.endsWith('.html'));
const read = (rel) => readFileSync(join(SITE, rel), 'utf8');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out); else out.push(full);
  }
  return out;
}
const attrs = (page, name) => [...page.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((m) => m[1]);
const visibleText = (page) => page.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ' ');

test('the pages on disk are what the generator writes now', () => {
  for (const [path, content] of pages) {
    assert.ok(existsSync(join(SITE, path)), `${path} is missing: run node tools/build-pages.mjs`);
    assert.equal(read(path), content, `${path} is stale: run node tools/build-pages.mjs`);
  }
});

test('every page the brief asks for exists, with one page per check', () => {
  for (const path of ['index.html', '404.html', 'privacy/index.html', 'terms/index.html', 'thanks/index.html', 'checks/index.html', 'guides/index.html', 'sitemap.xml', 'robots.txt', 'favicon.svg', 'og.png']) {
    assert.ok(existsSync(join(SITE, path)), path);
  }
  for (const r of RULES) assert.ok(pages.has(`checks/${r.id}/index.html`), `page for check ${r.id}`);
});

test('every page has a title, a description, one h1 in view, the policy header and the disclaimer', () => {
  const titles = new Set();
  for (const [path, page] of html) {
    const title = (page.match(/<title>([^<]+)<\/title>/) || [])[1];
    assert.ok(title && title.length > 10, `${path} title`);
    assert.ok(!titles.has(title), `${path} repeats the title "${title}"`);
    titles.add(title);
    const desc = (page.match(/<meta name="description" content="([^"]+)"/) || [])[1];
    assert.ok(desc && desc.length >= (path === '404.html' ? 20 : 50) && desc.length <= 180, `${path} description (${desc ? desc.length : 0} characters)`);
    assert.ok(page.includes(`<meta http-equiv="Content-Security-Policy" content="${CSP}">`), `${path} content security policy`);
    assert.ok(/<html lang="en"/.test(page), `${path} language`);
    assert.ok(/name="viewport"/.test(page), `${path} viewport`);
    const h1 = (page.match(/<h1[\s>]/g) || []).length;
    assert.ok(path === 'thanks/index.html' ? h1 >= 1 : h1 === 1, `${path} has ${h1} h1 elements`);
    assert.ok(/not affiliated with/i.test(page) && /n8n/.test(page), `${path} disclaimer`);
  }
});

test('nothing is loaded from another site, and nothing runs inline', () => {
  for (const [path, page] of html) {
    for (const src of attrs(page, 'src')) assert.ok(!/^(https?:)?\/\//.test(src), `${path} loads ${src}`);
    for (const tag of page.match(/<link\b[^>]*>/g) || []) {
      const rel = (tag.match(/rel="([^"]+)"/) || [])[1];
      const href = (tag.match(/href="([^"]+)"/) || [])[1];
      if (rel !== 'canonical') assert.ok(!/^(https?:)?\/\//.test(href), `${path} links ${href}`);
    }
    assert.ok(!/<style[\s>]/.test(page) && !/\sstyle="/.test(page), `${path} has inline styles`);
    assert.ok(!/\son[a-z]+="/.test(page), `${path} has an inline event handler`);
    for (const tag of page.match(/<script\b[^>]*>/g) || []) {
      assert.ok(/type="application\/ld\+json"/.test(tag) || /\ssrc="/.test(tag), `${path} has an inline script`);
    }
  }
  const sources = walk(join(SITE, 'assets')).filter((f) => /\.(js|css)$/.test(f)).map((f) => [f, readFileSync(f, 'utf8')]);
  for (const [file, source] of sources) {
    // rules that look for network calls in a workflow's code name them in their own descriptions: quoted text is not a call
    const text = source.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g, "''");
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|new WebSocket|EventSource|importScripts/.test(text), `${file} can make a network request`);
    assert.ok(!/@import|url\(\s*["']?https?:/.test(text), `${file} pulls in a remote style or font`);
    assert.ok(!/fonts\.googleapis|fonts\.gstatic|cdn\.|unpkg|jsdelivr/.test(text), `${file} names a CDN`);
  }
});

test('internal links and assets resolve, and stay inside the site', () => {
  for (const [path, page] of html) {
    const at = posix.dirname(path);
    for (const ref of [...attrs(page, 'href'), ...attrs(page, 'src')]) {
      if (/^(https?:|mailto:|data:)/.test(ref)) continue;
      const [target, fragment] = ref.split('#');
      // the 404 page can be served at any depth, so its links start at the published base path
      const base = new URL(CONFIG.baseUrl).pathname;
      let rel;
      if (target.startsWith('/')) {
        assert.ok(target.startsWith(base), `${path}: ${ref} leaves the base path`);
        rel = target.slice(base.length);
      } else rel = posix.normalize(posix.join(at, target));
      assert.ok(!rel.startsWith('..'), `${path}: ${ref} leaves the site`);
      if (rel === '.' || rel === '') rel = 'index.html';
      if (rel.endsWith('/')) rel += 'index.html';
      assert.ok(existsSync(join(SITE, rel)), `${path}: ${ref} points at ${rel}, which does not exist`);
      if (fragment && rel.endsWith('.html') && fragment !== 'unlock' && !fragment.startsWith('FD1-')) {
        assert.ok(new RegExp(`\\sid="${fragment}"`).test(read(rel)), `${path}: ${ref} has no matching id`);
      }
    }
  }
});

test('external links are only the ones the config names', () => {
  // the privacy page also points at the privacy statement of the host that serves the pages
  const allowed = [...Object.values(CONFIG).filter((v) => typeof v === 'string' && /^https?:/.test(v)), 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement'];
  for (const [path, page] of html) {
    for (const href of attrs(page, 'href').filter((h) => /^https?:/.test(h))) {
      assert.ok(allowed.some((a) => href === a || href.startsWith(CONFIG.baseUrl)), `${path} links to ${href}`);
    }
    for (const tag of page.match(/<a\b[^>]*target="_blank"[^>]*>/g) || []) assert.ok(/rel="[^"]*noopener/.test(tag), `${path}: ${tag}`);
  }
});

test('no page shows an email address; support goes to the issue tracker', () => {
  for (const [path, page] of html) {
    assert.ok(!/mailto:/i.test(page), `${path} has a mailto link`);
    assert.ok(!/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(visibleText(page)), `${path} shows an email address`);
  }
  assert.ok(read('index.html').includes(CONFIG.issuesUrl));
  assert.ok(read('privacy/index.html').includes(CONFIG.issuesUrl));
});

test('the home page: structured data without ratings, checkout, affiliates, pricing', () => {
  const home = read('index.html');
  const blocks = [...home.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const app = blocks.flatMap((b) => (b['@graph'] ? b['@graph'] : [b])).find((b) => b['@type'] === 'SoftwareApplication');
  assert.ok(app, 'SoftwareApplication block');
  assert.ok(!('aggregateRating' in app) && !('review' in app), 'no ratings or reviews');
  assert.ok([app.offers].flat().some((o) => `$${o.price}` === CONFIG.price && o.priceCurrency === 'USD'), 'the offer carries the price');
  assert.ok(home.includes(`href="${CONFIG.checkoutUrl}"`), 'checkout link');
  assert.ok(home.includes(`href="${CONFIG.affiliateUrl}"`) && /Affiliates earn 30% per sale through Whop/.test(home), 'affiliate line');
  assert.ok(home.includes(CONFIG.price), 'price');
  assert.ok(/property="og:image" content="[^"]+og\.png"/.test(home), 'Open Graph image');
  assert.ok(!/trusted by|testimonial|customers love|★/i.test(home), 'no invented social proof');
  assert.ok(!/\p{Extended_Pictographic}/u.test(home.replace(/[©®™]/g, '')), 'no emoji');
});

test('the sitemap lists every page meant for search, and the thanks page is kept out', () => {
  const map = read('sitemap.xml');
  const locs = [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const wanted = [...pages.keys()].filter((p) => p.endsWith('index.html') && p !== 'thanks/index.html').map((p) => CONFIG.baseUrl + p.replace(/index\.html$/, ''));
  assert.deepEqual(locs.sort(), wanted.sort());
  assert.ok(/<meta name="robots" content="[^"]*noindex/.test(read('thanks/index.html')), 'thanks is noindex');
  assert.ok(/<meta name="robots" content="[^"]*noindex/.test(read('404.html')), '404 is noindex');
  for (const [path, page] of html) {
    if (path === '404.html' || path === 'thanks/index.html') continue;
    const canonical = (page.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
    assert.equal(canonical, CONFIG.baseUrl + path.replace(/index\.html$/, ''), `${path} canonical`);
  }
});

// ---------- colour and motion ----------
const css = read('assets/css/site.css');
function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}
const darkAt = css.indexOf('@media (prefers-color-scheme: dark)');
const light = tokens(css.slice(0, darkAt));
const dark = { ...light, ...tokens(css.slice(darkAt, css.indexOf('}\n}', darkAt))) };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT_PAIRS = [
  ['ink', 'paper'], ['ink', 'sheet'], ['ink', 'sheet-2'], ['ink', 'manila'], ['ink', 'manila-deep'],
  ['ink-2', 'paper'], ['ink-2', 'sheet'], ['ink-2', 'sheet-2'], ['ink-2', 'manila'],
  ['ink-3', 'paper'], ['ink-3', 'sheet'], ['ink-3', 'sheet-2'],
  ['blue', 'paper'], ['blue', 'sheet'], ['blue', 'sheet-2'], ['on-blue', 'blue'], ['on-blue', 'blue-hover'],
  ['stamp', 'sheet'], ['high', 'high-tint'], ['medium', 'medium-tint'], ['low', 'low-tint'], ['info', 'info-tint'], ['ok', 'ok-tint'],
  ['high', 'sheet'], ['medium', 'sheet'], ['low', 'sheet'], ['ok', 'sheet'], ['ink', 'high-tint'], ['ink', 'ok-tint'], ['ink', 'medium-tint'],
];

for (const [name, theme] of [['light', light], ['dark', dark]]) {
  test(`text colours reach 4.5:1 in the ${name} theme`, () => {
    for (const [fg, bg] of TEXT_PAIRS) {
      assert.ok(theme[fg] && theme[bg], `token --${fg} or --${bg} is missing`);
      const ratio = contrast(theme[fg], theme[bg]);
      assert.ok(ratio >= 4.5, `--${fg} on --${bg} is ${ratio.toFixed(2)}:1 in the ${name} theme`);
    }
  });
  test(`markers and outlines reach 3:1 in the ${name} theme`, () => {
    for (const cat of Object.keys(theme).filter((k) => k.startsWith('cat-'))) {
      const ratio = contrast(theme[cat], theme.sheet);
      assert.ok(ratio >= 3, `--${cat} on --sheet is ${ratio.toFixed(2)}:1 in the ${name} theme`);
    }
    assert.ok(contrast(theme.blue, theme.sheet) >= 3, 'focus ring on a sheet');
    assert.ok(contrast(theme.blue, theme.paper) >= 3, 'focus ring on paper');
  });
}

test('the stylesheets carry the promised behaviour', () => {
  const app = read('assets/css/app.css');
  assert.ok(/@media \(prefers-color-scheme: dark\)/.test(css), 'dark theme by system setting');
  assert.ok(/@media \(prefers-reduced-motion: reduce\)/.test(css), 'reduced motion');
  assert.ok(/:focus-visible\s*\{[^}]*outline:\s*2px solid/.test(css), 'a visible focus ring');
  assert.ok(/@media print/.test(app) && /@page/.test(app), 'print styles');
  assert.ok(!/linear-gradient\([^)]*(#0|#1)[0-9a-f]{5}[^)]*#[0-9a-f]{6}/i.test(css), 'no dark gradient backdrop');
  assert.ok(/font-family:\s*var\(--(sans|serif|mono)\)|font:\s*[^;]*var\(--(sans|serif|mono)\)/.test(css), 'system font stacks');
});

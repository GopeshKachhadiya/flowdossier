// Small DOM helpers. Text from a workflow only ever enters the page as text nodes, never as HTML.
import { ICONS } from './icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function setProps(el, props) {
  if (!props) return;
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'text') el.textContent = String(v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'vars') for (const [name, val] of Object.entries(v)) el.style.setProperty(name, String(val));
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
}

function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false || kid === '') continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
}

/** h('p', {class: 'x', onClick: fn}, 'text', childNode) */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  setProps(el, props);
  append(el, kids);
  return el;
}

/** Same for SVG elements. */
export function s(tag, props, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  setProps(el, props);
  append(el, kids);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Engine text marks literal values with backticks; show those as code. */
export function rich(text) {
  const frag = document.createDocumentFragment();
  String(text == null ? '' : text).split('`').forEach((part, i) => {
    if (!part) return;
    frag.append(i % 2 ? h('code', null, part) : document.createTextNode(part));
  });
  return frag;
}

export function icon(name, label) {
  const el = s('svg', { class: 'icon', viewBox: '0 0 24 24', focusable: 'false', 'aria-hidden': label ? null : 'true', role: label ? 'img' : null, 'aria-label': label || null },
    s('path', { d: ICONS[name] || ICONS.file }));
  return el;
}

/** Save text as a file from the browser. Nothing is sent anywhere. */
export function download(filename, text, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function fileSlug(name) {
  const base = String(name || 'workflow').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return base || 'workflow';
}

export function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

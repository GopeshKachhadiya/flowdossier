// Small helpers for writing HTML as strings at build time. Everything that is not markup goes through esc().
import { ICONS } from '../../site/assets/js/ui/icons.js';

export const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" focusable="false" aria-hidden="true"><path d="${ICONS[name] || ICONS.file}"/></svg>`;

/** The folder mark, drawn for this site. Colours come from the stylesheet. */
export const MARK = '<svg class="mark" viewBox="0 0 32 32" focusable="false" aria-hidden="true">'
  + '<path class="mark-back" d="M3.5 8.5a2 2 0 0 1 2-2h7l3 3.5h11a2 2 0 0 1 2 2v13.5a2 2 0 0 1-2 2h-21a2 2 0 0 1-2-2z"/>'
  + '<path class="mark-sheet" d="M8 13.5h16v10.5H8z"/>'
  + '<path class="mark-line" d="M11 17h10M11 20.5h6.5"/></svg>';

/**
 * Inline marks used in the content files: `code`, **strong** and [text](target).
 * `link(target)` turns a target such as check:webhook-no-auth into a href.
 */
export function inline(text, link) {
  const out = [];
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0; let m;
  const src = String(text);
  while ((m = re.exec(src))) {
    out.push(esc(src.slice(last, m.index)));
    if (m[1] != null) out.push(`<code>${esc(m[1])}</code>`);
    else if (m[2] != null) out.push(`<strong>${esc(m[2])}</strong>`);
    else {
      const href = link(m[4]);
      const external = /^https?:/.test(href);
      out.push(`<a href="${esc(href)}"${external ? ' rel="noopener"' : ''}>${inline(m[3], link)}</a>`);
    }
    last = m.index + m[0].length;
  }
  out.push(esc(src.slice(last)));
  return out.join('');
}

/** Blocks: a string is a paragraph; {ul}, {ol}, {check} are lists; {note} is a callout; {h3} a sub-heading. */
export function blocks(list, link) {
  const li = (items) => items.map((x) => `<li>${inline(x, link)}</li>`).join('\n');
  return list.map((b) => {
    if (typeof b === 'string') return `<p>${inline(b, link)}</p>`;
    if (b.ul) return `<ul>\n${li(b.ul)}\n</ul>`;
    if (b.ol) return `<ol>\n${li(b.ol)}\n</ol>`;
    if (b.check) return `<ul class="checklist">\n${li(b.check)}\n</ul>`;
    if (b.note) return `<div class="callout"><p>${inline(b.note, link)}</p></div>`;
    if (b.h3) return `<h3>${inline(b.h3, link)}</h3>`;
    throw new Error(`Unknown content block: ${JSON.stringify(b).slice(0, 80)}`);
  }).join('\n');
}

/** Engine text marks literal values with backticks. */
export const rich = (text) => String(text == null ? '' : text).split('`').map((part, i) => (i % 2 ? `<code>${esc(part)}</code>` : esc(part))).join('');

export const sevChip = (sev) => `<span class="sev sev-${esc(sev)}">${esc(sev)}</span>`;

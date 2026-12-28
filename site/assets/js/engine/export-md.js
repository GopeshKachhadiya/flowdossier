// export-md: the whole dossier as one Markdown document.
import { escapeMd, plural, str } from './util.js';
import { CATEGORY_LABELS } from './catalog.js';

const SEV_WORD = { high: 'High', medium: 'Medium', low: 'Low', info: 'Info' };
/**
 * Workflow text is untrusted. Outside code spans, stop it from opening HTML tags, comments, autolinks, links or images.
 * Code spans are found the way Markdown finds them (backslash escapes, closing run of the same length) and kept as they are.
 */
function safeInline(text) {
  const s = str(text);
  let out = '';
  for (let i = 0; i < s.length;) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) { out += s.slice(i, i + 2); i += 2; continue; }
    if (ch === '`') {
      let n = 1; while (s[i + n] === '`') n++;
      let close = -1;
      for (let j = i + n; j < s.length;) {
        if (s[j] !== '`') { j++; continue; }
        let k = 1; while (s[j + k] === '`') k++;
        if (k === n) { close = j; break; }
        j += k;
      }
      const end = close < 0 ? i + n : close + n;
      out += s.slice(i, end); i = end; continue;
    }
    if (ch === '<' && /[A-Za-z/!?]/.test(s[i + 1] || '')) { out += '&lt;'; i++; continue; }
    if (ch === ']' && s[i + 1] === '(') { out += ']\\('; i += 2; continue; }
    out += ch; i++;
  }
  return out;
}
/** Every line of the document is built as one line: a line break inside it came from workflow text and must not start a new block. */
const safeLine = (l) => safeInline(str(l).replace(/\r\n?|\n/g, ' '));
const cellText = (s) => safeInline(escapeMd(s)) || '–';
const nodeList = (names, max = 8) => names.slice(0, max).map((n) => `"${n}"`).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');

function table(head, rows) {
  if (!rows.length) return [];
  return [`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cellText).join(' | ')} |`), ''];
}

function countsLine(c) {
  const parts = ['high', 'medium', 'low', 'info'].filter((s) => c[s]).map((s) => `${c[s]} ${s}`);
  return parts.length ? parts.join(', ') : 'none';
}

/** Sections of one workflow, with headings starting at `h` (2 for a single dossier, 3 inside a bulk dossier). */
function workflowSections(a, h) {
  const H = '#'.repeat(h); const H2 = '#'.repeat(h + 1);
  const out = [];
  const inv = a.inventory;

  out.push(`${H} Overview`, '', a.overview.sentence, '');
  out.push(...table(['Nodes', 'Triggers', 'Credentials', 'Services', 'Findings'], [[a.stats.nodes, a.stats.triggers, a.stats.credentials, a.stats.services, countsLine(a.checks.counts)]]));
  if (a.overview.starts.length) {
    out.push('**How it starts**', '');
    for (const s of a.overview.starts) out.push(`- "${s.node}": ${s.text}`);
    out.push('');
  }
  if (a.overview.ends.length) {
    out.push('**Where it ends**', '');
    for (const s of a.overview.ends) out.push(`- "${s.node}": ${s.text}`);
    if (a.overview.moreEnds) out.push(`- and ${a.overview.moreEnds} more end points`);
    out.push('');
  }

  out.push(`${H} Walkthrough`, '');
  if (!a.walkthrough.length) out.push('This workflow has no nodes to walk through.', '');
  for (const flow of a.walkthrough) {
    out.push(`${H2} ${flow.index}. ${flow.title}`, '');
    for (const row of flow.rows) {
      const pad = '    '.repeat(Math.min(row.depth || 0, 4));
      if (row.kind === 'step') {
        out.push(`${pad}${row.num}. **${row.node}** (${row.label})${row.disabled ? ' [disabled]' : ''}: ${row.text}`);
        for (const n of row.notes || []) out.push(`${pad}    - ${n}`);
      } else {
        out.push(`${pad}- _${row.text}_`);
      }
    }
    out.push('');
  }
  if (a.graph.orphans.length) out.push(`Not connected to anything: ${nodeList(a.graph.orphans)}.`, '');

  out.push(`${H} Setup checklist`, '');
  a.setup.forEach((s) => {
    out.push(`- [ ] **${s.title}.** ${s.detail}`);
    for (const it of s.items) out.push(`    - ${it}`);
  });
  out.push('');

  out.push(`${H} Services and data`, '');
  const before = out.length;
  if (inv.credentials.length) out.push(`${H2} Credentials`, '', ...table(['Credential type', 'Name in the original', 'Used by'], inv.credentials.map((c) => [c.label, c.name, nodeList(c.nodes)])));
  if (inv.envVars.length || inv.vars.length) out.push(`${H2} Variables`, '', ...table(['Variable', 'Kind', 'Read by'], [...inv.envVars.map((e) => [e.name, 'Environment variable', nodeList(e.nodes)]), ...inv.vars.map((e) => [e.name, 'n8n variable', nodeList(e.nodes)])]));
  if (inv.webhooks.length) out.push(`${H2} Incoming URLs`, '', ...table(['Node', 'Kind', 'Methods', 'Path', 'Authentication'], inv.webhooks.map((w) => [w.node, w.kind, w.methods.join(', '), w.productionPath, w.authLabel])));
  if (inv.schedules.length || inv.polling.length) out.push(`${H2} Schedules`, '', ...table(['Node', 'Runs'], [...inv.schedules.map((s) => [s.node, s.words.join('; ')]), ...inv.polling.map((s) => [s.node, `checks for new data ${s.words.join(' and ')}`])]));
  if (inv.services.length) out.push(`${H2} Services`, '', ...table(['Service', 'Used by'], inv.services.map((s) => [s.service, nodeList(s.nodes)])));
  if (inv.hosts.length) out.push(`${H2} External hosts`, '', ...table(['Host', 'How it is reached', 'Nodes'], inv.hosts.map((x) => [x.host, x.via === 'service' ? `${x.service} node` : x.insecure ? 'URL in a node (not encrypted)' : 'URL in a node', nodeList(x.nodes)])));
  if (inv.aiModels.length) out.push(`${H2} AI models`, '', ...table(['Node', 'Provider', 'Model', 'Output limit', 'Used by'], inv.aiModels.map((m) => [m.node, m.provider, m.model, m.maxTokens || 'not set', nodeList(m.usedBy)])));
  if (inv.subWorkflows.length) out.push(`${H2} Workflows it calls`, '', ...table(['Node', 'Calls'], inv.subWorkflows.map((s) => [s.node, s.inline ? 'workflow JSON stored in the node' : s.self ? 'this workflow itself' : s.dynamic ? 'chosen at run time by an expression' : s.name || s.id || 'not selected'])));
  if (inv.communityNodes.length) out.push(`${H2} Community nodes`, '', ...table(['Package', 'Used by'], inv.communityNodes.map((c) => [c.package, nodeList(c.nodes)])));
  if (out.length === before) out.push('This workflow uses no credentials, variables, incoming URLs or outside services.', '');

  out.push(`${H} Findings`, '');
  if (!a.checks.findings.length) out.push('The review found nothing to fix.', '');
  for (const f of a.checks.findings) {
    out.push(`${H2} ${SEV_WORD[f.severity]}: ${f.title}`, '');
    out.push(`- **Check:** \`${f.id}\``);
    if (f.nodes.length) out.push(`- **Where:** ${nodeList(f.nodes, 12)}`);
    out.push(`- **Why it matters:** ${f.why}`);
    out.push(`- **How to fix:** ${f.fix}`);
    if (f.evidence.length) {
      out.push('- **Seen:**');
      for (const e of f.evidence.slice(0, 10)) out.push(`    - ${e}`);
      const rest = f.evidence.length - 10 + (f.more || 0);
      if (rest > 0) out.push(`    - and ${rest} more`);
    }
    out.push('');
  }

  out.push(`${H} Runbook`, '');
  for (const s of a.runbook) {
    out.push(`${H2} ${s.title}`, '');
    for (const it of s.items) out.push(`- ${it}`);
    out.push('');
  }

  out.push(`${H} Node reference`, '');
  if (!a.nodes.length) out.push('This workflow has no nodes to list.', '');
  out.push(...table(['Node', 'Type', 'What it does'], a.nodes.map((n) => [`${n.name}${n.disabled ? ' (disabled)' : ''}`, `${n.label} · ${CATEGORY_LABELS[n.category] || n.category}`, n.text])));
  return out;
}

function header(title, opts, lines) {
  const b = opts.branding || {};
  const out = [`# ${safeLine(title)}`, ''];
  const meta = [];
  if (b.client) meta.push(`**Prepared for:** ${b.client}`);
  if (b.preparedBy || b.agency) meta.push(`**Prepared by:** ${[b.preparedBy, b.agency].filter(Boolean).join(', ')}`);
  meta.push(`**Date:** ${b.date || opts.date || new Date().toISOString().slice(0, 10)}`);
  out.push(meta.join('  \n'), '');
  if (b.confidentiality) out.push(`_${b.confidentiality}_`, '');
  return out.concat(lines.map(safeLine));
}

function footer(opts) {
  if (opts.credit === false || !opts.brandName) return [];
  return ['---', '', `Generated with ${opts.brandName}${opts.siteUrl ? ` (${opts.siteUrl})` : ''}. Read from the workflow file in the browser; nothing was uploaded.`, ''];
}

/**
 * @param {object} a analysis from analyzeWorkflow()
 * @param {{brandName?:string, siteUrl?:string, credit?:boolean, date?:string, branding?:object}} [opts]
 */
export function toMarkdown(a, opts = {}) {
  const lines = header(`${a.name}: workflow handover`, opts, workflowSections(a, 2)).concat(footer(opts));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** Several workflows in one dossier: an index first, then one part per workflow. */
export function bulkToMarkdown(analyses, opts = {}) {
  const lines = [`${plural(analyses.length, 'workflow')} in this dossier.`, ''];
  lines.push(...table(['#', 'Workflow', 'Nodes', 'Triggers', 'Findings'], analyses.map((a, i) => [i + 1, a.name, a.stats.nodes, a.stats.triggers, countsLine(a.checks.counts)])));
  analyses.forEach((a, i) => {
    lines.push('---', '', `## ${i + 1}. ${str(a.name)}`, '', ...workflowSections(a, 3));
  });
  const title = (opts.branding && opts.branding.title) || 'Workflow handover dossier';
  return header(title, opts, lines).concat(footer(opts)).join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// findings as CSV, one row per finding per workflow.
const HEAD = ['workflow', 'severity', 'check', 'title', 'nodes', 'why_it_matters', 'how_to_fix', 'evidence'];

function cell(v) {
  // a lone carriage return is a row break for spreadsheet apps too
  let s = String(v == null ? '' : v).replace(/\r\n?|\n/g, ' ');
  // spreadsheet apps run cells that start with these characters as formulas
  if (/^\s*[=+\-@]|^\t/.test(s)) s = `'${s}`;
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** @param {Array} analyses results of analyzeWorkflow() */
export function findingsCsv(analyses) {
  const rows = [HEAD];
  for (const a of analyses) {
    for (const f of a.checks.findings) {
      rows.push([a.name, f.severity, f.id, f.title, f.nodes.join('; '), f.why, f.fix, f.evidence.join(' | ') + (f.more ? ` | and ${f.more} more` : '')]);
    }
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// Small shared helpers. Pure, no DOM, no Node-only APIs.

export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const asArray = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
export const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function clone(v) {
  if (typeof structuredClone === 'function') {
    try { return structuredClone(v); } catch { /* fall through */ }
  }
  return JSON.parse(JSON.stringify(v));
}

/** "n8n-nodes-base.httpRequest" -> "httpRequest"; "@n8n/n8n-nodes-langchain.agent" -> "agent" */
export function baseType(type) {
  const t = str(type);
  const i = t.lastIndexOf('.');
  return i >= 0 ? t.slice(i + 1) : t;
}

/** Package part of a node type: "n8n-nodes-base", "@n8n/n8n-nodes-langchain", "n8n-nodes-foo" */
export function typePackage(type) {
  const t = str(type);
  const i = t.lastIndexOf('.');
  return i >= 0 ? t.slice(0, i) : '';
}

export function isCommunityType(type) {
  const t = str(type);
  if (!t) return false;
  return !(t.startsWith('n8n-nodes-base.') || t.startsWith('@n8n/'));
}

export function truncate(s, max = 80) {
  const t = str(s).replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, Math.max(1, max - 1)).trimEnd() + '…' : t;
}

/** camelCase / snake_case / kebab-case -> "Title words" */
export function humanize(s) {
  const t = str(s)
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

// Brand spellings that the camelCase split gets wrong.
const BRAND_WORDS = [
  [/\bOpen Ai\b/g, 'OpenAI'], [/\bHttp\b/g, 'HTTP'], [/\bGithub\b|\bGit Hub\b/g, 'GitHub'], [/\bGitlab\b|\bGit Lab\b/g, 'GitLab'], [/\bHubspot\b/g, 'HubSpot'],
  [/\bMy Sql\b/g, 'MySQL'], [/\bMongo Db\b/g, 'MongoDB'], [/\bAws\b/g, 'AWS'], [/\bSmtp\b/g, 'SMTP'], [/\bImap\b/g, 'IMAP'], [/\bFtp\b/g, 'FTP'], [/\bSftp\b/g, 'SFTP'],
  [/\bSsh\b/g, 'SSH'], [/\bJwt\b/g, 'JWT'], [/\bN8n\b/g, 'n8n'], [/\bWoo Commerce\b/g, 'WooCommerce'], [/\bPalm\b/g, 'PaLM'], [/\bX Ai\b/g, 'xAI'], [/\bOpen Router\b/g, 'OpenRouter'],
  [/\bDeep Seek\b/g, 'DeepSeek'], [/\bWhats App\b/g, 'WhatsApp'], [/\bLinked In\b/g, 'LinkedIn'], [/\bYou Tube\b/g, 'YouTube'], [/\bClick Up\b/g, 'ClickUp'], [/\bQuick Books\b/g, 'QuickBooks'],
];
/** Fix brand spellings in a label made by humanize(). */
export function fixBrands(s) {
  let out = str(s);
  for (const [re, word] of BRAND_WORDS) out = out.replace(re, word);
  return out;
}

export const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

export function joinList(items, word = 'and') {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  if (a.length === 2) return `${a[0]} ${word} ${a[1]}`;
  return `${a.slice(0, -1).join(', ')} ${word} ${a[a.length - 1]}`;
}

/** n8n marks expressions with a leading "=". */
export const isExpression = (v) => typeof v === 'string' && v.startsWith('=');
export const hasExpression = (v) => typeof v === 'string' && (v.startsWith('=') || v.includes('{{'));

/** Resource-locator aware value: {__rl:true, value, cachedResultName} -> best readable string */
export function rlValue(v) {
  if (isObj(v)) {
    if ('cachedResultName' in v && v.cachedResultName) return str(v.cachedResultName);
    if ('value' in v) return str(v.value);
    return '';
  }
  return str(v);
}
export function rlRaw(v) {
  return isObj(v) ? str(v.value) : str(v);
}

/**
 * Render a parameter value for prose: literals are quoted, expressions are shown as code.
 */
/** Words for an expression that only reads one value, so the common case reads like a sentence. */
function simpleRef(body) {
  const path = '((?:\\.[A-Za-z_$][\\w$]*)+)';
  let m = body.match(new RegExp(`^\\{\\{\\s*\\$json${path}\\s*\\}\\}$`));
  if (m) return `the incoming \`${m[1].slice(1)}\` field`;
  m = body.match(/^\{\{\s*\$env\.([A-Za-z_]\w*)\s*\}\}$/);
  if (m) return `the environment variable \`${m[1]}\``;
  m = body.match(new RegExp(`^\\{\\{\\s*\\$(?:\\(\\s*|node\\[\\s*)(['"])([^'"]+)\\1\\s*[\\])](?:\\.item|\\.first\\(\\)|\\.last\\(\\))?\\.json${path}\\s*\\}\\}$`));
  if (m) return `the \`${m[3].slice(1)}\` field from "${truncate(m[2], 40)}"`;
  return '';
}

export function show(v, max = 70) {
  if (v == null || v === '') return '';
  if (isObj(v) && ('value' in v || 'cachedResultName' in v)) {
    const name = v.cachedResultName ? str(v.cachedResultName) : '';
    const raw = str(v.value);
    if (name) return `"${truncate(name, max)}"`;
    return show(raw, max);
  }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return joinList(v.map((x) => show(x, 30)).filter(Boolean).slice(0, 6));
  if (typeof v !== 'string') return '';
  if (v.startsWith('=')) {
    const body = v.slice(1).trim();
    if (!body) return '';
    return simpleRef(body) || `the expression \`${truncate(body, max)}\``;
  }
  if (v.includes('{{')) return `\`${truncate(v, max)}\``;
  return `"${truncate(v, max)}"`;
}

/** Visit every string in a JSON-like value. cb(pathArray, string, parent, key) */
export function walkStrings(value, cb, path = [], depth = 0) {
  if (depth > 40) return;
  if (typeof value === 'string') return; // handled by the parent so it can be replaced
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const v = value[i];
      if (typeof v === 'string') cb(path.concat(i), v, value, i);
      else if (v && typeof v === 'object') walkStrings(v, cb, path.concat(i), depth + 1);
    }
  } else if (isObj(value)) {
    for (const k of Object.keys(value)) {
      const v = value[k];
      if (typeof v === 'string') cb(path.concat(k), v, value, k);
      else if (v && typeof v === 'object') walkStrings(v, cb, path.concat(k), depth + 1);
    }
  }
}

export function pathToString(path) {
  return path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${p}`)).join('').replace(/^\./, '');
}

export function hostOf(url) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^/\s@]*@)?(\[[0-9a-f:]+\]|[^/\s:?#{}"'`<>\\]+)/i.exec(str(url).trim());
  if (!m) return '';
  const h = m[1].toLowerCase();
  if (!/^[a-z0-9.\-[\]:_]+$/.test(h) || h.startsWith('.') || h.endsWith('.')) return '';
  return h;
}

export function escapeMd(s) {
  return str(s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function uuid() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += Math.floor(Math.random() * 16).toString(16);
    if (i === 7 || i === 11 || i === 15 || i === 19) out += '-';
  }
  return out;
}

export const SEVERITIES = ['high', 'medium', 'low', 'info'];
export const severityRank = (s) => { const i = SEVERITIES.indexOf(s); return i < 0 ? 9 : i; };

// Detectors for secrets and personal data written straight into a workflow.
// Shared by the checks (report, masked) and the sanitizer (replace).
// Tuned for precision: placeholders such as YOUR_API_KEY and expressions are ignored.
import { str, isObj, walkStrings, clone } from './util.js';
import { isStickyType } from './catalog.js';

const PROVIDERS = [
  ['Anthropic API key', /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ['OpenAI API key', /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g],
  ['Slack token', /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g],
  ['Slack webhook URL', /https:\/\/hooks\.slack\.com\/(?:services|workflows|triggers)\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9/]+/g],
  ['Discord webhook URL', /https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+/g],
  ['Zapier webhook URL', /https:\/\/hooks\.zapier\.com\/hooks\/catch\/\d+\/[A-Za-z0-9]+/g],
  ['Make webhook URL', /https:\/\/hook\.(?:[a-z0-9-]+\.)?(?:make|integromat)\.com\/[A-Za-z0-9]{16,}/g],
  ['Microsoft Teams webhook URL', /https:\/\/[a-z0-9-]+\.webhook\.office\.com\/webhookb2\/[A-Za-z0-9@/-]{40,}/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ['GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ['AWS access key ID', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Stripe key', /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g],
  ['Stripe webhook secret', /\bwhsec_[A-Za-z0-9]{24,}/g],
  ['SendGrid API key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g],
  ['Telegram bot token', /(?<!\d)\d{8,10}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/g], // no \b in front: it sits right after "bot" in api.telegram.org/bot<token>/…
  ['Notion token', /\b(?:secret_[A-Za-z0-9]{43}|ntn_[A-Za-z0-9]{40,})\b/g],
  ['HubSpot private app token', /\bpat-(?:na|eu)\d-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/g],
  ['Airtable token', /\bpat[A-Za-z0-9]{14}\.[a-f0-9]{64}\b/g],
  ['Twilio API key', /\bSK[0-9a-f]{32}\b/g],
  ['Mailgun API key', /\bkey-[0-9a-f]{32}\b/g],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,}\b/g],
  ['Groq API key', /\bgsk_[A-Za-z0-9]{40,}\b/g],
  ['Perplexity API key', /\bpplx-[A-Za-z0-9]{40,}\b/g],
  ['JSON Web Token', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
];

const AUTH_HEADER = /\b(Bearer|bearer|Basic|Token)\s+([A-Za-z0-9._~+/=-]{20,})/g;
const URL_CREDS = /\b([a-z][a-z0-9+.-]{1,15}):\/\/([^\s/:@{}"'<>]*):([^\s/{}"'<>]+)@([^\s/@"'<>{}]+)/gi; // user may be empty (redis://:password@host); a password may hold an @
const PRIVATE_KEY = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----|$)/g;
const INLINE_ASSIGN = /(["'`]?)\b(x-api-key|api[_-]?key|apikey|api[_-]?token|access[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|(?:aws[_-]?)?secret[_-]?access[_-]?key|api[_-]?secret|bot[_-]?token|token|secret|password|passwd)\1\s*[:=]\s*(["'`])([^"'`\s{}$]{8,})\3/gi;
const SQL_PASSWORD = /\b(?:PASSWORD|IDENTIFIED\s+BY)\s+'([^'\s]{6,})'/gi; // ALTER USER … PASSWORD '…'
const CURL_USER = /\bcurl\b[^\n]*?\s(?:-u|--user)[ =]+["']?[^\s:"']+:([^\s"']{6,})/g; // curl -u user:password
const QUERY_SECRET = /[?&](api[_-]?key|apikey|access[_-]?token|auth[_-]?token|token|secret|key|password|sig|signature)=([A-Za-z0-9._~%-]{12,})(?=[&#\s"'`]|$)/gi;

const SECRET_NAME = /^(x_?api_?key|api_?key|x_?auth_?token|auth_?token|api_?token|access_?token|x_?access_?token|refresh_?token|bearer_?token|bot_?token|token|secret|client_?secret|api_?secret|app_?secret|secret_?key|access_?key|(?:aws_?)?secret_?access_?key|private_?key|signing_?secret|webhook_?secret|authorization|subscription_?key|ocp_?apim_?subscription_?key|x_?api_?secret|api_?key_?secret)$/;
// header and field names that end like one: X-RapidAPI-Key, xi-api-key, X-Shopify-Access-Token, X-Auth-Key
const SECRET_NAME_END = /(?:api_?key|auth_?key|api_?token|auth_?token|access_?token|api_?secret|client_?secret|secret_?key)$/;
const PASSWORD_NAME = /^(password|passwd|pwd|pass|passphrase|smtp_?password|db_?password|user_?password)$/;

const normName = (s) => str(s).trim().toLowerCase().replace(/[\s-]+/g, '_');

export function isPlaceholder(v) {
  const s = str(v).trim();
  if (!s) return true;
  if (new Set(s.replace(/[^A-Za-z0-9]/g, '')).size < 5) return true; // xxxxxxxx, 00000000, ********
  if (/^[A-Z][A-Z_]+$/.test(s)) return true; // YOUR_API_KEY, API_KEY
  if (/^(your|my|the|some|an?)[-_ ]/i.test(s)) return true;
  if (/(x{4,}|\*{3,}|\.{3}|<[^>]*>|\[[^\]]*\]|placeholder|example|changeme|change[-_]me|replace|insert|sample|dummy|redacted|todo|fake|_here\b|-here\b|goes[-_ ]here|api[-_ ]?key$|token$|secret$|password$|^test|^demo|1234567|abcdef0?123|abc123)/i.test(s)) return true;
  return false;
}

const tokenLike = (v) => /^[A-Za-z0-9._~+/=:%@!#^&*-]{12,}$/.test(v) && ((/[A-Za-z]/.test(v) && /\d/.test(v)) || v.length >= 24);

export function mask(value) {
  const s = str(value);
  const n = s.length;
  if (n <= 8) return `${s.slice(0, 1)}… (${n} chars)`;
  if (n < 16) return `${s.slice(0, 2)}… (${n} chars)`;
  return `${s.slice(0, 4)}…${s.slice(-2)} (${n} chars)`;
}

function overlaps(list, start, end) {
  return list.some((m) => start < m.end && end > m.start);
}

/**
 * Find secrets inside one string.
 * @param {string} text
 * @param {string} [name] the parameter name the value sits under (or a sibling "name" field)
 * @returns {Array<{kind:string,label:string,start:number,end:number,value:string,masked:string}>}
 * kind: api-key | auth-header | url-credentials | private-key | password
 */
export function findSecrets(text, name) {
  const s = str(text);
  const found = [];
  if (s.length < 6) return found; // a password under a password name counts from 6 characters
  const add = (kind, label, start, value, masked) => {
    const end = start + value.length;
    if (overlaps(found, start, end)) return;
    found.push({ kind, label, start, end, value, masked: masked || mask(value) });
  };

  let m;
  PRIVATE_KEY.lastIndex = 0;
  while ((m = PRIVATE_KEY.exec(s))) {
    if (m[0].length > 80) add('private-key', 'Private key', m.index, m[0], `-----BEGIN … PRIVATE KEY----- (${m[0].length} chars)`);
    if (m[0].length === 0) PRIVATE_KEY.lastIndex++;
  }
  for (const [label, re] of PROVIDERS) {
    re.lastIndex = 0;
    while ((m = re.exec(s))) {
      const body = m[0].replace(/^[a-z]+[-_]/i, '').replace(/^(?:live|test)_/, ''); // sk_test_… is a working key too
      // an AWS key ID is all capitals and about 1 in 28 has no digit, so the "YOUR_API_KEY" rule must not apply to it
      if (isPlaceholder(label === 'AWS access key ID' ? body.toLowerCase() : body)) continue;
      add('api-key', label, m.index, m[0]);
    }
  }
  AUTH_HEADER.lastIndex = 0;
  while ((m = AUTH_HEADER.exec(s))) {
    const token = m[2];
    if (isPlaceholder(token)) continue;
    const start = m.index + m[0].length - token.length;
    if (overlaps(found, start, start + token.length)) continue;
    add('auth-header', m[1] === 'Basic' ? 'Basic auth header value' : `${m[1]} token`, start, token);
  }
  URL_CREDS.lastIndex = 0;
  while ((m = URL_CREDS.exec(s))) {
    const pass = m[3];
    if (isPlaceholder(pass) && pass.length < 12) continue;
    if (/^(pass|password|pwd|secret|REPLACE_WITH_YOUR_[A-Z_]+)$/i.test(pass)) continue; // the sanitizer's own placeholder
    const start = m.index + m[1].length + 3 + m[2].length + 1;
    add('url-credentials', 'Password inside a URL', start, pass, `${m[1]}://${m[2].slice(0, 2)}…:••••@${m[4]}`);
  }
  INLINE_ASSIGN.lastIndex = 0;
  while ((m = INLINE_ASSIGN.exec(s))) {
    const value = m[4];
    const isPass = /pass/i.test(m[2]);
    if (isPlaceholder(value) || (!isPass && !tokenLike(value))) continue;
    add(isPass ? 'password' : 'api-key', isPass ? 'Password' : `Value assigned to "${m[2]}"`, m.index + m[0].length - 1 - value.length, value);
  }
  SQL_PASSWORD.lastIndex = 0;
  while ((m = SQL_PASSWORD.exec(s))) {
    if (!isPlaceholder(m[1])) add('password', 'Password', m.index + m[0].length - 1 - m[1].length, m[1]);
  }
  CURL_USER.lastIndex = 0;
  while ((m = CURL_USER.exec(s))) {
    if (!isPlaceholder(m[1]) && !/[${]/.test(m[1])) add('password', 'Password', m.index + m[0].length - m[1].length, m[1]); // $VAR and {{ }} are not fixed values
  }
  QUERY_SECRET.lastIndex = 0;
  while ((m = QUERY_SECRET.exec(s))) {
    const value = m[2];
    if (isPlaceholder(value) || !tokenLike(value)) continue;
    if (/^(key|sig|signature)$/i.test(m[1]) && value.length < 20) continue;
    add('api-key', `Query parameter "${m[1]}"`, m.index + m[0].length - value.length, value);
  }

  // Whole value under a secret-looking name: { name: "X-API-Key", value: "…" } or { apiKey: "…" }
  const nm = normName(name);
  if (nm && !s.includes('{{') && !s.includes('\n')) {
    const eq = s.startsWith('=') ? 1 : 0; // "=abc" with no {{ }} is an expression that is still a fixed value
    const trimmed = s.slice(eq).trim();
    const offset = s.indexOf(trimmed, eq);
    if (PASSWORD_NAME.test(nm)) {
      if (trimmed.length >= 6 && !isPlaceholder(trimmed) && !overlaps(found, offset, offset + trimmed.length)) add('password', 'Password', offset, trimmed);
    } else if (SECRET_NAME.test(nm) || SECRET_NAME_END.test(nm)) {
      const bare = trimmed.replace(/^(Bearer|Token|Basic|ApiKey|Key)\s+/i, '');
      const start = offset + (trimmed.length - bare.length);
      if (tokenLike(bare) && !isPlaceholder(bare) && !overlaps(found, start, start + bare.length)) {
        add(nm === 'authorization' ? 'auth-header' : 'api-key', nm === 'authorization' ? 'Authorization header value' : `Value of "${str(name).trim()}"`, start, bare);
      }
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

const EMAIL = /[A-Za-z0-9][A-Za-z0-9._%+-]{0,63}@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,24}/g;
const PLACEHOLDER_DOMAIN = /(^|\.)(example\.(com|org|net)|example|test\.com|domain\.com|email\.com|mail\.com|yourdomain\.[a-z]+|your-domain\.[a-z]+|yourcompany\.[a-z]+|company\.com|acme\.(com|org|inc)|localhost|invalid|sentry\.io|group\.calendar\.google\.com|resource\.calendar\.google\.com|n8n\.io)$/i;
const PLACEHOLDER_LOCAL = /^(user|username|name|you|your|youremail|your[._-]?email|email|e-?mail|test|john|jane|john[._-]?doe|jane[._-]?doe|johndoe|janedoe|someone|recipient|sender|me|foo|bar|abc|xyz|first[._-]?last|firstname[._-]?lastname)$/i;
const FILE_TLD = /\.(png|jpe?g|gif|svg|webp|js|css|json|html?|md|txt|pdf|csv|xml|ya?ml|zip)$/i;
const PHONE = /(^|[^\w+.])(\+[1-9]\d{0,2}[ .-]?(?:\(?\d{1,4}\)?[ .-]?){1,4}\d{2,4})(?!\d)/g;

/** @returns {Array<{kind:'email'|'phone',start:number,end:number,value:string,masked:string}>} */
export function findPersonal(text) {
  const s = str(text);
  const out = [];
  if (s.length < 6) return out;
  let m;
  EMAIL.lastIndex = 0;
  while ((m = EMAIL.exec(s))) {
    const value = m[0];
    const at = value.lastIndexOf('@');
    const local = value.slice(0, at);
    const domain = value.slice(at + 1);
    if (PLACEHOLDER_DOMAIN.test(domain) || PLACEHOLDER_LOCAL.test(local) || FILE_TLD.test(value)) continue;
    if (/^\d+x$/i.test(local)) continue; // image@2x style names
    const prev = s[m.index - 1];
    if (prev === '/' || prev === ':') continue; // user@host inside a URL is handled as url-credentials
    out.push({ kind: 'email', start: m.index, end: m.index + value.length, value, masked: `${local.slice(0, 1)}…@${domain}` });
  }
  PHONE.lastIndex = 0;
  while ((m = PHONE.exec(s))) {
    const value = m[2];
    const digits = value.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) continue;
    if (/^(\d)\1+$/.test(digits.slice(1)) || /1234567|0000000|5550\d{3}$/.test(digits)) continue;
    const start = m.index + m[1].length;
    out.push({ kind: 'phone', start, end: start + value.length, value, masked: `${value.slice(0, 4)}…${value.slice(-2)}` });
  }
  return out;
}

export const HIDDEN = '[secret hidden]';

/** The same text with every detected secret replaced by a marker. Used wherever workflow text is shown or exported. */
export function redact(text, name) {
  const s = str(text);
  const hits = findSecrets(s, name);
  if (!hits.length) return s;
  let out = s;
  for (let i = hits.length - 1; i >= 0; i--) out = out.slice(0, hits[i].start) + HIDDEN + out.slice(hits[i].end);
  return out;
}

/** A node whose parameters carry no secret values (the same node when there is nothing to hide). */
export function withoutSecrets(node) {
  if (!node || !isObj(node.parameters)) return node;
  let found = false;
  walkStrings(node.parameters, (path, value, parent, key) => { if (!found && findSecrets(value, nameHint(parent, key)).length) found = true; });
  if (!found) return node;
  const parameters = clone(node.parameters);
  walkStrings(parameters, (path, value, parent, key) => {
    const safe = redact(value, nameHint(parent, key));
    if (safe !== value) parent[key] = safe;
  });
  return { ...node, parameters };
}

/** Name hint for a string value: its own key, or the sibling "name"/"key" of a {name, value} pair. */
export function nameHint(parent, key) {
  if (typeof key === 'string' && key !== 'value') return key;
  if (isObj(parent)) {
    if (typeof parent.name === 'string') return parent.name;
    if (typeof parent.key === 'string') return parent.key;
  }
  return typeof key === 'string' ? key : '';
}

/**
 * Scan every node's parameters. Sticky notes are scanned for secrets only.
 * @returns {Array<{node:string, path:Array, kind:string, label:string, masked:string, value:string, start:number, end:number, parent:object, key:string|number, type:'secret'|'personal'}>}
 */
export function scanWorkflow(wf) {
  const hits = [];
  for (const node of wf.nodes) {
    const sticky = isStickyType(node.type);
    walkStrings(node.parameters, (path, value, parent, key) => {
      for (const h of findSecrets(value, nameHint(parent, key))) hits.push({ ...h, type: 'secret', node: node.name, path, parent, key });
      if (!sticky) for (const h of findPersonal(value)) hits.push({ ...h, label: h.kind === 'email' ? 'Email address' : 'Phone number', type: 'personal', node: node.name, path, parent, key });
    });
  }
  return hits;
}

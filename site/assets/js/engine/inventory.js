// inventory: everything a new owner has to provide or know about before the workflow can run.
import { isObj, str, asArray, baseType, typePackage, isCommunityType, humanize, walkStrings, hostOf, rlValue, rlRaw, fixBrands } from './util.js';
import { nodeInfo, isStickyType } from './catalog.js';
import { scheduleWords, isScheduleBase, pollWords } from './schedule.js';

const ENV_RE = /\$env(?:\??\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*["'`]([^"'`\]]+)["'`]\s*\])/g;
const VARS_RE = /\$vars(?:\??\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*["'`]([^"'`\]]+)["'`]\s*\])/g;
const PROCESS_ENV_RE = /process\.env(?:\.([A-Za-z_][A-Za-z0-9_]*)|\[\s*["'`]([^"'`\]]+)["'`]\s*\])/g;
const URL_RE = /\b(?:https?|wss?|ftp|sftp|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s"'`<>\\)\]}]+/gi;

const WEBHOOK_KIND = { webhook: 'Webhook', formTrigger: 'Form', chatTrigger: 'Chat', mcpTrigger: 'MCP server' };
const AUTH_WORDS = { none: 'none', basicAuth: 'Basic Auth', headerAuth: 'Header secret', jwtAuth: 'JWT', n8nUserAuth: 'n8n user login' };

function add(map, key, node, extra) {
  if (!map.has(key)) map.set(key, { nodes: [], ...extra });
  const row = map.get(key);
  if (node && !row.nodes.includes(node)) row.nodes.push(node);
  return row;
}

export function credentialLabel(type) {
  const out = humanize(str(type).replace(/(OAuth2?|Api|Credentials?)+$/i, (m) => ` ${m}`))
    .replace(/\bO Auth ?2\b/gi, 'OAuth2').replace(/\bO Auth\b/gi, 'OAuth').replace(/\bApi\b/g, 'API').replace(/\s+/g, ' ').trim();
  return fixBrands(out);
}

export function modelProvider(node) {
  const info = nodeInfo(node.type);
  return info.service || info.label;
}

/** Is this node (by type) an AI model call or model provider? */
export function isModelNode(node) {
  const b = baseType(node.type);
  return /^lm(Chat)?[A-Z]/.test(b) || ['openAi', 'anthropic', 'googleGemini', 'perplexity', 'mistralAi', 'ollama'].includes(b);
}

export function buildInventory(wf, graph) {
  const credentials = new Map();
  const envVars = new Map();
  const vars = new Map();
  const community = new Map();
  const hosts = new Map();
  const services = new Map();
  const subWorkflows = [];
  const webhooks = [];
  const schedules = [];
  const polling = [];
  const aiModels = [];

  for (const node of wf.nodes) {
    if (isStickyType(node.type)) continue;
    const b = baseType(node.type);
    const info = nodeInfo(node.type);
    const p = node.parameters;

    for (const type of Object.keys(node.credentials || {})) {
      const c = node.credentials[type];
      const name = isObj(c) ? str(c.name) : str(c);
      const id = isObj(c) && c.id != null ? str(c.id) : '';
      add(credentials, `${type}\u0000${name}`, node.name, { type, label: credentialLabel(type), name, id });
    }

    walkStrings(p, (path, value) => {
      let m;
      for (const [re, map] of [[ENV_RE, envVars], [PROCESS_ENV_RE, envVars], [VARS_RE, vars]]) {
        re.lastIndex = 0;
        while ((m = re.exec(value))) add(map, m[1] || m[2], node.name, { name: m[1] || m[2] });
      }
      URL_RE.lastIndex = 0;
      while ((m = URL_RE.exec(value))) {
        const host = hostOf(m[0]);
        // "https://api-{{ $json.env }}.example.com": the expression starts inside the host, so "api-" is not a host
        if (/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*[{$]/i.test(m[0]) && (!host.includes('.') || /[-_]$/.test(host))) continue;
        if (!host || host === 'n8n.io' || (host.endsWith('.n8n.io') && /docs|community/.test(host))) continue;
        const row = add(hosts, host, node.name, { host, via: 'url', service: '', insecure: false });
        if (/^(http|ws|ftp):/i.test(m[0]) && !/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(host)) row.insecure = true;
      }
    });

    if (isCommunityType(node.type) && typePackage(node.type)) {
      const pkg = typePackage(node.type) || node.type;
      const row = add(community, pkg, node.name, { package: pkg, types: [] });
      if (!row.types.includes(node.type)) row.types.push(node.type);
    }

    if (info.service && info.category !== 'note') {
      add(services, info.service, node.name, { service: info.service, host: info.host || '' });
      if (info.host && !['httpRequest', 'webhook'].includes(b)) add(hosts, info.host, node.name, { host: info.host, via: 'service', service: info.service, insecure: false }).service ||= info.service;
    }

    if (b === 'executeWorkflow' || b === 'toolWorkflow') {
      const source = str(p.source) || 'database';
      const raw = source === 'database' ? rlRaw(p.workflowId) : source === 'localFile' ? str(p.workflowPath) : source === 'url' ? str(p.workflowUrl) : '';
      subWorkflows.push({
        node: node.name,
        source,
        id: raw,
        name: source === 'database' ? rlValue(p.workflowId) : raw,
        dynamic: raw.startsWith('='),
        self: /^=\s*\{\{\s*\$workflow\.id\s*\}\}\s*$/.test(raw), // calls itself
        asTool: b === 'toolWorkflow',
        inline: source === 'parameter',
      });
    }

    if (Object.prototype.hasOwnProperty.call(WEBHOOK_KIND, b)) {
      const path = str(p.path).replace(/^\/+/, '') || str(node.webhookId);
      const isPublic = b !== 'chatTrigger' || p.public === true;
      webhooks.push({
        node: node.name,
        kind: WEBHOOK_KIND[b],
        base: b,
        path,
        methods: b === 'webhook' ? (asArray(p.httpMethod).map(str).filter(Boolean).length ? asArray(p.httpMethod).map(str).filter(Boolean) : ['GET']) : b === 'formTrigger' ? ['GET', 'POST'] : ['POST'],
        auth: str(p.authentication) || 'none',
        authLabel: (Object.prototype.hasOwnProperty.call(AUTH_WORDS, str(p.authentication) || 'none') && AUTH_WORDS[str(p.authentication) || 'none']) || humanize(str(p.authentication)),
        responseMode: b === 'webhook' ? str(p.responseMode) || 'onReceived' : '',
        public: isPublic,
        disabled: node.disabled,
        productionPath: `/${b === 'formTrigger' ? 'form' : b === 'mcpTrigger' ? 'mcp' : 'webhook'}/${path}${b === 'chatTrigger' ? '/chat' : ''}`,
      });
    } else if (b === 'wait' && ['webhook', 'form'].includes(str(p.resume))) {
      // resume URLs are generated per execution; nothing to register
    }

    if (isScheduleBase(b)) schedules.push({ node: node.name, words: scheduleWords(node), disabled: node.disabled });
    else if (info.category === 'trigger' && isObj(p.pollTimes)) {
      const w = pollWords(p);
      if (w.length) polling.push({ node: node.name, words: w, disabled: node.disabled });
    }

    if (isModelNode(node)) {
      const model = rlValue(p.model ?? p.modelId ?? p.modelName);
      const o = isObj(p.options) ? p.options : {};
      const max = o.maxTokens ?? o.maxOutputTokens ?? o.maxTokensToSample ?? o.numPredict ?? p.maxTokens;
      aiModels.push({
        node: node.name,
        provider: modelProvider(node),
        model: model && !model.startsWith('=') ? model : model ? 'set by an expression' : 'node default',
        maxTokens: max != null && max !== '' ? str(max) : '',
        usedBy: graph ? (graph.attachedTo.get(node.name) || []).slice() : [],
      });
    }
  }

  const sortRows = (map, key) => [...map.values()].sort((a, b) => str(a[key]).localeCompare(str(b[key])));
  const settings = isObj(wf.settings) ? wf.settings : {};
  return {
    credentials: sortRows(credentials, 'label'),
    envVars: sortRows(envVars, 'name'),
    vars: sortRows(vars, 'name'),
    communityNodes: sortRows(community, 'package'),
    subWorkflows,
    webhooks,
    schedules,
    polling,
    hosts: sortRows(hosts, 'host'),
    services: sortRows(services, 'service'),
    aiModels,
    errorWorkflow: str(settings.errorWorkflow),
    timezone: str(settings.timezone),
    hasPinData: isObj(wf.pinData) && Object.keys(wf.pinData).length > 0,
  };
}

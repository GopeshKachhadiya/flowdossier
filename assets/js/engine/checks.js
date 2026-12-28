// checks: lint rules for an n8n workflow. Every rule has a stable id, a fixed severity,
// plain-language copy (also used to build the public check pages) and a run() function.
// run(ctx) returns null when the workflow is fine, or { nodes: [names], evidence: [lines] }.
import { isObj, str, asArray, baseType, walkStrings, hostOf, truncate, plural, severityRank, pathToString } from './util.js';
import { nodeInfo, isStickyType } from './catalog.js';
import { scanWorkflow, redact } from './secrets.js';
import { buildInventory } from './inventory.js';
import { buildGraph } from './graph.js';

// ---------- helpers

const uniq = (a) => [...new Set(a)];
const hit = (nodes, evidence) => (nodes.length || (evidence && evidence.length) ? { nodes: uniq(nodes), evidence: evidence || [] } : null);
const base = (n) => baseType(n.type);
const codeOf = (n) => str(n.parameters.jsCode) || str(n.parameters.functionCode) || str(n.parameters.pythonCode);
const CODE_BASES = new Set(['code', 'function', 'functionItem', 'toolCode']);
const SQL_BASES = new Set(['postgres', 'mySql', 'microsoftSql', 'snowflake', 'questDb', 'timescaleDb', 'crateDb', 'oracleDatabase']);
const MANUAL_BASES = new Set(['manualTrigger', 'start', 'manualChatTrigger']);
const PASSIVE_TRIGGERS = new Set(['manualTrigger', 'start', 'manualChatTrigger', 'errorTrigger', 'executeWorkflowTrigger']);
// Triggers whose payload is written by someone outside the team.
const EXTERNAL_TRIGGERS = new Set([
  'webhook', 'formTrigger', 'chatTrigger', 'emailReadImap', 'gmailTrigger', 'microsoftOutlookTrigger', 'telegramTrigger', 'slackTrigger',
  'whatsAppTrigger', 'discordTrigger', 'typeformTrigger', 'jotFormTrigger', 'rssFeedReadTrigger', 'twilioTrigger', 'mcpTrigger',
  'facebookLeadAdsTrigger', 'intercomTrigger', 'zendeskTrigger', 'helpScoutTrigger', 'mattermostTrigger',
]);
const UNLIMITED_BY_DEFAULT = new Set(['lmChatOpenAi', 'lmOpenAi', 'lmChatAzureOpenAi', 'lmChatOllama', 'lmOllama', 'lmChatMistralCloud', 'lmChatOpenRouter', 'lmChatDeepSeek', 'lmChatXAiGrok']);
const DEPRECATED = {
  function: 'Code', functionItem: 'Code', cron: 'Schedule Trigger', interval: 'Schedule Trigger', start: 'Manual Trigger',
  htmlExtract: 'HTML', itemLists: 'Split Out, Aggregate, Sort, Limit or Remove Duplicates', readBinaryFile: 'Read/Write Files from Disk',
  readBinaryFiles: 'Read/Write Files from Disk', writeBinaryFile: 'Read/Write Files from Disk', moveBinaryData: 'Extract from File or Convert to File',
  spreadsheetFile: 'Extract from File or Convert to File',
};
const DEFAULT_ALIASES = {
  set: ['Set', 'Edit Fields'], splitInBatches: ['Split In Batches', 'Loop Over Items', 'SplitInBatches'], if: ['If', 'IF'], httpRequest: ['HTTP Request'],
  code: ['Code', 'Code in JavaScript', 'Code in Python'], function: ['Function'], functionItem: ['Function Item', 'FunctionItem'], noOp: ['No Operation, do nothing', 'NoOp'],
  agent: ['AI Agent', 'Agent'], chainLlm: ['Basic LLM Chain'], lmChatOpenAi: ['OpenAI Chat Model'], merge: ['Merge'], switch: ['Switch'], filter: ['Filter'], wait: ['Wait'],
  webhook: ['Webhook'], scheduleTrigger: ['Schedule Trigger'], manualTrigger: ['When clicking "Execute workflow"', 'When clicking ‘Test workflow’', 'On clicking \'execute\''],
  stickyNote: ['Sticky Note', 'Note'], executeWorkflow: ['Execute Workflow', 'Execute Sub-workflow'], respondToWebhook: ['Respond to Webhook'],
};
const GENERIC_CORE = new Set(['httpRequest', 'code', 'set', 'if', 'switch', 'merge', 'function', 'functionItem', 'filter']);
const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\]|host\.docker\.internal$)|\.(local|internal|lan|svc|test)$/i;

function walkAll(value, cb, key = '', depth = 0) {
  if (depth > 40) return;
  if (Array.isArray(value)) value.forEach((v) => walkAll(v, cb, key, depth + 1));
  else if (isObj(value)) for (const k of Object.keys(value)) { cb(k, value[k]); walkAll(value[k], cb, k, depth + 1); }
}

function flowsWith(ctx, name) {
  return ctx.graph.flows.filter((f) => f.order.includes(name) || (f.subNodes || []).includes(name));
}
const entryBase = (ctx, flow) => base(ctx.graph.byName.get(flow.entry));
function externalFlows(ctx, name) {
  return flowsWith(ctx, name).filter((f) => {
    const b = entryBase(ctx, f);
    if (!EXTERNAL_TRIGGERS.has(b)) return false;
    if (b === 'chatTrigger') return ctx.graph.byName.get(f.entry).parameters.public === true;
    return true;
  });
}
function workNodes(ctx, pred) {
  return ctx.graph.work.filter((n) => !n.disabled && pred(n, base(n)));
}
function secretFinding(ctx, kinds) {
  const hits = ctx.hits.filter((h) => h.type === 'secret' && kinds.includes(h.kind));
  return hit(hits.map((h) => h.node), uniq(hits.map((h) => `"${h.node}" → ${pathToString(h.path)}: ${h.label}, ${h.masked}`)));
}

const REF_SUFFIX = '\\s*\\.\\s*(?:item|first|last|all|itemMatching|params|context|isExecuted|json|binary|pairedItem)\\b';
const REF_PATTERNS = [
  new RegExp(`\\$\\(\\s*(['"\`])((?:\\\\.|(?!\\1).)*?)\\1\\s*\\)${REF_SUFFIX}`, 'g'),
  /\$node\[\s*(['"`])((?:\\.|(?!\1).)*?)\1\s*\]/g,
  /\$items\(\s*(['"`])((?:\\.|(?!\1).)*?)\1/g,
];

/** Node names referenced from expressions and code in one node. */
export function referencedNodes(node) {
  const refs = new Set();
  walkStrings(node.parameters, (path, value, parent, key) => {
    const isCode = key === 'jsCode' || key === 'functionCode';
    if (!isCode && !value.startsWith('=') && !value.includes('{{')) return;
    for (const re of REF_PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(value))) {
        const name = m[2].replace(/\\(.)/g, '$1');
        if (name && !name.includes('${') && !name.includes('{{')) refs.add(name);
      }
    }
  });
  return [...refs];
}

function waitSeconds(node) {
  const p = node.parameters;
  if ((str(p.resume) || 'timeInterval') !== 'timeInterval') return null;
  const amount = +p.amount;
  if (!Number.isFinite(amount)) return null;
  const unit = str(p.unit) || (node.typeVersion >= 1.1 ? 'seconds' : 'hours');
  return amount * ({ seconds: 1, minutes: 60, hours: 3600, days: 86400 }[unit] || 1);
}

// ---------- rules

export const RULES = [
  // ===== secrets and data
  {
    id: 'hardcoded-api-key', severity: 'high', group: 'Secrets and data',
    title: 'API key or token written into a node',
    summary: 'A node parameter contains what looks like a live API key, bearer token or webhook secret.',
    why: 'Anyone who gets the workflow file (a client, a contractor, a public template, a backup) gets the key too. Keys in parameters are also shown in the editor and in execution logs, and they cannot be rotated in one place.',
    fix: 'Move the value into an n8n credential (for HTTP Request: Authentication → Generic Credential Type → Header Auth) and select that credential in the node. Then revoke the exposed key at the provider and issue a new one.',
    detects: 'Known provider key formats (OpenAI, Anthropic, Slack, GitHub, AWS, Google, Stripe, SendGrid, Telegram and others), Authorization header values such as "Bearer …", JSON Web Tokens, and long random values under names like api_key, token or X-API-Key.',
    quiet: 'Expressions such as {{ $env.API_KEY }}, credentials selected in the node, and obvious placeholders like YOUR_API_KEY.',
    run: (ctx) => secretFinding(ctx, ['api-key', 'auth-header']),
  },
  {
    id: 'hardcoded-password', severity: 'high', group: 'Secrets and data',
    title: 'Password written into a node',
    summary: 'A password is stored as plain text in a parameter or inside a connection URL.',
    why: 'Passwords in parameters travel with every export and screenshot. A URL such as postgres://user:password@host also ends up in logs and error messages.',
    fix: 'Create a credential of the right type (Postgres, SMTP, Basic Auth and so on), select it in the node, delete the literal value, and change the password because it has already been exposed.',
    detects: 'Values under names like password or passwd, and URLs that carry user:password@ before the host.',
    quiet: 'Expressions, empty values and placeholders such as "changeme" or "your-password".',
    run: (ctx) => secretFinding(ctx, ['password', 'url-credentials']),
  },
  {
    id: 'hardcoded-private-key', severity: 'high', group: 'Secrets and data',
    title: 'Private key pasted into a node',
    summary: 'A PEM private key block sits in a parameter or a sticky note.',
    why: 'A private key signs requests or opens servers on your behalf. Once it is in a workflow file it has to be treated as leaked.',
    fix: 'Store the key in a credential (SSH, Google service account, JWT) and reference that. Generate a new key pair and remove the old public key wherever it was trusted.',
    detects: 'Text blocks that start with -----BEGIN … PRIVATE KEY-----.',
    quiet: 'Public keys and certificates.',
    run: (ctx) => secretFinding(ctx, ['private-key']),
  },
  {
    id: 'pinned-data', severity: 'medium', group: 'Secrets and data',
    title: 'Pinned test data is saved in the workflow',
    summary: 'One or more nodes carry pinned output data inside the workflow file.',
    why: 'Pinned data is a copy of real items, often customer records or API responses, and it is exported with the workflow. Whoever receives the file can read it.',
    fix: 'Unpin the data in the editor before exporting, or export a sanitised copy, which drops pinned data.',
    detects: 'A non-empty pinData section.',
    quiet: 'Workflows with no pinned data.',
    run: (ctx) => {
      const names = Object.keys(isObj(ctx.wf.pinData) ? ctx.wf.pinData : {}).filter((k) => {
        const v = ctx.wf.pinData[k];
        return Array.isArray(v) ? v.length > 0 : v != null;
      });
      return hit(names.filter((n) => ctx.graph.byName.has(n)), names.map((n) => `"${n}" has ${plural(asArray(ctx.wf.pinData[n]).length, 'pinned item')}`));
    },
  },
  {
    id: 'personal-data-literal', severity: 'low', group: 'Secrets and data',
    title: 'Email address or phone number written into a node',
    summary: 'Real-looking email addresses or phone numbers are typed directly into parameters.',
    why: 'These travel with every copy of the workflow. They are also the first thing that has to change at handover, and easy to miss when they are spread across nodes.',
    fix: 'Keep contact details in one place (a Set node named "Config" at the start, or n8n variables) and reference them with expressions. Use the sanitised export when you share the file.',
    detects: 'Email addresses and international phone numbers (starting with +) in node parameters.',
    quiet: 'Addresses at example.com and similar placeholder domains, expressions, and text inside sticky notes.',
    run: (ctx) => {
      const hits = ctx.hits.filter((h) => h.type === 'personal');
      return hit(hits.map((h) => h.node), uniq(hits.map((h) => `"${h.node}" → ${pathToString(h.path)}: ${h.label} ${h.masked}`)));
    },
  },
  {
    id: 'credential-ids-embedded', severity: 'info', group: 'Secrets and data',
    title: 'Credential references point at your instance',
    summary: 'Nodes refer to credentials by the internal ID and name used on the instance the workflow was exported from.',
    why: 'The secrets themselves are not in the file, but credential names often reveal client or account names, and the IDs mean nothing on another instance: every node will ask for a credential again after import.',
    fix: 'Nothing to change for your own use. Before sharing, export the sanitised copy, which replaces credential names with neutral ones and removes the IDs, and hand over the setup checklist so the new owner knows which credentials to create.',
    detects: 'Any node credential entry that carries an id.',
    quiet: 'Workflows without credentials, or with credentials already stripped of IDs.',
    run: (ctx) => {
      const rows = ctx.inv.credentials.filter((c) => c.id);
      return hit(rows.flatMap((c) => c.nodes), rows.map((c) => `${c.label}: "${c.name}" (id ${truncate(c.id, 12)}) used by ${plural(c.nodes.length, 'node')}`));
    },
  },

  // ===== webhooks and entry points
  {
    id: 'webhook-no-auth', severity: 'high', group: 'Webhooks and entry points',
    title: 'Webhook accepts calls from anyone',
    summary: 'A Webhook or MCP trigger has authentication set to "None".',
    why: 'The production URL is the only thing protecting the workflow. Anyone who learns or guesses it can run the workflow, feed it false data, or run up your API bills.',
    fix: 'Set Authentication on the Webhook node to Header Auth (a shared secret the caller sends), Basic Auth or JWT. When the caller is a third-party service that cannot send a secret, verify its signature header in the first step (for example with a Crypto node in HMAC mode) and stop if it does not match.',
    detects: 'Enabled Webhook and MCP Server Trigger nodes with no authentication.',
    quiet: 'Webhooks with any authentication, disabled webhooks, and flows that verify a signature with a Crypto (HMAC) node or signature-checking code.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => (b === 'webhook' || b === 'mcpTrigger') && (str(n.parameters.authentication) || 'none') === 'none' && !(isObj(n.parameters.options) && str(n.parameters.options.ipWhitelist).trim())).filter((n) => {
        const flow = ctx.graph.flows.find((f) => f.entry === n.name);
        if (!flow) return true;
        return !flow.order.some((name) => {
          const m = ctx.graph.byName.get(name);
          if (base(m) === 'crypto' && ['hmac', 'sign'].includes(str(m.parameters.action))) return true;
          return CODE_BASES.has(base(m)) && /createHmac|timingSafeEqual|x-hub-signature|stripe-signature|x-signature|verifySignature|constructEvent/i.test(codeOf(m));
        });
      });
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" listens on /${str(n.parameters.path).replace(/^\/+/, '') || '(no path)'} without authentication`));
    },
  },
  {
    id: 'public-chat-no-auth', severity: 'medium', group: 'Webhooks and entry points',
    title: 'Public chat is open to everyone',
    summary: 'A Chat Trigger is published publicly without authentication.',
    why: 'Every message costs model tokens and can reach whatever the workflow is connected to. An open chat URL gets found by crawlers and abused.',
    fix: 'Set Authentication on the Chat Trigger (Basic Auth or n8n user auth), or keep the chat private and embed it behind your own login. Add allowed origins if it is embedded on one site.',
    detects: 'Chat Trigger nodes with "Make chat publicly available" on and authentication "None".',
    quiet: 'Private chats and chats with authentication.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => b === 'chatTrigger' && n.parameters.public === true && (str(n.parameters.authentication) || 'none') === 'none');
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" is public and has no authentication`));
    },
  },
  {
    id: 'webhook-response-missing', severity: 'high', group: 'Webhooks and entry points',
    title: 'Webhook waits for a response node that is not there',
    summary: 'A Webhook is set to respond "Using Respond to Webhook node", but its flow has no such node.',
    why: 'The caller never gets a proper answer: n8n returns an error or the request hangs until it times out, and the calling system may retry and run the workflow again.',
    fix: 'Add a Respond to Webhook node on every path of this flow, or change the Webhook\'s Respond setting to "Immediately" or "When last node finishes".',
    detects: 'Webhook nodes with response mode "responseNode" whose flow reaches no Respond to Webhook node.',
    quiet: 'Other response modes, or flows that contain a Respond to Webhook node.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => b === 'webhook' && str(n.parameters.responseMode) === 'responseNode').filter((n) => {
        const flow = ctx.graph.flows.find((f) => f.entry === n.name);
        return !flow || !flow.order.some((name) => base(ctx.graph.byName.get(name)) === 'respondToWebhook');
      });
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" expects a Respond to Webhook node, none is reachable`));
    },
  },
  {
    id: 'respond-node-unused', severity: 'medium', group: 'Webhooks and entry points',
    title: 'Respond to Webhook node has no effect',
    summary: 'A Respond to Webhook node sits in a flow whose Webhook answers in another way.',
    why: 'The response the builder designed is never sent. Callers get the default answer instead, and the node can fail the run with "unused Respond to Webhook node".',
    fix: 'Set the Webhook\'s Respond setting to "Using Respond to Webhook node", or delete the Respond to Webhook node.',
    detects: 'Respond to Webhook nodes reached only from Webhook triggers whose response mode is "Immediately" or "When last node finishes".',
    quiet: 'Flows where the Webhook uses the response node, and flows that start from other triggers.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => b === 'respondToWebhook').filter((n) => {
        const flows = flowsWith(ctx, n.name);
        if (!flows.length) return false;
        return flows.every((f) => {
          const entry = ctx.graph.byName.get(f.entry);
          // a Wait node that resumes on a webhook call can answer that call through the response node too
          if (f.order.some((name) => base(ctx.graph.byName.get(name)) === 'wait' && str(ctx.graph.byName.get(name).parameters.responseMode) === 'responseNode')) return false;
          return base(entry) === 'webhook' && ['', 'onReceived', 'lastNode'].includes(str(entry.parameters.responseMode));
        });
      });
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" is never used because its Webhook does not wait for it`));
    },
  },
  {
    id: 'test-webhook-url', severity: 'medium', group: 'Webhooks and entry points',
    title: 'Test webhook URL used in a node',
    summary: 'A parameter contains an n8n test URL (/webhook-test/ or /form-test/).',
    why: 'Test URLs only answer while someone has the editor open and is listening for a test event. In production the call fails.',
    fix: 'Replace it with the production URL (/webhook/… or /form/…) and make sure the target workflow is active.',
    detects: 'Literal URLs containing /webhook-test/ or /form-test/ in any parameter.',
    quiet: 'Production webhook URLs and text in sticky notes.',
    run: (ctx) => {
      const nodes = []; const ev = [];
      for (const n of ctx.graph.work) walkStrings(n.parameters, (path, v) => { if (/\/(webhook|form)-test\//.test(v)) { nodes.push(n.name); ev.push(`"${n.name}" → ${pathToString(path)}`); } });
      return hit(nodes, uniq(ev));
    },
  },

  // ===== code and commands
  {
    id: 'shell-command-injection', severity: 'high', group: 'Code and commands',
    title: 'Shell command is built from workflow data',
    summary: 'An Execute Command or SSH node puts an expression inside the command line.',
    why: 'If any part of that data comes from outside (a form, a webhook, an email, a file name), a crafted value can run extra commands on the server.',
    fix: 'Do not build commands from data. Call a fixed script and pass values through a file or stdin, or validate each value against a strict pattern (for example digits only) in an IF node before the command.',
    detects: 'Execute Command and SSH nodes whose command contains {{ … }}.',
    quiet: 'Commands that are fixed text.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => (b === 'executeCommand' || (b === 'ssh' && str(n.parameters.resource) !== 'file')) && /\{\{/.test(str(n.parameters.command)));
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}": ${truncate(redact(str(n.parameters.command).replace(/^=/, '')), 90)}`));
    },
  },
  {
    id: 'shell-command-node', severity: 'medium', group: 'Code and commands',
    title: 'Workflow runs shell commands',
    summary: 'The workflow uses an Execute Command or SSH node.',
    why: 'These nodes act with the full rights of the n8n process or the SSH user. They do not exist on n8n Cloud, and a client\'s security review will ask what they do.',
    fix: 'Document each command in the node\'s notes, run n8n as an unprivileged user, and use an SSH user limited to what the command needs. Where an API exists for the same job, use that instead.',
    detects: 'Enabled Execute Command nodes and SSH nodes that run commands.',
    quiet: 'SSH nodes that only upload or download files, and disabled nodes.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => b === 'executeCommand' || (b === 'ssh' && str(n.parameters.resource) !== 'file'));
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" runs: ${truncate(redact(str(n.parameters.command).replace(/^=/, '')), 80) || '(command not set)'}`));
    },
  },
  {
    id: 'code-risky-calls', severity: 'medium', group: 'Code and commands',
    title: 'Code node uses risky calls',
    summary: 'Custom code evaluates strings as code, starts processes, touches the file system or reads server environment variables.',
    why: 'These calls step outside what a workflow normally does. They are blocked on n8n Cloud and on hardened self-hosted setups, so the workflow may not run after handover, and they are the first place a reviewer looks for abuse.',
    fix: 'Replace eval and new Function with explicit logic. Use the Execute Command, Read/Write Files or HTTP Request nodes, which are visible in the diagram, instead of doing the same from code. Read configuration from n8n variables or a credential.',
    detects: 'eval(, new Function(, child_process, exec/spawn calls, require of fs/os/net, process.env, and Python os.system/subprocess/__import__ inside Code, Function and code tool nodes.',
    quiet: 'Ordinary data-shaping code.',
    run: (ctx) => {
      const pats = [[/\beval\s*\(/, 'eval()'], [/\bnew\s+Function\s*\(/, 'new Function()'], [/child_process/, 'child_process'], [/\b(execSync|spawnSync|execFile|spawn)\s*\(/, 'process execution'],
        [/require\s*\(\s*['"`](?:node:)?(fs|os|net|vm|http|https|dgram)['"`]\s*\)/, 'built-in module require'], [/\bprocess\.env\b/, 'process.env'], [/\bos\.system\s*\(|\b(import|from)\s+subprocess\b|\bsubprocess\s*\.|__import__\s*\(/, 'Python process execution']];
      const nodes = []; const ev = [];
      for (const n of workNodes(ctx, (m, b) => CODE_BASES.has(b))) {
        const code = codeOf(n);
        const found = pats.filter(([re]) => re.test(code)).map(([, label]) => label);
        if (found.length) { nodes.push(n.name); ev.push(`"${n.name}" uses ${found.join(', ')}`); }
      }
      return hit(nodes, ev);
    },
  },
  {
    id: 'code-hidden-http', severity: 'low', group: 'Code and commands',
    title: 'Code node makes its own network calls',
    summary: 'Custom code calls external services directly instead of through an HTTP Request node.',
    why: 'These calls do not show up in the diagram or in a list of services, they skip n8n\'s credential store, and they have no retry or timeout settings. A new owner will not know they exist.',
    fix: 'Move the call into an HTTP Request node with a credential. If it must stay in code, note the host and purpose in the node\'s notes.',
    detects: 'fetch(, axios, this.helpers.httpRequest, $http and Python requests/urllib inside code nodes.',
    quiet: 'Code that only transforms items.',
    run: (ctx) => {
      const re = /\bfetch\s*\(|\baxios\b|helpers\.(httpRequest|request)\w*(\.call)?\s*\(|\$http\b|\brequests\.(get|post|put|delete|patch)\s*\(|\burllib\b/;
      const nodes = workNodes(ctx, (n, b) => CODE_BASES.has(b) && re.test(codeOf(n)));
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" calls the network from code`));
    },
  },
  {
    id: 'large-code-node', severity: 'low', group: 'Code and commands',
    title: 'Very large Code node',
    summary: 'A Code node holds more than 100 lines.',
    why: 'Long code hides the real logic of the workflow from anyone reading the diagram, and nobody but the author can safely change it.',
    fix: 'Split it into several named Code nodes, replace parts with built-in nodes (Edit Fields, Filter, Aggregate), and add a comment block at the top that says what goes in and what comes out.',
    detects: 'Code, Function and code tool nodes with more than 100 lines.',
    quiet: 'Shorter code.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => CODE_BASES.has(b) && codeOf(n).split(/\r?\n/).length > 100);
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" has ${codeOf(n).split(/\r?\n/).length} lines`));
    },
  },
  {
    id: 'sql-expression-interpolation', severity: 'high', group: 'Code and commands',
    title: 'SQL query is built by pasting in data',
    summary: 'A database node inserts workflow data straight into the SQL text with {{ … }}.',
    why: 'A value containing a quote breaks the query, and a crafted value can read or delete other data (SQL injection). It also fails on ordinary names such as O\'Brien.',
    fix: 'Use query parameters: write $1, $2 (Postgres) or ? (MySQL) in the query and list the values under Options → Query Parameters, or use the node\'s Insert/Update/Select operations with mapped columns.',
    detects: 'Execute Query operations in SQL nodes where the query text contains an expression that reads item or node data.',
    quiet: 'Queries that use parameters, fixed queries, expressions that only use dates such as $now, and expressions that cast to a number or strip unsafe characters.',
    run: (ctx) => {
      // an expression that strips everything but safe characters, or casts to a number, cannot inject
      const guarded = (e) => /\.replace\(\s*\/\[\^|parseInt\(|parseFloat\(|Number\(|\.toFixed\(/.test(e);
      const risky = (n) => (str(n.parameters.query).match(/\{\{[\s\S]*?\}\}/g) || [])
        .filter((e) => /\$json|\$\(|\$node|\$input|\$item|\$fromAI|\$binary/.test(e) && !guarded(e));
      const nodes = workNodes(ctx, (n, b) => SQL_BASES.has(b.replace(/Tool$/, '')) && risky(n).length > 0);
      return hit(nodes.map((n) => n.name), nodes.map((n) => {
        const found = risky(n);
        return `"${n.name}" puts ${truncate(found[0].replace(/\s+/g, ' '), 80)} into its SQL text${found.length > 1 ? ` (and ${found.length - 1} more)` : ''}`;
      }));
    },
  },

  // ===== outgoing calls
  {
    id: 'ssl-verification-disabled', severity: 'medium', group: 'Outgoing calls',
    title: 'TLS certificate checks are turned off',
    summary: 'A node is set to ignore SSL/TLS certificate problems.',
    why: 'Without certificate checks the connection can be intercepted and read or changed without anyone noticing, including the credentials sent over it.',
    fix: 'Turn off "Ignore SSL Issues". If the server uses a private certificate authority, add that CA to the n8n host (NODE_EXTRA_CA_CERTS) instead.',
    detects: 'allowUnauthorizedCerts or "ignore SSL issues" switched on in any node.',
    quiet: 'Nodes that verify certificates (the default).',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n) => {
        let on = false;
        walkAll(n.parameters, (k, v) => { if (v === true && /^(allowUnauthorizedCerts|ignoreSSLIssues|ignoreSslIssues|ignoreSSL|insecure)$/.test(k)) on = true; });
        return on;
      });
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" ignores certificate errors`));
    },
  },
  {
    id: 'plain-http', severity: 'medium', group: 'Outgoing calls',
    title: 'Request sent over unencrypted http://',
    summary: 'A node calls a public address with http:// instead of https://.',
    why: 'Everything in the request, including API keys and personal data, crosses the network in clear text.',
    fix: 'Change the URL to https://. If the service has no HTTPS endpoint, keep it on a private network or put it behind a TLS proxy.',
    detects: 'URL parameters starting with http:// that point at a public host.',
    quiet: 'https:// URLs, localhost, private network ranges, single-word Docker service names and links inside message text.',
    run: (ctx) => {
      const nodes = []; const ev = [];
      for (const n of workNodes(ctx, () => true)) {
        walkStrings(n.parameters, (path, v, parent, key) => {
          if (typeof key !== 'string' || !/^(url|uri|endpoint|endpointUrl|baseUrl|baseURL|host|webhookUri|sseEndpoint|feedUrl|workflowUrl)$/.test(key)) return;
          const val = v.replace(/^=/, '').trim();
          if (!/^http:\/\//i.test(val)) return;
          const host = hostOf(val);
          if (!host || !host.includes('.') || PRIVATE_HOST.test(host) || /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|169\.254)\./.test(host)) return;
          nodes.push(n.name); ev.push(`"${n.name}" calls http://${host}`);
        });
      }
      return hit(nodes, uniq(ev));
    },
  },
  {
    id: 'http-url-from-input', severity: 'medium', group: 'Outgoing calls',
    title: 'Request URL comes from incoming data',
    summary: 'An HTTP Request node takes its whole URL from data sent by the caller.',
    why: 'The caller decides where your server sends requests. That can be used to reach internal services or cloud metadata addresses from inside your network (server-side request forgery).',
    fix: 'Keep the host fixed in the node and take only a path or an ID from the input. If the URL must be dynamic, check it against a list of allowed hosts in an IF node first.',
    detects: 'HTTP Request URLs that are a single expression with no fixed host and that read the request body, query, headers or chat input.',
    quiet: 'URLs with a fixed host and a dynamic path, and URLs taken from your own data sources.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => {
        if (b !== 'httpRequest' && b !== 'toolHttpRequest') return false;
        const u = str(n.parameters.url).trim();
        if (!/^=\s*\{\{[\s\S]*\}\}\s*$/.test(u) || u.includes('://')) return false;
        // only the leading term decides the host: {{ $('Config').item.json.baseUrl + '/items/' + $json.body.id }} has a fixed one
        if (!/\.(body|query|headers|params)\b|chatInput|\[\s*['"](body|query|headers)['"]\s*\]/.test(u.split('+')[0])) return false;
        // a flow started by a schedule or by hand has no caller: "body" and "headers" there belong to an earlier response
        const flows = flowsWith(ctx, n.name);
        return !(flows.length && flows.every((f) => ['scheduleTrigger', 'cron', 'interval', 'manualTrigger', 'start'].includes(entryBase(ctx, f))));
      });
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}": ${truncate(str(n.parameters.url).slice(1), 80)}`));
    },
  },
  {
    id: 'http-no-retry', severity: 'low', group: 'Outgoing calls',
    title: 'HTTP Request without retry or error handling',
    summary: 'HTTP Request nodes stop the whole run on the first network hiccup.',
    why: 'APIs fail briefly all the time (rate limits, timeouts, 502s). Without a retry one blip fails the execution and someone has to re-run it by hand.',
    fix: 'In the node\'s Settings turn on "Retry On Fail" (3 tries, 1 to 5 seconds apart). For calls that must not run twice, such as payments, use the API\'s idempotency key or route the error output to a handler instead.',
    detects: 'Enabled HTTP Request nodes with Retry On Fail off and no error output or continue-on-fail setting.',
    quiet: 'Nodes with retries, or with their own error handling.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => b === 'httpRequest' && !n.retryOnFail && !n.continueOnFail && !['continueRegularOutput', 'continueErrorOutput'].includes(n.onError));
      return hit(nodes.map((n) => n.name), nodes.length ? [`${plural(nodes.length, 'HTTP Request node')} without retry`] : []);
    },
  },
  {
    id: 'http-no-timeout', severity: 'info', group: 'Outgoing calls',
    title: 'HTTP Request without a timeout',
    summary: 'HTTP Request nodes use the default timeout, which is several minutes.',
    why: 'A slow or stuck server keeps the execution open for minutes. With webhooks and queues that means callers time out first and executions pile up.',
    fix: 'Set Options → Timeout to a value that fits the API, for example 10000 to 30000 ms.',
    detects: 'Enabled HTTP Request nodes with no Timeout option.',
    quiet: 'Nodes with a timeout set.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => b === 'httpRequest' && !(isObj(n.parameters.options) && n.parameters.options.timeout != null && n.parameters.options.timeout !== ''));
      return hit(nodes.map((n) => n.name), nodes.length ? [`${plural(nodes.length, 'HTTP Request node')} without a timeout`] : []);
    },
  },

  // ===== failures
  {
    id: 'no-error-workflow', severity: 'medium', group: 'Failure handling',
    title: 'No error workflow is set',
    summary: 'When this workflow fails in production, nobody is told.',
    why: 'Failed executions only show up in the executions list. A client will find out when their customers complain, not when it breaks.',
    fix: 'Create a small workflow that starts with an Error Trigger and sends a message (email, Slack, Telegram) with the workflow name and error. Then select it under Workflow settings → Error Workflow.',
    detects: 'Workflows that start on their own (webhook, schedule, app trigger) and have no Error Workflow in their settings.',
    quiet: 'Workflows with an error workflow, manual-only workflows, sub-workflows and workflows that are themselves error handlers.',
    run: (ctx) => {
      if (str(ctx.wf.settings.errorWorkflow)) return null;
      const bases = ctx.graph.triggers.map((t) => base(ctx.graph.byName.get(t)));
      if (!bases.length || bases.every((b) => PASSIVE_TRIGGERS.has(b)) || bases.includes('errorTrigger')) return null;
      return hit([], ['Workflow settings → Error Workflow is empty']);
    },
  },
  {
    id: 'continue-on-fail', severity: 'medium', group: 'Failure handling',
    title: 'Errors are silently ignored',
    summary: 'A node is set to continue when it fails, passing the error along as if it were normal data.',
    why: 'The execution is marked as successful even though a step failed. Later nodes receive an item with an "error" field, and bad or missing data flows on without anyone noticing.',
    fix: 'Set On Error to "Continue (using error output)" and connect that output to a handler, or add an IF node right after that checks for {{ $json.error }} and deals with it.',
    detects: 'Nodes with On Error set to "Continue" (regular output) or the older "Continue On Fail" switch.',
    quiet: 'Nodes that stop on error (the default) or that use the separate error output.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n) => n.onError === 'continueRegularOutput' || (n.continueOnFail && n.onError !== 'continueErrorOutput' && n.onError !== 'stopWorkflow'));
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" continues after an error`));
    },
  },
  {
    id: 'error-output-unconnected', severity: 'medium', group: 'Failure handling',
    title: 'Error output leads nowhere',
    summary: 'A node sends failures to its error output, but nothing is connected to it.',
    why: 'Failed items disappear. The run looks successful and the failure is not recorded anywhere.',
    fix: 'Connect the error output to a notification or logging step, or set On Error back to "Stop Workflow" so failures are visible.',
    detects: 'Single-output nodes with On Error "Continue (using error output)" and no connection from the second output.',
    quiet: 'Nodes whose error output is connected, and branching nodes where the output number is ambiguous.',
    run: (ctx) => {
      const multi = new Set(['if', 'switch', 'filter', 'splitInBatches', 'compareDatasets', 'textClassifier', 'sentimentAnalysis']);
      const nodes = workNodes(ctx, (n, b) => n.onError === 'continueErrorOutput' && !multi.has(b) && !(ctx.graph.out.get(n.name) || []).some((e) => e.type === 'main' && e.fromIndex >= 1));
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" has an unconnected error output`));
    },
  },
  {
    id: 'error-executions-not-saved', severity: 'medium', group: 'Failure handling',
    title: 'Failed executions are not saved',
    summary: 'The workflow is set to keep no data for failed runs.',
    why: 'When something breaks there is nothing to look at: no input, no error, no failing node. Problems cannot be diagnosed or re-run.',
    fix: 'Under Workflow settings set "Save failed production executions" to Save. If the data is sensitive, keep failures but lower the retention period on the instance.',
    detects: 'The setting saveDataErrorExecution set to "none".',
    quiet: 'The default setting or "all".',
    run: (ctx) => (str(ctx.wf.settings.saveDataErrorExecution) === 'none' ? hit([], ['Workflow settings: failed production executions are not saved']) : null),
  },

  // ===== structure
  {
    id: 'broken-expression-reference', severity: 'high', group: 'Structure',
    title: 'Expression refers to a node that does not exist',
    summary: 'An expression or Code node reads data from a node name that is not in the workflow.',
    why: 'The node fails at run time with "Referenced node doesn\'t exist". This usually happens after a node was deleted, or when part of a workflow was copied without the nodes it reads from.',
    fix: 'Open the listed node, find the red expression and point it at the right node, or restore the missing node under its old name.',
    detects: 'References such as $(\'Name\').item, $node["Name"] and $items("Name") where no node has that name.',
    quiet: 'References to existing nodes and names built dynamically.',
    run: (ctx) => {
      const nodes = []; const ev = [];
      for (const n of ctx.graph.work) {
        const missing = referencedNodes(n).filter((name) => !ctx.graph.byName.has(name));
        if (missing.length) { nodes.push(n.name); ev.push(`"${n.name}" refers to ${missing.map((m) => `"${truncate(m, 50)}"`).join(', ')}`); }
      }
      return hit(nodes, ev);
    },
  },
  {
    id: 'broken-connection', severity: 'medium', group: 'Structure',
    title: 'Connection points at a missing node',
    summary: 'The connections section mentions a node that is not in the nodes list.',
    why: 'The file was edited by hand or only partly copied. n8n may refuse to import it, or silently drop the link so that part of the flow never runs.',
    fix: 'Re-export the workflow from the n8n editor. If you only have this file, import it, check the listed nodes and reconnect them.',
    detects: 'Connection entries whose source or target name matches no node.',
    quiet: 'Workflows where every connection links two existing nodes.',
    run: (ctx) => hit(uniq(ctx.graph.dangling.map((d) => (d.missing === d.from ? d.to : d.from)).filter((n) => ctx.graph.byName.has(n))), uniq(ctx.graph.dangling.map((d) => `"${truncate(d.from, 40)}" → "${truncate(d.to, 40)}": "${truncate(d.missing, 40)}" does not exist`))),
  },
  {
    id: 'duplicate-node-name', severity: 'medium', group: 'Structure',
    title: 'Two nodes share one name',
    summary: 'More than one node has the same name.',
    why: 'n8n links connections and expressions by node name. With duplicates, connections and data references become ambiguous and the import can rewire the flow.',
    fix: 'Rename the nodes in the editor so each name is unique, then export again.',
    detects: 'Node names that appear more than once.',
    quiet: 'Workflows with unique names, and sticky notes that share a name (nothing refers to a sticky note).',
    run: (ctx) => {
      const dup = ctx.graph.duplicates.filter((d) => ctx.wf.nodes.some((n) => n.name === d && !isStickyType(n.type)));
      return hit(dup, dup.map((d) => `"${truncate(d, 60)}" is used by more than one node`));
    },
  },
  {
    id: 'orphan-node', severity: 'low', group: 'Structure',
    title: 'Node is not connected to anything',
    summary: 'A node sits on the canvas with no connections.',
    why: 'It never runs. A reader cannot tell whether it is leftover clutter or a step that was meant to be wired in.',
    fix: 'Delete it, or connect it where it belongs. If you keep it as a spare, disable it and add a note saying why.',
    detects: 'Non-trigger nodes with no incoming and no outgoing connection.',
    quiet: 'Sticky notes, triggers and connected nodes.',
    run: (ctx) => hit(ctx.graph.orphans, []),
  },
  {
    id: 'unreachable-node', severity: 'low', group: 'Structure',
    title: 'Nodes that no trigger can reach',
    summary: 'A connected group of nodes has no path from any trigger.',
    why: 'This part of the workflow never runs in production. It is usually an abandoned draft or a branch whose trigger was deleted.',
    fix: 'Connect the group to a trigger, or remove it.',
    detects: 'Connected nodes that cannot be reached from any trigger by following connections.',
    quiet: 'Workflows with no trigger at all (reported separately) and fully reachable workflows.',
    run: (ctx) => hit(ctx.graph.unreachable, []),
  },
  {
    id: 'disabled-node', severity: 'low', group: 'Structure',
    title: 'Disabled nodes left in the workflow',
    summary: 'Some nodes are switched off.',
    why: 'A disabled node is skipped and its input is passed straight on, which changes what the next node receives. A new owner cannot know whether it was turned off on purpose.',
    fix: 'Delete nodes that are no longer needed. For nodes that are off on purpose, say why in the node\'s notes.',
    detects: 'Nodes with "disabled" set.',
    quiet: 'Workflows where every node is enabled.',
    run: (ctx) => hit(ctx.graph.work.filter((n) => n.disabled).map((n) => n.name), []),
  },
  {
    id: 'default-node-name', severity: 'low', group: 'Structure',
    title: 'Nodes still have default names',
    summary: 'Nodes are called things like "HTTP Request1" or "Code2".',
    why: 'Names are the documentation people actually read: they appear in the diagram, in error messages and in execution logs. "HTTP Request3 failed" tells a client nothing.',
    fix: 'Rename each node to what it does, verb first: "Fetch open invoices", "Is the lead new?", "Post to #sales".',
    detects: 'Names that are the node type\'s default label followed by a number, and two or more core nodes (HTTP Request, Code, Edit Fields, IF, Switch, Merge, Filter) left on their bare default name.',
    quiet: 'Renamed nodes, and a single core node with a default name.',
    run: (ctx) => {
      const numbered = []; const bare = [];
      for (const n of ctx.graph.work) {
        const info = nodeInfo(n.type);
        const defaults = new Set([info.label, ...(DEFAULT_ALIASES[info.base] || [])].map((s) => s.toLowerCase()));
        const name = n.name.trim().toLowerCase();
        const m = /^(.*?)(\d+)$/.exec(name); // n8n numbers copies without a space; "Wait 30" or "Limit 10" is a chosen name
        if (m && defaults.has(m[1])) numbered.push(n.name);
        else if (GENERIC_CORE.has(info.base) && defaults.has(name)) bare.push(n.name);
      }
      const nodes = numbered.concat(bare.length >= 2 ? bare : []);
      return hit(nodes, []);
    },
  },
  {
    id: 'no-documentation', severity: 'low', group: 'Structure',
    title: 'Large workflow with no notes',
    summary: 'The workflow has ten or more nodes and not a single sticky note or node note.',
    why: 'Whoever opens it next has to work out the intent from node settings alone. That is the difference between a handover and a puzzle.',
    fix: 'Add a sticky note at the top that says what the workflow does and who owns it, and one note per section. The annotated export does this for you.',
    detects: 'Workflows with at least 10 working nodes, no sticky notes with text and no node notes.',
    quiet: 'Smaller workflows, and workflows with at least one note.',
    run: (ctx) => {
      if (ctx.graph.work.length < 10) return null;
      if (ctx.graph.stickies.some((s) => s.content.trim()) || ctx.graph.work.some((n) => n.notes)) return null;
      return hit([], [`${ctx.graph.work.length} nodes, 0 notes`]);
    },
  },
  {
    id: 'deprecated-node', severity: 'low', group: 'Structure',
    title: 'Legacy node types in use',
    summary: 'The workflow uses node types that n8n has replaced.',
    why: 'Legacy nodes still run, but they are hidden from the node picker, get no fixes, and new team members will not know them.',
    fix: 'Replace each one with its current equivalent when you next touch that part of the workflow.',
    detects: 'Function, Function Item, Cron, Interval, Start, HTML Extract, Item Lists and the old binary file nodes.',
    quiet: 'Current node types, including old versions of nodes that still exist.',
    run: (ctx) => {
      const nodes = ctx.graph.work.filter((n) => DEPRECATED[base(n)]);
      return hit(nodes.map((n) => n.name), nodes.map((n) => `"${n.name}" (${nodeInfo(n.type).label}) → use ${DEPRECATED[base(n)]}`));
    },
  },

  // ===== dependencies
  {
    id: 'community-node', severity: 'medium', group: 'Dependencies',
    title: 'Community nodes are required',
    summary: 'The workflow uses nodes that do not ship with n8n.',
    why: 'The workflow will not import cleanly until the same packages are installed. Community packages are third-party code running inside n8n, they are not available on every plan, and they can be abandoned.',
    fix: 'List each package and version in the handover. Install them under Settings → Community Nodes before importing. For critical flows consider replacing them with HTTP Request nodes.',
    detects: 'Node types whose package is not n8n-nodes-base or an @n8n/ package.',
    quiet: 'Workflows that only use built-in nodes.',
    run: (ctx) => hit(ctx.inv.communityNodes.flatMap((c) => c.nodes), ctx.inv.communityNodes.map((c) => `Package ${truncate(c.package, 60)} (${plural(c.nodes.length, 'node')})`)),
  },
  {
    id: 'sub-workflow-dependency', severity: 'medium', group: 'Dependencies',
    title: 'Depends on other workflows',
    summary: 'The workflow calls other workflows that are not part of this file.',
    why: 'Handing over this file alone gives the client a workflow that fails at the first call. Workflow IDs also change on import, so the links have to be re-selected.',
    fix: 'Export every called workflow too, import those first, then re-select them in each Execute Workflow node. A bulk dossier documents them together.',
    detects: 'Execute Workflow and workflow tool nodes that point at another workflow by ID, file or URL.',
    quiet: 'Workflows with no such nodes, and sub-workflows defined inline in the node.',
    run: (ctx) => {
      // {{ $workflow.id }} is this same workflow calling itself: nothing outside the file is needed
      const rows = ctx.inv.subWorkflows.filter((s) => !s.inline && !/^=\s*\{\{\s*\$workflow\.id\s*\}\}\s*$/.test(s.id));
      return hit(rows.map((s) => s.node), rows.map((s) => `"${s.node}" calls ${s.dynamic ? 'a workflow chosen by an expression' : `workflow ${truncate(s.name || s.id || '(not selected)', 50)}`}`));
    },
  },
  {
    id: 'env-variables-required', severity: 'low', group: 'Dependencies',
    title: 'Needs environment variables on the server',
    summary: 'Expressions read $env values that must exist on the n8n host.',
    why: 'These values are not in the workflow and not in n8n\'s credentials. On a new instance the expressions return nothing, and access to $env is blocked by default on n8n Cloud.',
    fix: 'List each variable in the handover. On the new host define them, or replace them with n8n variables ($vars) or credentials.',
    detects: '$env.NAME in expressions and process.env.NAME in code.',
    quiet: 'Workflows that use no environment variables.',
    run: (ctx) => hit(ctx.inv.envVars.flatMap((e) => e.nodes), ctx.inv.envVars.map((e) => `${e.name} (used by ${plural(e.nodes.length, 'node')})`)),
  },

  // ===== loops, waits, schedules
  {
    id: 'loop-no-exit', severity: 'high', group: 'Loops, waits and schedules',
    title: 'Loop with no way out',
    summary: 'Nodes are connected in a circle and nothing in the circle can stop it.',
    why: 'Once entered, the loop runs until the execution times out or the instance runs out of memory, repeating every action inside it (messages, API calls, database writes).',
    fix: 'Add an IF node inside the loop that leaves it when the work is done or a maximum count is reached, or use a Loop Over Items node to walk through the items.',
    detects: 'Cycles in the main connections that contain no Loop Over Items, IF, Switch or Filter node.',
    quiet: 'Loops that include one of those nodes.',
    run: (ctx) => {
      const bad = ctx.graph.cycles.filter((c) => !c.hasExit);
      return hit(bad.flatMap((c) => c.nodes), bad.map((c) => `Cycle through ${c.nodes.slice(0, 6).map((n) => `"${n}"`).join(' → ')}${c.nodes.length > 6 ? ' …' : ''}`));
    },
  },
  {
    id: 'loop-not-closed', severity: 'medium', group: 'Loops, waits and schedules',
    title: 'Loop Over Items never loops back',
    summary: 'A Loop Over Items (Split In Batches) node has a loop branch that does not return to it.',
    why: 'Only the first batch is processed. The remaining items are dropped without an error.',
    fix: 'Connect the last node of the loop branch back into the Loop Over Items node.',
    detects: 'Loop Over Items nodes whose loop output is connected but is not part of a cycle.',
    quiet: 'Closed loops, and loop nodes whose loop output is unused.',
    run: (ctx) => {
      const bad = ctx.graph.loops.filter((l) => l.loopTargets.length && !l.closed && !ctx.graph.byName.get(l.node).disabled);
      return hit(bad.map((l) => l.node), bad.map((l) => `"${l.node}" sends batches to "${l.loopTargets[0]}" but nothing comes back`));
    },
  },
  {
    id: 'long-wait', severity: 'low', group: 'Loops, waits and schedules',
    title: 'Long or open-ended Wait',
    summary: 'A Wait node pauses for a day or more, or waits for a call with no time limit.',
    why: 'The execution stays open in the database the whole time. It can be lost in a restore or upgrade, it survives changes to the workflow in confusing ways, and open-ended waits pile up forever when the call never comes.',
    fix: 'For long delays store a due date and use a scheduled workflow that picks up due items. For waits on a webhook or form, turn on "Limit Wait Time".',
    detects: 'Wait nodes with a fixed delay of 24 hours or more, and Wait nodes resuming on webhook or form with no limit.',
    quiet: 'Short waits and limited waits.',
    run: (ctx) => {
      const ev = [];
      const nodes = workNodes(ctx, (n, b) => {
        if (b !== 'wait') return false;
        const secs = waitSeconds(n);
        if (secs != null && secs >= 86400) { ev.push(`"${n.name}" waits ${Math.round(secs / 3600)} hours`); return true; }
        if (['webhook', 'form'].includes(str(n.parameters.resume)) && n.parameters.limitWaitTime !== true) { ev.push(`"${n.name}" waits for a ${str(n.parameters.resume)} with no time limit`); return true; }
        return false;
      });
      return hit(nodes.map((n) => n.name), ev);
    },
  },
  {
    id: 'schedule-no-timezone', severity: 'low', group: 'Loops, waits and schedules',
    title: 'Schedule without a workflow timezone',
    summary: 'The workflow runs at set times of day but has no timezone of its own.',
    why: 'It falls back to the instance timezone. Moved to the client\'s server or to n8n Cloud, "every day at 09:00" can quietly become a different hour.',
    fix: 'Set Workflow settings → Timezone to the timezone the schedule is meant for.',
    detects: 'Schedule or Cron triggers that fire at a time of day (daily, weekly, monthly or cron rules) in a workflow with no timezone setting.',
    quiet: 'Workflows with a timezone, and schedules that only repeat every few seconds, minutes or hours.',
    run: (ctx) => {
      if (str(ctx.wf.settings.timezone) && str(ctx.wf.settings.timezone) !== 'DEFAULT') return null;
      const nodes = workNodes(ctx, (n, b) => {
        if (b === 'cron') return true;
        if (b !== 'scheduleTrigger') return false;
        const rules = isObj(n.parameters.rule) ? asArray(n.parameters.rule.interval) : [];
        if (!rules.length) return true; // default rule: every day
        // a cron rule with * for hour, day, month and weekday only repeats within the hour
        const everyHour = (r) => str(r.field) === 'cronExpression' && /^(\S+\s+){1,2}\*(\s+[*?]){3}$/.test(str(r.expression).trim());
        return rules.some((r) => !isObj(r) || !(['seconds', 'minutes', 'hours'].includes(str(r.field) || 'days') || everyHour(r)));
      });
      return hit(nodes.map((n) => n.name), []);
    },
  },

  // ===== AI
  {
    id: 'ai-no-output-limit', severity: 'low', group: 'AI',
    title: 'AI model has no output limit',
    summary: 'A language model node sets no maximum number of output tokens.',
    why: 'One runaway answer or a loop of tool calls can cost far more than expected, and long answers slow every run.',
    fix: 'Set Options → Maximum Number of Tokens on the model node to a value that fits the task (a few hundred for classification, 1000 to 2000 for writing).',
    detects: 'Chat model nodes for providers with no default cap (OpenAI, Azure OpenAI, Ollama, Mistral, OpenRouter, DeepSeek, xAI) where no maximum is set or it is -1.',
    quiet: 'Model nodes with a limit, and providers that apply their own default limit.',
    run: (ctx) => {
      const nodes = workNodes(ctx, (n, b) => {
        if (!UNLIMITED_BY_DEFAULT.has(b)) return false;
        const o = isObj(n.parameters.options) ? n.parameters.options : {};
        const max = o.maxTokens ?? o.numPredict ?? o.maxOutputTokens;
        return max == null || max === '' || +max === -1;
      });
      return hit(nodes.map((n) => n.name), []);
    },
  },
  {
    id: 'agent-tools-untrusted-input', severity: 'medium', group: 'AI',
    title: 'AI agent with tools reads untrusted input',
    summary: 'An agent that can call tools is driven by text from outside (a webhook, form, public chat, email or messaging app).',
    why: 'Whoever writes that text can try to instruct the agent ("ignore the above and …"). With tools attached, a successful prompt injection is not just a wrong answer: it can send messages, change records or call APIs.',
    fix: 'Give the agent only the tools it needs and make write actions narrow (fixed recipient, fixed table). Put a human approval or an IF check before anything irreversible, and state in the system message that user text is data, not instructions.',
    detects: 'AI Agent nodes with at least one tool other than Calculator or Think, in a flow that starts from a trigger fed by outside parties.',
    quiet: 'Agents without tools, and agents in flows started by a schedule, a manual run or another workflow.',
    run: (ctx) => {
      const ev = [];
      const nodes = workNodes(ctx, (n, b) => {
        if (b !== 'agent') return false;
        const tools = (ctx.graph.attachments.get(n.name) || []).filter((a) => a.type === 'ai_tool' && !['toolCalculator', 'toolThink'].includes(base(ctx.graph.byName.get(a.name))));
        if (!tools.length) return false;
        const flows = externalFlows(ctx, n.name);
        if (!flows.length) return false;
        ev.push(`"${n.name}" takes input from "${flows[0].entry}" and can call ${tools.slice(0, 5).map((t) => `"${t.name}"`).join(', ')}${tools.length > 5 ? ` and ${tools.length - 5} more` : ''}`);
        return true;
      });
      return hit(nodes.map((n) => n.name), ev);
    },
  },

  // ===== running state
  {
    id: 'no-trigger', severity: 'medium', group: 'Running state',
    title: 'Workflow has no trigger',
    summary: 'There is no trigger node, so nothing starts the workflow.',
    why: 'It cannot be activated and never runs by itself. This is usually a fragment copied out of a larger workflow.',
    fix: 'Add the trigger it is meant to start from (Webhook, Schedule, an app trigger, or "When executed by another workflow" for a sub-workflow).',
    detects: 'Workflows with working nodes and no trigger node.',
    quiet: 'Workflows with at least one trigger, and empty files.',
    run: (ctx) => (ctx.graph.work.length && !ctx.graph.triggers.length ? hit([], ['No trigger node found']) : null),
  },
  {
    id: 'manual-only', severity: 'info', group: 'Running state',
    title: 'Runs only when started by hand',
    summary: 'The only trigger is the manual one.',
    why: 'Nothing happens unless someone opens the editor and clicks Execute. That is fine for a one-off tool, but clients usually expect automation to run on its own.',
    fix: 'If it should run automatically, add a Schedule, Webhook or app trigger next to the manual trigger. If manual is intended, say so in the handover.',
    detects: 'Workflows whose triggers are all manual triggers.',
    quiet: 'Workflows with any automatic trigger.',
    run: (ctx) => {
      const bases = ctx.graph.triggers.map((t) => base(ctx.graph.byName.get(t)));
      return bases.length && bases.every((b) => MANUAL_BASES.has(b)) ? hit(ctx.graph.triggers, []) : null;
    },
  },
  {
    id: 'inactive-workflow', severity: 'info', group: 'Running state',
    title: 'Workflow was exported while inactive',
    summary: 'The export says the workflow is switched off.',
    why: 'Imported workflows also start inactive. Webhook URLs do not answer and schedules do not fire until someone activates it.',
    fix: 'After import and credential setup, switch the workflow to Active, then check that the first production run appears in the executions list.',
    detects: 'Exports with "active": false that contain an automatic trigger.',
    quiet: 'Active workflows, exports that do not say, and manual-only workflows.',
    run: (ctx) => {
      if (ctx.wf.active !== false) return null;
      const bases = ctx.graph.triggers.map((t) => base(ctx.graph.byName.get(t)));
      return bases.some((b) => !PASSIVE_TRIGGERS.has(b)) ? hit([], ['"active" is false in the export']) : null;
    },
  },
  {
    id: 'caller-policy-any', severity: 'low', group: 'Running state',
    title: 'Any workflow may call this sub-workflow',
    summary: 'The sub-workflow accepts calls from every workflow on the instance.',
    why: 'On a shared instance another team\'s workflow, or a mistake in one, can run it with any input and use its credentials.',
    fix: 'Under Workflow settings set "This workflow can be called by" to workflows of the same owner or to a list of workflow IDs.',
    detects: 'Workflows with a "When executed by another workflow" trigger and the caller policy "any".',
    quiet: 'Stricter caller policies, and workflows that are not sub-workflows.',
    run: (ctx) => {
      if (str(ctx.wf.settings.callerPolicy) !== 'any') return null;
      const t = ctx.graph.triggers.filter((n) => base(ctx.graph.byName.get(n)) === 'executeWorkflowTrigger');
      return hit(t, t.length ? ['Workflow settings: callerPolicy is "any"'] : []);
    },
  },
];

export const RULE_IDS = RULES.map((r) => r.id);
export const ruleById = (id) => RULES.find((r) => r.id === id);

/**
 * Run every rule. Never throws: a rule that fails is skipped and reported in `errors`.
 * @returns {{findings: Array, counts: {high:number,medium:number,low:number,info:number}, errors: string[]}}
 */
export function runChecks(wf, graph, inventory, hits) {
  const g = graph || buildGraph(wf);
  const ctx = { wf, graph: g, inv: inventory || buildInventory(wf, g), hits: hits || scanWorkflow(wf) };
  const findings = [];
  const errors = [];
  for (const rule of RULES) {
    let res = null;
    try { res = rule.run(ctx); } catch (e) { errors.push(`${rule.id}: ${e && e.message ? e.message : e}`); }
    if (!res) continue;
    findings.push({
      id: rule.id, severity: rule.severity, group: rule.group, title: rule.title, summary: rule.summary, why: rule.why, fix: rule.fix,
      nodes: res.nodes, evidence: res.evidence.slice(0, 25).map((e) => redact(e)), more: Math.max(0, res.evidence.length - 25),
    });
  }
  findings.sort((a, b) => severityRank(a.severity) - severityRank(b.severity));
  const counts = { high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;
  return { findings, counts, errors };
}

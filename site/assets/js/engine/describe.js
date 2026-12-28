// describe: a deterministic plain-English description of every node, built only from
// its type and parameters. No model, no network.
import { isObj, str, asArray, baseType, truncate, humanize, lowerFirst, joinList, show, rlValue, plural, fixBrands } from './util.js';
import { nodeInfo } from './catalog.js';
import { conditionText, outputLabel } from './graph.js';
import { scheduleWords, pollWords } from './schedule.js';
import { redact, withoutSecrets } from './secrets.js';

// ---------- small phrase helpers

const end = (s) => { const t = str(s).trim(); return !t ? '' : /[.!?:]$/.test(t) ? t : t + '.'; };
const sentences = (...parts) => parts.map(end).filter(Boolean).join(' ');
/** (label: value; label: value) from [label, value] pairs, skipping empty values */
function details(pairs, max = 5) {
  const out = [];
  for (const [label, value, raw] of pairs) {
    if (out.length >= max) break;
    const shown = raw ? str(value) : show(value);
    if (shown) out.push(`${label}: ${shown}`);
  }
  return out.length ? ` (${out.join('; ')})` : '';
}
const aAn = (word) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);
const count = (v) => (Array.isArray(v) ? v.length : 0);
/** A quoted, shortened label; closes a code span that the shortening cut open. */
const quoteLabel = (l) => { const t = truncate(l, 50); return `"${t}${(t.match(/`/g) || []).length % 2 ? '`' : ''}"`; };
const lines = (code) => (str(code).trim() ? str(code).trim().split(/\r?\n/).length : 0);
const pick = (p, ...keys) => { for (const k of keys) if (p[k] != null && p[k] !== '') return p[k]; return undefined; };
const opt = (p, key) => (isObj(p.options) ? p.options[key] : undefined) ?? (isObj(p.additionalFields) ? p.additionalFields[key] : undefined);

const VERBS = {
  get: ['Gets', 1], getAll: ['Lists', 2], getMany: ['Lists', 2], list: ['Lists', 2], search: ['Searches for', 2], find: ['Finds', 2],
  read: ['Reads', 2], select: ['Reads', 2], lookup: ['Looks up', 2], query: ['Queries', 2],
  create: ['Creates', 1], insert: ['Inserts', 2], add: ['Adds', 1], append: ['Appends', 2], update: ['Updates', 1], upsert: ['Creates or updates', 1],
  appendOrUpdate: ['Appends or updates', 2], delete: ['Deletes', 1], remove: ['Removes', 1], clear: ['Clears', 1],
  send: ['Sends', 1], post: ['Posts', 1], reply: ['Replies to', 1], upload: ['Uploads', 1], download: ['Downloads', 1],
  copy: ['Copies', 1], move: ['Moves', 1], share: ['Shares', 1], archive: ['Archives', 1], close: ['Closes', 1],
  sendMessage: ['Sends', 1], sendAndWait: ['Sends and waits for a reply to', 1], publish: ['Publishes', 1],
};

/** "Creates a contact", "Lists contacts", 'Runs the "mark as read" operation on a message' */
function action(operation, noun) {
  const o = str(operation);
  const n = noun || 'record';
  const many = /s$/.test(n) ? n : n.endsWith('y') && !/[aeiou]y$/.test(n) ? n.slice(0, -1) + 'ies' : n + 's';
  const v = VERBS[o];
  if (v) return `${v[0]} ${v[1] === 2 ? many : aAn(n)}`;
  if (!o) return `Works with ${many}`;
  return `Runs the "${humanize(o).toLowerCase()}" operation on ${aAn(n)}`;
}

function limitText(p) {
  if (p.returnAll === true) return ' (all of them)';
  if (Number.isFinite(+p.limit) && p.limit !== '') return ` (up to ${+p.limit})`;
  return '';
}

const credName = (type) => fixBrands(humanize(str(type).replace(/(OAuth2?|Api|Credentials?)+$/i, ''))) || 'service';

/** Generic service node: resource + operation + a few key fields. */
function svc(serviceName, cfg = {}) {
  return (node) => {
    const p = node.parameters;
    const resource = str(p.resource) || cfg.resource || '';
    const operation = str(p.operation) || (cfg.operation && (typeof cfg.operation === 'string' ? cfg.operation : cfg.operation[resource])) || '';
    const noun = (cfg.nouns && cfg.nouns[resource]) || (resource ? humanize(resource).toLowerCase() : cfg.noun || 'record');
    const pairs = cfg.fields ? cfg.fields(p, resource, operation) : [];
    return sentences(`${action(operation, noun)} in ${serviceName}${['getAll', 'getMany', 'list', 'search'].includes(operation) ? limitText(p) : ''}${details(pairs)}`);
  };
}

function conditionsText(p) {
  const c = p.conditions;
  if (!isObj(c)) return { text: '', count: 0 };
  // v2: { conditions: [...], combinator }
  if (Array.isArray(c.conditions)) {
    const parts = c.conditions.map(conditionText).filter(Boolean);
    const joiner = str(c.combinator) === 'or' ? ' or ' : ' and ';
    return { text: parts.slice(0, 4).join(joiner) + (parts.length > 4 ? `${joiner}${parts.length - 4} more` : ''), count: parts.length };
  }
  // v1: { string: [...], number: [...], boolean: [...], dateTime: [...] }
  const parts = [];
  for (const k of Object.keys(c)) for (const item of asArray(c[k])) { const t = conditionText(item); if (t) parts.push(t); }
  const joiner = str(p.combineOperation) === 'any' ? ' or ' : ' and ';
  return { text: parts.slice(0, 4).join(joiner) + (parts.length > 4 ? `${joiner}${parts.length - 4} more` : ''), count: parts.length };
}

function httpAuthText(p, node) {
  const a = str(p.authentication);
  const credTypes = Object.keys(node.credentials || {});
  if (a === 'predefinedCredentialType') return `It signs in with the saved ${credName(str(p.nodeCredentialType) || credTypes[0] || 'service')} credential`;
  if (a === 'genericCredentialType') {
    const g = str(p.genericAuthType);
    const names = { httpBasicAuth: 'Basic Auth', httpHeaderAuth: 'a header', httpQueryAuth: 'a query parameter', httpDigestAuth: 'Digest Auth', oAuth1Api: 'OAuth1', oAuth2Api: 'OAuth2', httpBearerAuth: 'a bearer token', httpCustomAuth: 'custom auth' };
    return `It signs in with a saved credential (${names[g] || humanize(g) || 'generic'})`;
  }
  if (a && a !== 'none') return `It signs in with a saved credential (${humanize(a)})`;
  if (credTypes.length) return `It signs in with the saved ${credName(credTypes[0])} credential`;
  return 'It sends no saved credential';
}

function modelOf(p) {
  const m = rlValue(pick(p, 'model', 'modelId', 'modelName')) || '';
  return m.startsWith('=') ? `set by ${show(m)}` : m;
}

function attached(ctx, node, type) {
  if (!ctx || !ctx.graph) return [];
  return (ctx.graph.attachments.get(node.name) || []).filter((a) => !type || a.type === type).map((a) => a.name);
}
function rootsOf(ctx, node) {
  if (!ctx || !ctx.graph) return [];
  return ctx.graph.attachedTo.get(node.name) || [];
}
const forRoot = (ctx, node) => { const r = rootsOf(ctx, node); return r.length ? ` for "${r[0]}"` : ''; };

function aiParts(ctx, node) {
  if (!ctx || !ctx.graph) return '';
  const g = ctx.graph;
  const bits = [];
  const models = attached(ctx, node, 'ai_languageModel');
  if (models.length) {
    const m = models.map((name) => { const n = g.byName.get(name); const id = n ? modelOf(n.parameters) : ''; return id ? `${id} ("${name}")` : `"${name}"`; });
    bits.push(`It uses the model ${joinList(m)}`);
  }
  const tools = attached(ctx, node, 'ai_tool');
  if (tools.length) bits.push(`It can call ${plural(tools.length, 'tool')}: ${joinList(tools.slice(0, 8).map((t) => `"${t}"`))}${tools.length > 8 ? ` and ${tools.length - 8} more` : ''}`);
  const mem = attached(ctx, node, 'ai_memory');
  if (mem.length) bits.push(`Conversation memory comes from "${mem[0]}"`);
  const parser = attached(ctx, node, 'ai_outputParser');
  if (parser.length) bits.push(`Its answer is shaped by "${parser[0]}"`);
  const retr = [...attached(ctx, node, 'ai_retriever'), ...attached(ctx, node, 'ai_vectorStore')];
  if (retr.length) bits.push(`It looks up context through "${retr[0]}"`);
  return bits.map(end).join(' ');
}

function promptOf(p) {
  if (str(p.promptType) === 'auto' || (p.promptType == null && p.text == null && p.prompt == null)) return '';
  return pick(p, 'text', 'prompt', 'input') ?? '';
}

function webhookAuth(a) {
  return { basicAuth: 'Callers must send a username and password (Basic Auth)', headerAuth: 'Callers must send a secret header', jwtAuth: 'Callers must send a valid JWT', n8nUserAuth: 'Only signed-in n8n users can use it' }[a]
    || 'No authentication is required to call it';
}

function vectorStore(serviceName, indexKeys) {
  return (node, ctx) => {
    const p = node.parameters;
    const mode = str(p.mode) || 'retrieve';
    const where = pick(p, ...indexKeys);
    const loc = where ? ` (${show(where)})` : '';
    const emb = attached(ctx, node, 'ai_embedding');
    const tail = emb.length ? ` Embeddings come from "${emb[0]}".` : '';
    if (mode === 'insert') return `Stores the incoming documents as vectors in ${serviceName}${loc}.${tail}`;
    if (mode === 'load') return `Searches ${serviceName}${loc} for the entries most similar to ${show(p.prompt) || 'the query'}${Number.isFinite(+p.topK) ? ` and returns the top ${+p.topK}` : ''}.${tail}`;
    if (mode === 'update') return `Updates a stored document in ${serviceName}${loc}.${tail}`;
    if (mode === 'retrieve-as-tool') return `Gives the agent a search tool${str(p.toolName) ? ` named "${str(p.toolName)}"` : ''} over ${serviceName}${loc}.${tail}`;
    return `Provides ${serviceName}${loc} as a knowledge source${forRoot(ctx, node)}.${tail}`;
  };
}

function chatModel(serviceName) {
  return (node, ctx) => {
    const p = node.parameters;
    const m = modelOf(p);
    const o = isObj(p.options) ? p.options : {};
    const max = pick(o, 'maxTokens', 'maxOutputTokens', 'maxTokensToSample', 'numPredict');
    const bits = [];
    if (o.temperature != null && o.temperature !== '') bits.push(`temperature ${o.temperature}`);
    if (max != null && max !== '') bits.push(`at most ${max} output tokens`);
    return `Provides the ${serviceName} model${m ? ` ${m}` : ''}${forRoot(ctx, node)}${bits.length ? `, with ${bits.join(' and ')}` : ''}.`;
  };
}
function embeddings(serviceName) {
  return (node, ctx) => `Turns text into embedding vectors with ${serviceName}${modelOf(node.parameters) ? ` (${modelOf(node.parameters)})` : ''}${forRoot(ctx, node)}.`;
}
function memory(kind, extra) {
  return (node, ctx) => {
    const p = node.parameters;
    const k = Number.isFinite(+p.contextWindowLength) ? +p.contextWindowLength : null;
    return `Keeps the conversation history${forRoot(ctx, node)} ${kind}${k ? `, remembering the last ${k === 1 ? 'exchange' : `${k} exchanges`}` : ''}${extra ? extra(p) : ''}.`;
  };
}

// ---------- specific describers (one entry per node type)

const D = {
  // ----- triggers
  webhook(node) {
    const p = node.parameters;
    const methods = asArray(p.httpMethod).map(str).filter(Boolean);
    const method = methods.length ? joinList(methods, 'or') : 'GET';
    const mode = str(p.responseMode) || 'onReceived';
    const resp = { onReceived: 'It answers straight away, before the workflow has finished', lastNode: 'It answers with the output of the last node once the workflow has finished', responseNode: 'The answer is sent by a Respond to Webhook node later in the flow', streaming: 'The answer is streamed back while the workflow runs' }[mode] || '';
    return sentences(`Starts the workflow when an HTTP ${method} request arrives at the path \`/${str(p.path).replace(/^\//, '') || '(not set)'}\``, webhookAuth(str(p.authentication)), resp);
  },
  scheduleTrigger(node) { return `Starts the workflow on a schedule: ${scheduleWords(node).join('; and ')}.`; },
  cron(node) { return `Starts the workflow on a schedule: ${scheduleWords(node).join('; and ')}. (Legacy Cron node.)`; },
  interval(node) { return `Starts the workflow ${scheduleWords(node)[0]}. (Legacy Interval node.)`; },
  manualTrigger() { return 'Starts the workflow when someone clicks "Execute workflow" in the editor. It does not run on its own.'; },
  start() { return 'Starts the workflow when it is run by hand in the editor (legacy Start node). It does not run on its own.'; },
  formTrigger(node) {
    const p = node.parameters;
    const fields = isObj(p.formFields) ? asArray(p.formFields.values).map((f) => str(f && f.fieldLabel)).filter(Boolean) : [];
    return sentences(
      `Starts the workflow when someone submits the n8n form${str(p.formTitle) ? ` "${truncate(p.formTitle, 60)}"` : ''}`,
      fields.length ? `The form asks for: ${joinList(fields.slice(0, 8))}${fields.length > 8 ? ` and ${fields.length - 8} more` : ''}` : '',
      str(p.authentication) === 'basicAuth' ? 'The form is protected with a username and password' : 'Anyone with the link can submit it',
    );
  },
  chatTrigger(node) {
    const p = node.parameters;
    const pub = p.public === true;
    const auth = str(p.authentication) || 'none';
    return sentences(
      'Starts the workflow each time a chat message arrives',
      pub ? `The chat is published (${str(p.mode) === 'webhook' ? 'embedded chat endpoint' : 'hosted chat page'})` : 'The chat is only available inside the n8n editor',
      pub ? (auth === 'none' ? 'Anyone with the link can send messages' : webhookAuth(auth)) : '',
    );
  },
  manualChatTrigger() { return 'Starts the workflow when a message is typed into the test chat in the editor.'; },
  errorTrigger() { return 'Starts this workflow when another workflow fails and hands over the error details. It is the entry point of an error handler.'; },
  executeWorkflowTrigger(node) {
    const p = node.parameters;
    const inputs = isObj(p.workflowInputs) ? asArray(p.workflowInputs.values).map((v) => str(v && v.name)).filter(Boolean) : [];
    return sentences('Starts when another workflow calls this one as a sub-workflow', inputs.length ? `It expects these inputs: ${joinList(inputs.slice(0, 10))}` : '');
  },
  emailReadImap(node) {
    const p = node.parameters;
    return sentences(`Starts the workflow when a new email arrives in the IMAP mailbox folder "${str(p.mailbox) || 'INBOX'}"`, str(p.postProcessAction) === 'nothing' ? 'Emails are left unread' : 'Emails are marked as read afterwards', p.downloadAttachments === true ? 'Attachments are downloaded' : '');
  },
  rssFeedReadTrigger(node) { const w = pollWords(node.parameters); return `Starts the workflow when a new item appears in the RSS feed ${show(node.parameters.feedUrl) || '(not set)'}${w.length ? `, checked ${w.join(' and ')}` : ''}.`; },
  localFileTrigger(node) { const p = node.parameters; return `Starts the workflow when files change on the n8n server's disk${details([['path', pick(p, 'path')], ['events', asArray(p.events).join(', '), true]])}.`; },
  mcpTrigger(node) { return `Exposes the attached tools as an MCP server at the path \`/${str(node.parameters.path) || '(not set)'}\`, so outside AI clients can call them. ${webhookAuth(str(node.parameters.authentication))}.`; },
  gmailTrigger(node) {
    const p = node.parameters; const f = isObj(p.filters) ? p.filters : {}; const w = pollWords(p);
    return sentences(`Starts the workflow when a new email arrives in Gmail${details([['search', f.q], ['sender', f.sender], ['labels', count(f.labelIds) ? `${count(f.labelIds)} selected` : '', true]])}`, w.length ? `It checks ${w.join(' and ')}` : '');
  },
  slackTrigger(node) { const p = node.parameters; const ev = asArray(p.trigger).map((e) => lowerFirst(humanize(str(e)))); return `Starts the workflow on Slack events${ev.length ? `: ${joinList(ev)}` : ''}${details([['channel', p.channelId]])}.`; },
  telegramTrigger(node) { const u = asArray(node.parameters.updates).map(str).filter(Boolean); return `Starts the workflow when the Telegram bot receives ${u.length && !u.includes('*') ? joinList(u.map((x) => lowerFirst(humanize(x)))) + ' updates' : 'any update'}.`; },
  googleSheetsTrigger(node) { const p = node.parameters; const ev = { rowAdded: 'a row is added', rowUpdate: 'a row is updated', anyUpdate: 'a row is added or updated' }[str(p.event)] || 'the sheet changes'; return `Starts the workflow when ${ev} in Google Sheets${details([['document', p.documentId], ['sheet', p.sheetName]])}.`; },
  googleDriveTrigger(node) { const p = node.parameters; return `Starts the workflow when ${lowerFirst(humanize(str(p.event) || 'a change'))} happens in Google Drive${details([['folder', p.folderToWatch], ['file', p.fileToWatch]])}.`; },
  googleCalendarTrigger(node) { const p = node.parameters; return `Starts the workflow on Google Calendar events (${lowerFirst(humanize(str(p.triggerOn) || 'event created'))})${details([['calendar', p.calendarId]])}.`; },
  airtableTrigger(node) { const p = node.parameters; return `Starts the workflow when records change in Airtable${details([['base', p.baseId], ['table', p.tableId], ['watched field', p.triggerField]])}.`; },
  notionTrigger(node) { const p = node.parameters; return `Starts the workflow when ${str(p.event) === 'pagedUpdatedInDatabase' ? 'a page is updated' : 'a page is added'} in a Notion database${details([['database', p.databaseId]])}.`; },
  postgresTrigger(node) { const p = node.parameters; return `Starts the workflow when rows change in a Postgres table${details([['table', p.tableName], ['channel', p.channelName], ['events', p.firesOn]])}.`; },
  stripeTrigger(node) { const ev = asArray(node.parameters.events).map(str); return `Starts the workflow when Stripe sends a webhook event${ev.length ? ` (${ev.includes('*') ? 'all events' : joinList(ev.slice(0, 6))}${ev.length > 6 ? ` and ${ev.length - 6} more` : ''})` : ''}.`; },
  hubspotTrigger(node) { const ev = isObj(node.parameters.eventsUi) ? asArray(node.parameters.eventsUi.eventValues).map((e) => str(e && e.name)).filter(Boolean) : []; return `Starts the workflow when HubSpot reports a change${ev.length ? ` (${joinList(ev.slice(0, 6))})` : ''}.`; },
  shopifyTrigger(node) { return `Starts the workflow when Shopify reports the event ${show(node.parameters.topic) || '(not set)'}.`; },
  whatsAppTrigger(node) { const u = asArray(node.parameters.updates).map(str); return `Starts the workflow when the WhatsApp Business number receives ${u.length ? joinList(u) : 'a message'}.`; },
  wooCommerceTrigger(node) { return `Starts the workflow when WooCommerce reports the event ${show(node.parameters.event) || '(not set)'}.`; },
  githubTrigger(node) { const p = node.parameters; const ev = asArray(p.events).map(str); return `Starts the workflow on GitHub events${ev.length ? ` (${joinList(ev.slice(0, 6))})` : ''}${details([['owner', p.owner], ['repository', p.repository]])}.`; },
  jiraTrigger(node) { const ev = asArray(node.parameters.events).map(str); return `Starts the workflow on Jira events${ev.length ? ` (${joinList(ev.slice(0, 6))})` : ''}.`; },
  typeformTrigger(node) { return `Starts the workflow when someone submits the Typeform form ${show(node.parameters.formId) || '(not set)'}.`; },
  calendlyTrigger(node) { const ev = asArray(node.parameters.events).map(str); return `Starts the workflow on Calendly events${ev.length ? ` (${joinList(ev)})` : ''}.`; },
  microsoftOutlookTrigger(node) { const w = pollWords(node.parameters); return `Starts the workflow when a new email arrives in Microsoft Outlook${w.length ? `, checked ${w.join(' and ')}` : ''}.`; },

  // ----- core actions and logic
  httpRequest(node) {
    const p = node.parameters;
    const method = str(pick(p, 'method', 'requestMethod')) || 'GET';
    const o = isObj(p.options) ? p.options : {};
    const extras = [];
    if (p.sendBody === true || p.jsonParameters === true || p.bodyParametersUi || p.bodyParametersJson) extras.push(`a ${str(p.contentType) === 'multipart-form-data' ? 'form-data' : str(p.contentType) === 'form-urlencoded' ? 'form' : str(p.contentType) === 'binaryData' ? 'file' : str(p.contentType) === 'raw' && !/json/i.test(str(p.rawContentType)) ? 'raw' : 'JSON'} body`);
    if (p.sendQuery === true) extras.push('query parameters');
    if (p.sendHeaders === true) extras.push('custom headers');
    const tail = [];
    if (isObj(o.pagination) && isObj(o.pagination.pagination) && str(o.pagination.pagination.paginationMode) !== 'off') tail.push('It follows pagination to fetch every page');
    if (isObj(o.batching) && isObj(o.batching.batch)) tail.push(`Requests are sent in batches of ${o.batching.batch.batchSize ?? 50}`);
    if (Number.isFinite(+o.timeout) && o.timeout !== '') tail.push(`It gives up after ${+o.timeout >= 1000 ? `${+(+o.timeout / 1000).toFixed(1)} seconds` : `${+o.timeout} ms`}`);
    if (o.allowUnauthorizedCerts === true) tail.push('TLS certificate errors are ignored');
    return sentences(`Sends a ${method} request to ${show(p.url, 90) || 'a URL that is not set'}${extras.length ? ` with ${joinList(extras)}` : ''}`, httpAuthText(p, node), ...tail);
  },
  graphql(node) { const p = node.parameters; return sentences(`Sends a GraphQL ${/^\s*mutation/i.test(str(p.query)) ? 'mutation' : 'query'} to ${show(p.endpoint, 90) || 'an endpoint that is not set'}`, httpAuthText(p, node)); },
  set(node) {
    const p = node.parameters;
    if (str(p.mode) === 'raw') return 'Replaces the item with a JSON object written by hand in the node.';
    let names = [];
    if (isObj(p.assignments) && Array.isArray(p.assignments.assignments)) names = p.assignments.assignments.map((a) => str(a && a.name));
    else if (isObj(p.fields) && Array.isArray(p.fields.values)) names = p.fields.values.map((a) => str(a && a.name));
    else if (isObj(p.values)) for (const k of Object.keys(p.values)) for (const a of asArray(p.values[k])) names.push(str(a && a.name));
    names = names.filter(Boolean);
    // from 3.3 on, say nothing about the other fields when the export does not carry the toggle
    const unsaid = node.typeVersion >= 3.3 && p.includeOtherFields === undefined && p.include === undefined;
    const keepOnly = p.keepOnlySet === true || p.includeOtherFields === false || str(p.include) === 'none';
    if (!names.length) return 'Passes items through without setting any fields (no fields are configured).';
    return sentences(`Sets ${plural(names.length, 'field')}: ${names.length > 8 ? `${names.slice(0, 8).map((n) => `\`${truncate(n, 40)}\``).join(', ')} and ${names.length - 8} more` : joinList(names.map((n) => `\`${truncate(n, 40)}\``))}`, ...(unsaid ? [] : [keepOnly ? 'All other fields are dropped' : 'Other fields are kept']));
  },
  if(node) {
    const c = conditionsText(node.parameters);
    return sentences(c.text ? `Checks whether ${c.text}` : 'Checks a condition', 'Items that pass go to the "true" output, the rest to "false"');
  },
  switch(node, ctx) {
    const p = node.parameters;
    if (str(p.mode) === 'expression') return `Sends each item to the output number calculated by ${show(p.output) || 'an expression'}.`;
    const rules = isObj(p.rules) ? (Array.isArray(p.rules.values) ? p.rules.values : asArray(p.rules.rules)) : [];
    const labels = rules.map((_, i) => outputLabel(node, i, rules.length)).filter(Boolean);
    const fb = str(opt(p, 'fallbackOutput') ?? p.fallbackOutput);
    return sentences(
      `${rules.length > 1 ? `Routes each item to one of ${plural(rules.length, 'output')} by rule` : rules.length === 1 ? 'Sends on only the items that match its one rule' : 'Routes each item to an output chosen by the rules set in the node'}${labels.length ? `: ${joinList(labels.slice(0, 6).map(quoteLabel))}${labels.length > 6 ? ` and ${labels.length - 6} more` : ''}` : ''}`,
      fb && fb !== 'none' && fb !== '-1' ? 'Items that match no rule go to a fallback output' : 'Items that match no rule are dropped',
    );
  },
  filter(node) { const c = conditionsText(node.parameters); return sentences(c.text ? `Keeps only the items where ${c.text}` : 'Keeps only the items that pass its condition', 'Everything else is dropped'); },
  merge(node) {
    const p = node.parameters; const mode = str(p.mode) || 'append';
    const by = str(pick(p, 'combineBy', 'combinationMode', 'joinMode'));
    if (mode === 'append') return 'Combines the items from its inputs into one list, one after the other.';
    if (mode === 'chooseBranch' || mode === 'passThrough') return 'Waits for all inputs, then passes on the items of one chosen input only.';
    if (mode === 'combineBySql') return 'Combines its inputs with a SQL query written in the node.';
    if (mode === 'wait') return 'Waits until both inputs have arrived before the flow continues.';
    if (mode === 'combine' || mode.startsWith('merge') || mode === 'multiplex' || mode.endsWith('KeyMatches')) {
      if (by === 'combineByPosition' || by === 'mergeByPosition' || mode === 'mergeByIndex') return 'Joins the items of its inputs pair by pair, by their position in the list.';
      if (by === 'combineAll' || by === 'multiplex' || mode === 'multiplex') return 'Builds every possible combination of the items from its inputs.';
      const f = isObj(p.mergeByFields) ? asArray(p.mergeByFields.values).map((v) => str(v && v.field1)).filter(Boolean) : [str(p.fieldsToMatchString), str(p.propertyName1)].filter(Boolean);
      const fields = f.length ? `the field${f.length > 1 ? 's' : ''} ${joinList(f.map((x) => `\`${x}\``))}` : 'the fields chosen in the node';
      if (mode === 'removeKeyMatches' || str(p.joinMode) === 'keepNonMatches') return `Keeps only the items that have no match in the other input, comparing ${fields}.`;
      if (mode === 'keepKeyMatches') return `Keeps only the items of the first input that have a match in the second input, comparing ${fields}.`;
      return `Joins the items of its inputs where ${fields} match${f.length === 1 ? 'es' : ''}.`;
    }
    return `Combines its inputs (mode: ${lowerFirst(humanize(mode))}).`;
  },
  compareDatasets(node) { const p = node.parameters; const f = isObj(p.mergeByFields) ? asArray(p.mergeByFields.values).map((v) => str(v && v.field1)).filter(Boolean) : []; return `Compares two lists${f.length ? ` by ${joinList(f.map((x) => `\`${x}\``))}` : ''} and sorts items into four outputs: only in A, same, different, only in B.`; },
  code(node) {
    const p = node.parameters; const py = /python/i.test(str(p.language));
    const src = py ? str(p.pythonCode) : str(p.jsCode);
    const first = src.split(/\r?\n/).map((l) => l.trim()).find((l) => /^(\/\/|#|\/\*)/.test(l));
    const hint = first ? first.replace(/^(\/\/+|#+|\/\*+)\s*/, '').replace(/\*\/\s*$/, '').trim() : '';
    return sentences(`Runs custom ${py ? 'Python' : 'JavaScript'} (${plural(lines(src), 'line')}) ${str(p.mode) === 'runOnceForEachItem' ? 'once for each item' : 'once for all items together'}`, hint ? `Its first comment reads: "${truncate(hint, 90)}"` : '');
  },
  function(node) { return `Runs custom JavaScript (${plural(lines(node.parameters.functionCode), 'line')}) over all items. This is the legacy Function node, replaced by the Code node.`; },
  functionItem(node) { return `Runs custom JavaScript (${plural(lines(node.parameters.functionCode), 'line')}) once per item. This is the legacy Function Item node, replaced by the Code node.`; },
  splitInBatches(node) { const p = node.parameters; const size = Number.isFinite(+p.batchSize) ? +p.batchSize : node.typeVersion >= 3 ? 1 : 10; return `Loops over the incoming items ${typeof p.batchSize === 'string' && p.batchSize.startsWith('=') ? `in batches whose size is set by ${show(p.batchSize)}` : size === 1 ? 'one at a time' : `in batches of ${size}`}. Each batch runs through the loop branch; when nothing is left, the flow carries on from the "done" output.`; },
  wait(node) {
    const p = node.parameters; const resume = str(p.resume) || 'timeInterval';
    if (resume === 'webhook') return sentences('Pauses the workflow until a webhook call resumes it', p.limitWaitTime === true ? 'A time limit is set' : 'No time limit is set');
    if (resume === 'form') return sentences('Pauses the workflow until someone submits a form', p.limitWaitTime === true ? 'A time limit is set' : 'No time limit is set');
    if (resume === 'specificTime') return `Pauses the workflow until ${show(p.dateTime) || 'a set date and time'}.`;
    const amount = p.amount ?? 1; const unit = str(p.unit) || (node.typeVersion >= 1.1 ? 'seconds' : 'hours');
    return `Pauses the workflow for ${typeof amount === 'string' && amount.startsWith('=') ? `a number of ${unit} set by ${show(amount)}` : `${amount} ${+amount === 1 ? unit.replace(/s$/, '') : unit}`}.`;
  },
  executeWorkflow(node) {
    const p = node.parameters; const src = str(p.source) || 'database';
    const w = show(p.workflowId);
    const target = src === 'database' ? (!w ? 'a sub-workflow (none is selected)' : `the sub-workflow ${/^the /.test(w) ? 'chosen by ' : ''}${w}`) : src === 'localFile' ? `the sub-workflow in the file ${show(p.workflowPath)}` : src === 'url' ? `the sub-workflow at ${show(p.workflowUrl)}` : 'a sub-workflow defined inside this node';
    const wait = opt(p, 'waitForSubWorkflow');
    return sentences(`Calls ${target}${str(p.mode) === 'each' ? ' once for each item' : ''}`, wait === false ? 'It does not wait for the sub-workflow to finish' : 'It waits for the sub-workflow and continues with its result');
  },
  respondToWebhook(node) {
    const p = node.parameters; const w = str(p.respondWith) || 'firstIncomingItem';
    const what = { firstIncomingItem: 'the first incoming item as JSON', allIncomingItems: 'all incoming items as JSON', json: 'a JSON body defined in the node', text: 'a text body defined in the node', noData: 'an empty body', redirect: `a redirect to ${show(p.redirectURL) || 'a URL'}`, binary: 'a file', jwt: 'a signed JWT' }[w] || lowerFirst(humanize(w));
    const code = opt(p, 'responseCode');
    return `Sends the HTTP response back to whoever called the webhook: ${what}${code ? `, with status code ${code}` : ''}.`;
  },
  stopAndError(node) { const p = node.parameters; return `Stops the workflow here and marks the run as failed${str(p.errorType) === 'errorObject' ? ' with a custom error object' : str(p.errorMessage) ? ` with the message ${show(p.errorMessage)}` : ''}.`; },
  noOp() { return 'Does nothing. It is a placeholder that makes the flow easier to read or gives branches a common end point.'; },
  form(node) { const p = node.parameters; return str(p.operation) === 'completion' ? 'Shows the final screen of the n8n form to the person who filled it in.' : 'Shows the next page of the n8n form and waits for it to be submitted.'; },
  executionData(node) { return 'Saves chosen values on the execution so runs can be searched and filtered later.'; },
  dateTime(node) {
    const p = node.parameters; const o = str(p.operation) || str(p.action) || 'format';
    const map = { getCurrentDate: 'Gets the current date and time', addToDate: `Adds ${p.duration ?? ''} ${str(p.timeUnit)} to a date`.replace(/\s+/g, ' '), subtractFromDate: `Subtracts ${p.duration ?? ''} ${str(p.timeUnit)} from a date`.replace(/\s+/g, ' '), formatDate: `Reformats a date${str(p.format) ? ` as ${show(str(p.format) === 'custom' ? p.customFormat : p.format)}` : ''}`, roundDate: 'Rounds a date', getTimeBetweenDates: 'Calculates the time between two dates', extractDate: `Extracts the ${str(p.part) || 'part'} from a date`, format: `Reformats a date${str(p.toFormat) ? ` as ${show(p.toFormat)}` : ''}`, calculate: `${str(p.operation) === 'subtract' ? 'Subtracts' : 'Adds'} ${p.duration ?? ''} ${str(p.timeUnit)} ${str(p.operation) === 'subtract' ? 'from' : 'to'} a date`.replace(/\s+/g, ' ') };
    return sentences(map[o] || `Works with dates (${lowerFirst(humanize(o))})`, str(p.outputFieldName) ? `The result is stored in \`${str(p.outputFieldName)}\`` : '');
  },
  crypto(node) {
    const p = node.parameters; const a = str(p.action) || 'hash';
    if (a === 'hash') return `Calculates a ${str(p.type) || 'MD5'} hash of ${show(p.value) || 'a value'}.`;
    if (a === 'hmac') return `Calculates a ${str(p.type) || 'MD5'} HMAC signature of ${show(p.value) || 'a value'} with a secret key.`;
    if (a === 'sign') return `Signs ${show(p.value) || 'a value'} with a private key (${str(p.algorithm) || 'RSA'}).`;
    if (a === 'generate') return `Generates a random ${str(p.encodingType) || 'value'} string.`;
    return `Runs a cryptographic operation (${lowerFirst(humanize(a))}).`;
  },
  html(node) {
    const p = node.parameters; const o = str(p.operation) || 'generateHtmlTemplate';
    if (o === 'extractHtmlContent') { const keys = isObj(p.extractionValues) ? asArray(p.extractionValues.values).map((v) => str(v && v.key)).filter(Boolean) : []; return `Pulls values out of HTML with CSS selectors${keys.length ? `: ${joinList(keys.slice(0, 8).map((k) => `\`${k}\``))}` : ''}.`; }
    if (o === 'convertToHtmlTable') return 'Turns the incoming items into an HTML table.';
    return `Builds an HTML document from a template written in the node (${plural(lines(p.html), 'line')}).`;
  },
  htmlExtract(node) { const p = node.parameters; const keys = isObj(p.extractionValues) ? asArray(p.extractionValues.values).map((v) => str(v && v.key)).filter(Boolean) : []; return `Pulls values out of HTML with CSS selectors${keys.length ? `: ${joinList(keys.slice(0, 8).map((k) => `\`${k}\``))}` : ''}. (Legacy HTML Extract node.)`; },
  markdown(node) { return str(node.parameters.mode) === 'htmlToMarkdown' ? 'Converts HTML to Markdown.' : 'Converts Markdown to HTML.'; },
  xml(node) { return str(node.parameters.mode) === 'jsonToxml' ? 'Converts JSON to XML.' : 'Converts XML to JSON.'; },
  splitOut(node) { return `Splits the list in ${show(node.parameters.fieldToSplitOut) || 'a field'} into one item per entry.`; },
  aggregate(node) { const p = node.parameters; if (str(p.aggregate) === 'aggregateAllItemData') return `Collects all incoming items into a single item, as a list in \`${str(p.destinationFieldName) || 'data'}\`.`; const f = isObj(p.fieldsToAggregate) ? asArray(p.fieldsToAggregate.fieldToAggregate).map((x) => str(x && x.fieldToAggregate)).filter(Boolean) : []; return `Collects ${f.length ? `the field${f.length > 1 ? 's' : ''} ${joinList(f.map((x) => `\`${x}\``))}` : 'chosen fields'} from all items into one item.`; },
  limit(node) { const p = node.parameters; const n = p.maxItems ?? 1; return `Keeps only the ${str(p.keep) === 'lastItems' ? 'last' : 'first'} ${typeof n === 'string' && n.startsWith('=') ? `items, up to the number set by ${show(n)},` : +n === 1 ? 'item' : `${n} items`} and drops the rest.`; },
  sort(node) { const p = node.parameters; if (str(p.type) === 'random') return 'Shuffles the items into a random order.'; if (str(p.type) === 'code') return 'Sorts the items with custom code.'; const f = isObj(p.sortFieldsUi) ? asArray(p.sortFieldsUi.sortField).map((x) => `\`${str(x && x.fieldName)}\`${str(x && x.order) === 'descending' ? ' (descending)' : ''}`) : []; return `Sorts the items${f.length ? ` by ${joinList(f)}` : ''}.`; },
  removeDuplicates(node) { const p = node.parameters; return `Removes duplicate items${str(p.compare) === 'selectedFields' ? `, comparing ${show(p.fieldsToCompare) || 'selected fields'}` : ', comparing all fields'}.`; },
  summarize(node) { const p = node.parameters; const f = isObj(p.fieldsToSummarize) ? asArray(p.fieldsToSummarize.values).map((x) => `${str(x && x.aggregation) || 'count'} of \`${str(x && x.field)}\``) : []; return `Summarises the items like a pivot table${f.length ? `: ${joinList(f.slice(0, 5))}` : ''}${str(p.fieldsToSplitBy) ? `, grouped by \`${str(p.fieldsToSplitBy)}\`` : ''}.`; },
  itemLists(node) { const o = str(node.parameters.operation) || 'splitOutItems'; const map = { splitOutItems: 'Splits a list field into one item per entry', aggregateItems: 'Collects fields from all items into one item', removeDuplicates: 'Removes duplicate items', sort: 'Sorts the items', limit: 'Keeps only the first items', summarize: 'Summarises the items like a pivot table', concatenateItems: 'Collects fields from all items into one item' }; return `${map[o] || 'Reshapes the list of items'}. (Legacy Item Lists node.)`; },
  renameKeys(node) { const k = isObj(node.parameters.keys) ? asArray(node.parameters.keys.key) : []; return `Renames ${plural(k.length, 'field')}${k.length ? `: ${joinList(k.slice(0, 5).map((x) => `\`${str(x && x.currentKey)}\` to \`${str(x && x.newKey)}\``))}` : ''}.`; },
  extractFromFile(node) { const o = str(node.parameters.operation) || 'csv'; return `Reads the contents of an attached ${{ csv: 'CSV', xlsx: 'Excel', xls: 'Excel', pdf: 'PDF', fromJson: 'JSON', text: 'text', html: 'HTML', ods: 'ODS', rtf: 'RTF', xml: 'XML', fromIcs: 'calendar (ICS)', binaryToPropery: 'binary' }[o] || o} file and turns it into items.`; },
  convertToFile(node) { const o = str(node.parameters.operation) || 'csv'; return `Turns the incoming items into ${aAn({ csv: 'CSV', xlsx: 'Excel', xls: 'Excel', toJson: 'JSON', toText: 'text', html: 'HTML', ods: 'ODS', rtf: 'RTF', iCal: 'calendar (ICS)', toBinary: 'binary' }[o] || o)} file.`; },
  spreadsheetFile(node) { const p = node.parameters; return str(p.operation) === 'toFile' ? `Writes the items into a spreadsheet file (${str(p.fileFormat) || 'xls'}).` : 'Reads rows from an attached spreadsheet file.'; },
  readWriteFile(node) { const p = node.parameters; return str(p.operation) === 'write' ? `Writes a file to the n8n server's disk at ${show(p.fileName) || 'a path set in the node'}.` : `Reads files from the n8n server's disk matching ${show(p.fileSelector) || 'a path set in the node'}.`; },
  readBinaryFile(node) { return `Reads the file ${show(node.parameters.filePath) || '(path not set)'} from the n8n server's disk.`; },
  readBinaryFiles(node) { return `Reads the files matching ${show(node.parameters.fileSelector) || '(pattern not set)'} from the n8n server's disk.`; },
  writeBinaryFile(node) { return `Writes a file to ${show(node.parameters.fileName) || '(path not set)'} on the n8n server's disk.`; },
  moveBinaryData(node) { return str(node.parameters.mode) === 'jsonToBinary' ? 'Converts JSON data into a file attachment.' : 'Converts a file attachment into JSON data.'; },
  compression(node) { return str(node.parameters.operation) === 'compress' ? `Compresses files into a ${str(node.parameters.outputFormat) || 'zip'} archive.` : 'Unpacks a compressed archive into its files.'; },
  editImage(node) { return `Edits an image (${lowerFirst(humanize(str(node.parameters.operation) || 'edit'))}).`; },
  executeCommand(node) { return `Runs the shell command \`${truncate(str(node.parameters.command).replace(/^=/, ''), 90) || '(not set)'}\` on the n8n server itself.`; },
  ssh(node) {
    const p = node.parameters;
    if (str(p.resource) === 'file') return `${str(p.operation) === 'upload' ? 'Uploads a file to' : 'Downloads a file from'} a remote server over SSH${details([['path', p.path]])}.`;
    return `Runs the shell command \`${truncate(str(p.command).replace(/^=/, ''), 90) || '(not set)'}\` on a remote server over SSH${details([['in', p.cwd]])}.`;
  },
  rssFeedRead(node) { return `Reads the RSS feed at ${show(node.parameters.url, 90) || '(URL not set)'} and returns its entries.`; },
  ftp(node) { const p = node.parameters; return `${{ download: 'Downloads a file from', upload: 'Uploads a file to', list: 'Lists files on', delete: 'Deletes a file on', rename: 'Renames a file on' }[str(p.operation) || 'download'] || 'Works with files on'} an ${str(p.protocol) === 'sftp' ? 'SFTP' : 'FTP'} server${details([['path', p.path]])}.`; },
  emailSend(node) { const p = node.parameters; return `Sends an email through an SMTP server${details([['from', p.fromEmail], ['to', p.toEmail], ['subject', p.subject]])}.`; },
  n8n: svc('this n8n instance (n8n API)', { nouns: { workflow: 'workflow', execution: 'execution', credential: 'credential', audit: 'security audit' }, fields: (p) => [['workflow', p.workflowId]] }),
  dataTable: svc('an n8n data table', { noun: 'row', resource: 'row', fields: (p) => [['table', p.dataTableId]] }),

  // ----- communication
  gmail: svc('Gmail', { resource: 'message', operation: 'send', nouns: { message: 'email', draft: 'draft', label: 'label', thread: 'thread' }, fields: (p) => [['to', pick(p, 'sendTo', 'toList')], ['subject', p.subject], ['message ID', p.messageId], ['search', isObj(p.filters) ? p.filters.q : '']] }),
  slack: svc('Slack', { resource: 'message', operation: 'post', nouns: { message: 'message', channel: 'channel', file: 'file', reaction: 'reaction', star: 'star', user: 'user', userGroup: 'user group' }, fields: (p) => [['channel', pick(p, 'channelId', 'channel')], ['user', p.user], ['text', p.text]] }),
  telegram(node) {
    const p = node.parameters; const o = str(p.operation) || 'sendMessage'; const r = str(p.resource) || 'message';
    const what = { sendMessage: 'Sends a text message', sendPhoto: 'Sends a photo', sendDocument: 'Sends a file', sendAudio: 'Sends an audio file', sendVideo: 'Sends a video', sendChatAction: 'Shows a "typing" style status', editMessageText: 'Edits a sent message', deleteMessage: 'Deletes a message', sendAndWait: 'Sends a message and waits for the reply', sendMediaGroup: 'Sends a group of media', sendLocation: 'Sends a location', sendSticker: 'Sends a sticker', sendAnimation: 'Sends an animation', pinChatMessage: 'Pins a message', answerQuery: 'Answers a button press', get: r === 'file' ? 'Downloads a file' : 'Gets chat details' }[o] || `Runs the "${lowerFirst(humanize(o))}" operation`;
    return `${what} through the Telegram bot${details([['chat', p.chatId], ['text', pick(p, 'text', 'message')]])}.`;
  },
  discord(node) {
    const p = node.parameters;
    if (p.webhookUri || str(p.authentication) === 'webhook') return `Posts a message to a Discord channel through a webhook${details([['text', pick(p, 'content', 'text')]])}.`;
    return svc('Discord', { resource: 'message', operation: 'send', fields: (q) => [['channel', q.channelId], ['text', q.content]] })(node);
  },
  whatsApp(node) { const p = node.parameters; const o = str(p.operation) || 'send'; return `${o === 'sendTemplate' ? 'Sends a template message' : str(p.resource) === 'media' ? `${humanize(o)}s media` : 'Sends a message'} through WhatsApp Business${details([['to', p.recipientPhoneNumber], ['text', p.textBody], ['template', p.template]])}.`; },
  microsoftOutlook: svc('Microsoft Outlook', { resource: 'message', operation: 'send', nouns: { message: 'email', draft: 'draft', folder: 'folder', event: 'calendar event', contact: 'contact', calendar: 'calendar', messageAttachment: 'attachment', folderMessage: 'folder message' }, fields: (p) => [['to', p.toRecipients], ['subject', p.subject]] }),
  microsoftTeams: svc('Microsoft Teams', { resource: 'channelMessage', operation: 'create', nouns: { channelMessage: 'channel message', chatMessage: 'chat message', channel: 'channel', task: 'task' }, fields: (p) => [['team', p.teamId], ['channel', p.channelId], ['chat', p.chatId], ['message', p.message]] }),
  twilio(node) { const p = node.parameters; return `${str(p.resource) === 'call' ? 'Makes a phone call' : p.toWhatsapp === true ? 'Sends a WhatsApp message' : 'Sends an SMS'} through Twilio${details([['from', p.from], ['to', p.to], ['text', p.message]])}.`; },
  sendGrid: svc('SendGrid', { resource: 'mail', operation: 'send', nouns: { mail: 'email', contact: 'contact', list: 'list' }, fields: (p) => [['from', p.fromEmail], ['to', p.toEmail], ['subject', p.subject]] }),
  mailchimp: svc('Mailchimp', { resource: 'member', operation: 'create', nouns: { member: 'list member', memberTag: 'member tag', campaign: 'campaign', listGroup: 'list group' }, fields: (p) => [['list', p.list], ['email', p.email]] }),
  twitter: svc('X (Twitter)', { resource: 'tweet', operation: 'create', nouns: { tweet: 'post', directMessage: 'direct message', user: 'user', list: 'list' }, fields: (p) => [['text', p.text]] }),
  linkedIn: svc('LinkedIn', { resource: 'post', operation: 'create', noun: 'post', fields: (p) => [['text', p.text]] }),
  // ----- Google
  googleSheets(node) {
    const p = node.parameters; const o = str(p.operation) || 'read';
    const what = { append: 'Appends rows to', appendOrUpdate: 'Appends rows to, or updates matching rows in,', update: 'Updates rows in', read: 'Reads rows from', lookup: 'Looks up rows in', clear: 'Clears cells in', delete: 'Deletes rows or columns from', remove: 'Deletes', create: str(p.resource) === 'spreadsheet' ? 'Creates a new spreadsheet in' : 'Adds a sheet to', deleteSpreadsheet: 'Deletes a spreadsheet in' }[o] || `Runs the "${lowerFirst(humanize(o))}" operation on`;
    return `${what} Google Sheets${details([['document', pick(p, 'documentId', 'sheetId')], ['sheet', pick(p, 'sheetName', 'range')], ['title', p.title]])}.`;
  },
  googleDrive(node) {
    const p = node.parameters; const o = str(p.operation) || 'upload'; const r = str(p.resource) || 'file';
    const what = { upload: 'Uploads a file to', download: 'Downloads a file from', copy: 'Copies a file in', delete: `Deletes a ${r === 'folder' ? 'folder' : 'file'} in`, deleteFile: 'Deletes a file in', list: 'Lists files in', search: 'Searches files and folders in', share: 'Changes sharing permissions in', move: 'Moves a file in', update: 'Updates a file in', create: `Creates a ${r === 'folder' ? 'folder' : r === 'drive' ? 'shared drive' : 'file'} in`, createFromText: 'Creates a file from text in' }[o] || `Runs the "${lowerFirst(humanize(o))}" operation in`;
    return `${what} Google Drive${details([['file', p.fileId], ['folder', p.folderId], ['name', p.name], ['search', isObj(p.queryString) ? '' : p.queryString]])}.`;
  },
  googleCalendar: svc('Google Calendar', { resource: 'event', operation: 'create', nouns: { event: 'event', calendar: 'calendar availability check' }, fields: (p) => [['calendar', p.calendar], ['start', p.start], ['end', p.end], ['event', p.eventId]] }),
  googleDocs: svc('Google Docs', { resource: 'document', operation: 'create', noun: 'document', fields: (p) => [['document', pick(p, 'documentURL', 'documentId')], ['title', p.title]] }),
  googleBigQuery(node) { const p = node.parameters; return str(p.operation) === 'insert' ? `Inserts rows into a Google BigQuery table${details([['table', p.tableId]])}.` : `Runs a SQL query in Google BigQuery${details([['query', p.sqlQuery]])}.`; },
  youTube: svc('YouTube', { resource: 'video', operation: 'getAll', nouns: { video: 'video', channel: 'channel', playlist: 'playlist', playlistItem: 'playlist item', videoCategory: 'video category' }, fields: (p) => [['video', p.videoId], ['title', p.title]] }),
  microsoftExcel: svc('Microsoft Excel 365', { resource: 'worksheet', operation: 'readRows', nouns: { worksheet: 'worksheet', workbook: 'workbook', table: 'table' }, fields: (p) => [['workbook', p.workbook], ['sheet', p.worksheet]] }),
  microsoftOneDrive: svc('Microsoft OneDrive', { resource: 'file', operation: 'upload', nouns: { file: 'file', folder: 'folder' }, fields: (p) => [['file', p.fileId], ['name', p.fileName]] }),
  googleCloudStorage: svc('Google Cloud Storage', { resource: 'object', operation: 'get', nouns: { object: 'file (object)', bucket: 'bucket' }, fields: (p) => [['bucket', p.bucketName], ['object', p.objectName]] }),
  box: svc('Box', { resource: 'file', operation: 'upload', nouns: { file: 'file', folder: 'folder' }, fields: (p) => [['file', pick(p, 'fileId', 'fileName')], ['folder', pick(p, 'folderId', 'parentId')]] }),
  googleTasks: svc('Google Tasks', { resource: 'task', operation: 'create', nouns: { task: 'task' }, fields: (p) => [['list', p.task], ['title', p.title]] }),
  googleTranslate(node) { const p = node.parameters; return sentences(`Translates text with Google Translate${details([['text', p.text], ['to', p.translateTo]])}`); },
  facebookGraphApi(node) { const p = node.parameters; return sentences(`Calls the Facebook Graph API: ${str(p.httpRequestMethod) || 'GET'} ${show([str(p.node), str(p.edge)].filter(Boolean).join('/') || '(node not set)')}${p.graphApiVersion ? ` (API ${str(p.graphApiVersion)})` : ''}`); },
  retrieverVectorStore(node, ctx) { return `Fetches the most relevant stored documents from the connected vector store${forRoot(ctx, node)}${Number.isFinite(+node.parameters.topK) ? ` (top ${+node.parameters.topK})` : ''}.`; },
  chat(node) { const p = node.parameters; return sentences(`Sends a message back into the chat${details([['message', p.message]])}${p.options && p.options.waitUserReply === false ? '' : ' and can wait for the user to reply'}`); },
  dropbox: svc('Dropbox', { resource: 'file', operation: 'upload', nouns: { file: 'file', folder: 'folder', search: 'search' }, fields: (p) => [['path', p.path]] }),
  awsS3: svc('AWS S3', { resource: 'file', operation: 'download', nouns: { file: 'file', bucket: 'bucket', folder: 'folder' }, fields: (p) => [['bucket', pick(p, 'bucketName', 'name')], ['key', pick(p, 'fileKey', 'fileName')]] }),
  s3: svc('S3-compatible storage', { resource: 'file', operation: 'download', nouns: { file: 'file', bucket: 'bucket', folder: 'folder' }, fields: (p) => [['bucket', pick(p, 'bucketName', 'name')], ['key', pick(p, 'fileKey', 'fileName')]] }),
  // ----- data stores
  airtable: svc('Airtable', { resource: 'record', operation: 'read', nouns: { record: 'record', base: 'base' }, fields: (p) => [['base', pick(p, 'base', 'application')], ['table', p.table], ['record', p.id], ['formula', pick(p, 'filterByFormula')]] }),
  notion(node) {
    const p = node.parameters; const r = str(p.resource) || 'page'; const o = str(p.operation) || 'create';
    const noun = { databasePage: 'database page', page: 'page', block: 'block', database: 'database', user: 'user' }[r] || lowerFirst(humanize(r));
    return `${o === 'append' ? 'Appends blocks to a page' : action(o, noun)} in Notion${['getAll', 'search'].includes(o) ? limitText(p) : ''}${details([['database', p.databaseId], ['page', p.pageId], ['title', p.title], ['block', p.blockId]])}.`;
  },
  postgres: sqlNode('Postgres'),
  mySql: sqlNode('MySQL'),
  microsoftSql: sqlNode('Microsoft SQL Server'),
  snowflake: sqlNode('Snowflake'),
  supabase: svc('Supabase', { operation: 'getAll', noun: 'row', resource: 'row', fields: (p) => [['table', p.tableId]] }),
  mongoDb(node) { const p = node.parameters; const o = str(p.operation) || 'find'; return `${{ find: 'Finds documents in', insert: 'Inserts documents into', update: 'Updates documents in', delete: 'Deletes documents from', aggregate: 'Runs an aggregation pipeline on', findOneAndUpdate: 'Finds and updates a document in', findOneAndReplace: 'Finds and replaces a document in' }[o] || `Runs "${lowerFirst(humanize(o))}" on`} a MongoDB collection${details([['collection', p.collection], ['query', p.query]])}.`; },
  redis(node) { const p = node.parameters; const o = str(p.operation) || 'info'; return `${{ get: 'Reads a key from', set: 'Writes a key to', delete: 'Deletes a key from', incr: 'Increments a counter in', keys: 'Lists keys in', publish: 'Publishes a message to a channel in', push: 'Pushes a value onto a list in', pop: 'Pops a value from a list in', info: 'Reads server information from' }[o] || `Runs "${lowerFirst(humanize(o))}" on`} Redis${details([['key', pick(p, 'key', 'propertyName', 'list')], ['channel', p.channel]])}.`; },
  baserow: svc('Baserow', { operation: 'getAll', noun: 'row', resource: 'row', fields: (p) => [['table', p.tableId]] }),
  nocoDb: svc('NocoDB', { operation: 'getAll', noun: 'row', resource: 'row', fields: (p) => [['table', p.table]] }),
  elasticsearch: svc('Elasticsearch', { resource: 'document', operation: 'get', nouns: { document: 'document', index: 'index' }, fields: (p) => [['index', p.indexId]] }),
  // ----- business apps
  hubspot: svc('HubSpot', { resource: 'contact', operation: 'upsert', nouns: { contact: 'contact', company: 'company', deal: 'deal', ticket: 'ticket', engagement: 'engagement', contactList: 'contact list', form: 'form' }, fields: (p) => [['email', p.email], ['contact', p.contactId], ['deal', p.dealId], ['company', p.companyId]] }),
  stripe: svc('Stripe', { resource: 'customer', operation: 'get', nouns: { balance: 'balance', charge: 'charge', coupon: 'coupon', customer: 'customer', customerCard: 'customer card', source: 'payment source', token: 'card token' }, fields: (p) => [['customer', p.customerId], ['charge', p.chargeId], ['amount', p.amount], ['currency', p.currency]] }),
  shopify: svc('Shopify', { resource: 'order', operation: 'getAll', nouns: { order: 'order', product: 'product' }, fields: (p) => [['order', p.orderId], ['product', p.productId], ['title', p.title]] }),
  wooCommerce: svc('WooCommerce', { resource: 'product', operation: 'getAll', nouns: { order: 'order', product: 'product', customer: 'customer' }, fields: (p) => [['order', p.orderId], ['product', p.productId], ['name', p.name]] }),
  wordpress: svc('WordPress', { resource: 'post', operation: 'create', nouns: { post: 'post', page: 'page', user: 'user' }, fields: (p) => [['title', p.title], ['post', p.postId]] }),
  salesforce: svc('Salesforce', { resource: 'lead', operation: 'create', fields: (p) => [['record', pick(p, 'leadId', 'contactId', 'accountId', 'opportunityId')], ['query', p.query]] }),
  pipedrive: svc('Pipedrive', { resource: 'deal', operation: 'create', fields: (p) => [['title', p.title], ['deal', p.dealId], ['person', p.personId]] }),
  zendesk: svc('Zendesk', { resource: 'ticket', operation: 'create', fields: (p) => [['ticket', p.id], ['description', p.description]] }),
  intercom: svc('Intercom', { resource: 'user', operation: 'create', fields: (p) => [['email', p.email]] }),
  clickUp: svc('ClickUp', { resource: 'task', operation: 'create', fields: (p) => [['list', p.list], ['name', p.name], ['task', p.id]] }),
  trello: svc('Trello', { resource: 'card', operation: 'create', fields: (p) => [['list', p.listId], ['name', p.name], ['card', p.id]] }),
  asana: svc('Asana', { resource: 'task', operation: 'create', fields: (p) => [['name', p.name], ['task', p.id]] }),
  jira: svc('Jira', { resource: 'issue', operation: 'create', nouns: { issue: 'issue', issueComment: 'issue comment', issueAttachment: 'issue attachment', user: 'user' }, fields: (p) => [['project', p.project], ['summary', p.summary], ['issue', p.issueKey]] }),
  github: svc('GitHub', { resource: 'issue', operation: 'create', nouns: { issue: 'issue', file: 'file', repository: 'repository', release: 'release', review: 'review', user: 'user', organization: 'organisation', workflow: 'Actions workflow' }, fields: (p) => [['owner', p.owner], ['repository', p.repository], ['title', p.title], ['path', p.filePath]] }),
  gitlab: svc('GitLab', { resource: 'issue', operation: 'create', fields: (p) => [['owner', p.owner], ['repository', p.repository], ['title', p.title]] }),
  linear: svc('Linear', { resource: 'issue', operation: 'create', noun: 'issue', fields: (p) => [['team', p.teamId], ['title', p.title], ['issue', p.issueId]] }),
  todoist: svc('Todoist', { resource: 'task', operation: 'create', noun: 'task', fields: (p) => [['project', p.project], ['content', p.content]] }),
  activeCampaign: svc('ActiveCampaign', { resource: 'contact', operation: 'create', fields: (p) => [['email', p.email]] }),

  // ----- AI roots
  agent(node, ctx) {
    const p = node.parameters; const prompt = promptOf(p); const sys = opt(p, 'systemMessage');
    return sentences(
      `Runs an AI agent that decides step by step what to do${prompt ? `, starting from ${/^=\s*\{\{[^}]*\}\}\s*$/.test(str(prompt)) ? `the prompt in ${show(prompt, 80)}` : `this prompt: "${truncate(str(prompt).replace(/^=/, '').replace(/\s+/g, ' '), 90)}"`}` : ', starting from the incoming chat message'}`,
      sys ? `Its instructions begin: "${truncate(str(sys).replace(/^=/, ''), 110)}"` : '',
      aiParts(ctx, node),
      opt(p, 'maxIterations') ? `It stops after at most ${opt(p, 'maxIterations')} steps` : '',
    );
  },
  agentTool(node, ctx) { const p = node.parameters; return sentences(`Offers a second AI agent as a tool${forRoot(ctx, node)}${str(p.toolDescription) ? `, described as "${truncate(p.toolDescription, 90)}"` : ''}`, aiParts(ctx, node)); },
  chainLlm(node, ctx) { const p = node.parameters; const prompt = promptOf(p); return sentences(`Sends one prompt to a language model and returns the answer${prompt ? `. The prompt is ${show(prompt, 100)}` : ' (the prompt is the incoming chat message)'}`, aiParts(ctx, node)); },
  chainSummarization(node, ctx) { return sentences('Summarises the incoming text or documents with a language model', aiParts(ctx, node)); },
  chainRetrievalQa(node, ctx) { const prompt = promptOf(node.parameters); return sentences(`Answers a question from retrieved documents${prompt ? `. The question is ${show(prompt, 90)}` : ''}`, aiParts(ctx, node)); },
  informationExtractor(node, ctx) { const p = node.parameters; const attrs = isObj(p.attributes) ? asArray(p.attributes.attributes).map((a) => str(a && a.name)).filter(Boolean) : []; return sentences(`Uses a language model to pull structured fields out of ${show(p.text, 60) || 'the incoming text'}${attrs.length ? `: ${joinList(attrs.slice(0, 8).map((a) => `\`${a}\``))}` : ''}`, aiParts(ctx, node)); },
  textClassifier(node, ctx) { const p = node.parameters; const cats = isObj(p.categories) ? asArray(p.categories.categories).map((c) => str(c && c.category)).filter(Boolean) : []; return sentences(`Uses a language model to sort ${show(p.inputText, 50) || 'the incoming text'} into ${cats.length ? `one of ${plural(cats.length, 'category', 'categories')}: ${joinList(cats.slice(0, 8).map((c) => `"${c}"`))}` : 'categories'}; each category has its own output`, aiParts(ctx, node)); },
  sentimentAnalysis(node, ctx) { return sentences(`Uses a language model to judge the sentiment of ${show(node.parameters.inputText, 50) || 'the incoming text'}; each sentiment has its own output`, aiParts(ctx, node)); },
  openAi(node, ctx) {
    const p = node.parameters; const r = str(p.resource) || (node.type.startsWith('n8n-nodes-base.') ? 'chat' : 'text'); const o = str(p.operation) || (r === 'text' ? 'message' : r === 'chat' ? 'complete' : '');
    const m = modelOf(p);
    const what = { 'text:message': 'Sends messages to an OpenAI model and returns the reply', 'text:classify': 'Checks text against OpenAI moderation', 'chat:complete': 'Sends a chat prompt to an OpenAI model and returns the reply', 'text:complete': 'Sends a text prompt to an OpenAI model and returns the completion', 'image:generate': 'Generates an image with OpenAI', 'image:analyze': 'Asks an OpenAI model to describe an image', 'image:create': 'Generates an image with OpenAI', 'image:edit': 'Edits an image with OpenAI', 'audio:transcribe': 'Transcribes audio to text with OpenAI', 'audio:translate': 'Translates audio to English text with OpenAI', 'audio:generate': 'Turns text into speech with OpenAI', 'assistant:message': 'Sends a message to an OpenAI assistant', 'assistant:create': 'Creates an OpenAI assistant', 'file:upload': 'Uploads a file to OpenAI', 'text:edit': 'Edits text with an OpenAI model', 'video:generate': 'Generates a video with OpenAI', 'conversation:create': 'Creates an OpenAI conversation' }[`${r}:${o}`] || `Calls OpenAI (${lowerFirst(humanize(r))}${o ? `: ${lowerFirst(humanize(o))}` : ''})`;
    const msgs = isObj(p.messages) ? asArray(p.messages.values ?? p.messages.messages) : isObj(p.prompt) ? asArray(p.prompt.messages) : [];
    const firstMsg = msgs.map((x) => (isObj(x) ? x.content : '')).find(Boolean) ?? (typeof p.prompt === 'string' ? p.prompt : '');
    const tools = attached(ctx, node, 'ai_tool');
    return sentences(`${what}${details([['model', m, true], ['prompt', firstMsg]])}`, tools.length ? `It can call ${plural(tools.length, 'tool')}: ${joinList(tools.slice(0, 6).map((t) => `"${t}"`))}` : '');
  },
  anthropic(node) { const p = node.parameters; const msgs = isObj(p.messages) ? asArray(p.messages.values) : []; const firstMsg = msgs.map((x) => (isObj(x) ? x.content : '')).find(Boolean); return `${{ text: 'Sends messages to an Anthropic Claude model and returns the reply', image: 'Asks a Claude model to analyse an image', document: 'Asks a Claude model to analyse a document', file: 'Works with files in Anthropic', prompt: 'Generates or improves a prompt with Anthropic' }[str(p.resource) || 'text'] || 'Calls Anthropic'}${details([['model', modelOf(p), true], ['prompt', firstMsg]])}.`; },
  googleGemini(node) { const p = node.parameters; const msgs = isObj(p.messages) ? asArray(p.messages.values) : []; const firstMsg = msgs.map((x) => (isObj(x) ? x.content : '')).find(Boolean); return `${{ text: 'Sends messages to a Google Gemini model and returns the reply', image: 'Generates or analyses an image with Google Gemini', audio: 'Transcribes or analyses audio with Google Gemini', video: 'Generates or analyses a video with Google Gemini', document: 'Analyses a document with Google Gemini', file: 'Uploads a file to Google Gemini' }[str(p.resource) || 'text'] || 'Calls Google Gemini'}${details([['model', modelOf(p), true], ['prompt', firstMsg ?? p.text]])}.`; },
  perplexity(node) { const p = node.parameters; const msgs = isObj(p.messages) ? asArray(p.messages.message) : []; return `Asks Perplexity a question and returns an answer with web sources${details([['model', modelOf(p), true], ['prompt', msgs.map((x) => (isObj(x) ? x.content : '')).find(Boolean)]])}.`; },
  // ----- AI models, embeddings, memory, stores
  lmChatOpenAi: chatModel('OpenAI'),
  lmOpenAi: chatModel('OpenAI'),
  lmChatAnthropic: chatModel('Anthropic'),
  lmChatGoogleGemini: chatModel('Google Gemini'),
  lmChatGoogleVertex: chatModel('Google Vertex AI'),
  lmChatOllama: chatModel('self-hosted Ollama'),
  lmOllama: chatModel('self-hosted Ollama'),
  lmChatGroq: chatModel('Groq'),
  lmChatMistralCloud: chatModel('Mistral'),
  lmChatAzureOpenAi: chatModel('Azure OpenAI'),
  lmChatOpenRouter: chatModel('OpenRouter'),
  lmChatDeepSeek: chatModel('DeepSeek'),
  lmChatAwsBedrock: chatModel('AWS Bedrock'),
  lmChatXAiGrok: chatModel('xAI Grok'),
  embeddingsOpenAi: embeddings('OpenAI'),
  embeddingsGoogleGemini: embeddings('Google Gemini'),
  embeddingsOllama: embeddings('self-hosted Ollama'),
  embeddingsCohere: embeddings('Cohere'),
  embeddingsMistralCloud: embeddings('Mistral'),
  embeddingsAzureOpenAi: embeddings('Azure OpenAI'),
  memoryBufferWindow: memory('inside n8n'),
  memoryPostgresChat: memory('in a Postgres table', (p) => (str(p.tableName) ? ` (table "${str(p.tableName)}")` : '')),
  memoryRedisChat: memory('in Redis'),
  memoryMongoDbChat: memory('in MongoDB'),
  memoryMotorhead: memory('in Motorhead'),
  memoryZep: memory('in Zep'),
  memoryXata: memory('in Xata'),
  memoryManager(node) { return `${{ load: 'Reads messages from', insert: 'Adds messages to', delete: 'Deletes messages from' }[str(node.parameters.mode) || 'load'] || 'Manages'} the attached chat memory.`; },
  vectorStorePinecone: vectorStore('Pinecone', ['pineconeIndex']),
  vectorStoreQdrant: vectorStore('Qdrant', ['qdrantCollection']),
  vectorStoreSupabase: vectorStore('Supabase', ['tableName']),
  vectorStorePGVector: vectorStore('Postgres (pgvector)', ['tableName']),
  vectorStoreInMemory: vectorStore("n8n's in-memory vector store", ['memoryKey']),
  vectorStoreWeaviate: vectorStore('Weaviate', ['weaviateCollection']),
  vectorStoreMilvus: vectorStore('Milvus', ['milvusCollection']),
  vectorStoreMongoDBAtlas: vectorStore('MongoDB Atlas', ['mongoCollection']),
  // ----- AI tools and helpers
  toolWorkflow(node, ctx) { const p = node.parameters; return sentences(`Lets the agent run the workflow ${/^the /.test(show(p.workflowId)) ? 'chosen by ' : ''}${show(p.workflowId) || '(not selected)'} as a tool${str(p.name) ? ` called "${str(p.name)}"` : ''}`, str(p.description) ? `The agent is told: "${truncate(p.description, 110)}"` : ''); },
  toolHttpRequest(node) { const p = node.parameters; return sentences(`Lets the agent send a ${str(p.method) || 'GET'} request to ${show(p.url, 80) || 'a URL'}`, str(p.toolDescription) ? `The agent is told: "${truncate(p.toolDescription, 110)}"` : '', str(p.authentication) && str(p.authentication) !== 'none' ? 'It signs in with a saved credential' : ''); },
  toolCode(node) { const p = node.parameters; return sentences(`Lets the agent run a custom ${/python/i.test(str(p.language)) ? 'Python' : 'JavaScript'} function${str(p.name) ? ` called "${str(p.name)}"` : ''} (${plural(lines(pick(p, 'jsCode', 'pythonCode')), 'line')})`, str(p.description) ? `The agent is told: "${truncate(p.description, 110)}"` : ''); },
  toolCalculator(node, ctx) { return `Gives the agent a calculator${forRoot(ctx, node)}.`; },
  toolThink(node, ctx) { return `Gives the agent a scratchpad to reason before it answers${forRoot(ctx, node)}. It calls no outside service.`; },
  toolWikipedia(node, ctx) { return `Lets the agent look things up on Wikipedia${forRoot(ctx, node)}.`; },
  toolSerpApi(node, ctx) { return `Lets the agent run Google searches through SerpApi${forRoot(ctx, node)}.`; },
  toolWolframAlpha(node, ctx) { return `Lets the agent ask Wolfram Alpha${forRoot(ctx, node)}.`; },
  toolVectorStore(node, ctx) { const p = node.parameters; return sentences(`Lets the agent search a vector store${str(p.name) ? ` through a tool called "${str(p.name)}"` : ''}`, str(p.description) ? `The agent is told: "${truncate(p.description, 110)}"` : ''); },
  mcpClientTool(node, ctx) { const p = node.parameters; return `Connects the agent to the tools of an MCP server at ${show(pick(p, 'endpointUrl', 'sseEndpoint'), 80) || '(endpoint not set)'}${str(p.include) === 'selected' ? ' (only selected tools)' : ''}.`; },
  outputParserStructured(node, ctx) { return `Forces the model's answer into a fixed JSON structure${forRoot(ctx, node)}, so later nodes can rely on its fields.`; },
  outputParserAutofixing(node, ctx) { return `Re-asks the model to repair its answer when it does not match the expected structure${forRoot(ctx, node)}.`; },
  outputParserItemList(node, ctx) { return `Splits the model's answer into a list of separate items${forRoot(ctx, node)}.`; },
  documentDefaultDataLoader(node, ctx) { const p = node.parameters; return `Loads ${str(p.dataType) === 'binary' ? 'attached files' : 'the incoming data'} as documents${forRoot(ctx, node)}.`; },
  documentBinaryInputLoader(node, ctx) { return `Loads attached files as documents${forRoot(ctx, node)}.`; },
  textSplitterRecursiveCharacterTextSplitter: splitter,
  textSplitterCharacterTextSplitter: splitter,
  textSplitterTokenSplitter: splitter,
  rerankerCohere(node, ctx) { return `Re-orders search results by relevance with Cohere${forRoot(ctx, node)}.`; },
  stickyNote(node) { return `A note on the canvas: "${truncate(str(node.parameters.content).replace(/[#*_`>]/g, ''), 140)}"`; },
};

function splitter(node, ctx) {
  const p = node.parameters;
  return `Cuts long text into chunks${Number.isFinite(+p.chunkSize) ? ` of about ${+p.chunkSize} ${/Token/.test(node.type) ? 'tokens' : 'characters'}` : ''}${Number.isFinite(+p.chunkOverlap) && +p.chunkOverlap ? ` with ${+p.chunkOverlap} overlapping` : ''}${forRoot(ctx, node)}.`;
}

function sqlNode(name) {
  return (node) => {
    const p = node.parameters; const o = str(p.operation) || 'executeQuery';
    const table = pick(p, 'table', 'tableId');
    if (o === 'executeQuery' || o === 'execute') {
      const q = str(p.query).replace(/^=/, '').replace(/\s+/g, ' ').trim();
      const kind = /^\s*(select|with)\b/i.test(q) ? 'reads data with' : /^\s*(insert|update|delete|merge|upsert)\b/i.test(q) ? 'changes data with' : 'runs';
      return `Connects to ${name} and ${kind} a SQL query${q ? `: \`${truncate(q, 110)}\`` : ''}.`;
    }
    const what = { insert: 'Inserts rows into', update: 'Updates rows in', upsert: 'Inserts or updates rows in', select: 'Reads rows from', deleteTable: 'Deletes rows or a table in', delete: 'Deletes rows from' }[o] || `Runs "${lowerFirst(humanize(o))}" on`;
    return `${what} a ${name} table${details([['table', table], ['schema', p.schema]])}${o === 'select' ? limitText(p) : ''}.`;
  };
}

export const SPECIFIC_TYPES = Object.keys(D);

/** Fallback built from resource/operation and whatever parameters look meaningful. */
function generic(node, info) {
  const p = node.parameters;
  const resource = str(p.resource);
  const operation = str(p.operation) || str(p.action);
  const where = info.service || info.label;
  if (info.category === 'trigger') {
    const ev = asArray(pick(p, 'events', 'event', 'updates', 'triggerOn', 'topic')).map(str).filter(Boolean);
    return `Starts the workflow when ${where} reports an event${ev.length ? ` (${joinList(ev.slice(0, 5).map((e) => lowerFirst(humanize(e))))})` : ''}.`;
  }
  if (info.asTool && !info.known) return `Gives the agent ${aAn(where)} tool${operation ? ` (${humanize(operation).toLowerCase()}${resource ? ` ${humanize(resource).toLowerCase()}` : ''})` : ''}.`;
  if (operation && !resource && !VERBS[operation]) return `Runs the "${humanize(operation).toLowerCase()}" operation in ${where}.`;
  if (resource && !operation) return `Works with the "${humanize(resource).toLowerCase()}" resource in ${where}.`;
  if (resource || operation) {
    return `${action(operation, resource ? humanize(resource).toLowerCase() : 'record')} in ${where}${['getAll', 'getMany', 'list', 'search'].includes(operation) ? limitText(p) : ''}.`;
  }
  return `Runs the ${info.label} node${info.service && info.service !== info.label ? ` (${info.service})` : ''} with the settings saved in it.`;
}

/**
 * @returns {{text:string,label:string,category:string,service:string,specific:boolean}}
 */
export function describeNode(original, ctx) {
  // Descriptions quote parameter values, and the dossier is handed to other people:
  // hard-coded keys and passwords are replaced by a marker before anything is quoted.
  const node = withoutSecrets(original);
  const info = nodeInfo(node.type);
  const fn = D[info.key];
  let text = '';
  let specific = false;
  try {
    if (fn) {
      text = fn(node, ctx || null);
      specific = true;
      if (info.asTool && baseType(node.type) !== info.key) text = `Offered to the AI agent as a tool. When the agent uses it: ${lowerFirst(text)}`;
    }
  } catch {
    text = '';
    specific = false;
  }
  if (!text) text = generic(node, info);
  text = redact(text);
  return { text, label: info.label, category: info.category, service: info.service, specific, known: info.known };
}

export function describeAll(wf, graph) {
  const ctx = { graph, wf };
  const map = new Map();
  for (const n of wf.nodes) map.set(n, describeNode(n, ctx));
  return map;
}

// ---------- walkthrough

function failureNote(node) {
  const notes = [];
  if (node.disabled) notes.push('This node is disabled, so n8n skips it and passes the data straight through.');
  if (node.retryOnFail) notes.push(`If it fails, n8n retries up to ${node.maxTries || 3} times${node.waitBetweenTries ? `, waiting ${node.waitBetweenTries} ms between tries` : ''}.`);
  if (node.onError === 'continueErrorOutput') notes.push('If it fails, the item is sent to the node\'s error output instead of stopping the run.');
  else if (node.continueOnFail || node.onError === 'continueRegularOutput') notes.push('If it fails, the workflow carries on anyway, so errors here can go unnoticed.');
  if (node.executeOnce) notes.push('It runs once, using only the first incoming item.');
  if (node.notes) notes.push(`Builder's note: "${truncate(redact(node.notes), 200)}"`);
  return notes;
}

function branchLead(node, label, groupSize, k) {
  const b = baseType(node.type);
  const many = groupSize > 1 ? ` (path ${k + 1} of ${groupSize})` : '';
  if (b === 'if') return label === 'true' ? `If the check passes${many}:` : label === 'false' ? `If the check fails${many}:` : `Output "${label}"${many}:`;
  if (b === 'splitInBatches') return label === 'loop' ? `For each batch${many}:` : `After the last batch${many}:`;
  if (b === 'filter') return label === 'kept' ? `For the items that are kept${many}:` : `For the items that are dropped${many}:`;
  if (label === 'error') return `If the node fails${many}:`;
  if (!label) return `Path ${k + 1} of ${groupSize}, run one after the other:`;
  return `When the output is "${truncate(label, 70)}"${many}:`;
}

/**
 * Numbered walkthrough for each trigger (or start node), following the connections.
 * rows: {kind:'step', num, node, label, text, notes, depth} | {kind:'branch', text, depth} | {kind:'jump', text, to, depth}
 */
export function buildWalkthrough(wf, graph, descriptions) {
  const desc = descriptions || describeAll(wf, graph);
  return graph.flows.map((flow, flowIndex) => {
    const rows = [];
    const stepOf = new Map();
    let counter = 0;
    const walk = (start, depth) => {
      let name = start;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        if (stepOf.has(name)) {
          rows.push({ kind: 'jump', depth, to: stepOf.get(name), node: name, text: `Continues at step ${stepOf.get(name)} ("${name}").` });
          return;
        }
        const node = graph.byName.get(name);
        const d = desc.get(node);
        const num = ++counter;
        stepOf.set(name, num);
        rows.push({ kind: 'step', num, node: name, label: d.label, category: d.category, text: d.text, notes: failureNote(node), depth, disabled: node.disabled });
        const mainOut = (graph.out.get(name) || []).filter((e) => e.type === 'main');
        if (!mainOut.length) return;
        const indexes = [...new Set(mainOut.map((e) => e.fromIndex))].sort((a, b) => a - b);
        if (indexes.length === 1 && mainOut.length === 1) { name = mainOut[0].to; continue; }
        const maxOut = indexes[indexes.length - 1] + 1;
        for (const i of indexes) {
          const targets = mainOut.filter((e) => e.fromIndex === i).map((e) => e.to);
          const label = indexes.length === 1 ? '' : outputLabel(node, i, maxOut);
          targets.forEach((t, k) => {
            rows.push({ kind: 'branch', depth: depth + 1, text: redact(branchLead(node, label, targets.length, k)) });
            walk(t, depth + 1);
          });
        }
        return;
      }
    };
    walk(flow.entry, 0);
    const entryNode = graph.byName.get(flow.entry);
    const d = desc.get(entryNode);
    return {
      index: flowIndex + 1,
      entry: flow.entry,
      kind: flow.kind,
      title: flow.kind === 'trigger' ? `Starts at "${flow.entry}" (${d.label})` : `Starts at "${flow.entry}" (no trigger)`,
      steps: counter,
      rows,
      subNodes: flow.subNodes || [],
    };
  });
}

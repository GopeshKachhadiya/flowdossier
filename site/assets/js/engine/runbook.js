// overview, setup checklist and runbook: the parts of a handover a client actually reads.
// Everything is derived from the graph, the inventory and the node descriptions.
import { str, baseType, plural, joinList, truncate, lowerFirst } from './util.js';
import { nodeInfo } from './catalog.js';

const q = (s) => `"${s}"`;
const list = (names, max = 6) => joinList(names.slice(0, max).map(q)) + (names.length > max ? ` and ${names.length - max} more` : '');
const stripEnd = (s) => str(s).replace(/[.\s]+$/, '');

export function buildOverview(wf, graph, inv, descriptions, checks) {
  const starts = graph.flows.map((f) => {
    const node = graph.byName.get(f.entry);
    return { node: f.entry, text: descriptions.get(node).text, steps: f.order.length, kind: f.kind };
  });
  const ends = [];
  for (const f of graph.flows) {
    for (const name of f.order) {
      if ((graph.outMain.get(name) || []).length) continue;
      if (name === f.entry) continue;
      const node = graph.byName.get(name);
      if (baseType(node.type) === 'noOp' || ends.some((e) => e.node === name)) continue;
      ends.push({ node: name, text: descriptions.get(node).text });
    }
  }
  const services = inv.services.map((s) => s.service);
  const work = graph.work.length;
  const parts = [];
  if (!work) parts.push('This file contains no working nodes.');
  else {
    const trig = graph.triggers.length;
    parts.push(`This workflow has ${plural(work, 'node')}${trig ? ` and ${plural(trig, 'trigger')}` : ' and no trigger'}.`);
    if (starts.length === 1 && starts[0].kind === 'trigger') parts.push(stripEnd(starts[0].text.split(/(?<=\.)\s/)[0]) + '.');
    else if (starts.length > 1 && starts[0].kind === 'trigger') parts.push(`It can start in ${starts.length} ways, listed below.`);
    if (services.length) parts.push(`It works with ${joinList(services.slice(0, 8))}${services.length > 8 ? ` and ${services.length - 8} more services` : ''}.`);
    const c = checks.counts;
    const total = c.high + c.medium + c.low + c.info;
    parts.push(total ? `The review found ${plural(total, 'point')} to look at${c.high ? `, ${c.high} of them high severity` : ''}.` : 'The review found nothing to fix.');
  }
  return { sentence: parts.join(' '), starts, ends: ends.slice(0, 8), moreEnds: Math.max(0, ends.length - 8), services };
}

/** Ordered setup steps for whoever imports the workflow next. */
export function buildSetup(wf, graph, inv) {
  const steps = [];
  const add = (title, detail, items = []) => steps.push({ title, detail, items });

  if (inv.communityNodes.length) {
    add('Install the community nodes', 'In n8n go to Settings → Community Nodes and install each package before you import. Community nodes need a self-hosted instance or a plan that allows them.',
      inv.communityNodes.map((c) => `${c.package} (used by ${list(c.nodes, 4)})`));
  }
  if (inv.credentials.length) {
    add(`Create ${plural(inv.credentials.length, 'credential')}`, 'Credentials are never part of a workflow file. Create each one under Credentials with the client\'s own account, not the builder\'s.',
      inv.credentials.map((c) => `${c.label}${c.name ? `, called "${c.name}" in the original` : ''}: used by ${list(c.nodes, 4)}`));
  }
  if (inv.envVars.length || inv.vars.length) {
    add('Define variables', 'Environment variables are set on the n8n server; n8n variables under Variables in the app. The workflow fails or misbehaves without them.',
      [...inv.envVars.map((e) => `Environment variable ${e.name} (read by ${list(e.nodes, 3)})`), ...inv.vars.map((e) => `n8n variable ${e.name} (read by ${list(e.nodes, 3)})`)]);
  }
  const subs = inv.subWorkflows.filter((s) => !s.inline && !s.self);
  if (subs.length) {
    add('Import the workflows this one calls', 'Import them first, then come back and re-select each one in the calling node, because workflow IDs change on import.',
      subs.map((s) => `${q(s.node)} calls ${s.dynamic ? 'a workflow chosen at run time by an expression' : truncate(s.name || s.id || '(not selected)', 60)}`));
  }
  add('Import this workflow', 'Workflows → Import from File. Open every node with a warning triangle and select the credential you created for it.',
    inv.credentials.length ? [`${plural(inv.credentials.reduce((n, c) => n + c.nodes.length, 0), 'node')} will ask for a credential`] : []);
  if (inv.webhooks.length) {
    add('Connect the incoming URLs', 'After activation n8n shows a Production URL on each of these nodes. Give that URL to the system that calls it, and send test calls to the Test URL only while the editor is listening.',
      inv.webhooks.map((w) => `${w.kind} ${q(w.node)}: ${w.methods.join('/')} …${w.productionPath}, authentication: ${w.authLabel}${w.public ? '' : ' (not public)'}`));
  }
  if (inv.schedules.length || inv.polling.length) {
    add('Check the schedule and timezone', inv.timezone ? `The workflow timezone is ${inv.timezone}.` : 'No workflow timezone is set, so times follow the instance timezone. Set it under Workflow settings → Timezone.',
      [...inv.schedules.map((s) => `${q(s.node)} runs ${s.words.join('; and ')}`), ...inv.polling.map((s) => `${q(s.node)} checks for new data ${s.words.join(' and ')}`)]);
  }
  const isHandler = graph.triggers.some((t) => baseType(graph.byName.get(t).type) === 'errorTrigger');
  if (isHandler) add('Point other workflows at this one', 'This workflow is an error handler. In each workflow it should watch, select it under Workflow settings → Error Workflow.');
  else add('Set up failure alerts', inv.errorWorkflow
    ? 'The original points at an error workflow by ID. Create or import your own error workflow and select it under Workflow settings → Error Workflow.'
    : 'No error workflow is set. Create a small workflow with an Error Trigger that messages the owner, and select it under Workflow settings → Error Workflow.');
  if (inv.hasPinData) add('Unpin test data', 'Some nodes have pinned data. Pinned data replaces real output in manual test runs, so unpin it before testing with live data.');
  const manualOnly = graph.triggers.length > 0 && graph.triggers.every((t) => ['manualTrigger', 'start', 'manualChatTrigger'].includes(baseType(graph.byName.get(t).type)));
  add('Test, then activate', manualOnly
    ? 'Run it once with "Execute workflow" and check the result of the last node. This workflow has only a manual trigger, so there is nothing to activate.'
    : 'Run it once by hand with test data and check each branch. Then switch it to Active and confirm that the first production run appears under Executions.');
  return steps;
}

const TRIGGER_CHECK = {
  webhook: 'Call the production URL with a test request. No response usually means the workflow is inactive or the URL changed after import.',
  formTrigger: 'Open the production form URL and submit a test entry.',
  chatTrigger: 'Open the chat and send a test message.',
  scheduleTrigger: 'Check that the workflow is Active and that the timezone is the intended one; the last run time is under Executions.',
  cron: 'Check that the workflow is Active and that the timezone is the intended one; the last run time is under Executions.',
  emailReadImap: 'Check that the mailbox credential still signs in and that the watched folder exists.',
};

/** Day-two operations: how it starts, how it fails, what to change. */
export function buildRunbook(wf, graph, inv, descriptions) {
  const sections = [];
  const sec = (title, items) => { if (items.length) sections.push({ title, items }); };

  sec('How it starts', graph.flows.map((f) => {
    const node = graph.byName.get(f.entry);
    const b = baseType(node.type);
    const check = TRIGGER_CHECK[b] || (f.kind === 'trigger' ? '' : 'This flow has no trigger; it only runs when executed by hand.');
    return `${q(f.entry)}: ${stripEnd(descriptions.get(node).text)}.${check ? ` To check it: ${lowerFirst(check)}` : ''}`;
  }));

  const fail = [];
  const isHandler = graph.triggers.some((t) => baseType(graph.byName.get(t).type) === 'errorTrigger');
  fail.push(inv.errorWorkflow ? 'An error workflow is set, so a failed run triggers it.'
    : isHandler ? 'This workflow is itself an error handler. If it fails, the failure is only visible in the Executions list.'
      : 'No error workflow is set. A failed run is only visible in the Executions list until one is added.');
  const retry = graph.work.filter((n) => n.retryOnFail && !n.disabled).map((n) => n.name);
  if (retry.length) fail.push(`These nodes retry by themselves before failing: ${list(retry)}.`);
  const cont = graph.work.filter((n) => !n.disabled && (n.continueOnFail || n.onError === 'continueRegularOutput')).map((n) => n.name);
  if (cont.length) fail.push(`These nodes do not stop the run when they fail, so check their output when results look wrong: ${list(cont)}.`);
  const errOut = graph.work.filter((n) => !n.disabled && n.onError === 'continueErrorOutput').map((n) => n.name);
  if (errOut.length) fail.push(`These nodes send failures down a separate error path: ${list(errOut)}.`);
  const stops = graph.work.filter((n) => !n.disabled && baseType(n.type) === 'stopAndError').map((n) => n.name);
  if (stops.length) fail.push(`The workflow fails on purpose at ${list(stops)} when its own checks are not met.`);
  fail.push('To look at a failure: open Executions, filter by Error, open the run and click the red node to see its input and the error text.');
  fail.push('To run it again: open the failed execution and choose Retry (with the original data) after fixing the cause.');
  sec('When it fails', fail);

  const causes = [];
  for (const c of inv.credentials.slice(0, 12)) {
    const oauth = /oauth/i.test(c.type);
    causes.push(`${c.label} errors such as 401 or 403 at ${list(c.nodes, 3)}: ${oauth ? 'the sign-in has expired or was revoked. Open the credential and reconnect.' : 'the key or password was changed or revoked. Update the credential.'}`);
  }
  if (inv.hosts.length) causes.push(`429 or "rate limit" errors: the service is being called too fast. Add a Wait node or batching before the node that fails.`);
  if (inv.subWorkflows.some((s) => !s.inline)) causes.push('"Workflow does not exist" at an Execute Workflow node: the called workflow was deleted, renamed on import, or is not shared with this workflow.');
  if (inv.webhooks.length) causes.push('Callers get 404 from a webhook: the workflow is inactive, or the caller still uses a test URL.');
  if (inv.envVars.length) causes.push(`Empty values where configuration is expected: one of the environment variables is missing on the server (${inv.envVars.map((e) => e.name).slice(0, 6).join(', ')}).`);
  if (inv.aiModels.length) causes.push('AI steps fail or slow down: check the provider\'s status and your account quota; model names are retired over time and may need updating.');
  sec('Common causes', causes);

  const change = [];
  for (const s of inv.schedules) change.push(`To change when it runs: edit ${q(s.node)} (now ${s.words.join('; and ')}).`);
  const messaging = graph.work.filter((n) => ['gmail', 'emailSend', 'slack', 'telegram', 'discord', 'microsoftOutlook', 'microsoftTeams', 'twilio', 'whatsApp', 'sendGrid'].includes(nodeInfo(n.type).key) && !n.disabled).map((n) => n.name);
  if (messaging.length) change.push(`To change who is notified or what the message says: edit ${list(messaging)}.`);
  const ai = graph.work.filter((n) => ['agent', 'chainLlm', 'openAi', 'anthropic', 'googleGemini', 'informationExtractor', 'textClassifier', 'chainSummarization'].includes(baseType(n.type)) && !n.disabled).map((n) => n.name);
  if (ai.length) change.push(`To change how the AI behaves: edit the prompt or system message in ${list(ai)}.`);
  if (inv.aiModels.length) change.push(`To switch AI model: edit ${list(inv.aiModels.map((m) => m.node))} (now ${joinList([...new Set(inv.aiModels.map((m) => `${m.provider} ${m.model}`))].slice(0, 4))}).`);
  const logic = graph.branches.filter((b) => ['if', 'switch', 'filter'].includes(b.kind)).map((b) => b.node);
  if (logic.length) change.push(`To change the rules that decide what happens: edit ${list(logic)}.`);
  change.push('After any change, run the workflow once by hand before relying on it, and keep the previous version: n8n keeps workflow history on paid plans, otherwise download the JSON first.');
  sec('Where to make common changes', change);

  const keep = [];
  if (inv.credentials.length) keep.push(`Credentials to keep valid: ${joinList(inv.credentials.map((c) => c.label).slice(0, 10))}. OAuth sign-ins can expire and API keys get rotated.`);
  if (inv.services.length) keep.push(`Outside services this depends on: ${joinList(inv.services.map((s) => s.service).slice(0, 12))}. If one changes its API, the matching node needs an update.`);
  if (inv.communityNodes.length) keep.push(`Community packages to keep installed and updated: ${joinList(inv.communityNodes.map((c) => c.package))}.`);
  keep.push('Review the Executions list after n8n upgrades; node versions inside a workflow do not change automatically, but behaviour around them can.');
  sec('Keeping it healthy', keep);

  return sections;
}

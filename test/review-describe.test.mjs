// Pre-launch review of the plain-English descriptions. Every fixture here is written for the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeNode, describeAll } from '../site/assets/js/engine/describe.js';
import { buildGraph } from '../site/assets/js/engine/graph.js';
import { node, wf, L } from './helpers.mjs';

const one = (n) => { const w = wf([n]); return describeNode(w.nodes[0], { wf: w, graph: buildGraph(w) }).text; };

test('wait: one unit is singular and an expression amount reads as a sentence', () => {
  assert.equal(one(node('Pause', 'wait', { amount: 1, unit: 'minutes' }, { typeVersion: 1.1 })), 'Pauses the workflow for 1 minute.');
  assert.equal(one(node('Pause', 'wait', { amount: 10, unit: 'minutes' }, { typeVersion: 1.1 })), 'Pauses the workflow for 10 minutes.');
  assert.doesNotMatch(one(node('Pause', 'wait', {}, { typeVersion: 1.1 })), /\b1 (seconds|minutes|hours|days)\b/);
  assert.doesNotMatch(one(node('Pause', 'wait', {}, { typeVersion: 1 })), /\b1 (seconds|minutes|hours|days)\b/);
  assert.equal(one(node('Pause', 'wait', { amount: '={{ $json.delay }}', unit: 'seconds' }, { typeVersion: 1.1 })), 'Pauses the workflow for a number of seconds set by the incoming `delay` field.');
});

test('loop: a batch size set by an expression is not reported as "one at a time"', () => {
  const t = one(node('Each', 'splitInBatches', { batchSize: '={{ $json.size }}' }, { typeVersion: 3 }));
  assert.doesNotMatch(t, /one at a time/);
  assert.match(t, /in batches whose size is set by the incoming `size` field\./);
  assert.match(one(node('Each', 'splitInBatches', {}, { typeVersion: 3 })), /one at a time/);
  assert.match(one(node('Each', 'splitInBatches', { batchSize: 25 }, { typeVersion: 3 })), /in batches of 25\./);
});

test('http request: a raw text body is not called a JSON body', () => {
  const t = one(node('Push', 'httpRequest', { url: 'https://push.acme.io/topic', method: 'POST', sendBody: true, contentType: 'raw', rawContentType: 'text/plain', body: 'hello' }, { typeVersion: 4.2 }));
  assert.doesNotMatch(t, /JSON body/);
  assert.match(t, /with a raw body\./);
  assert.match(one(node('Push', 'httpRequest', { url: 'https://push.acme.io/topic', method: 'POST', sendBody: true, contentType: 'raw', rawContentType: 'application/json', body: '{}' }, { typeVersion: 4.2 })), /with a JSON body\./);
});

test('merge: "keep matches" and "keep non-matches" are not described as a join', () => {
  const remove = one(node('M', 'merge', { mode: 'removeKeyMatches', propertyName1: 'id', propertyName2: 'id' }));
  assert.equal(remove, 'Keeps only the items that have no match in the other input, comparing the field `id`.');
  const keep = one(node('M', 'merge', { mode: 'keepKeyMatches', propertyName1: 'id', propertyName2: 'id' }));
  assert.equal(keep, 'Keeps only the items of the first input that have a match in the second input, comparing the field `id`.');
  const v2 = one(node('M', 'merge', { mode: 'combine', combinationMode: 'mergeByFields', mergeByFields: { values: [{ field1: 'id', field2: 'uid' }] }, joinMode: 'keepNonMatches' }, { typeVersion: 2 }));
  assert.doesNotMatch(v2, /^Joins/);
  assert.match(v2, /no match in the other input/);
});

test('merge: the join sentence agrees with the number of fields', () => {
  assert.equal(one(node('M', 'merge', { mode: 'mergeByKey', propertyName1: 'id', propertyName2: 'uid' })), 'Joins the items of its inputs where the field `id` matches.');
  assert.equal(one(node('M', 'merge', { mode: 'combine', combineBy: 'combineByFields', fieldsToMatchString: 'email' }, { typeVersion: 3 })), 'Joins the items of its inputs where the field `email` matches.');
  assert.equal(one(node('M', 'merge', { mode: 'combine', mergeByFields: { values: [{ field1: 'a', field2: 'a' }, { field1: 'b', field2: 'b' }] } }, { typeVersion: 2 })), 'Joins the items of its inputs where the fields `a` and `b` match.');
  assert.equal(one(node('M', 'merge', { mode: 'combine' }, { typeVersion: 3 })), 'Joins the items of its inputs where the fields chosen in the node match.');
});

test('execute workflow: an expression, a missing id, a plain string and a locator all read as sentences', () => {
  const expr = one(node('Call', 'executeWorkflow', { workflowId: { __rl: true, mode: 'id', value: '={{ $workflow.id }}' } }, { typeVersion: 1.2 }));
  assert.match(expr, /^Calls the sub-workflow chosen by the expression `\{\{ \$workflow\.id \}\}`\./);
  const none = one(node('Call', 'executeWorkflow', {}));
  assert.doesNotMatch(none, /sub-workflow a workflow/);
  assert.match(none, /^Calls a sub-workflow \(none is selected\)\./);
  assert.match(one(node('Call', 'executeWorkflow', { workflowId: 'aBc123' })), /^Calls the sub-workflow "aBc123"\./);
  assert.match(one(node('Call', 'executeWorkflow', { workflowId: { __rl: true, mode: 'id', value: 'aBc123' } }, { typeVersion: 1.2 })), /^Calls the sub-workflow "aBc123"\./);
  assert.match(one(node('Call', 'executeWorkflow', { workflowId: { __rl: true, mode: 'list', value: 'aBc123', cachedResultName: 'Send invoice' } }, { typeVersion: 1.2 })), /^Calls the sub-workflow "Send invoice"\./);
});

test('workflow tool: an expression id reads as a sentence', () => {
  const t = one(node('Lookup', L + 'toolWorkflow', { workflowId: { __rl: true, mode: 'id', value: '={{ $json.id }}' }, name: 'lookup' }));
  assert.match(t, /run the workflow chosen by the incoming `id` field as a tool called "lookup"/);
});

test('switch: no "one of 0 outputs" or "one of 1 output", and a shortened label keeps its code span closed', () => {
  const empty = one(node('Route', 'switch', {}));
  assert.doesNotMatch(empty, /\b0 outputs\b/);
  assert.match(empty, /^Routes each item to an output chosen by the rules set in the node\./);
  const single = one(node('Route', 'switch', { rules: { values: [{ conditions: { combinator: 'and', conditions: [{ leftValue: '={{ $json.event.message.attachment.payload.kind.name }}', rightValue: 'image', operator: { type: 'string', operation: 'equals' } }] } }] }, options: {} }, { typeVersion: 3.2 }));
  assert.doesNotMatch(single, /one of 1 output/);
  assert.match(single, /^Sends on only the items that match its one rule: "/);
  assert.equal((single.match(/`/g) || []).length % 2, 0, single);
  const two = one(node('Route', 'switch', { rules: { values: [{ outputKey: 'x' }, { outputKey: 'y' }] }, options: { fallbackOutput: 'extra' } }, { typeVersion: 3.2 }));
  assert.equal(two, 'Routes each item to one of 2 outputs by rule: "x" and "y". Items that match no rule go to a fallback output.');
});

test('chat model: a model chosen by an expression is not printed as raw "={{ }}"', () => {
  const t = one(node('Model', L + 'lmChatOpenAi', { model: { __rl: true, mode: 'id', value: '={{ $json.m }}' } }));
  assert.doesNotMatch(t, /=\{\{/);
  assert.equal(t, 'Provides the OpenAI model set by the incoming `m` field.');
  assert.equal(one(node('Model', L + 'lmChatOpenAi', { model: 'gpt-4o' })), 'Provides the OpenAI model gpt-4o.');
  const w = wf([node('Agent', L + 'agent', {}), node('Model', L + 'lmChatOpenAi', { model: { __rl: true, mode: 'id', value: "={{ $('Config').first().json.chatModel }}" } })], [['Model', 'Agent', { type: 'ai_languageModel' }]]);
  const d = describeAll(w, buildGraph(w));
  for (const n of w.nodes) assert.doesNotMatch(d.get(n).text, /=\{\{/, d.get(n).text);
  assert.match(d.get(w.nodes[0]).text, /It uses the model set by the `chatModel` field from "Config" \("Model"\)\./);
});

test('generic fallback: no invented "record", no odd plural, no mixed capitals', () => {
  assert.equal(one(node('Shots', 'n8n-nodes-acme.acmeThing', { operation: 'generateProductShots' })), 'Runs the "generate product shots" operation in Acme Thing.');
  const res = one(node('Pdf', 'n8n-nodes-acme.acmeThing', { resource: 'html_to_pdf' }));
  assert.doesNotMatch(res, /pdfs/);
  assert.equal(res, 'Works with the "html to pdf" resource in Acme Thing.');
  assert.equal(one(node('Render', 'n8n-nodes-acme.acmeThing', { resource: 'render', operation: 'createFromTemplate' })), 'Runs the "create from template" operation on a render in Acme Thing.');
  assert.equal(one(node('Tool', 'n8n-nodes-acme.acmeTool', { operation: 'getAll', resource: 'thing' })), 'Gives the agent an Acme tool (get all thing).');
});

test('service nodes: an operation without its own verb is written in lower case', () => {
  assert.match(one(node('Mark', 'gmail', { resource: 'message', operation: 'markAsRead' })), /^Runs the "mark as read" operation on an email in Gmail/);
});

test('memory and limit: a count of one is written as one', () => {
  assert.doesNotMatch(one(node('Mem', L + 'memoryBufferWindow', { contextWindowLength: 1 })), /1 exchanges/);
  assert.match(one(node('Mem', L + 'memoryBufferWindow', { contextWindowLength: 6 })), /remembering the last 6 exchanges\./);
  assert.equal(one(node('Top', 'limit', {})), 'Keeps only the first item and drops the rest.');
  assert.equal(one(node('Top', 'limit', { maxItems: 5, keep: 'lastItems' })), 'Keeps only the last 5 items and drops the rest.');
  assert.doesNotMatch(one(node('Top', 'limit', { maxItems: '={{ $json.n }}' })), /=\{\{|item\(s\)/);
});

test('edit fields from 3.3 on: no claim about other fields unless the export carries the toggle', () => {
  const fields = { assignments: { assignments: [{ id: 'a1', name: 'total', type: 'number', value: 3 }] }, options: {} };
  assert.equal(one(node('Shape', 'set', fields, { typeVersion: 3.4 })), 'Sets 1 field: `total`.');
  assert.match(one(node('Shape', 'set', { ...fields, includeOtherFields: false }, { typeVersion: 3.4 })), /All other fields are dropped\.$/);
  assert.match(one(node('Shape', 'set', { ...fields, includeOtherFields: true }, { typeVersion: 3.4 })), /Other fields are kept\.$/);
  assert.match(one(node('Shape', 'set', { fields: { values: [{ name: 'total', numberValue: 3 }] } }, { typeVersion: 3.2 })), /Other fields are kept\.$/);
  assert.match(one(node('Shape', 'set', { values: { number: [{ name: 'total', value: 3 }] } }, { typeVersion: 1 })), /Other fields are kept\.$/);
  assert.match(one(node('Shape', 'set', { values: { number: [{ name: 'total', value: 3 }] }, keepOnlySet: true }, { typeVersion: 1 })), /All other fields are dropped\.$/);
});

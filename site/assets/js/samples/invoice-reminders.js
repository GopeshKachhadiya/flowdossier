// Sample 2: a scheduled job that reminds customers about overdue invoices, one at a time.
// Written for FlowDossier as a demonstration. Hosts and values are placeholders.
export default {
  name: 'Overdue invoice reminders',
  nodes: [
    { id: 'b2e1d2c3-0001-4b20-8d02-000000000001', name: 'Sticky Note', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-60, -160], parameters: { content: '## Reminders\nRuns on weekday mornings. Each overdue invoice gets one email, then the reminder is logged by a separate workflow.', height: 160, width: 460, color: 5 } },
    { id: 'b2e1d2c3-0002-4b20-8d02-000000000002', name: 'Weekday mornings', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, 100], parameters: { rule: { interval: [{ field: 'cronExpression', expression: '0 9 * * 1-5' }] } } },
    { id: 'b2e1d2c3-0003-4b20-8d02-000000000003', name: 'Find overdue invoices', type: 'n8n-nodes-base.postgres', typeVersion: 2.5, position: [220, 100], parameters: { operation: 'executeQuery', query: "select id, customer_email, customer_name, amount_due, due_date\nfrom invoices\nwhere status = 'open' and due_date < current_date - interval '7 days'\norder by due_date", options: {} }, credentials: { postgres: { id: 'Hd3Kf8Ls2Pq9Wz1X', name: 'Billing database (read only)' } } },
    { id: 'b2e1d2c3-0004-4b20-8d02-000000000004', name: 'Anything overdue?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [440, 100], parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ id: 'c1', leftValue: '={{ $json.id }}', rightValue: '', operator: { type: 'number', operation: 'exists', singleValue: true } }] }, options: {} } },
    { id: 'b2e1d2c3-0005-4b20-8d02-000000000005', name: 'One invoice at a time', type: 'n8n-nodes-base.splitInBatches', typeVersion: 3, position: [680, 0], parameters: { batchSize: 1, options: {} } },
    { id: 'b2e1d2c3-0006-4b20-8d02-000000000006', name: 'Send the reminder', type: 'n8n-nodes-base.gmail', typeVersion: 2.1, position: [920, 120], parameters: { sendTo: '={{ $json.customer_email }}', subject: '=Reminder: invoice {{ $json.id }} is overdue', emailType: 'text', message: '=Hello {{ $json.customer_name }},\n\ninvoice {{ $json.id }} for {{ $json.amount_due }} was due on {{ $json.due_date }}. Could you let us know when we can expect payment?\n\nThank you', options: { appendAttribution: false } }, credentials: { gmailOAuth2: { id: 'Pp5Tt7Rr3Ee1Ww9Q', name: 'Gmail (accounts)' } }, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 },
    { id: 'b2e1d2c3-0007-4b20-8d02-000000000007', name: 'Log the reminder', type: 'n8n-nodes-base.executeWorkflow', typeVersion: 1.2, position: [1140, 120], parameters: { workflowId: { __rl: true, mode: 'list', value: 'k3JQ9sLm2XvT8bNa', cachedResultName: 'Write to the reminders log' }, workflowInputs: { mappingMode: 'defineBelow', value: { invoiceId: '={{ $("One invoice at a time").item.json.id }}' } }, options: {} } },
    { id: 'b2e1d2c3-0008-4b20-8d02-000000000008', name: 'Pause between emails', type: 'n8n-nodes-base.wait', typeVersion: 1.1, position: [1360, 120], webhookId: '0c9d8e7f-6a5b-4c3d-9e2f-1a0b9c8d7e6f', parameters: { amount: 2, unit: 'seconds' } },
    { id: 'b2e1d2c3-0009-4b20-8d02-000000000009', name: 'Post the summary', type: 'n8n-nodes-base.slack', typeVersion: 2.3, position: [920, -100], parameters: { select: 'channel', channelId: { __rl: true, mode: 'name', value: '#finance' }, text: '=Sent {{ $("Find overdue invoices").all().length }} overdue invoice reminders this morning.', otherOptions: {} }, credentials: { slackApi: { id: 'b7Jq2Lw9Xc3Rt5Ya', name: 'Slack bot' } } },
    { id: 'b2e1d2c3-0010-4b20-8d02-000000000010', name: 'Nothing to do', type: 'n8n-nodes-base.noOp', typeVersion: 1, position: [680, 240], parameters: {} },
  ],
  connections: {
    'Weekday mornings': { main: [[{ node: 'Find overdue invoices', type: 'main', index: 0 }]] },
    'Find overdue invoices': { main: [[{ node: 'Anything overdue?', type: 'main', index: 0 }]] },
    'Anything overdue?': { main: [[{ node: 'One invoice at a time', type: 'main', index: 0 }], [{ node: 'Nothing to do', type: 'main', index: 0 }]] },
    'One invoice at a time': { main: [[{ node: 'Post the summary', type: 'main', index: 0 }], [{ node: 'Send the reminder', type: 'main', index: 0 }]] },
    'Send the reminder': { main: [[{ node: 'Log the reminder', type: 'main', index: 0 }]] },
    'Log the reminder': { main: [[{ node: 'Pause between emails', type: 'main', index: 0 }]] },
    'Pause between emails': { main: [[{ node: 'One invoice at a time', type: 'main', index: 0 }]] },
  },
  pinData: {},
  active: true,
  settings: { executionOrder: 'v1', timezone: 'Europe/Berlin', saveDataErrorExecution: 'all' },
  meta: { templateCredsSetupCompleted: true },
  tags: [],
};

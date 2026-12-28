// Sample 1: a webhook that takes website leads, enriches them and files them in a CRM.
// Written for FlowDossier as a demonstration. Hosts and values are placeholders.
export default {
  name: 'Website lead intake to CRM',
  nodes: [
    { id: 'a1f0c1d2-0001-4a10-9c01-000000000001', name: 'Sticky Note', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-80, -140], parameters: { content: '## Lead intake\nThe website form posts here. Leads with a work email go to the CRM and to sales; the rest are logged for a manual look.', height: 180, width: 420, color: 4 } },
    { id: 'a1f0c1d2-0002-4a10-9c01-000000000002', name: 'New lead from the website', type: 'n8n-nodes-base.webhook', typeVersion: 2, position: [0, 120], webhookId: '5f2b8c1e-7a44-4d0b-9a3e-2c1d4e5f6a7b', parameters: { httpMethod: 'POST', path: 'website-lead', responseMode: 'responseNode', options: {} } },
    { id: 'a1f0c1d2-0003-4a10-9c01-000000000003', name: 'Tidy the fields', type: 'n8n-nodes-base.set', typeVersion: 3.4, position: [220, 120], parameters: { assignments: { assignments: [
      { id: 'f1', name: 'email', type: 'string', value: '={{ $json.body.email.trim().toLowerCase() }}' },
      { id: 'f2', name: 'fullName', type: 'string', value: '={{ $json.body.first_name }} {{ $json.body.last_name }}' },
      { id: 'f3', name: 'company', type: 'string', value: '={{ $json.body.company }}' },
      { id: 'f4', name: 'message', type: 'string', value: '={{ $json.body.message }}' },
    ] }, options: {} } },
    { id: 'a1f0c1d2-0004-4a10-9c01-000000000004', name: 'Has a work email?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [440, 120], parameters: { conditions: { options: { caseSensitive: false, leftValue: '', typeValidation: 'loose', version: 2 }, combinator: 'and', conditions: [
      { id: 'c1', leftValue: '={{ $json.email }}', rightValue: 'gmail.com', operator: { type: 'string', operation: 'notContains' } },
      { id: 'c2', leftValue: '={{ $json.email }}', rightValue: 'outlook.com', operator: { type: 'string', operation: 'notContains' } },
    ] }, options: {} } },
    { id: 'a1f0c1d2-0005-4a10-9c01-000000000005', name: 'Look up the company', type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position: [680, 20], parameters: { url: 'https://api.companydata.example/v2/companies/find', sendQuery: true, queryParameters: { parameters: [{ name: 'domain', value: '={{ $json.email.split("@")[1] }}' }] }, sendHeaders: true, headerParameters: { parameters: [{ name: 'x-api-key', value: '9f4c2a7d81e35b60c4d2f7a9138e5b6c' }] }, options: {} } },
    { id: 'a1f0c1d2-0006-4a10-9c01-000000000006', name: 'Create the contact', type: 'n8n-nodes-base.hubspot', typeVersion: 2.1, position: [900, 20], parameters: { resource: 'contact', operation: 'upsert', authentication: 'appToken', email: '={{ $("Tidy the fields").item.json.email }}', additionalFields: { companyName: '={{ $json.name }}', firstName: '={{ $("Tidy the fields").item.json.fullName }}' }, options: {} }, credentials: { hubspotAppToken: { id: 'Qm4x81TzPp0aLk2V', name: 'HubSpot (agency sandbox)' } } },
    { id: 'a1f0c1d2-0007-4a10-9c01-000000000007', name: 'Tell the sales channel', type: 'n8n-nodes-base.slack', typeVersion: 2.3, position: [1120, 20], parameters: { select: 'channel', channelId: { __rl: true, mode: 'name', value: '#sales-leads' }, text: '=New lead: {{ $("Tidy the fields").item.json.fullName }} from {{ $("Tidy the fields").item.json.company }}', otherOptions: {} }, credentials: { slackApi: { id: 'b7Jq2Lw9Xc3Rt5Ya', name: 'Slack bot' } } },
    { id: 'a1f0c1d2-0008-4a10-9c01-000000000008', name: 'Log for a manual look', type: 'n8n-nodes-base.googleSheets', typeVersion: 4.5, position: [680, 240], parameters: { operation: 'append', documentId: { __rl: true, mode: 'list', value: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEFG', cachedResultName: 'Leads to review' }, sheetName: { __rl: true, mode: 'list', value: 'gid=0', cachedResultName: 'Inbox' }, columns: { mappingMode: 'autoMapInputData', value: {} }, options: {} }, credentials: { googleSheetsOAuth2Api: { id: 'Zk1Vb6Nn8Mm2Qq4W', name: 'Google Sheets (ops)' } } },
    { id: 'a1f0c1d2-0009-4a10-9c01-000000000009', name: 'Answer the website', type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.1, position: [1340, 120], parameters: { respondWith: 'json', responseBody: '={{ { "received": true } }}', options: {} } },
  ],
  connections: {
    'New lead from the website': { main: [[{ node: 'Tidy the fields', type: 'main', index: 0 }]] },
    'Tidy the fields': { main: [[{ node: 'Has a work email?', type: 'main', index: 0 }]] },
    'Has a work email?': { main: [[{ node: 'Look up the company', type: 'main', index: 0 }], [{ node: 'Log for a manual look', type: 'main', index: 0 }]] },
    'Look up the company': { main: [[{ node: 'Create the contact', type: 'main', index: 0 }]] },
    'Create the contact': { main: [[{ node: 'Tell the sales channel', type: 'main', index: 0 }]] },
    'Tell the sales channel': { main: [[{ node: 'Answer the website', type: 'main', index: 0 }]] },
    'Log for a manual look': { main: [[{ node: 'Answer the website', type: 'main', index: 0 }]] },
  },
  pinData: {},
  active: false,
  settings: { executionOrder: 'v1' },
  meta: { templateCredsSetupCompleted: true },
  tags: [],
};

// Sample 3: an AI agent that reads the support inbox, looks things up and routes each email.
// Written for FlowDossier as a demonstration. Hosts, packages and values are placeholders.
export default {
  name: 'Support inbox triage agent',
  nodes: [
    { id: 'c3d2e3f4-0001-4c30-8e03-000000000001', name: 'Sticky Note', type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [-80, -180], parameters: { content: '## Triage\nThe agent reads each new email, may look up the order, and returns a category, an urgency and a draft reply.', height: 170, width: 480, color: 6 } },
    { id: 'c3d2e3f4-0002-4c30-8e03-000000000002', name: 'New email in the support inbox', type: 'n8n-nodes-base.gmailTrigger', typeVersion: 1.2, position: [0, 80], parameters: { pollTimes: { item: [{ mode: 'everyMinute' }] }, simple: false, filters: { labelIds: ['INBOX'], readStatus: 'unread' }, options: {} }, credentials: { gmailOAuth2: { id: 'Gg2Hh4Jj6Kk8Ll0M', name: 'Gmail (support inbox)' } } },
    { id: 'c3d2e3f4-0003-4c30-8e03-000000000003', name: 'Triage the email', type: '@n8n/n8n-nodes-langchain.agent', typeVersion: 1.7, position: [260, 80], parameters: { promptType: 'define', text: '=Subject: {{ $json.subject }}\nFrom: {{ $json.from.value[0].address }}\n\n{{ $json.text }}', hasOutputParser: true, options: { systemMessage: 'You triage support email for an online shop. Decide the category (billing, bug or other) and the urgency (low, normal or high). If the email mentions an order number, look the order up before you answer. Write a short, polite draft reply. Never promise refunds.' } } },
    { id: 'c3d2e3f4-0004-4c30-8e03-000000000004', name: 'Chat model', type: '@n8n/n8n-nodes-langchain.lmChatOpenAi', typeVersion: 1.2, position: [160, 320], parameters: { model: { __rl: true, mode: 'list', value: 'gpt-4o-mini', cachedResultName: 'gpt-4o-mini' }, options: { temperature: 0.2 } }, credentials: { openAiApi: { id: 'Oo1Ii3Uu5Yy7Tt9R', name: 'OpenAI (support)' } } },
    { id: 'c3d2e3f4-0005-4c30-8e03-000000000005', name: 'Conversation memory', type: '@n8n/n8n-nodes-langchain.memoryBufferWindow', typeVersion: 1.3, position: [320, 320], parameters: { sessionIdType: 'customKey', sessionKey: '={{ $json.threadId }}', contextWindowLength: 6 } },
    { id: 'c3d2e3f4-0006-4c30-8e03-000000000006', name: 'Look up an order', type: '@n8n/n8n-nodes-langchain.toolHttpRequest', typeVersion: 1.1, position: [480, 320], parameters: { toolDescription: 'Get the status of an order by its order number.', url: 'https://shop.example.com/api/orders/{orderNumber}', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', placeholderDefinitions: { values: [{ name: 'orderNumber', description: 'The order number, digits only', type: 'string' }] } }, credentials: { httpHeaderAuth: { id: 'Aa9Ss7Dd5Ff3Gg1H', name: 'Shop API key' } } },
    { id: 'c3d2e3f4-0007-4c30-8e03-000000000007', name: 'Answer format', type: '@n8n/n8n-nodes-langchain.outputParserStructured', typeVersion: 1.2, position: [640, 320], parameters: { schemaType: 'fromJson', jsonSchemaExample: '{\n  "category": "billing",\n  "urgency": "normal",\n  "draft": "Thank you for writing to us..."\n}' } },
    { id: 'c3d2e3f4-0008-4c30-8e03-000000000008', name: 'Route by category', type: 'n8n-nodes-base.switch', typeVersion: 3.2, position: [680, 80], parameters: { rules: { values: [
      { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: '={{ $json.output.category }}', rightValue: 'billing', operator: { type: 'string', operation: 'equals' } }] }, renameOutput: true, outputKey: 'billing' },
      { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ leftValue: '={{ $json.output.category }}', rightValue: 'bug', operator: { type: 'string', operation: 'equals' } }] }, renameOutput: true, outputKey: 'bug' },
    ] }, options: { fallbackOutput: 'extra' } } },
    { id: 'c3d2e3f4-0009-4c30-8e03-000000000009', name: 'Open a billing ticket', type: 'n8n-nodes-acme-helpdesk.acmeHelpdesk', typeVersion: 1, position: [940, -100], parameters: { resource: 'ticket', operation: 'create', subject: '={{ $("New email in the support inbox").item.json.subject }}', priority: '={{ $json.output.urgency }}' }, credentials: { acmeHelpdeskApi: { id: 'Xx2Cc4Vv6Bb8Nn0M', name: 'Helpdesk' } } },
    { id: 'c3d2e3f4-0010-4c30-8e03-000000000010', name: 'File a bug report', type: 'n8n-nodes-base.github', typeVersion: 1.1, position: [940, 80], parameters: { resource: 'issue', operation: 'create', owner: { __rl: true, mode: 'name', value: 'example-shop' }, repository: { __rl: true, mode: 'name', value: 'storefront' }, title: '={{ $("New email in the support inbox").item.json.subject }}', body: '={{ $("New email in the support inbox").item.json.text }}', labels: [{ label: 'from-support' }] }, credentials: { githubApi: { id: 'Mm1Nn3Bb5Vv7Cc9X', name: 'GitHub (bot account)' } }, onError: 'continueRegularOutput' },
    { id: 'c3d2e3f4-0011-4c30-8e03-000000000011', name: 'Save a draft reply', type: 'n8n-nodes-base.gmail', typeVersion: 2.1, position: [940, 260], parameters: { resource: 'draft', operation: 'create', subject: '=Re: {{ $("New email in the support inbox").item.json.subject }}', emailType: 'text', message: '={{ $json.output.draft }}', options: { threadId: '={{ $("New email in the support inbox").item.json.threadId }}' } }, credentials: { gmailOAuth2: { id: 'Gg2Hh4Jj6Kk8Ll0M', name: 'Gmail (support inbox)' } } },
    { id: 'c3d2e3f4-0012-4c30-8e03-000000000012', name: 'Tell the on-call person', type: 'n8n-nodes-base.telegram', typeVersion: 1.2, position: [1180, -100], parameters: { chatId: '={{ $env.ONCALL_CHAT_ID }}', text: '=Billing ticket opened: {{ $("New email in the support inbox").item.json.subject }}', additionalFields: {} }, credentials: { telegramApi: { id: 'Tt8Yy6Uu4Ii2Oo0P', name: 'Telegram bot' } } },
  ],
  connections: {
    'New email in the support inbox': { main: [[{ node: 'Triage the email', type: 'main', index: 0 }]] },
    'Triage the email': { main: [[{ node: 'Route by category', type: 'main', index: 0 }]] },
    'Chat model': { ai_languageModel: [[{ node: 'Triage the email', type: 'ai_languageModel', index: 0 }]] },
    'Conversation memory': { ai_memory: [[{ node: 'Triage the email', type: 'ai_memory', index: 0 }]] },
    'Look up an order': { ai_tool: [[{ node: 'Triage the email', type: 'ai_tool', index: 0 }]] },
    'Answer format': { ai_outputParser: [[{ node: 'Triage the email', type: 'ai_outputParser', index: 0 }]] },
    'Route by category': { main: [[{ node: 'Open a billing ticket', type: 'main', index: 0 }], [{ node: 'File a bug report', type: 'main', index: 0 }], [{ node: 'Save a draft reply', type: 'main', index: 0 }]] },
    'Open a billing ticket': { main: [[{ node: 'Tell the on-call person', type: 'main', index: 0 }]] },
  },
  pinData: {},
  active: false,
  settings: { executionOrder: 'v1' },
  meta: { templateCredsSetupCompleted: true },
  tags: [],
};

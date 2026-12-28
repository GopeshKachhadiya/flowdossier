// Node catalogue: base type name -> [label, category, service, host]
// category: trigger | logic | data | code | flow | action | ai | note
// "service" is the outside system the node talks to ('' = stays inside n8n).
// "host" is the usual API host for that service ('' when it depends on the account or setup).
import { baseType, humanize, str } from './util.js';

const C = {
  // --- triggers (core)
  webhook: ['Webhook', 'trigger', '', ''],
  scheduleTrigger: ['Schedule Trigger', 'trigger', '', ''],
  cron: ['Cron', 'trigger', '', ''],
  interval: ['Interval', 'trigger', '', ''],
  manualTrigger: ['Manual Trigger', 'trigger', '', ''],
  start: ['Start', 'trigger', '', ''],
  formTrigger: ['Form Trigger', 'trigger', '', ''],
  chatTrigger: ['Chat Trigger', 'trigger', '', ''],
  manualChatTrigger: ['Manual Chat Trigger', 'trigger', '', ''],
  errorTrigger: ['Error Trigger', 'trigger', '', ''],
  executeWorkflowTrigger: ['Execute Workflow Trigger', 'trigger', '', ''],
  emailReadImap: ['Email Trigger (IMAP)', 'trigger', 'IMAP mailbox', ''],
  rssFeedReadTrigger: ['RSS Feed Trigger', 'trigger', 'RSS feed', ''],
  localFileTrigger: ['Local File Trigger', 'trigger', '', ''],
  sseTrigger: ['SSE Trigger', 'trigger', '', ''],
  workflowTrigger: ['Workflow Trigger', 'trigger', '', ''],
  n8nTrigger: ['n8n Trigger', 'trigger', '', ''],
  mcpTrigger: ['MCP Server Trigger', 'trigger', '', ''],
  evaluationTrigger: ['Evaluation Trigger', 'trigger', '', ''],
  // --- logic and flow
  if: ['If', 'logic', '', ''],
  switch: ['Switch', 'logic', '', ''],
  filter: ['Filter', 'logic', '', ''],
  merge: ['Merge', 'logic', '', ''],
  compareDatasets: ['Compare Datasets', 'logic', '', ''],
  splitInBatches: ['Loop Over Items', 'flow', '', ''],
  wait: ['Wait', 'flow', '', ''],
  executeWorkflow: ['Execute Workflow', 'flow', '', ''],
  respondToWebhook: ['Respond to Webhook', 'flow', '', ''],
  stopAndError: ['Stop and Error', 'flow', '', ''],
  noOp: ['No Operation', 'flow', '', ''],
  form: ['Form', 'flow', '', ''],
  executionData: ['Execution Data', 'flow', '', ''],
  debugHelper: ['Debug Helper', 'flow', '', ''],
  stickyNote: ['Sticky Note', 'note', '', ''],
  // --- data shaping
  set: ['Edit Fields (Set)', 'data', '', ''],
  dateTime: ['Date & Time', 'data', '', ''],
  crypto: ['Crypto', 'data', '', ''],
  html: ['HTML', 'data', '', ''],
  htmlExtract: ['HTML Extract', 'data', '', ''],
  markdown: ['Markdown', 'data', '', ''],
  xml: ['XML', 'data', '', ''],
  splitOut: ['Split Out', 'data', '', ''],
  aggregate: ['Aggregate', 'data', '', ''],
  limit: ['Limit', 'data', '', ''],
  sort: ['Sort', 'data', '', ''],
  removeDuplicates: ['Remove Duplicates', 'data', '', ''],
  itemLists: ['Item Lists', 'data', '', ''],
  summarize: ['Summarize', 'data', '', ''],
  renameKeys: ['Rename Keys', 'data', '', ''],
  extractFromFile: ['Extract from File', 'data', '', ''],
  convertToFile: ['Convert to File', 'data', '', ''],
  readWriteFile: ['Read/Write Files from Disk', 'data', 'Server file system', ''],
  readBinaryFile: ['Read Binary File', 'data', 'Server file system', ''],
  readBinaryFiles: ['Read Binary Files', 'data', 'Server file system', ''],
  writeBinaryFile: ['Write Binary File', 'data', 'Server file system', ''],
  spreadsheetFile: ['Spreadsheet File', 'data', '', ''],
  moveBinaryData: ['Convert to/from binary data', 'data', '', ''],
  compression: ['Compression', 'data', '', ''],
  editImage: ['Edit Image', 'data', '', ''],
  // --- code and system
  code: ['Code', 'code', '', ''],
  function: ['Function', 'code', '', ''],
  functionItem: ['Function Item', 'code', '', ''],
  executeCommand: ['Execute Command', 'code', 'Server shell', ''],
  ssh: ['SSH', 'code', 'SSH server', ''],
  // --- generic network
  httpRequest: ['HTTP Request', 'action', '', ''],
  graphql: ['GraphQL', 'action', '', ''],
  rssFeedRead: ['RSS Read', 'action', 'RSS feed', ''],
  ftp: ['FTP', 'action', 'FTP/SFTP server', ''],
  emailSend: ['Send Email (SMTP)', 'action', 'SMTP mail server', ''],
  mqtt: ['MQTT', 'action', 'MQTT broker', ''],
  rabbitmq: ['RabbitMQ', 'action', 'RabbitMQ', ''],
  kafka: ['Kafka', 'action', 'Kafka', ''],
  n8n: ['n8n API', 'action', 'n8n API', ''],
  // --- communication
  gmail: ['Gmail', 'action', 'Gmail', 'gmail.googleapis.com'],
  gmailTrigger: ['Gmail Trigger', 'trigger', 'Gmail', 'gmail.googleapis.com'],
  slack: ['Slack', 'action', 'Slack', 'slack.com'],
  slackTrigger: ['Slack Trigger', 'trigger', 'Slack', 'slack.com'],
  telegram: ['Telegram', 'action', 'Telegram', 'api.telegram.org'],
  telegramTrigger: ['Telegram Trigger', 'trigger', 'Telegram', 'api.telegram.org'],
  discord: ['Discord', 'action', 'Discord', 'discord.com'],
  whatsApp: ['WhatsApp Business Cloud', 'action', 'WhatsApp (Meta)', 'graph.facebook.com'],
  whatsAppTrigger: ['WhatsApp Trigger', 'trigger', 'WhatsApp (Meta)', 'graph.facebook.com'],
  microsoftOutlook: ['Microsoft Outlook', 'action', 'Microsoft Outlook', 'graph.microsoft.com'],
  microsoftOutlookTrigger: ['Microsoft Outlook Trigger', 'trigger', 'Microsoft Outlook', 'graph.microsoft.com'],
  microsoftTeams: ['Microsoft Teams', 'action', 'Microsoft Teams', 'graph.microsoft.com'],
  twilio: ['Twilio', 'action', 'Twilio', 'api.twilio.com'],
  sendGrid: ['SendGrid', 'action', 'SendGrid', 'api.sendgrid.com'],
  mailchimp: ['Mailchimp', 'action', 'Mailchimp', ''],
  mailgun: ['Mailgun', 'action', 'Mailgun', 'api.mailgun.net'],
  sendInBlue: ['Brevo', 'action', 'Brevo', 'api.brevo.com'],
  mattermost: ['Mattermost', 'action', 'Mattermost', ''],
  matrix: ['Matrix', 'action', 'Matrix', ''],
  pushover: ['Pushover', 'action', 'Pushover', 'api.pushover.net'],
  twitter: ['X (Twitter)', 'action', 'X (Twitter)', 'api.twitter.com'],
  linkedIn: ['LinkedIn', 'action', 'LinkedIn', 'api.linkedin.com'],
  facebookGraphApi: ['Facebook Graph API', 'action', 'Facebook (Meta)', 'graph.facebook.com'],
  youTube: ['YouTube', 'action', 'YouTube', 'www.googleapis.com'],
  zoom: ['Zoom', 'action', 'Zoom', 'api.zoom.us'],
  // --- Google and Microsoft files/data
  googleSheets: ['Google Sheets', 'action', 'Google Sheets', 'sheets.googleapis.com'],
  googleSheetsTrigger: ['Google Sheets Trigger', 'trigger', 'Google Sheets', 'sheets.googleapis.com'],
  googleDrive: ['Google Drive', 'action', 'Google Drive', 'www.googleapis.com'],
  googleDriveTrigger: ['Google Drive Trigger', 'trigger', 'Google Drive', 'www.googleapis.com'],
  googleCalendar: ['Google Calendar', 'action', 'Google Calendar', 'www.googleapis.com'],
  googleCalendarTrigger: ['Google Calendar Trigger', 'trigger', 'Google Calendar', 'www.googleapis.com'],
  googleDocs: ['Google Docs', 'action', 'Google Docs', 'docs.googleapis.com'],
  googleBigQuery: ['Google BigQuery', 'action', 'Google BigQuery', 'bigquery.googleapis.com'],
  microsoftExcel: ['Microsoft Excel 365', 'action', 'Microsoft Excel', 'graph.microsoft.com'],
  microsoftOneDrive: ['Microsoft OneDrive', 'action', 'Microsoft OneDrive', 'graph.microsoft.com'],
  dropbox: ['Dropbox', 'action', 'Dropbox', 'api.dropboxapi.com'],
  googleCloudStorage: ['Google Cloud Storage', 'action', 'Google Cloud Storage', 'storage.googleapis.com'],
  box: ['Box', 'action', 'Box', 'api.box.com'],
  googleTasks: ['Google Tasks', 'action', 'Google Tasks', 'tasks.googleapis.com'],
  googleTranslate: ['Google Translate', 'action', 'Google Translate', 'translation.googleapis.com'],
  retrieverVectorStore: ['Vector Store Retriever', 'ai', '', ''],
  chat: ['Respond to Chat', 'ai', '', ''],
  awsS3: ['AWS S3', 'action', 'AWS S3', 'amazonaws.com'],
  s3: ['S3 (compatible storage)', 'action', 'S3-compatible storage', ''],
  // --- databases and tables
  airtable: ['Airtable', 'action', 'Airtable', 'api.airtable.com'],
  airtableTrigger: ['Airtable Trigger', 'trigger', 'Airtable', 'api.airtable.com'],
  notion: ['Notion', 'action', 'Notion', 'api.notion.com'],
  notionTrigger: ['Notion Trigger', 'trigger', 'Notion', 'api.notion.com'],
  postgres: ['Postgres', 'action', 'PostgreSQL database', ''],
  postgresTrigger: ['Postgres Trigger', 'trigger', 'PostgreSQL database', ''],
  mySql: ['MySQL', 'action', 'MySQL database', ''],
  microsoftSql: ['Microsoft SQL', 'action', 'Microsoft SQL Server', ''],
  supabase: ['Supabase', 'action', 'Supabase', ''],
  mongoDb: ['MongoDB', 'action', 'MongoDB', ''],
  redis: ['Redis', 'action', 'Redis', ''],
  baserow: ['Baserow', 'action', 'Baserow', ''],
  nocoDb: ['NocoDB', 'action', 'NocoDB', ''],
  snowflake: ['Snowflake', 'action', 'Snowflake', ''],
  elasticsearch: ['Elasticsearch', 'action', 'Elasticsearch', ''],
  dataTable: ['Data Table', 'action', '', ''],
  // --- business apps
  hubspot: ['HubSpot', 'action', 'HubSpot', 'api.hubapi.com'],
  hubspotTrigger: ['HubSpot Trigger', 'trigger', 'HubSpot', 'api.hubapi.com'],
  stripe: ['Stripe', 'action', 'Stripe', 'api.stripe.com'],
  stripeTrigger: ['Stripe Trigger', 'trigger', 'Stripe', 'api.stripe.com'],
  shopify: ['Shopify', 'action', 'Shopify', ''],
  shopifyTrigger: ['Shopify Trigger', 'trigger', 'Shopify', ''],
  wooCommerce: ['WooCommerce', 'action', 'WooCommerce', ''],
  wooCommerceTrigger: ['WooCommerce Trigger', 'trigger', 'WooCommerce', ''],
  wordpress: ['WordPress', 'action', 'WordPress', ''],
  salesforce: ['Salesforce', 'action', 'Salesforce', ''],
  pipedrive: ['Pipedrive', 'action', 'Pipedrive', 'api.pipedrive.com'],
  zendesk: ['Zendesk', 'action', 'Zendesk', ''],
  intercom: ['Intercom', 'action', 'Intercom', 'api.intercom.io'],
  clickUp: ['ClickUp', 'action', 'ClickUp', 'api.clickup.com'],
  trello: ['Trello', 'action', 'Trello', 'api.trello.com'],
  asana: ['Asana', 'action', 'Asana', 'app.asana.com'],
  jira: ['Jira', 'action', 'Jira', ''],
  jiraTrigger: ['Jira Trigger', 'trigger', 'Jira', ''],
  github: ['GitHub', 'action', 'GitHub', 'api.github.com'],
  githubTrigger: ['GitHub Trigger', 'trigger', 'GitHub', 'api.github.com'],
  gitlab: ['GitLab', 'action', 'GitLab', ''],
  linear: ['Linear', 'action', 'Linear', 'api.linear.app'],
  todoist: ['Todoist', 'action', 'Todoist', 'api.todoist.com'],
  typeformTrigger: ['Typeform Trigger', 'trigger', 'Typeform', 'api.typeform.com'],
  calendlyTrigger: ['Calendly Trigger', 'trigger', 'Calendly', 'api.calendly.com'],
  activeCampaign: ['ActiveCampaign', 'action', 'ActiveCampaign', ''],
  quickbooks: ['QuickBooks', 'action', 'QuickBooks', 'quickbooks.api.intuit.com'],
  xero: ['Xero', 'action', 'Xero', 'api.xero.com'],
  // --- AI: roots
  agent: ['AI Agent', 'ai', '', ''],
  agentTool: ['AI Agent Tool', 'ai', '', ''],
  chainLlm: ['Basic LLM Chain', 'ai', '', ''],
  chainSummarization: ['Summarization Chain', 'ai', '', ''],
  chainRetrievalQa: ['Question and Answer Chain', 'ai', '', ''],
  informationExtractor: ['Information Extractor', 'ai', '', ''],
  textClassifier: ['Text Classifier', 'ai', '', ''],
  sentimentAnalysis: ['Sentiment Analysis', 'ai', '', ''],
  openAi: ['OpenAI', 'ai', 'OpenAI', 'api.openai.com'],
  anthropic: ['Anthropic', 'ai', 'Anthropic', 'api.anthropic.com'],
  googleGemini: ['Google Gemini', 'ai', 'Google Gemini', 'generativelanguage.googleapis.com'],
  perplexity: ['Perplexity', 'ai', 'Perplexity', 'api.perplexity.ai'],
  mistralAi: ['Mistral AI', 'ai', 'Mistral AI', 'api.mistral.ai'],
  jinaAi: ['Jina AI', 'ai', 'Jina AI', 'api.jina.ai'],
  // --- AI: models
  lmChatOpenAi: ['OpenAI Chat Model', 'ai', 'OpenAI', 'api.openai.com'],
  lmOpenAi: ['OpenAI Model', 'ai', 'OpenAI', 'api.openai.com'],
  lmChatAnthropic: ['Anthropic Chat Model', 'ai', 'Anthropic', 'api.anthropic.com'],
  lmChatGoogleGemini: ['Google Gemini Chat Model', 'ai', 'Google Gemini', 'generativelanguage.googleapis.com'],
  lmChatGoogleVertex: ['Google Vertex Chat Model', 'ai', 'Google Vertex AI', 'aiplatform.googleapis.com'],
  lmChatOllama: ['Ollama Chat Model', 'ai', 'Ollama (self-hosted)', ''],
  lmOllama: ['Ollama Model', 'ai', 'Ollama (self-hosted)', ''],
  lmChatGroq: ['Groq Chat Model', 'ai', 'Groq', 'api.groq.com'],
  lmChatMistralCloud: ['Mistral Cloud Chat Model', 'ai', 'Mistral AI', 'api.mistral.ai'],
  lmChatAzureOpenAi: ['Azure OpenAI Chat Model', 'ai', 'Azure OpenAI', ''],
  lmChatOpenRouter: ['OpenRouter Chat Model', 'ai', 'OpenRouter', 'openrouter.ai'],
  lmChatDeepSeek: ['DeepSeek Chat Model', 'ai', 'DeepSeek', 'api.deepseek.com'],
  lmChatAwsBedrock: ['AWS Bedrock Chat Model', 'ai', 'AWS Bedrock', 'amazonaws.com'],
  lmChatXAiGrok: ['xAI Grok Chat Model', 'ai', 'xAI', 'api.x.ai'],
  // --- AI: embeddings
  embeddingsOpenAi: ['Embeddings OpenAI', 'ai', 'OpenAI', 'api.openai.com'],
  embeddingsGoogleGemini: ['Embeddings Google Gemini', 'ai', 'Google Gemini', 'generativelanguage.googleapis.com'],
  embeddingsOllama: ['Embeddings Ollama', 'ai', 'Ollama (self-hosted)', ''],
  embeddingsCohere: ['Embeddings Cohere', 'ai', 'Cohere', 'api.cohere.com'],
  embeddingsMistralCloud: ['Embeddings Mistral Cloud', 'ai', 'Mistral AI', 'api.mistral.ai'],
  embeddingsAzureOpenAi: ['Embeddings Azure OpenAI', 'ai', 'Azure OpenAI', ''],
  // --- AI: vector stores
  vectorStorePinecone: ['Pinecone Vector Store', 'ai', 'Pinecone', ''],
  vectorStoreQdrant: ['Qdrant Vector Store', 'ai', 'Qdrant', ''],
  vectorStoreSupabase: ['Supabase Vector Store', 'ai', 'Supabase', ''],
  vectorStorePGVector: ['Postgres PGVector Store', 'ai', 'PostgreSQL database', ''],
  vectorStoreInMemory: ['Simple Vector Store', 'ai', '', ''],
  vectorStoreWeaviate: ['Weaviate Vector Store', 'ai', 'Weaviate', ''],
  vectorStoreMilvus: ['Milvus Vector Store', 'ai', 'Milvus', ''],
  vectorStoreMongoDBAtlas: ['MongoDB Atlas Vector Store', 'ai', 'MongoDB', ''],
  // --- AI: memory
  memoryBufferWindow: ['Simple Memory', 'ai', '', ''],
  memoryPostgresChat: ['Postgres Chat Memory', 'ai', 'PostgreSQL database', ''],
  memoryRedisChat: ['Redis Chat Memory', 'ai', 'Redis', ''],
  memoryMongoDbChat: ['MongoDB Chat Memory', 'ai', 'MongoDB', ''],
  memoryMotorhead: ['Motorhead Memory', 'ai', 'Motorhead', ''],
  memoryZep: ['Zep Memory', 'ai', 'Zep', ''],
  memoryXata: ['Xata Memory', 'ai', 'Xata', ''],
  memoryManager: ['Chat Memory Manager', 'ai', '', ''],
  // --- AI: tools, parsers, loaders
  toolWorkflow: ['Call n8n Workflow Tool', 'ai', '', ''],
  toolHttpRequest: ['HTTP Request Tool', 'ai', '', ''],
  toolCode: ['Code Tool', 'ai', '', ''],
  toolCalculator: ['Calculator Tool', 'ai', '', ''],
  toolThink: ['Think Tool', 'ai', '', ''],
  toolWikipedia: ['Wikipedia Tool', 'ai', 'Wikipedia', 'wikipedia.org'],
  toolSerpApi: ['SerpApi (Google Search) Tool', 'ai', 'SerpApi', 'serpapi.com'],
  toolVectorStore: ['Vector Store Question Answer Tool', 'ai', '', ''],
  toolWolframAlpha: ['Wolfram Alpha Tool', 'ai', 'Wolfram Alpha', 'api.wolframalpha.com'],
  mcpClientTool: ['MCP Client Tool', 'ai', 'MCP server', ''],
  mcpClient: ['MCP Client', 'ai', 'MCP server', ''],
  outputParserStructured: ['Structured Output Parser', 'ai', '', ''],
  outputParserAutofixing: ['Auto-fixing Output Parser', 'ai', '', ''],
  outputParserItemList: ['Item List Output Parser', 'ai', '', ''],
  documentDefaultDataLoader: ['Default Data Loader', 'ai', '', ''],
  documentBinaryInputLoader: ['Binary Input Loader', 'ai', '', ''],
  textSplitterRecursiveCharacterTextSplitter: ['Recursive Character Text Splitter', 'ai', '', ''],
  textSplitterCharacterTextSplitter: ['Character Text Splitter', 'ai', '', ''],
  textSplitterTokenSplitter: ['Token Splitter', 'ai', '', ''],
  rerankerCohere: ['Reranker Cohere', 'ai', 'Cohere', 'api.cohere.com'],
};

export const TRIGGER_BASES = new Set(Object.keys(C).filter((k) => C[k][1] === 'trigger'));

export function isStickyType(type) {
  return baseType(type) === 'stickyNote';
}

export function isTriggerType(type) {
  const b = baseType(type);
  if (TRIGGER_BASES.has(b)) return true;
  if (b.endsWith('Tool')) return false;
  return /trigger$/i.test(b);
}

/** Service tool variants ("slackTool", "gmailTool") describe like their base node. */
export function toolBase(b) {
  if (b.endsWith('Tool') && b.length > 4 && !C[b]) {
    // "slackTool" -> slack; "telegramHitlTool" (human approval variant) -> telegram
    for (const root of [b.slice(0, -4), b.replace(/HitlTool$/, '')]) if (root !== b && C[root]) return root;
  }
  return b;
}

export function nodeInfo(type) {
  const b = baseType(type);
  const key = toolBase(b);
  const row = C[key];
  const asTool = key !== b;
  if (row) {
    return {
      base: b,
      key,
      known: true,
      label: asTool ? `${row[0]} Tool` : row[0],
      category: asTool ? 'ai' : row[1],
      service: row[2],
      host: row[3],
      asTool,
    };
  }
  let label = humanize(b.replace(/Trigger$/, '')) || str(type) || 'Unknown node';
  const trig = isTriggerType(type);
  if (trig) label += ' Trigger';
  return {
    base: b,
    key: b,
    known: false,
    label,
    category: trig ? 'trigger' : b.endsWith('Tool') ? 'ai' : 'action',
    service: humanize(b.replace(/(Trigger|Tool)$/, '')),
    host: '',
    asTool: b.endsWith('Tool'),
  };
}

export const CATEGORY_LABELS = {
  trigger: 'Trigger',
  logic: 'Logic',
  data: 'Data',
  code: 'Code',
  flow: 'Flow control',
  action: 'App or API',
  ai: 'AI',
  note: 'Note',
};

export const catalogSize = Object.keys(C).length;

// The guides, written for this site. Inline marks: `code`, **strong**, [text](target) where target is
// check:<id>, guide:<slug>, home, home#anchor, checks or guides. Blocks: a string is a paragraph;
// {ul}, {ol} and {check} are lists; {note} is a callout.

export const GUIDES = [
  {
    slug: 'client-handover-checklist',
    title: 'n8n client handover checklist',
    description: 'What to clean up, write down and transfer before an n8n workflow becomes the client\'s responsibility, in the order to do it.',
    lede: 'A workflow is handed over when the client can run it, change a credential and deal with a failed run without calling you. This is the list to work through before you say it is done.',
    sections: [
      { h: 'Before you export anything', body: [
        'Most handover problems are already in the workflow. Fix them while it is still yours.',
        { check: [
          'Every node has a name that says what it does. "HTTP Request3" tells the client nothing; "Look up the invoice" does. See [default node names](check:default-node-name).',
          'No key, token or password is typed into a parameter. Anything secret lives in a credential. See [hard-coded API keys](check:hardcoded-api-key).',
          'Pinned test data is removed. It is saved inside the export and often holds real customer records. See [pinned data](check:pinned-data).',
          'Disabled and unconnected nodes are deleted, or a sticky note says why they stay.',
          'An error workflow is set, so a failed run reaches a person. See [no error workflow](check:no-error-workflow).',
          'Every webhook that should not be public has authentication. See [webhook without authentication](check:webhook-no-auth).',
          'The time zone is set in the workflow settings if anything runs on a schedule.',
        ] },
      ] },
      { h: 'What to hand over', body: [
        'The export file alone is not a handover. The client needs the file and the knowledge that is in your head.',
        { ul: [
          '**The workflow export** (and any sub-workflows it calls, each as its own file).',
          '**A written description**: what starts it, what it does step by step, where it branches, and where the results end up.',
          '**A setup list**: every credential to create, every environment variable, every community node to install, every URL to register with another system.',
          '**A runbook**: how to tell that it is running, where to look when it fails, how to run a failed item again, and who to ask.',
          '**The list of known limits**: rate limits you hit, volumes you tested with, things you chose not to handle.',
        ] },
        'You can write these by hand, or [drop the export into FlowDossier](home) and edit what it produces.',
      ] },
      { h: 'Accounts and ownership', body: [
        'Credentials are never part of an export, and they should not be yours anyway. If the workflow runs on your API keys after handover, you are still paying for it and you are still the one who gets cut off.',
        { check: [
          'Each service account belongs to the client: their OpenAI organisation, their Google project, their Slack app.',
          'The client creates the credentials in their own n8n, or you create them together on a call and they keep the secrets.',
          'Any key you used during the build is revoked once theirs is in place.',
          'Billing for paid APIs is in their name, and they know roughly what a month costs.',
          'They have owner access to the n8n instance itself, not a member account under yours.',
        ] },
      ] },
      { h: 'The handover session', body: [
        'Thirty minutes with the workflow open is worth more than a long document nobody reads. Record it if the client agrees.',
        { ol: [
          'Run the workflow once with real input while they watch the execution.',
          'Break it on purpose (a wrong credential is enough) and show where the failure appears and what the error workflow sends.',
          'Let them fix it and retry the failed execution themselves.',
          'Show the two or three settings they are most likely to change: a channel name, a threshold, a schedule.',
          'Agree what counts as a bug you fix for free and for how long, and what is a change request.',
        ] },
      ] },
      { h: 'After the handover', body: [
        'Write down the date and the version you handed over, and keep a copy of the export. When a question arrives three months later you need to know whether the workflow in front of you is still the one you built.',
        { note: 'If you publish or reuse the workflow elsewhere, make a clean copy first. [Sharing a workflow safely](guide:share-n8n-workflow-safely) lists what an export carries with it.' },
      ] },
    ],
    related: ['default-node-name', 'no-error-workflow', 'pinned-data', 'webhook-no-auth', 'hardcoded-api-key'],
  },
  {
    slug: 'how-to-document-an-n8n-workflow',
    title: 'How to document an n8n workflow',
    description: 'What a useful workflow document contains, who reads each part, and how to keep it short enough that it is still correct next month.',
    lede: 'Good documentation answers three questions for three different readers: what does it do (the client), what does it need (whoever installs it), and what do I do when it breaks (whoever is on call).',
    sections: [
      { h: 'Start with one paragraph', body: [
        'Write the purpose in plain words before anything else: what event starts the workflow, what it produces, and for whom. If you cannot say it in three sentences, the workflow is probably doing two jobs and the document will be confusing for the same reason.',
        'Example: "When a form on the website is submitted, this workflow checks whether the sender used a work address, creates a contact in the CRM, and tells the sales channel. Private addresses are written to a spreadsheet for a manual look."',
      ] },
      { h: 'Describe the path, not the nodes', body: [
        'A list of nodes in the order they sit on the canvas is not a description. Readers want to follow one item from the trigger to the end.',
        { ul: [
          'Number the steps along the main path.',
          'At every If or Switch, say in words what the condition is and what happens on each side.',
          'Say where a loop starts and what ends it.',
          'For sub-nodes of an AI agent (model, memory, tools), describe them under the agent they belong to instead of as separate steps.',
          'Mention what is skipped: disabled nodes, branches that lead nowhere.',
        ] },
        'Name things the way the reader sees them in n8n. If the node is called "Create the contact", use that name, in quotes, so they can find it.',
      ] },
      { h: 'List what it depends on', body: [
        'This is the part people need on day one and the part most often missing.',
        { ul: [
          '**Credentials**: the type (for example "Slack API") and which nodes use each one. The export stores only the name and an ID, never the secret.',
          '**Variables**: every `$env.NAME` and `$vars.name` the expressions read.',
          '**Incoming URLs**: each webhook path, its HTTP method and how it authenticates callers.',
          '**Outside hosts**: the APIs it calls. Someone may have to allow them through a firewall.',
          '**Other workflows**: any workflow it calls by ID. The ID changes when the workflow is imported elsewhere. See [sub-workflow dependency](check:sub-workflow-dependency).',
          '**Community nodes**: packages that must be installed before the import works. See [community node](check:community-node).',
        ] },
      ] },
      { h: 'Say what happens when it fails', body: [
        'For each step that talks to another system, a reader should be able to find out: does it retry, does the workflow stop or carry on, and does anybody get told. "Continue on fail" without a note is the usual cause of workflows that fail silently for weeks. See [errors that are swallowed](check:continue-on-fail).',
        'Then write the recovery steps: where failed executions are listed, how to retry one, and what cannot simply be retried (a payment, an email that already went out).',
      ] },
      { h: 'Put notes where the reader is', body: [
        'A document in a shared drive is read once. Notes on the canvas are read every time someone opens the workflow.',
        { ul: [
          'One sticky note near the trigger with the purpose paragraph.',
          'A sticky note over each group of nodes that does one job.',
          'The node\'s own Notes field for anything surprising about a single node, such as a rate limit or a workaround.',
        ] },
        'FlowDossier Pro can write its walkthrough back onto the canvas as sticky notes, so the document and the workflow travel in one file.',
      ] },
      { h: 'Keep it true', body: [
        'A document that is wrong is worse than none. Keep it short, generate what can be generated from the workflow itself, and put the date and the workflow version on it. When the workflow changes, regenerate the document instead of patching it by hand.',
        { note: '[FlowDossier](home) writes the walkthrough, dependency list and runbook from the export file. Read it before you send it: it describes what the workflow is set up to do, and only you know what it was meant to do.' },
      ] },
    ],
    related: ['no-documentation', 'default-node-name', 'continue-on-fail', 'sub-workflow-dependency', 'community-node'],
  },
  {
    slug: 'share-n8n-workflow-safely',
    title: 'Sharing an n8n workflow safely',
    description: 'What an n8n export file really contains, what to remove before you post it in a forum or sell it as a template, and what to do if a key has already gone out.',
    lede: 'An n8n export never contains the secrets stored in credentials. It does contain everything typed into a node, and that is where keys, customer data and details of your server end up.',
    sections: [
      { h: 'What is in an export file', body: [
        { ul: [
          '**Every node parameter**, exactly as typed: URLs, headers, query strings, message texts, code.',
          '**Credential references**: the name you gave each credential and its internal ID. Not the secret.',
          '**Pinned data**: test items you pinned to a node, saved in full.',
          '**Workflow settings**: time zone, error workflow ID, who may call it.',
          '**Instance details**: an instance ID in the `meta` block, internal IDs of the workflow and of webhooks.',
          '**Sticky notes and node notes**, including anything you wrote to yourself.',
        ] },
      ] },
      { h: 'What to remove', body: [
        { check: [
          '**Keys in parameters.** A token pasted into an HTTP Request header or a URL query is the most common leak. See [API key written into a node](check:hardcoded-api-key).',
          '**Passwords**, including the `user:password@host` form inside connection URLs. See [password written into a node](check:hardcoded-password).',
          '**Pinned data.** It is often a real customer record. See [pinned data](check:pinned-data).',
          '**Personal data in fixed values**: your own address as the default recipient, a client\'s phone number in a test message. See [personal data in parameters](check:personal-data-literal).',
          '**Credential names and IDs.** A name like "Acme Corp production Stripe" tells readers who your client is.',
          '**The instance ID and internal IDs.** They are not secrets, but they link the file to your server.',
          '**Internal addresses**: hostnames, private IP addresses and webhook paths that exist only on your network.',
        ] },
        'Search the raw JSON as well as the editor. A value in a collapsed option or a disabled node is easy to miss on the canvas and plain to see in the file.',
      ] },
      { h: 'Replace, do not delete', body: [
        'A template with holes in it does not import cleanly and leaves the next person guessing. Put a clear placeholder where each value was, such as `REPLACE_WITH_YOUR_API_KEY`, and keep the parameter name so they can see what belongs there. Give credentials neutral names like "Slack account".',
        'The share-safe export in [FlowDossier](home) does this in one step and lists every change it made. It is free. It works on known patterns, so read the result once before you publish it.',
      ] },
      { h: 'If a key has already been shared', body: [
        'Deleting the post is not enough. Assume the key was copied.',
        { ol: [
          'Revoke the key at the provider and create a new one.',
          'Put the new key in an n8n credential, not back into the node.',
          'Check the provider\'s usage log for calls you did not make.',
          'If the file was in a public repository, remember that the key is still in the history.',
        ] },
      ] },
      { h: 'Before you press publish', body: [
        { check: [
          'Import the cleaned file into an empty n8n and open every node.',
          'Search the JSON for `key`, `token`, `secret`, `password`, `Bearer` and your own domain.',
          'Confirm there is no `pinData` block with content.',
          'Add a sticky note that says what the workflow needs to run.',
        ] },
        { note: 'Handing a workflow to a paying client is a different job from publishing it. For that, see the [client handover checklist](guide:client-handover-checklist).' },
      ] },
    ],
    related: ['hardcoded-api-key', 'hardcoded-password', 'hardcoded-private-key', 'pinned-data', 'personal-data-literal', 'credential-ids-embedded'],
  },
  {
    slug: 'n8n-webhook-security-checklist',
    title: 'n8n webhook security checklist',
    description: 'A webhook is a public URL that runs your workflow. Ten things to check before one goes live: authentication, input, responses and what happens when it is abused.',
    lede: 'Anyone who learns a webhook URL can call it. Treat every Webhook node as a small public API and check it the way you would check one.',
    sections: [
      { h: 'Who is allowed to call it', body: [
        { check: [
          '**Authentication is on.** The Webhook node supports Basic Auth, Header Auth and JWT Auth. "None" is right only for a URL that is meant to be public. See [webhook without authentication](check:webhook-no-auth).',
          '**Signed senders are verified.** Services such as Stripe or GitHub sign each request. Compare the signature in a Code node before you act on the body; a secret path is not a signature.',
          '**The secret is in a credential**, not in the path and not in a query parameter. URLs are written to logs along the whole route.',
          '**Only the methods you need are accepted.** A webhook that takes POST should not also answer GET.',
          '**Chat and form triggers are checked too.** A public chat trigger wired to an AI model spends your money for anyone who finds it. See [public chat without authentication](check:public-chat-no-auth).',
        ] },
      ] },
      { h: 'What comes in', body: [
        'The body, headers and query of a request are written by the caller. Nothing in them is trustworthy until you have checked it.',
        { check: [
          '**Required fields are checked first**, and the workflow stops with a clear answer when one is missing.',
          '**Input never goes straight into a command or a query.** Use query parameters for SQL and avoid building shell commands from request data. See [SQL built from expressions](check:sql-expression-interpolation) and [command built from input](check:shell-command-injection).',
          '**Input never chooses the address of an outgoing call** unless you compare it against a list of allowed hosts. See [request URL taken from input](check:http-url-from-input).',
          '**Input given to an AI agent with tools is treated as hostile.** See [agent tools and untrusted input](check:agent-tools-untrusted-input).',
        ] },
      ] },
      { h: 'What goes out', body: [
        { check: [
          '**The caller always gets an answer.** If the node is set to respond with a Respond to Webhook node, every branch has to reach one, or callers wait until they time out. See [webhook response missing](check:webhook-response-missing).',
          '**Errors do not leak details.** Answer with a short message and a status code; keep stack traces and upstream error bodies in the execution log.',
          '**Slow work happens after the answer.** Respond first, then process, if the sender retries on a timeout.',
        ] },
      ] },
      { h: 'When it is abused or fails', body: [
        { check: [
          '**Repeated deliveries do no harm.** Senders retry. Use an ID from the request to skip one you have already handled.',
          '**There is a limit somewhere.** n8n does not rate-limit webhooks; a reverse proxy or the sender\'s own settings has to.',
          '**Failures reach a person.** Set an error workflow. See [no error workflow](check:no-error-workflow).',
          '**The test URL is not the one in production.** The test URL only answers while the editor is listening. See [test webhook URL in use](check:test-webhook-url).',
        ] },
        { note: 'To see which of these apply to a workflow you already have, [drop its export into FlowDossier](home). The checks run on the file in your browser.' },
      ] },
    ],
    related: ['webhook-no-auth', 'public-chat-no-auth', 'webhook-response-missing', 'respond-node-unused', 'test-webhook-url', 'http-url-from-input'],
  },
  {
    slug: 'n8n-workflow-audit-checklist',
    title: 'n8n workflow audit checklist',
    description: 'A review to run before a workflow goes live or changes hands: secrets, entry points, failure handling, structure, outgoing calls, code, loops and dependencies.',
    lede: 'A workflow that works on the canvas is not the same as one that is ready to run unattended. This is the review to do in between, grouped the way the problems tend to cluster.',
    sections: [
      { h: 'Secrets and data', body: [
        { check: [
          'No key, token, password or private key sits in a node parameter. See [API keys](check:hardcoded-api-key), [passwords](check:hardcoded-password), [private keys](check:hardcoded-private-key).',
          'No pinned data is left on any node. See [pinned data](check:pinned-data).',
          'Fixed values contain no personal data that should not travel with the file.',
        ] },
      ] },
      { h: 'Entry points', body: [
        { check: [
          'Every webhook has authentication or is public on purpose.',
          'Every webhook path that expects an answer gets one on every branch.',
          'The workflow has a trigger, and it is the one you expect. A workflow that only has a manual trigger will never run by itself. See [manual trigger only](check:manual-only).',
        ] },
        'The [webhook security checklist](guide:n8n-webhook-security-checklist) goes into detail.',
      ] },
      { h: 'Failure handling', body: [
        { check: [
          'An error workflow is set. See [no error workflow](check:no-error-workflow).',
          'Nodes set to continue on error have a reason, and something looks at the error. See [errors that are swallowed](check:continue-on-fail).',
          'An error output that exists is connected to something. See [error output not connected](check:error-output-unconnected).',
          'Failed executions are saved, or there is nothing to look at afterwards. See [failed executions not saved](check:error-executions-not-saved).',
          'Calls to outside services retry where a retry is harmless. See [no retry on outgoing calls](check:http-no-retry).',
        ] },
      ] },
      { h: 'Structure', body: [
        { check: [
          'Expressions refer only to nodes that exist. Renaming a node breaks references in text fields that n8n does not always update. See [broken expression reference](check:broken-expression-reference).',
          'No two nodes share a name, and none is left with its default name.',
          'There are no orphaned, unreachable or forgotten disabled nodes. See [orphan node](check:orphan-node) and [unreachable node](check:unreachable-node).',
          'No node type in use is deprecated. See [deprecated node](check:deprecated-node).',
        ] },
      ] },
      { h: 'Outgoing calls and code', body: [
        { check: [
          'Certificate checks are on. See [SSL verification disabled](check:ssl-verification-disabled).',
          'Calls use `https`. See [plain HTTP](check:plain-http).',
          'SQL uses query parameters, not expressions pasted into the query text. See [SQL built from expressions](check:sql-expression-interpolation).',
          'No shell command is built from incoming data. See [command built from input](check:shell-command-injection).',
          'Code nodes are short enough to read, and do not make network calls nobody would look for. See [hidden HTTP in code](check:code-hidden-http).',
        ] },
      ] },
      { h: 'Loops, waits and schedules', body: [
        { check: [
          'Every loop has a way out. See [loop without an exit](check:loop-no-exit).',
          'A Loop Over Items node has its loop branch connected back. See [loop not closed](check:loop-not-closed).',
          'Schedules have a time zone, so "9 in the morning" means the client\'s morning. See [schedule without a time zone](check:schedule-no-timezone).',
        ] },
      ] },
      { h: 'Dependencies', body: [
        { check: [
          'Community nodes are listed, with versions, and installed on the target. See [community node](check:community-node).',
          'Sub-workflows are exported too and their IDs are re-selected after import.',
          'Environment variables are documented. See [environment variables required](check:env-variables-required).',
          'AI model nodes have an output limit, so one odd input cannot run up a bill. See [no output limit](check:ai-no-output-limit).',
        ] },
        { note: 'FlowDossier runs these checks on an export file in your browser and explains each result. The [full list of checks](checks) is public. It reads the file only: it cannot see your credentials, your server or your executions, so it is a review aid and not a security audit.' },
      ] },
    ],
    related: ['broken-expression-reference', 'no-error-workflow', 'continue-on-fail', 'loop-no-exit', 'ssl-verification-disabled', 'sql-expression-interpolation'],
  },
  {
    slug: 'what-a-client-needs-to-run-an-n8n-workflow',
    title: 'What a client needs to run an n8n workflow',
    description: 'A plain list for the person receiving a workflow: the n8n instance, the accounts, the setup steps after import, and what it takes to keep it running.',
    lede: 'A workflow file is a recipe, not a meal. This is what the receiving side needs before the file does anything, written so you can send it to a client as it stands.',
    sections: [
      { h: 'A place to run it', body: [
        { ul: [
          '**An n8n instance** the client controls: n8n Cloud or a self-hosted server. They should hold the owner account.',
          '**A version that is recent enough.** A workflow built on a newer n8n may use node versions an older instance does not know. Note the version you built on.',
          '**A public address**, if the workflow has webhooks. Other systems must be able to reach it over `https`.',
          '**The right time zone** on the instance or in the workflow settings, for anything on a schedule.',
        ] },
      ] },
      { h: 'Accounts with every service it touches', body: [
        'The workflow file names the services but carries no access to them. For each one the client needs their own account with enough permission for what the workflow does, and usually an API key or an OAuth app.',
        { ul: [
          'Write down the scope each credential needs. "A Slack app that can post to one channel" is easier to approve than "Slack access".',
          'For paid APIs, name the plan the volume requires and what a typical month costs.',
          'For AI models, say which model the workflow asks for. Not every account can use every model.',
        ] },
      ] },
      { h: 'Setup after import', body: [
        'Importing the file is step one of several. In order:',
        { ol: [
          'Install any community nodes the workflow uses. Without them the import shows unknown nodes.',
          'Set the environment variables or n8n variables the expressions read.',
          'Create each credential, then open every node that shows a warning and select it.',
          'Import any sub-workflows and re-select them in the nodes that call them. Their IDs are different on a new instance.',
          'Set the error workflow in the workflow settings.',
          'Run it once by hand with test input and read the execution.',
          'Activate it. Only then do production webhook URLs and schedules work.',
          'Give each production webhook URL to the system that should call it.',
        ] },
        'The setup checklist tab in [FlowDossier](home) writes this list for a specific workflow, with the real credential types, variable names and webhook paths filled in.',
      ] },
      { h: 'Someone who looks after it', body: [
        'Unattended does not mean unowned. Decide before go-live:',
        { check: [
          'Who receives the message when a run fails.',
          'Who can log in to n8n and retry an execution.',
          'Who is told when an API key is about to expire or a password changes.',
          'Who decides about changes, and who is allowed to make them.',
          'How long execution data is kept, and whether it contains personal data.',
        ] },
      ] },
      { h: 'A copy that can be restored', body: [
        'Keep the export file, the list of credentials (types and owners, not the secrets) and the document that explains the workflow in one place the client owns. If the instance is lost, those three things are enough to rebuild it.',
        { note: 'Builders: the [client handover checklist](guide:client-handover-checklist) is the same ground from your side of the table.' },
      ] },
    ],
    related: ['community-node', 'sub-workflow-dependency', 'env-variables-required', 'inactive-workflow', 'no-error-workflow', 'schedule-no-timezone'],
  },
];

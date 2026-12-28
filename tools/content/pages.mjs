// Copy for the home page, privacy, terms, the thank-you page and the 404 page.
// Every claim here has to match what the code does; numbers are passed in from the code, never typed.

export const UPDATED = '28 December 2026';

export const HOME = {
  label: 'For people who build n8n workflows for clients',
  h1: 'Turn an n8n workflow into a handover document your client can read.',
  lede: 'Drop a workflow export. You get a plain-English walkthrough, a diagram, a setup checklist, the credentials and services it needs, a review with fixes, and a runbook. It all happens in your browser: the file is never uploaded.',
  points: [
    'No account and no upload. The page makes no network request after it has loaded.',
    'Written from the workflow itself by fixed rules. No AI model reads your client\'s workflow.',
    'Free to use. Pro adds your branding, bulk dossiers and two more exports for a single payment.',
  ],
  get: (n) => [
    ['Walkthrough', 'Each trigger, then every step in order, in plain words. Branches, loops and AI sub-nodes are explained where they happen.'],
    ['Diagram', 'The canvas redrawn as a clean picture with readable labels and your sticky notes. Zoom and pan on screen; it prints with the dossier.'],
    ['Setup checklist', 'What the client has to create before it runs: credentials, variables, community nodes, sub-workflows, webhook URLs, schedules.'],
    ['Services and data', 'Every outside service and host the workflow talks to, which nodes use them, and which AI models it calls.'],
    ['Findings', `${n.rules} checks for the things that go wrong after handover: keys typed into nodes, open webhooks, swallowed errors, loops with no exit. Each one says why it matters and how to fix it.`],
    ['Runbook', 'How to tell it is running, where to look when it fails, and what is safe to run again.'],
    ['Node reference', `One line per node, searchable. ${n.types} node types have their own description; anything else gets a careful generic one.`],
  ],
  proof: [
    ['Watch the Network tab', 'Open your browser\'s developer tools, switch to Network, then drop a workflow. No request appears. Exports are files written by the page itself.'],
    ['Go offline first', 'Load this page, turn off Wi-Fi, then use the tool. Everything works, because there is no server to talk to.'],
    ['Read the page\'s own rule', 'View the source of this page. Its content security policy says `connect-src \'none\'`, so the browser itself refuses any attempt by this page to send data anywhere.'],
    ['Read the code', 'The site is plain HTML, CSS and unminified JavaScript with no third-party scripts or fonts. The source is public for anyone to audit.'],
  ],
  free: (n) => [
    'Every section: overview, diagram, walkthrough, setup checklist, services, findings, runbook, node reference',
    `All ${n.rules} checks, with reasons and fixes`,
    'Markdown export and print/PDF, with a small credit line',
    'Share-safe JSON: a copy with secrets, personal data and IDs replaced',
    'One workflow at a time',
  ],
  faq: (c) => [
    ['Is my workflow uploaded anywhere?', [
      'No. The file is read by JavaScript running in your browser tab and never leaves it. There is no server behind this site that could receive it; the site is a set of static files.',
      'You do not have to take that on trust: the [privacy section](home#privacy) lists four ways to check it yourself.',
    ]],
    ['Which files can it read?', [
      'A workflow exported from n8n as JSON ("Download" in the editor menu), JSON copied from the canvas, an export that holds several workflows in one array, and the wrapper format the public template library uses.',
      'It cannot read a screenshot, and it does not connect to your n8n instance.',
    ]],
    ['Does it use AI to write the text?', [
      'No. The text is produced by fixed rules that read each node\'s type and settings, so the same workflow always gives the same document and nothing is sent to a model.',
      `${c.types} node types have a description written for them. Any other node, including community nodes, gets a generic description built from its name, type and settings. Read the dossier before you send it: it describes what the workflow is set up to do, and only you know what it was meant to do.`,
    ]],
    ['Is the findings list a security audit?', [
      'No. The checks read the export file only. They cannot see your credentials, your server, your network or how the workflow behaves when it runs. They catch common, checkable problems; a clean list does not mean a workflow is secure.',
      `Every check is documented on its own page, including what it deliberately ignores: see [all ${c.rules} checks](checks).`,
    ]],
    ['What does Pro add, and is it a subscription?', [
      `Pro is ${c.price} once, per person. There is no subscription and no renewal.`,
      'It adds a branded PDF (your logo, colour and name, the client\'s name, a cover page, no credit line), several workflows in one dossier with an index, annotated JSON that writes the walkthrough back onto the canvas as sticky notes, and the findings as a CSV file.',
    ]],
    ['How does the licence work?', [
      'After paying you get a licence code. Paste it under Unlock Pro and it is checked in your browser against a public key built into the page, so unlocking works offline and there is no account or licence server.',
      'The code is saved in this browser only. Keep it somewhere safe and paste it again on your other devices.',
    ]],
    ['Can I get a refund?', [
      `Yes, within ${c.refundDays} days of buying, through Whop, where the payment is made. See the [terms](terms).`,
    ]],
    ['Where do I get help or report a wrong description?', [
      `Open an issue on [GitHub](${c.issuesUrl}). Issues are public, so remove anything secret from a workflow before attaching it; the share-safe export does that for you.`,
      `Affiliates earn 30% per sale through Whop: [become an affiliate](${c.affiliateUrl}).`,
    ]],
  ],
};

export const PRIVACY = (c) => ({
  title: 'Privacy',
  description: `What ${c.brand} does and does not do with your workflow files, what is stored in your browser, and who else is involved when you pay.`,
  lede: `The short version: your workflow never leaves your browser, the site has no analytics or tracking, and the only things saved are saved on your own device.`,
  sections: [
    { h: 'Your workflow files', body: [
      `When you drop, choose or paste a workflow, it is read by JavaScript running in your browser tab. It is not uploaded, because there is nothing to upload it to: ${c.brand} is a set of static files with no server-side program behind it.`,
      'The dossier, the diagram and every export (Markdown, JSON, CSV, the printed PDF) are produced in the tab and saved by your browser as ordinary downloads. Closing or reloading the tab discards the workflow.',
      'The pages carry a content security policy with `connect-src \'none\'`. That is an instruction to your browser to block this site\'s own scripts from making network requests, so the claim does not rest on trust alone.',
    ] },
    { h: 'What is stored in your browser', body: [
      'Two things can be saved in this browser\'s local storage, and only if you use the features that need them:',
      { ul: [
        '**Your Pro licence code**, so that you do not have to paste it on every visit.',
        '**Your branding settings**: agency name, prepared-by line, client name, date, confidentiality line, accent colour and logo image.',
      ] },
      'Neither is sent anywhere. "Remove the code from this browser" in the Unlock Pro dialog deletes the licence code; clearing the site data in your browser settings deletes both. The site sets no cookies.',
    ] },
    { h: 'No analytics, no tracking', body: [
      'There are no analytics scripts, no advertising pixels, no embedded third-party content and no web fonts loaded from another domain. Every file the page needs comes from this site.',
    ] },
    { h: 'The web host', body: [
      'The site is served by GitHub Pages. Like any web host, GitHub receives your IP address and the usual request details when your browser fetches the pages, and may keep them in its logs under [GitHub\'s privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement). We do not have access to those logs.',
    ] },
    { h: 'Buying Pro', body: [
      'Payment is handled by Whop on its own checkout page. Card and payment details go to Whop and its payment processors, never to this site. Whop shares the order with the seller (for example the email address used for the purchase), which is used only to issue the licence and to handle refunds and support for that order. Whop\'s own privacy policy covers what it collects.',
      'A licence code contains a licence ID, the date it was issued and, if one was given, a name. It is checked in your browser against a public key; the check makes no network request.',
    ] },
    { h: 'Support', body: [
      `Support happens through [GitHub issues](${c.issuesUrl}), which are public. Do not attach a workflow that still contains keys, passwords or customer data. The share-safe export on the tool removes them.`,
    ] },
    { h: 'Changes to this page', body: [
      `If this page changes, the earlier versions stay visible in the history of the [public repository](${c.repoUrl}).`,
    ] },
  ],
});

export const TERMS = (c) => ({
  title: 'Terms',
  description: `The terms for using ${c.brand} and for the Pro licence: what you get, the ${c.refundDays}-day refund, and the limits of what the tool can tell you.`,
  lede: 'Plain terms for a small tool. Using the site means you accept them.',
  sections: [
    { h: 'What the tool is', body: [
      `${c.brand} reads an n8n workflow export in your browser and produces documents about it. The free version is available to anyone without an account.`,
      `${c.disclaimer} "n8n" is used here only to describe the file format the tool reads.`,
    ] },
    { h: 'The Pro licence', body: [
      `Pro costs ${c.price} as a ${c.priceNote}. There is no subscription.`,
      { ul: [
        'A licence is for one person. You may use it on all of your own devices and browsers.',
        'You may use it for any number of workflows and clients, including paid client work.',
        'A team needs one licence per person who uses the Pro features.',
        'Do not publish or share your licence code. A code that has been shared publicly may be left out of future versions.',
        'The licence covers the Pro features of the version you bought and later updates to it that are published on this site.',
      ] },
    ] },
    { h: 'Refunds', body: [
      `If Pro is not what you needed, ask for a refund within ${c.refundDays} days of the purchase and you will get one. Refunds are requested and paid through Whop, where the payment was made: request it from your order in your Whop account. If that does not work, [open an issue](${c.issuesUrl}) and say so (issues are public, so do not post payment details there).`,
    ] },
    { h: 'The documents you make', body: [
      'The dossiers and exports you produce are yours. Use them, edit them and hand them to clients as you like. The free version adds a short credit line to its exports; Pro removes it.',
      'You are responsible for the workflows you load into the tool and for having the right to document them.',
    ] },
    { h: 'What the tool cannot promise', body: [
      'The descriptions and findings are generated from the export file by fixed rules. They can be incomplete or wrong, especially for community nodes, code nodes and unusual settings. Read a dossier before you send it.',
      'The findings are a review aid, not a security audit, a penetration test or legal advice. A workflow with no findings is not thereby safe.',
      'The tool is provided as it is, without warranties of any kind. To the extent the law allows, the maker is not liable for losses that follow from relying on a generated document, and total liability is limited to the amount you paid for Pro.',
    ] },
    { h: 'The software', body: [
      `The source code is public so that anyone can check what the tool does with a workflow file. It is not open source: all rights are reserved. You may read the code and run it for your own use on this site; you may not resell it, rehost it as a competing service or remove the licence check. See the LICENSE file in the [repository](${c.repoUrl}).`,
    ] },
    { h: 'Changes', body: [
      `These terms may change as the tool does. Earlier versions stay visible in the history of the public repository. Questions go to [GitHub issues](${c.issuesUrl}).`,
    ] },
  ],
});

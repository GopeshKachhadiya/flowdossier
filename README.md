# FlowDossier

Drop an n8n workflow export (JSON) and get a client-ready handover dossier: overview, diagram,
plain-English walkthrough, setup checklist, services and data, findings with fixes, a runbook and a
node reference. Everything runs in the browser. The file is not uploaded, the page makes no network
request after it has loaded, and it loads no third-party script, font or stylesheet.

Not affiliated with or endorsed by n8n GmbH.

- Site: <https://gopeshkachhadiya.github.io/flowdossier/>
- Free: every tab, every finding, Markdown export, share-safe JSON, plain print (with a credit line), one workflow at a time.
- Pro ($19 once, paid through Whop): branding and cover page, no credit line, several workflows in one dossier, annotated JSON, findings CSV.

## Layout

| Path | What it is |
| --- | --- |
| `site/` | The published site: plain HTML, CSS and ES modules. No build step for the tool itself. |
| `site/assets/js/engine/` | The engine, pure modules with no DOM: parse, graph, describe, inventory, checks, sanitize, annotate, export, licence. |
| `site/assets/js/ui/`, `app.js`, `thanks.js` | The interface. |
| `site/assets/js/config.js` | The one place for brand, base URL, checkout and affiliate links, price, GitHub links. |
| `tools/build-pages.mjs`, `tools/content/` | Writes every static page (home, 48 check pages, guides, privacy, terms, thanks, 404, sitemap) from the config and the engine's rules. |
| `tools/dossier.mjs` | Command line version: `node tools/dossier.mjs workflow.json > handover.md`. |
| `tools/mint-license.mjs` | Mints Pro licence codes. |
| `tools/serve.mjs` | Local static server that serves `site/` under `/flowdossier/`, like the published site. |
| `test/` | Unit tests, a smoke test on real public workflows and a browser test. |

## Run it locally

Node 20 or newer. There is nothing to install.

```sh
npm run serve          # http://127.0.0.1:4173/flowdossier/
```

After changing `config.js`, the page content in `tools/content/` or a rule's text, write the pages again:

```sh
npm run build                 # node tools/build-pages.mjs
node tools/make-og.mjs        # only when the Open Graph image should change
```

`npm test` fails when the pages on disk are not what the generator would write.

## Tests

```sh
npm test               # node --test "test/*.test.mjs": engine, every check (hit and miss), pages, tools
npm run smoke          # node test/smoke-real.mjs: the engine against real public workflows in test/real/
npm run e2e            # node test/browser/e2e.mjs: the whole tool in headless Chrome
```

- The smoke test reads `test/real/`, which is not in the repository. `node test/fetch-real.mjs` fills it
  from the public n8n template API. Those files are untrusted input: they are only parsed, never run,
  never published and never copied into the site.
- The browser test needs Google Chrome (or set `CHROME_PATH`). It serves `site/` under `/flowdossier/`
  on a free port, drives Chrome over the DevTools protocol with no extra packages, and checks every
  sample, tab and export, the findings filter, node search, diagram zoom, the branding panel and printed
  document, unlocking with a freshly minted code, wrong codes, malformed input, bulk, a 150-node
  workflow, the thanks page, four widths in light and dark, console errors and network requests.

## Licence codes

A code looks like `FD1-<payload>.<signature>` (ECDSA P-256 over the payload). The site holds only the
public key and verifies codes offline; a valid code is kept in the browser's local storage.

```sh
node tools/mint-license.mjs --id ORDER-123 --name "Buyer or agency"
```

- Standard output carries the code and nothing else.
- The private key lives outside the repository at `~/.config/flowdossier/license-private.pem` (mode 600).
  It is created on first use. Keep a backup: without it no new code can be minted, and a new key makes
  every earlier code invalid. The tool refuses a key path inside the repository.
- The tool keeps `site/assets/js/license-public-key.js` in step with the private key. If that file
  changes, publish the site again.
- A buyer unlocks by pasting the code under "Unlock Pro", or by opening
  `https://gopeshkachhadiya.github.io/flowdossier/thanks/#<code>`, which verifies and stores it.
- The check runs on the buyer's device, so a code can be shared. That is a known limit of a tool with no
  server; the price is set with it in mind.

## Publish

The site is the `site/` folder as it is. It is written for GitHub Pages at
`https://gopeshkachhadiya.github.io/flowdossier/` and uses relative links, so it also works from any
other folder or host.

1. Run `npm test` and `npm run e2e`.
2. Push the repository to GitHub as `flowdossier`, then publish `site/` as the Pages root, for example
   `git subtree push --prefix site origin gh-pages` with Pages set to the `gh-pages` branch.
3. For another address, change `baseUrl` in `site/assets/js/config.js`, run `npm run build`, and publish.

Notes: `404.html` uses the absolute base path from the config because it is served at any depth.
`robots.txt` in a project sub-folder is not read by crawlers (they only read the one at the domain
root), so the thanks page also carries a `noindex` tag.

## Licence

The source is public so that the privacy claim can be checked. All rights reserved: see `LICENSE`.

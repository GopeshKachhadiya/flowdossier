#!/usr/bin/env node
// Serve site/ under the same sub-path it has when published (http://localhost:<port>/flowdossier/).
// Usage: node tools/serve.mjs [port]     (default 4173; port 0 picks a free one)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'site');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.ico': 'image/x-icon', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

export function startServer(port = 4173, base = '/flowdossier/', root = ROOT) {
  const server = createServer(async (req, res) => {
    const send = (code, body, type = 'text/plain; charset=utf-8', extra = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(body); };
    try {
      const url = new URL(req.url, 'http://localhost');
      let path = decodeURIComponent(url.pathname);
      if (path === '/' || path === base.slice(0, -1)) return send(302, '', 'text/plain', { location: base });
      if (!path.startsWith(base)) return send(404, 'Not found (the site is served under ' + base + ')');
      const rel = normalize(path.slice(base.length)).replace(/^(\.\.[/\\])+/, '');
      let file = join(root, rel);
      if (file !== root && !file.startsWith(root + sep)) return send(403, 'Forbidden');
      let info = await stat(file).catch(() => null);
      if (info && info.isDirectory()) {
        if (!path.endsWith('/')) return send(301, '', 'text/plain', { location: path + '/' + url.search });
        file = join(file, 'index.html');
        info = await stat(file).catch(() => null);
      }
      if (!info) {
        const notFound = await readFile(join(root, '404.html')).catch(() => null);
        return send(404, notFound || 'Not found', notFound ? TYPES['.html'] : undefined);
      }
      send(200, await readFile(file), TYPES[extname(file).toLowerCase()] || 'application/octet-stream');
    } catch (e) {
      send(500, 'Server error');
    }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', () => ok({ server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}${base}` }));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startServer(Number(process.argv[2] || 4173));
  console.log(`Serving ${ROOT}\n${url}`);
}

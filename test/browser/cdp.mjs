// A small driver for a local headless Chrome over the DevTools protocol. No dependencies:
// Node's built-in WebSocket talks to the browser this file starts (and only that one).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
export const chromePath = () => CANDIDATES.find((p) => p && existsSync(p)) || '';

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const within = (promise, ms, what) => {
  let timer;
  return Promise.race([promise, new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`Timed out: ${what}`)), ms); })]).finally(() => clearTimeout(timer));
};

// Runs in the page before its own scripts: records what the page saves or prints instead of letting
// the browser act on it, so the test can read exported files without touching the app's code.
const RECORDER = `(() => {
  const blobs = new Map();
  window.__saved = [];
  window.__prints = 0;
  const make = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => { const url = make(blob); blobs.set(url, blob); return url; };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download') && blobs.has(this.href)) {
      const entry = { name: this.getAttribute('download'), type: blobs.get(this.href).type, text: null };
      window.__saved.push(entry);
      blobs.get(this.href).text().then((t) => { entry.text = t; });
      return;
    }
    return click.call(this);
  };
  window.print = () => { window.__prints += 1; window.dispatchEvent(new Event('beforeprint')); };
})();`;

export async function launch() {
  const chrome = chromePath();
  if (!chrome) throw new Error('No Chrome found. Set CHROME_PATH to a Chrome or Chromium binary.');
  const profile = mkdtempSync(join(tmpdir(), 'flowdossier-e2e-'));
  const child = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps',
    '--metrics-recording-only', '--mute-audio', '--hide-scrollbars', 'about:blank',
  ], { stdio: 'ignore' });

  let endpoint = '';
  for (let i = 0; i < 100 && !endpoint; i++) {
    await sleep(100);
    try { const [port, path] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); if (port && path) endpoint = `ws://127.0.0.1:${port}${path}`; } catch { /* not there yet */ }
  }
  if (!endpoint) { child.kill(); throw new Error('Chrome did not open its debugging port.'); }

  const ws = new WebSocket(endpoint);
  await new Promise((ok, fail) => { ws.addEventListener('open', ok, { once: true }); ws.addEventListener('error', () => fail(new Error('Could not connect to Chrome.')), { once: true }); });
  let seq = 0;
  const waiting = new Map();
  const sessions = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) {
      const { ok, fail, method } = waiting.get(msg.id); waiting.delete(msg.id);
      if (msg.error) fail(new Error(`${method}: ${msg.error.message}`)); else ok(msg.result);
    } else if (msg.method && msg.sessionId && sessions.has(msg.sessionId)) sessions.get(msg.sessionId)(msg.method, msg.params);
  });
  const send = (method, params = {}, sessionId) => within(new Promise((ok, fail) => {
    const id = ++seq; waiting.set(id, { ok, fail, method });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  }), 30000, method);

  async function newPage({ width = 1280, height = 900, dark = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const cmd = (method, params) => send(method, params, sessionId);
    const page = { problems: [], requests: [], cmd };
    let loaded = null;
    sessions.set(sessionId, (method, p) => {
      if (method === 'Runtime.consoleAPICalled' && (p.type === 'error' || p.type === 'warning' || p.type === 'assert')) page.problems.push(`console.${p.type}: ${p.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
      else if (method === 'Runtime.exceptionThrown') page.problems.push(`exception: ${p.exceptionDetails.exception?.description || p.exceptionDetails.text}`);
      else if (method === 'Log.entryAdded' && (p.entry.level === 'error' || p.entry.level === 'warning')) page.problems.push(`log.${p.entry.level}: ${p.entry.text} ${p.entry.url || ''}`);
      else if (method === 'Network.requestWillBeSent') page.requests.push(p.request.url);
      else if (method === 'Page.loadEventFired' && loaded) { loaded(); loaded = null; }
    });
    await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Log.enable'); await cmd('Network.enable');
    await cmd('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER });

    page.resize = (w, h) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    page.media = (opts = {}) => cmd('Emulation.setEmulatedMedia', { media: opts.print ? 'print' : '', features: [{ name: 'prefers-color-scheme', value: opts.dark ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: opts.reduce ? 'reduce' : 'no-preference' }] });
    page.eval = async (expression) => {
      const res = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (res.exceptionDetails) throw new Error(`In page: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}\n  ${expression.slice(0, 160)}`);
      return res.result.value;
    };
    page.waitFor = async (expression, what = expression, ms = 8000) => {
      const end = Date.now() + ms;
      for (;;) {
        const v = await page.eval(expression);
        if (v) return v;
        if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
        await sleep(40);
      }
    };
    const navigate = async (target) => {
      const done = new Promise((ok) => { loaded = ok; });
      const res = await cmd('Page.navigate', { url: target });
      if (res.errorText) throw new Error(`Could not open ${target}: ${res.errorText}`);
      if (!res.loaderId) { loaded = null; return false; }
      await within(done, 15000, `load of ${target}`);
      return true;
    };
    page.goto = async (url, ready = 'document.documentElement.dataset.ready') => {
      // a change of fragment alone does not load anything, so go by way of an empty page to start afresh
      if (!(await navigate(url))) { await navigate('about:blank'); await navigate(url); }
      if (ready) await page.waitFor(ready, `page ready at ${url}`);
    };
    page.reload = async (ready = 'document.documentElement.dataset.ready') => {
      const done = new Promise((ok) => { loaded = ok; });
      await cmd('Page.reload');
      await within(done, 15000, 'reload');
      if (ready) await page.waitFor(ready, 'page ready after reload');
    };
    const q = (sel) => JSON.stringify(sel);
    page.exists = (sel) => page.eval(`!!document.querySelector(${q(sel)})`);
    page.visible = (sel) => page.eval(`(() => { const e = document.querySelector(${q(sel)}); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; })()`);
    page.text = (sel) => page.eval(`(document.querySelector(${q(sel)}) || {}).textContent || ''`);
    page.count = (sel) => page.eval(`document.querySelectorAll(${q(sel)}).length`);
    page.click = async (sel) => {
      const ok = await page.eval(`(() => { const e = document.querySelector(${q(sel)}); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; })()`);
      if (!ok) throw new Error(`Nothing to click at ${sel}`);
    };
    page.type = (sel, value) => page.eval(`(() => { const e = document.querySelector(${q(sel)}); e.focus(); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    // the browser's own reactions (Escape closing a dialog, Tab moving focus) go by the key code, scripts go by the name
    const KEY_CODES = { Escape: 27, Tab: 9, Enter: 13, ' ': 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 };
    page.key = async (key, code = key) => {
      const base = { key, code, windowsVirtualKeyCode: KEY_CODES[key], nativeVirtualKeyCode: KEY_CODES[key] };
      await cmd('Input.dispatchKeyEvent', { type: KEY_CODES[key] ? 'rawKeyDown' : 'keyDown', ...base });
      await cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    };
    page.drag = async (sel, dx, dy) => {
      const r = await page.eval(`(() => { const e = document.querySelector(${q(sel)}); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
      await cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 4; i++) await cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x + (dx * i) / 4, y: r.y + (dy * i) / 4, button: 'left' });
      await cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x + dx, y: r.y + dy, button: 'left', clickCount: 1 });
    };
    page.setFiles = async (sel, files) => {
      const { result } = await cmd('Runtime.evaluate', { expression: `document.querySelector(${q(sel)})` });
      await cmd('DOM.setFileInputFiles', { files, objectId: result.objectId });
    };
    /** The files the page has saved since the last call: [{ name, type, text }]. */
    page.saved = async () => {
      await page.waitFor('window.__saved.every((s) => s.text !== null)', 'saved files to be read');
      return page.eval('window.__saved.splice(0)');
    };
    page.overflow = () => page.eval('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    page.screenshot = async (file, { full = false } = {}) => {
      const { data } = await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
      writeFileSync(file, Buffer.from(data, 'base64'));
    };
    page.pdf = async () => Buffer.from((await cmd('Page.printToPDF', { printBackground: true, preferCSSPageSize: true })).data, 'base64');
    page.close = () => send('Target.closeTarget', { targetId });

    await cmd('Emulation.setFocusEmulationEnabled', { enabled: true });
    await page.resize(width, height);
    await page.media({ dark });
    return page;
  }

  async function close() {
    try { ws.close(); } catch { /* already closed */ }
    child.kill();
    await new Promise((ok) => { child.once('exit', ok); setTimeout(ok, 3000); });
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }

  /** Let pages of this origin use the clipboard without a prompt. */
  const allowClipboard = (origin) => send('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });

  return { newPage, close, allowClipboard };
}

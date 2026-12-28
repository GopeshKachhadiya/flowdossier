// The page buyers land on after paying. The licence code arrives in the URL fragment, which browsers never send to a server.
import { license, restore, unlock } from './ui/pro.js';

const $ = (sel) => document.querySelector(sel);
const show = (id) => { for (const el of document.querySelectorAll('[data-state]')) el.hidden = el.dataset.state !== id; document.documentElement.dataset.ready = id; };

async function start() {
  const fragment = decodeURIComponent(location.hash.slice(1));
  let code = '';
  if (fragment) {
    const res = await unlock(fragment);
    if (res.ok) { code = res.code; history.replaceState(null, '', location.pathname); } // keep the code out of the address bar and history
    else { $('#thanks-problem').textContent = res.error || 'The code in the link could not be verified.'; $('#thanks-problem').hidden = false; }
  }
  if (!code) { const saved = await restore(); if (saved.pro && !fragment) code = saved.code; }
  if (!code) { show('manual'); return; }
  $('#thanks-code').textContent = license().code;
  const btn = $('#copy-code'); const label = $('#copy-label');
  btn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(license().code); label.textContent = 'Copied'; }
    catch { label.textContent = 'Select the code above and copy it'; }
  });
  show('unlocked');
}

start();

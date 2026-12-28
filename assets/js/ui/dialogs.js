// Dialogs: Pro (buy and unlock), and the share-safe export with its change log.
import { CONFIG } from '../config.js';
import { sanitize } from '../engine/index.js';
import { h, icon, clear, download, fileSlug, plural } from './dom.js';
import { isPro, license, unlock, forget, buyControl, PRO_FEATURES } from './pro.js';

/** A modal dialog that removes itself when closed. Escape and the close button both work. */
export function openDialog(title, build, opts = {}) {
  const body = h('div', { class: 'dialog-body' });
  const dlg = h('dialog', { 'aria-labelledby': 'dialog-title', 'data-dialog': opts.name || 'dialog' },
    h('div', { class: 'dialog-head' },
      h('h2', { id: 'dialog-title' }, title),
      h('button', { class: 'dialog-close', type: 'button', 'aria-label': 'Close', onClick: () => dlg.close() }, icon('close'))),
    body);
  const api = { dialog: dlg, body, close: () => dlg.close(), redraw: () => { clear(body); body.append(...[build(api)].flat().filter(Boolean)); } };
  dlg.addEventListener('close', () => { dlg.remove(); if (opts.onClose) opts.onClose(); });
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); }); // a click on the backdrop
  // the close event arrives a moment after close(), so take an earlier dialog out now: two must never share the page
  document.querySelectorAll('dialog[data-dialog]').forEach((d) => { d.close(); d.remove(); });
  document.body.append(dlg);
  api.redraw();
  dlg.showModal();
  return api;
}

async function copyText(text, button) {
  try { await navigator.clipboard.writeText(text); button.lastChild.textContent = 'Copied'; }
  catch { button.lastChild.textContent = 'Select the code and copy it'; }
}

/** Buy or unlock. `context` says which locked thing brought the user here. */
export function proDialog(context) {
  return openDialog(`${CONFIG.brand} Pro`, (api) => {
    if (isPro()) {
      const lic = license();
      const issued = lic.payload && lic.payload.t ? new Date(lic.payload.t * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
      const copyBtn = h('button', { class: 'btn', type: 'button', onClick: () => copyText(lic.code, copyBtn) }, icon('copy'), 'Copy the code');
      return [
        h('p', { class: 'status is-ok', 'data-pro-state': 'unlocked' }, h('strong', null, 'Pro is unlocked on this browser.'), issued ? ` Licence issued ${issued}.` : ''),
        h('p', null, 'The code is kept only in this browser. Keep it somewhere safe and paste it under Unlock Pro on your other devices.'),
        h('p', { class: 'code-box' }, lic.code),
        h('div', { class: 'dialog-actions' },
          copyBtn,
          h('button', { class: 'btn btn-quiet', type: 'button', 'data-action': 'forget', onClick: () => { forget(); api.redraw(); } }, 'Remove the code from this browser')),
      ];
    }
    const input = h('textarea', { id: 'license-input', rows: '3', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off', placeholder: 'FD1-…' });
    const status = h('p', { class: 'status', role: 'status', hidden: true });
    const form = h('form', { novalidate: true },
      h('div', { class: 'field' },
        h('label', { for: 'license-input' }, 'Already bought? Paste your licence code'),
        input,
        h('p', { class: 'help' }, 'The code is checked on this device against a public key built into the page. It is not sent anywhere.')),
      h('button', { class: 'btn', type: 'submit', 'data-action': 'unlock' }, icon('unlock'), 'Unlock Pro'),
      status);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      status.hidden = false;
      if (!input.value.trim()) { status.className = 'status is-error'; status.textContent = 'Paste the licence code first.'; input.focus(); return; }
      status.className = 'status'; status.textContent = 'Checking…';
      const res = await unlock(input.value);
      if (res.ok) { api.redraw(); return; }
      status.className = 'status is-error'; status.textContent = res.error || 'That code could not be verified.';
      input.focus();
    });
    return [
      context ? h('p', { class: 'dialog-context' }, context) : null,
      h('ul', { class: 'ticks' }, PRO_FEATURES.map((t) => h('li', null, icon('check'), h('span', null, t)))),
      h('div', { class: 'buy-row' },
        buyControl(),
        h('p', null, `One payment, no subscription. ${CONFIG.refundDays}-day refund through Whop. Your licence code is shown right after payment.`)),
      form,
    ];
  }, { name: 'pro' });
}

/** Share-safe JSON: show what will be changed, let the user switch the credit note off, then save. */
export function shareSafeDialog(a) {
  let credit = true;
  const creditText = `## About this copy\nThis is a share-safe copy: credentials, keys and personal data were replaced with placeholders.\n\nDocumented with ${CONFIG.brand}\n${CONFIG.baseUrl}`;
  return openDialog('Share-safe JSON', (api) => {
    const res = sanitize(a.wf.raw, { credit, creditText });
    const real = res.changes.filter((c) => c.kind !== 'credit');
    const toggle = h('input', { type: 'checkbox', id: 'credit-toggle', checked: credit ? true : null });
    toggle.addEventListener('change', () => { credit = toggle.checked; api.redraw(); api.body.querySelector('#credit-toggle').focus(); });
    return [
      h('p', null, 'A copy of ', h('strong', null, a.name), ' that is safe to send to a client, post in a forum or publish as a template. Your original file is not changed.'),
      h('h3', { class: 'label' }, real.length ? `What is changed (${plural(res.total, 'change')})` : 'What is changed'),
      real.length ? h('ul', { class: 'change-log' }, real.map((c) => h('li', null, c.text))) : h('p', { class: 'muted' }, 'Nothing needed replacing: no secrets, personal data, credential IDs or pinned data were found.'),
      h('label', { class: 'toggle', for: 'credit-toggle' }, toggle,
        h('span', null, 'Add a small credit note on the canvas', h('small', null, `One sticky note saying the copy was made share-safe with ${CONFIG.brand}. Untick to leave it out.`))),
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-primary', type: 'button', 'data-action': 'save-safe', onClick: () => { download(`${fileSlug(a.name)}-share-safe.json`, `${JSON.stringify(res.workflow, null, 2)}\n`, 'application/json'); api.close(); } }, icon('download'), 'Download share-safe JSON'),
        h('button', { class: 'btn btn-quiet', type: 'button', onClick: () => api.close() }, 'Cancel')),
      h('p', { class: 'small muted' }, 'Automatic replacement catches known patterns. Read the copy once before you publish it.'),
    ];
  }, { name: 'share-safe' });
}

// Branding for the exported dossier (Pro): kept in this browser only.
import { h, icon } from './dom.js';
import { openDialog } from './dialogs.js';

const KEY = 'flowdossier.branding';
const EMPTY = { agency: '', logo: '', accent: '', client: '', preparedBy: '', date: '', confidentiality: '' };
const PRESETS = [['#b3984f', 'Manila'], ['#1d4b86', 'Blue'], ['#a3271d', 'Red'], ['#27643a', 'Green'], ['#5b4a8a', 'Violet'], ['#1c1a15', 'Ink']];
const MAX_LOGO_BYTES = 300 * 1024;
const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];

export function loadBranding() {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...EMPTY }; }
}
function saveBranding(b) {
  try { localStorage.setItem(KEY, JSON.stringify(b)); return true; } catch { return false; }
}
export const hasBranding = (b) => !!(b.agency || b.logo || b.client || b.preparedBy || b.confidentiality);

export function formatDate(iso) {
  const d = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date();
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

/** Put the accent colour on an element. It is used for bands and rules only, never for text. */
export function applyAccent(el, b) {
  if (b && /^#[0-9a-f]{6}$/i.test(b.accent || '')) el.style.setProperty('--accent', b.accent);
  else el.style.removeProperty('--accent');
}

export function brandingDialog(onSave) {
  const b = loadBranding();
  return openDialog('Branding', (api) => {
    const field = (id, label, value, attrs = {}, help) => h('div', { class: 'field' },
      h('label', { for: id }, label), h('input', { type: 'text', id, value: value || null, autocomplete: 'off', ...attrs }), help ? h('p', { class: 'help' }, help) : null);
    const status = h('p', { class: 'status is-error', role: 'status', hidden: true });
    const preview = h('img', { class: 'logo-preview', alt: 'Logo preview', src: b.logo || null, hidden: !b.logo });
    const file = h('input', { type: 'file', id: 'brand-logo', accept: LOGO_TYPES.join(','), class: 'sr-only' });
    const removeLogo = h('button', { class: 'btn btn-quiet btn-small', type: 'button', hidden: !b.logo, onClick: () => { b.logo = ''; preview.hidden = true; preview.removeAttribute('src'); removeLogo.hidden = true; } }, 'Remove logo');
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      status.hidden = true;
      if (!f) return;
      if (!LOGO_TYPES.includes(f.type)) { status.hidden = false; status.textContent = 'Use a PNG, JPEG, WebP or SVG image.'; return; }
      if (f.size > MAX_LOGO_BYTES) { status.hidden = false; status.textContent = 'That image is larger than 300 KB. Use a smaller version so it fits in browser storage.'; return; }
      const reader = new FileReader();
      reader.onload = () => { b.logo = String(reader.result); preview.src = b.logo; preview.hidden = false; removeLogo.hidden = false; };
      reader.readAsDataURL(f);
    });
    const custom = h('input', { type: 'color', id: 'brand-accent', value: /^#[0-9a-f]{6}$/i.test(b.accent) ? b.accent : PRESETS[0][0], 'aria-label': 'Custom accent colour' });
    const swatches = PRESETS.map(([hex, name]) => {
      const sw = h('button', { class: 'swatch', type: 'button', 'aria-label': name, title: name, 'aria-pressed': String((b.accent || '').toLowerCase() === hex), 'data-accent': hex, vars: { 'background-color': hex } });
      sw.addEventListener('click', () => { b.accent = hex; custom.value = hex; swatches.forEach((x) => x.setAttribute('aria-pressed', String(x === sw))); });
      return sw;
    });
    custom.addEventListener('input', () => { b.accent = custom.value; swatches.forEach((x) => x.setAttribute('aria-pressed', 'false')); });

    const form = h('form', { novalidate: true },
      h('p', null, 'Shown on the cover page and in the header of the printed dossier and the Markdown export. Saved in this browser only.'),
      h('div', { class: 'field-row' },
        field('brand-agency', 'Your agency or name', b.agency, { maxlength: '80' }),
        field('brand-by', 'Prepared by', b.preparedBy, { maxlength: '80' })),
      h('div', { class: 'field-row' },
        field('brand-client', 'Client name', b.client, { maxlength: '80' }),
        h('div', { class: 'field' }, h('label', { for: 'brand-date' }, 'Date'), h('input', { type: 'date', id: 'brand-date', value: b.date || null }), h('p', { class: 'help' }, 'Leave empty to use the day of export.'))),
      h('div', { class: 'field' },
        h('span', { class: 'field-label', id: 'logo-label' }, 'Logo'),
        h('div', { class: 'logo-row' }, preview, h('label', { class: 'btn btn-small', for: 'brand-logo' }, icon('upload'), 'Choose an image'), file, removeLogo),
        h('p', { class: 'help' }, 'PNG, JPEG, WebP or SVG, up to 300 KB. It stays in this browser.')),
      h('div', { class: 'field' },
        h('span', { class: 'field-label' }, 'Accent colour'),
        h('div', { class: 'swatches' }, swatches, custom),
        h('p', { class: 'help' }, 'Used for the cover band and section rules.')),
      field('brand-conf', 'Confidentiality line', b.confidentiality, { maxlength: '160', placeholder: 'Confidential. Prepared for the named client only.' }),
      status,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn btn-primary', type: 'submit', 'data-action': 'save-branding' }, 'Save branding'),
        h('button', { class: 'btn btn-quiet', type: 'button', onClick: () => api.close() }, 'Cancel')));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const val = (id) => form.querySelector(`#${id}`).value.trim();
      Object.assign(b, { agency: val('brand-agency'), preparedBy: val('brand-by'), client: val('brand-client'), date: val('brand-date'), confidentiality: val('brand-conf') });
      if (!saveBranding(b)) { status.hidden = false; status.textContent = 'This browser would not store the branding (storage is full or blocked). It is applied until you close the page.'; }
      if (onSave) onSave(b);
      if (status.hidden) api.close();
    });
    return form;
  }, { name: 'branding' });
}

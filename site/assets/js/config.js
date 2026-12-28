// The one place for brand strings, links and prices. Pages built by tools/build-pages.mjs
// and the app both read from here.
import { LICENSE_PUBLIC_KEY } from './license-public-key.js';

export const CONFIG = {
  brand: 'FlowDossier',
  tagline: 'Client-ready handover documents for n8n workflows',
  description: 'Turn an n8n workflow export into a client-ready handover dossier: walkthrough, diagram, setup checklist, review with fixes, runbook. Runs in your browser, no upload.',
  baseUrl: 'https://gopeshkachhadiya.github.io/flowdossier/',
  // Whop checkout. While this is "#checkout-not-set" the buy buttons say "Checkout opens shortly".
  checkoutUrl: 'https://whop.com/checkout/plan_z9w7K3Kgkwtyb/',
  affiliateUrl: 'https://whop.com/vyntr/flowdossier-pro/',
  price: '$19',
  priceNote: 'one-time payment',
  refundDays: 14,
  repoUrl: 'https://github.com/GopeshKachhadiya/flowdossier',
  issuesUrl: 'https://github.com/GopeshKachhadiya/flowdossier/issues',
  makerName: 'GopeshKachhadiya',
  makerUrl: 'https://github.com/GopeshKachhadiya',
  disclaimer: 'Not affiliated with or endorsed by n8n GmbH.',
  licensePublicKey: LICENSE_PUBLIC_KEY,
};

export const CHECKOUT_PLACEHOLDER = '#checkout-not-set';
export const checkoutReady = () => typeof CONFIG.checkoutUrl === 'string' && /^https:\/\//.test(CONFIG.checkoutUrl) && CONFIG.checkoutUrl !== CHECKOUT_PLACEHOLDER;

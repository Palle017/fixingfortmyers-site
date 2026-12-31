import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';

// A regression check for direct dependencies, independent of private deployment.
// Never print an offending line, since it might contain a credential.
const privateBilling = [
  /(?:api\.stripe\.com|checkout\.stripe\.com|buy\.stripe\.com|api\.twilio\.com|www\.zohoapis\.[a-z.]+\/(?:invoice|books)\/)/i,
  /\/api\/(?:parts-payment|checkout)(?:\b|\/)/i,
  /\b(?:PARTS_(?:STRIPE|ZOHO|DATA_KEY|LIVE_AUTHORIZED)|ZOHO_(?:CLIENT_SECRET|REFRESH_TOKEN)|TWILIO_AUTH_TOKEN|STRIPE_(?:SECRET_KEY|WEBHOOK_SECRET)|PARTS_MARKUP_PROMO_WAIVED)/,
  /\b(?:(?:sk|rk)_(?:test|live)_|whsec_)[a-zA-Z0-9]{12,}/
];

test('public intake, accounts and chat do not dispatch private parts billing', () => {
  const scripts = readdirSync('.').filter(name => name.endsWith('.js'));
  for (const name of ['parts-request.js','request-form-v1.js','my-garage.js','bay-one-widget.js']) {
    assert.ok(scripts.includes(name), 'Update the boundary inventory for ' + name);
  }
  for (const name of scripts) {
    const source = readFileSync(name,'utf8');
    assert.ok(!privateBilling.some(pattern => pattern.test(source)), 'Review private billing dependency in ' + name);
  }
});

test('an owner billing action or direct checkout in a public script would fail the check', () => {
  for (const source of ["fetch('/api/parts-payment')", "location.href='https://checkout.stripe.com/'",
    'process.env.ZOHO_CLIENT_SECRET', "fetch('/api/checkout')", 'env.STRIPE_SECRET_KEY', 'https://www.zohoapis.com/invoice/v3/invoices']) {
    assert.ok(privateBilling.some(pattern => pattern.test(source)));
  }
});

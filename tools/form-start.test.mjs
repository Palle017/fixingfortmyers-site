// Exercise both v1 analytics paths with synthetic requests and a fake receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(setImmediate); };

function setup(t, {page = 'request-a-repair.html', requestEndpoint = 'https://receiver.invalid/request-v1', leadFailures = [], metricsOffline = false} = {}) {
  const errors = [], virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => { if (!/Not implemented: navigation/.test(error.message)) errors.push(error.message); });
  const path = page === 'index.html' ? '/' : '/' + page.replace(/\.html$/, '');
  const dom = new JSDOM(read(page), {
    url: 'https://fixingfortmyers.com' + path,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole,
  });
  const w = dom.window, d = w.document, calls = [];
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  w.matchMedia = () => ({matches: false});
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.PT_CONTACT_CONFIG = {endpoint: 'https://receiver.invalid', requestEndpoint, googleClientId: ''};
  w.fetch = async (url, options = {}) => {
    const address = String(url);
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({url: address, ...options, body});
    if (address === requestEndpoint) {
      const failure = leadFailures.shift();
      if (failure instanceof Error) throw failure;
      return failure ?? {ok: true, json: async () => ({ok: true, received: true, id: 'PRIVATE_RECEIPT'})};
    }
    if (metricsOffline) throw new Error('Synthetic metrics outage');
    return {ok: true, status: 200, json: async () => ({ok: true})};
  };
  w.eval(read('request-form-v1.js'));
  w.eval(read('site.js'));
  const form = d.getElementById('bookingForm');
  const send = () => form.dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  const fill = () => {
    const fields = {name: 'PRIVATE_NAME', phone: '2025550100', vehicle: 'PRIVATE_VEHICLE',
      vin: 'PRIVATE_VIN', notes: 'PRIVATE_NOTES', service: 'PRIVATE SERVICE'};
    for (const [field, value] of Object.entries(fields)) {
      d.getElementById('request-' + field).value = value;
    }
  };
  const leads = () => calls.filter(call => call.url === requestEndpoint);
  const metrics = () => calls.filter(call => call.url.endsWith('/hooks/analytics/event'));
  return {w, d, form, calls, send, fill, leads, metrics};
}

const started = calls => calls.filter(call => call.url.endsWith('/hooks/analytics/event') && call.body?.event === 'form_started');
const layer = w => Array.from(w.dataLayer || []).filter(entry => entry.event === 'form_start');

test('first form interaction sends form_start and form_started once per page load', async t => {
  for (const page of ['request-a-repair.html', 'index.html']) {
    const x = setup(t, {page});
    await settle();
    assert.equal(started(x.calls).length, 0, page + ': no start before interaction');
    const name = x.d.getElementById('request-name');
    name.dispatchEvent(new x.w.Event('focusin', {bubbles: true}));
    await settle();
    assert.equal(started(x.calls).length, 1, page + ': intake form_started');
    assert.equal(started(x.calls)[0].body.event, 'form_started');
    assert.equal(layer(x.w).length, 1, page + ': GA4 form_start');
    name.value = 'Synthetic Customer';
    name.dispatchEvent(new x.w.Event('input', {bubbles: true}));
    x.d.getElementById('request-phone').dispatchEvent(new x.w.Event('change', {bubbles: true}));
    await settle();
    assert.equal(started(x.calls).length, 1, page + ': still once after later input');
    assert.equal(layer(x.w).length, 1, page + ': still one form_start');
  }
});

test('v1 reports each fetch and unconfirmed reply privately, then counts one receipt on retry', async t => {
  for (const page of ['index.html', 'request-a-repair.html']) {
    const x = setup(t, {page, leadFailures: [
      new Error('PRIVATE_NETWORK_ERROR'),
      {ok: false, status: 503},
      {ok: true, json: async () => ({ok: true, received: false, id: 'PRIVATE_REPLY'})},
    ]});
    x.fill();
    for (let i = 0; i < 4; i++) {
      x.send();
      x.send(); // Duplicate tap while in flight.
      await settle();
    }
    x.send(); // Already acknowledged.
    await settle();
    const leads = x.leads();
    assert.equal(leads.length, 4);
    const key = leads[0].headers['Idempotency-Key'];
    assert.ok(key);
    for (const lead of leads) {
      assert.equal(lead.headers['Idempotency-Key'], key);
      assert.deepEqual(lead.body, leads[0].body);
    }
    assert.equal(x.d.getElementById('request-done').hidden, false);
    const events = Array.from(x.w.dataLayer, entry => entry.event);
    assert.equal(events.filter(name => name === 'form_submit_attempt').length, 4);
    assert.equal(events.filter(name => name === 'form_submit_error').length, 3);
    assert.equal(events.filter(name => name === 'form_submit_success').length, 1);
    const metrics = x.metrics();
    assert.deepEqual(metrics.map(call => call.body.event), [
      'visit', 'submit_attempted', 'submit_unconfirmed', 'submit_attempted', 'submit_unconfirmed',
      'submit_attempted', 'submit_unconfirmed', 'submit_attempted'
    ], page);
    assert.equal(new Set(metrics.map(call => call.body.event_id)).size, metrics.length);
    for (const call of metrics) {
      assert.deepEqual(Object.keys(call.body).sort(), ['event', 'event_id', 'page', 'source']);
      assert.match(call.body.event_id, /^[A-Za-z0-9_-]{8,100}$/);
      assert.equal(call.body.page, page === 'index.html' ? '/' : '/other');
      assert.equal(call.body.source, 'direct');
      assert.equal(call.credentials, 'omit');
      assert.equal(call.referrerPolicy, 'no-referrer');
    }
    const exported = JSON.stringify([metrics, x.w.dataLayer]);
    assert.doesNotMatch(exported, /PRIVATE|2025550100/);
    assert.ok(!exported.includes(key));
  }
});

test('validation, missing configuration and standalone legacy analytics never add submit metrics', async t => {
  const x = setup(t, {page: 'index.html', requestEndpoint: ''});
  x.send();
  x.fill();
  x.send();
  await settle();
  assert.ok(x.w.dataLayer.some(entry => entry.event === 'form_validation_error'));
  assert.ok(x.w.dataLayer.some(entry => entry.event === 'form_submit_error'));
  // The legacy sender already reports these directly to Owner Desk.
  x.w.PT_TRACK('form_submit_attempt', {attempt: 1});
  x.w.PT_TRACK('form_submit_error', {attempt: 1, reason: 'network'});
  await settle();
  assert.equal(x.leads().length, 0);
  assert.deepEqual(x.metrics().map(call => call.body.event), ['visit', 'form_started']);
});

test('a metrics outage never blocks intake, retry or the saved receipt', async t => {
  const x = setup(t, {metricsOffline: true, leadFailures: [new Error('Lost reply')]});
  x.fill();
  x.send();
  await settle();
  assert.equal(x.d.getElementById('request-submit').disabled, false);
  x.send();
  await settle();
  assert.equal(x.leads().length, 2);
  assert.equal(x.d.getElementById('request-done').hidden, false);
  assert.deepEqual(x.metrics().map(call => call.body.event), ['visit', 'submit_attempted', 'submit_unconfirmed', 'submit_attempted']);
});

test('both callback pages load the current form controls and contact links', () => {
  const html = read('request-a-repair.html') + read('index.html');
  for (const page of ['index.html', 'request-a-repair.html']) {
    const entry = read(page);
    assert.equal(entry.split('/site.js?v=20261227-draft-key').length - 1, 1, page);
    assert.equal(entry.split('/request-form-v1.js?v=20261231-injector-events').length - 1, 1, page);
  }
  assert.equal(html.split('/my-garage-config.js?v=20261221-garage').length - 1, 2);
  for (const file of ['repair-dialog.js','request-form-v1.css']) {
    assert.equal(html.split('/' + file + '?v=20261221-contact').length - 1, 2, file);
  }
});

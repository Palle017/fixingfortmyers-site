// Run the public markup and its scripts in page order. JSDOM loads no resources,
// and the only transport is this in-memory receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(setImmediate); };
const scripts = new Set(['repair-dialog.js', 'contact-config.js', 'request-form-v1.js', 'site.js',
  'bay-one-config.js', 'bay-one-widget.js', 'parts-request.js']);
const handoff = 'pt-bayone-service-draft-v1';
const receipt = {ok: true, received: true, id: '12345678-1234-4234-8234-123456789012'};
const response = (body, status = 200) => ({ok: status >= 200 && status < 300, status, json: async () => body});
const confirmation = () => response(receipt, 201);

function page(t, file = 'index.html', {search = '', session = {}, local = {}, offline = false, replies = [], missingContact = false} = {}) {
  const errors = [], log = new VirtualConsole();
  log.on('jsdomError', error => {
    if (!/Not implemented: navigation/.test(error.message)) errors.push(error.message);
  });
  const path = file === 'index.html' ? '' : file.replace(/\.html$/, '');
  const dom = new JSDOM(read(file), {url: 'https://fixingfortmyers.com/' + path + search,
    runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: log});
  const w = dom.window, d = w.document, leads = [], metrics = [], chat = [];
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  Object.assign(w.sessionStorage, session);
  Object.assign(w.localStorage, local);
  w.matchMedia = () => ({matches: false});
  w.HTMLElement.prototype.scrollIntoView = function () {};
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.fetch = async (url, options = {}) => {
    const route = new URL(url).pathname;
    const body = options.body && JSON.parse(options.body);
    if (route === '/hooks/analytics/event') {
      metrics.push(body);
      return response({ok: true});
    }
    if (route === '/hooks/lead/webform') {
      leads.push({url, body, key: options.headers['Idempotency-Key'], method: options.method});
      return replies.shift() ?? confirmation();
    }
    if (route === '/healthz') {
      if (offline) throw new w.TypeError('Offline fixture');
      return response({ok: true, chat: 'ready'});
    }
    if (route === '/chat/session') return response({ok: true, visitor_token: 'fixture'});
    if (route === '/chat/message') {
      chat.push(url);
      return response({ok: true, kind: 'answer', reply: 'Fixture reply.'});
    }
    errors.push('unexpected mock route');
    throw new Error('Unexpected transport');
  };
  for (const tag of d.querySelectorAll('script[src]')) {
    const name = new URL(tag.src).pathname.slice(1);
    if (missingContact && name === 'contact-config.js') continue;
    if (scripts.has(name)) w.eval(read(name));
  }
  const $ = selector => d.querySelector(selector);
  const enter = (selector, value) => {
    const field = $(selector);
    field.value = value;
    field.dispatchEvent(new w.Event('input', {bubbles: true}));
  };
  const send = async selector => { $(selector).requestSubmit(); await settle(); };
  const fillRepair = text => {
    enter('#request-name', 'Fixture');
    enter('#request-phone', '2025550100');
    enter('#request-vehicle', 'Test sedan');
    if (text) enter('#request-notes', text);
  };
  const review = async () => {
    $('.b1-launcher').click();
    enter('#b1-message', 'Initial question.');
    await send('.b1-composer');
    $('.b1-send-now').click();
    for (const [name, value] of Object.entries({name: 'Fixture', phone: '2025550100', vehicle: 'Test sedan',
      city: 'Test city', details: 'Reviewed concern.'})) enter('.b1-lead [name=' + name + ']', value);
  };
  const events = name => Array.from(w.dataLayer).filter(e => e[1] === name);
  return {w, d, $, enter, send, fillRepair, review, events, leads, metrics, chat};
}

test('Bay One opens the real v1 form with editable reviewed notes and counts only an acknowledged repair', async t => {
  const x = page(t, 'index.html', {search: '?service=programming&utm_source=google&utm_medium=organic',
    replies: [response({ok: true, id: receipt.id}), confirmation()]});
  const {w, $, enter, send, leads, events} = x;
  const form = $('#bookingForm'), notes = $('#request-notes');
  assert.equal(form.dataset.intakeVersion, '1');
  assert.equal(notes.name, 'notes');
  assert.equal($('#request-details'), null);
  enter('#request-vehicle', 'Existing vehicle');
  enter('#request-notes', 'Existing note.');
  let inputs = 0;
  form.addEventListener('input', e => { if (e.target === notes) inputs++; });
  await x.review();
  $('.b1-contact').click();
  await settle();
  assert.equal(notes.value, 'Existing note.\n\nCustomer notes from Bay One:\nReviewed concern.');
  assert.equal(inputs, 1);
  assert.ok($('#request-options').open);
  assert.ok($('#repair-request-dialog').open);
  assert.equal($('#repair-request-dialog #bookingForm'), form);
  assert.equal($('#request-vehicle').value, 'Existing vehicle');
  assert.equal($('#request-name').value, 'Fixture');
  assert.equal($('#request-phone').value, '2025550100');
  assert.match($('#request-status').textContent, /not been sent/i);
  assert.equal(w.sessionStorage.getItem(handoff), null);
  assert.equal(leads.length, 0);
  assert.equal(events('request_form_click').length, 1);
  assert.equal(events('form_submit_attempt').length, 0);
  assert.equal(events('form_submit_success').length, 0);
  assert.ok($('#request-done').hidden);

  const edited = notes.value + '\nFinal correction.';
  enter('#request-notes', edited);
  await send('#bookingForm');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].url, w.PT_CONTACT_CONFIG.requestEndpoint);
  assert.equal(leads[0].method, 'POST');
  assert.equal(leads[0].body.source, 'site_form_v1');
  assert.equal(leads[0].body.channel, 'google_organic');
  assert.equal(leads[0].body.service, 'programming');
  assert.equal(leads[0].body.notes, edited);
  assert.equal(leads[0].body.vehicle, 'Existing vehicle');
  for (const key of ['details', 'city', 'smsConsent', 'stranded']) assert.ok(!(key in leads[0].body));
  assert.ok($('#request-done').hidden);
  assert.equal(notes.value, edited);
  assert.equal(events('form_submit_success').length, 0);
  assert.match($('#request-status').textContent, /could not confirm/i);
  await send('#bookingForm');
  assert.ok(leads[0].key);
  assert.deepEqual(leads[1], leads[0]);
  assert.equal(leads.length, 2);
  assert.ok(!$('#request-done').hidden);
  assert.ok($('#request-done').textContent.includes(receipt.id));
  assert.match($('#request-done').textContent, /not a confirmed appointment/);
  assert.equal(events('form_submit_success').length, 1);
  assert.equal(events('form_submit_success')[0][2].service, 'Module programming');
  assert.equal(w.localStorage.getItem('pt-repair-draft-v1'), null);
  assert.doesNotMatch(JSON.stringify([w.dataLayer, x.metrics, w.location.href]),
    /Existing note|Reviewed concern|Final correction|Fixture|2025550100|Existing vehicle|12345678-1234/);
});

test('a service page carries unsent fallback notes and service into the homepage draft exactly once', async t => {
  const from = page(t, 'module-programming-fort-myers.html', {search: '?utm_source=bing', offline: true});
  from.$('.b1-launcher').click();
  await settle();
  assert.equal(from.$('.b1-fallback').hidden, false);
  from.enter('#b1-message', 'Unsent fallback question.');
  const link = from.$('.b1-fallback-form');
  assert.equal(link.getAttribute('href'), '/#contact');
  link.click();
  assert.equal(from.leads.length, 0);
  assert.equal(from.chat.length, 0);
  assert.ok(from.w.sessionStorage.getItem(handoff));

  const x = page(t, 'index.html', {search: '#contact', session: {...from.w.sessionStorage}});
  const expected = 'Customer notes from Bay One:\nUnsent fallback question.';
  assert.equal(x.$('#request-notes').value, expected);
  assert.equal(x.$('#request-options').open, true);
  assert.equal(x.$('#request-service').value, 'programming');
  assert.equal(x.events('form_start')[0][2].service, 'Module programming');
  assert.equal(x.w.sessionStorage.getItem(handoff), null);
  assert.equal(x.leads.length, 0);
  const reload = page(t, 'index.html', {session: {...x.w.sessionStorage}, local: {...x.w.localStorage}});
  assert.equal(reload.$('#request-notes').value, expected);
  assert.equal(reload.$('#request-service').value, 'programming');
  reload.fillRepair();
  await reload.send('#bookingForm');
  assert.equal(reload.leads.length, 1);
  assert.equal(reload.leads[0].body.notes, expected);
  assert.equal(reload.leads[0].body.channel, 'bing');
  assert.equal(reload.leads[0].body.source, 'site_form_v1');
  assert.equal(reload.leads[0].body.service, 'programming');
});

test('repeating a handoff does not duplicate notes or depend on session storage or a native dialog', async t => {
  const x = page(t, 'index.html', {search: '?service=maintenance&offer=liquimoly-labor50'});
  assert.equal(x.$('#request-oil-offer').hidden, false);
  Object.defineProperty(x.w, 'sessionStorage', {get() { throw new Error('Storage unavailable'); }});
  x.w.HTMLDialogElement.prototype.showModal = () => { throw new Error('Dialog unavailable'); };
  await x.review();
  for (let i = 0; i < 2; i++) {
    if (i) x.$('.b1-launcher').click();
    x.$('.b1-contact').click();
    await settle();
    assert.equal(x.$('#request-notes').value, 'Customer notes from Bay One:\nReviewed concern.');
    assert.ok(x.$('#request-options').open);
    assert.equal(x.w.location.hash, '#contact');
    assert.equal(x.$('#request-oil-offer').hidden, false);
    assert.equal(x.leads.length, 0);
  }
  await x.send('#bookingForm');
  assert.equal(x.leads.length, 1);
  assert.equal(x.events('form_submit_success').length, 1);
});

test('blocked storage on a service page keeps the notes in chat instead of navigating without them', async t => {
  const x = page(t, 'auto-electrical-repair-fort-myers.html');
  await x.review();
  Object.defineProperty(x.w, 'sessionStorage', {get() { throw new Error('Storage unavailable'); }});
  const click = new x.w.MouseEvent('click', {bubbles: true, cancelable: true});
  assert.equal(x.$('.b1-contact').dispatchEvent(click), false);
  assert.equal(x.$('.b1-panel').hidden, false);
  assert.equal(x.$('.b1-lead [name=details]').value, 'Reviewed concern.');
  assert.match(x.$('.b1-status').textContent, /copy/i);
  assert.equal(x.leads.length, 0);
});

test('a busy or completed repair cannot queue a stale handoff for the next visit', async t => {
  let finish;
  const x = page(t, 'index.html', {replies: [new Promise(resolve => { finish = resolve; })]});
  x.fillRepair('Current request.');
  await x.send('#bookingForm');
  assert.equal(x.$('#bookingForm').getAttribute('aria-busy'), 'true');
  await x.review();
  x.$('.b1-contact').click();
  assert.equal(x.$('#request-notes').value, 'Current request.');
  assert.equal(x.w.sessionStorage.getItem(handoff), null);
  assert.equal(x.$('.b1-panel').hidden, false);
  finish(confirmation());
  await settle();
  assert.equal(x.$('#bookingForm').hidden, true);
  x.$('.b1-contact').click();
  assert.equal(x.w.sessionStorage.getItem(handoff), null);
  assert.equal(x.$('#request-notes').value, '');
  assert.equal(x.$('.b1-lead [name=details]').value, 'Reviewed concern.');
  assert.equal(x.leads.length, 1);
});

test('reviewing another concern cannot turn an unconfirmed repair retry into a new request', async t => {
  const x = page(t, 'index.html', {replies: [response({ok: true}), confirmation()]});
  x.fillRepair('Earlier issue.');
  await x.send('#bookingForm');
  assert.equal(x.$('#request-submit').textContent, 'Retry request');
  await x.review();
  x.$('.b1-contact').click();
  assert.equal(x.$('#request-notes').value, 'Earlier issue.');
  assert.ok(!x.$('.b1-panel').hidden);
  assert.equal(x.leads.length, 1);
  await x.send('#bookingForm');
  assert.deepEqual(x.leads[1], x.leads[0]);
  assert.equal(x.events('form_submit_success').length, 1);
});

test('a cross-page handoff stays separate from a restored retry and is never interpreted as markup', async t => {
  const prior = page(t, 'index.html', {search: '?service=brakes', replies: [response({ok: false})]});
  prior.fillRepair('Earlier issue.');
  await prior.send('#bookingForm');
  const summary = 'New note with <b>literal text</b>';
  const session = {...prior.w.sessionStorage, [handoff]: JSON.stringify({
    at: Date.now(), summary, service: 'programming', intake: {vehicle: 'Another vehicle'}
  })};
  const x = page(t, 'index.html', {search: '#contact', session, local: {...prior.w.localStorage}});
  assert.equal(x.$('#request-notes').value, 'Earlier issue.');
  assert.equal(x.$('#request-service').value, 'brakes');
  assert.equal(x.$('#request-vehicle').value, 'Test sedan');
  const notice = x.$('#bookingForm details:not(#request-options)');
  assert.match(notice.querySelector('summary').textContent, /won’t be sent with this retry/i);
  assert.equal(notice.querySelector('p').textContent, summary);
  assert.equal(notice.querySelector('b'), null);
  assert.equal(x.w.sessionStorage.getItem(handoff), null);
  assert.equal(x.leads.length, 0);
  await x.send('#bookingForm');
  assert.deepEqual(x.leads[0], prior.leads[0]);
  assert.equal(x.events('form_submit_success').length, 1);
  assert.doesNotMatch(JSON.stringify([x.metrics, x.w.dataLayer]), /literal text|Earlier issue/);
});

test('an expired handoff cannot fill a later repair request', t => {
  const saved = {at: Date.now() - 31 * 60000, summary: 'Old concern.', service: 'engine'};
  const x = page(t, 'index.html', {session: {[handoff]: JSON.stringify(saved)}});
  assert.equal(x.$('#request-notes').value, '');
  assert.equal(x.$('#request-options').open, false);
  assert.equal(x.w.sessionStorage.getItem(handoff), null);
  assert.equal(x.leads.length, 0);
});

test('an oversized chat handoff stays editable, including after reload, until the visitor shortens it', async t => {
  const x = page(t);
  await x.review();
  const text = 'a'.repeat(2000) + ' final detail';
  x.enter('.b1-lead [name=details]', text);
  x.$('.b1-contact').click();
  await settle();
  const expected = 'Customer notes from Bay One:\n' + text;
  for (const view of [x, page(t, 'index.html', {local: {...x.w.localStorage}, session: {...x.w.sessionStorage}})]) {
    assert.equal(view.$('#request-notes').value.length, expected.length);
    assert.ok(view.$('#request-notes').value.endsWith(' final detail'));
    view.$('#request-options').open = false;
    await view.send('#bookingForm');
    assert.equal(view.leads.length, 0);
    assert.equal(view.events('form_submit_attempt').length, 0);
    assert.equal(view.$('#request-options').open, true);
    assert.equal(view.d.activeElement.id, 'request-notes');
    assert.match(view.$('#request-status').textContent, /shorten/i);
    assert.equal(view.$('#request-notes').value, expected);
    view.enter('#request-notes', 'Reviewed shorter note.');
    await view.send('#bookingForm');
    assert.equal(view.leads.length, 1);
    assert.equal(view.leads[0].body.notes, 'Reviewed shorter note.');
    assert.equal(view.events('form_submit_success').length, 1);
  }
});

test('a chat and a review are not a callback, and a saved Bay One card cannot seed a second request', async t => {
  const x = page(t, 'index.html', {search: '?utm_source=google&utm_medium=cpc&utm_content=engine',
    replies: [response({ok: true, received: true, id: ' '}), confirmation()]});
  const {w, $, leads, events, send} = x;
  await x.review();
  assert.deepEqual(x.chat, [w.PT_BAYONE_CONFIG.endpoint + '/chat/message']);
  assert.notEqual(w.PT_BAYONE_CONFIG.endpoint, w.PT_CONTACT_CONFIG.endpoint);
  assert.equal(leads.length, 0);
  assert.equal(w.sessionStorage.getItem('pt-last-request'), null);
  await send('.b1-lead');
  assert.equal(leads.length, 1);
  assert.equal(leads[0].url, w.PT_CONTACT_CONFIG.endpoint + '/hooks/lead/webform');
  assert.equal(leads[0].body.source, 'ai');
  assert.equal(leads[0].body.channel, 'google_ads_engine');
  assert.equal(leads[0].body.details, 'Reviewed concern.');
  assert.equal(leads[0].body.smsConsent, false);
  assert.equal($('.b1-receipt-reference'), null);
  $('.b1-contact').click();
  assert.equal($('#request-notes').value, '');
  assert.equal(w.sessionStorage.getItem(handoff), null);
  await send('.b1-lead');
  assert.ok(leads[0].key);
  assert.deepEqual(leads[1], leads[0]);
  assert.ok($('.b1-receipt-reference').textContent.includes(receipt.id));
  assert.equal(JSON.parse(w.sessionStorage.getItem('pt-last-request')).confirmed, true);
  $('.b1-contact').click();
  assert.equal($('#request-notes').value, '');
  assert.equal(w.sessionStorage.getItem(handoff), null);
  assert.equal(events('form_submit_success').length, 0);
  assert.equal(leads.length, 2);
});

test('a missing contact configuration cannot send the callback card to the chat service', async t => {
  const x = page(t, 'index.html', {missingContact: true});
  await x.review();
  assert.equal(x.chat.length, 1);
  await x.send('.b1-lead');
  assert.equal(x.leads.filter(call => call.url.startsWith(x.w.PT_BAYONE_CONFIG.endpoint)).length, 0);
  assert.equal(x.leads.length, 0);
  assert.equal(x.$('.b1-lead [name=details]').value, 'Reviewed concern.');
  assert.match(x.$('.b1-lead-status').textContent, /not sent/i);
  assert.equal(x.$('.b1-receipt-reference'), null);
  assert.equal(x.w.sessionStorage.getItem('pt-last-request'), null);
});

test('phone, text and parts clicks are activity only; a parts receipt requires a confirmed reference', async t => {
  const from = page(t, 'index.html', {search: '?utm_source=google&utm_campaign=gbp'});
  for (const href of ['tel:', 'sms:', '/parts']) {
    const link = from.$('a[href^="' + href + '"]');
    link.addEventListener('click', e => e.preventDefault(), {once: true});
    link.click();
  }
  await settle();
  for (const event of ['call_clicked', 'text_clicked', 'parts_quote_started']) {
    assert.ok(from.metrics.some(m => m.event === event && m.source === 'google'));
  }
  assert.equal(from.leads.length, 0);
  assert.equal(from.events('form_submit_success').length, 0);
  assert.equal(from.w.sessionStorage.getItem('pt-last-request'), null);
  const x = page(t, 'parts.html', {session: {...from.w.sessionStorage},
    replies: [response({...receipt, id: 'invalid'}), confirmation()]});
  for (const [field, value] of Object.entries({name: 'Fixture', phone: '2025550100',
    vehicle: 'Test sedan', description: 'Fixture part'})) x.enter('#parts-' + field, value);
  assert.equal(x.leads.length, 0);
  await x.send('#partsForm');
  const first = x.leads[0];
  assert.equal(first.url, x.w.PT_CONTACT_CONFIG.endpoint + '/hooks/lead/webform');
  assert.equal(first.body.requestType, 'parts');
  assert.equal(first.body.source, 'form');
  assert.equal(first.body.channel, 'gbp');
  assert.equal(first.body.parts.description, 'Fixture part');
  assert.equal(x.w.sessionStorage.getItem('pt-last-request'), null);
  assert.match(x.$('#parts-status').textContent, /could not confirm/i);
  await x.send('#partsForm');
  assert.equal(x.leads.length, 2);
  assert.ok(first.key);
  assert.deepEqual(x.leads[1], first);
  const saved = JSON.parse(x.w.sessionStorage.getItem('pt-last-request'));
  assert.equal(saved.confirmed, true);
  assert.equal(saved.requestType, 'parts');
  assert.equal(saved.id, receipt.id);
  assert.match(x.$('#parts-status').textContent, /No order is confirmed/);
  assert.equal(x.events('form_submit_success').length, 0);
  assert.doesNotMatch(JSON.stringify([x.metrics, x.w.dataLayer, saved]), /Fixture|2025550100|Test sedan/);
});

test('Ask Bay One lets a visitor request a confirmed callback directly into /hooks/lead/webform even when chat intake is disabled', async t => {
  const ctx = page(t, 'index.html');
  const { $, enter, send, leads } = ctx;
  $('.b1-launcher').click();
  const btn = $('.b1-send-now');
  assert.equal(btn.hidden, false);
  assert.match(btn.textContent, /Request a callback from Tony/i);
  btn.click();
  assert.match($('.b1-lead-note').textContent, /Tony confirms every appointment/i);
  for (const [name, value] of Object.entries({
    name: 'Fixture', phone: '2025550100', vehicle: '2018 Test Truck',
    city: 'Fort Myers', details: 'Check engine light and rough idle.',
  })) enter('.b1-lead [name=' + name + ']', value);
  await send('.b1-lead');
  assert.equal(leads.length, 1);
  assert.match(leads[0].url, /\/hooks\/lead\/webform$/);
  assert.equal(leads[0].body.source, 'ai');
  assert.equal(leads[0].body.details, 'Check engine light and rough idle.');
});

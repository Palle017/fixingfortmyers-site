// Draft saving: a half-filled repair request survives a reload, stays in localStorage
// only, expires after 7 days, and never turns a restored draft into a second request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };
const receipt = {ok: true, received: true, id: '12345678-1234-4234-8234-123456789012'};
const reply = body => ({ok: true, json: async () => body ?? receipt});
const KEY = 'pt-repair-draft-v1';
const DAY = 24 * 60 * 60 * 1000;

// Each "visit" is a fresh document that shares the browser storage of the previous one.
function visit(t, {page = 'request-a-repair.html', search = '', storage = null, handler, blockedStorage = false} = {}) {
  const errors = [], console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read(page), {url: 'https://preview.invalid/' + (page === 'index.html' ? '' : page) + search, runScripts: 'outside-only', virtualConsole: console});
  const w = dom.window, d = w.document, calls = [];
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  if (storage) for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  if (blockedStorage) Object.defineProperty(w, 'localStorage', {get() { throw new w.DOMException('Storage blocked', 'SecurityError'); }});
  w.PT_CONTACT_CONFIG = {requestEndpoint: 'https://receiver.invalid/request-v1'};
  w.fetch = async (url, options) => {
    calls.push({url, ...options, body: JSON.parse(options.body)});
    return handler ? handler(options, w) : reply();
  };
  const beaconCalls = [];
  w.navigator.sendBeacon = (...args) => { beaconCalls.push(args); return true; };
  w.eval(read('request-form-v1.js'));
  w.eval(read('site.js'));
  const form = d.getElementById('bookingForm');
  const field = id => d.getElementById('request-' + id);
  const enter = (id, value) => { field(id).value = value; field(id).dispatchEvent(new w.Event('input', {bubbles: true})); };
  const fill = () => { enter('name', 'Synthetic Visitor'); enter('phone', '(239) 555-0100'); enter('vehicle', '2014 Honda Civic'); };
  const send = () => form.dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true}));
  const dump = () => blockedStorage ? {} : Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)]));
  const draft = () => blockedStorage ? null : JSON.parse(w.localStorage.getItem(KEY) || 'null');
  return {w, d, form, field, enter, fill, send, calls, dump, draft, beaconCalls};
}

test('a half-filled request is saved locally and restored after a reload with a note and a Clear link', t => {
  const first = visit(t);
  first.enter('name', 'Synthetic Visitor');
  first.enter('phone', '239-555');
  first.enter('notes', 'Synthetic rough idle');
  assert.equal(first.calls.length, 0, 'typing sends nothing');
  const saved = first.draft();
  assert.equal(saved.fields.name, 'Synthetic Visitor');
  assert.equal(saved.fields.phone, '239-555');
  assert.equal(saved.fields.notes, 'Synthetic rough idle');
  assert.deepEqual(Object.keys(first.dump()), [KEY], 'only the draft key is written');

  const second = visit(t, {storage: first.dump()});
  assert.equal(second.field('name').value, 'Synthetic Visitor');
  assert.equal(second.field('phone').value, '239-555');
  assert.equal(second.field('notes').value, 'Synthetic rough idle');
  assert.equal(second.d.getElementById('request-options').open, true, 'restored notes are visible');
  const note = second.d.getElementById('request-draft-note');
  assert.ok(note && !note.hidden);
  assert.match(note.textContent, /restored/i);
  const clear = second.d.getElementById('request-draft-clear');
  assert.equal(clear.tagName, 'BUTTON');
  assert.equal(clear.type, 'button');
  assert.equal(clear.textContent, 'Clear');
  assert.equal(second.calls.length, 0, 'restoring never submits');
  assert.equal(second.beaconCalls.length, 0);
});

test('clearing a restored programming draft removes its label and optional hints', t => {
  const first=visit(t,{search:'?service=programming'});
  first.fill();
  first.w.dispatchEvent(new first.w.Event('pagehide'));
  const restored=visit(t,{storage:first.dump()});
  assert.match(restored.field('service-label').textContent,/Module programming/);
  assert.match(restored.field('options').querySelector('summary').textContent,/part number/);
  restored.field('draft-clear').click();
  assert.equal(restored.field('service').value,'');
  assert.equal(restored.field('service-label').hidden,true);
  assert.doesNotMatch(restored.field('options').querySelector('summary').textContent,/part number/);
  assert.equal(restored.calls.length,0);
});

test('the selected service is restored when the page link does not choose one, and a linked service wins', t => {
  const first = visit(t, {page: 'index.html'});
  first.fill();
  first.d.getElementById('request-service').value = 'transmission';
  first.w.dispatchEvent(new first.w.Event('pagehide'));
  assert.equal(first.draft().fields.service, 'transmission');

  const plain = visit(t, {storage: first.dump()});
  assert.equal(plain.d.getElementById('request-service').value, 'transmission');

  const linked = visit(t, {search: '?service=diesel', storage: first.dump()});
  assert.equal(linked.d.getElementById('request-service').value, 'diesel');
  assert.equal(linked.field('name').value, 'Synthetic Visitor', 'other details still restored');
});

test('Clear empties the restored fields and removes the saved draft', t => {
  const first = visit(t);
  first.fill();
  const second = visit(t, {storage: first.dump()});
  second.d.getElementById('request-draft-clear').click();
  for (const id of ['name', 'phone', 'vehicle']) assert.equal(second.field(id).value, '', id);
  assert.equal(second.draft(), null);
  assert.equal(second.d.getElementById('request-draft-note').hidden, true);
  const third = visit(t, {storage: second.dump()});
  assert.equal(third.field('name').value, '');
  assert.equal(third.d.getElementById('request-draft-note'), null);
});

test('a confirmed successful submit clears the draft; a failed submit keeps it', async t => {
  const ok = visit(t);
  ok.fill();
  assert.ok(ok.draft());
  ok.send(); await settle();
  assert.equal(ok.calls.length, 1);
  assert.equal(ok.field('done').hidden, false);
  assert.equal(ok.draft(), null, 'draft removed after the receipt');

  const bad = visit(t, {handler: () => { throw new Error('synthetic offline'); }});
  bad.fill();
  bad.send(); await settle();
  assert.equal(bad.field('submit').textContent, 'Retry request');
  assert.equal(bad.draft().fields.name, 'Synthetic Visitor');
});

test('an unacknowledged receipt does not clear the draft', async t => {
  const x = visit(t, {handler: () => reply({ok: true})});
  x.fill(); x.send(); await settle();
  assert.equal(x.field('done').hidden, true);
  assert.ok(x.draft());
});

test('drafts older than 7 days are discarded; newer drafts are kept', t => {
  const first = visit(t);
  first.fill();
  const fresh = first.draft();
  const old = visit(t, {storage: {[KEY]: JSON.stringify({...fresh, savedAt: Date.now() - 7 * DAY - 60000})}});
  assert.equal(old.field('name').value, '');
  assert.equal(old.draft(), null, 'expired draft removed');
  assert.equal(old.d.getElementById('request-draft-note'), null);
  const recent = visit(t, {storage: {[KEY]: JSON.stringify({...fresh, savedAt: Date.now() - 6 * DAY})}});
  assert.equal(recent.field('name').value, 'Synthetic Visitor');
});

test('a restored draft from an unconfirmed send retries with the same idempotency key and body', async t => {
  const first = visit(t, {handler: () => { throw new Error('synthetic timeout'); }});
  first.fill();
  first.enter('vin', '1HGCM82633A004352');
  first.d.getElementById('callback-tomorrow').checked = true;
  first.d.getElementById('callback-tomorrow').dispatchEvent(new first.w.Event('change', {bubbles: true}));
  first.send(); await settle();
  assert.equal(first.calls.length, 1);
  const original = first.calls[0];

  // The visitor reloads (or the phone drops the page) and sends again.
  const second = visit(t, {storage: first.dump()});
  assert.equal(second.field('name').value, 'Synthetic Visitor');
  assert.equal(second.field('vin').value, '1HGCM82633A004352');
  assert.equal(second.d.getElementById('callback-tomorrow').checked, true);
  assert.equal(second.field('submit').textContent, 'Retry request');
  second.send(); await settle();
  assert.equal(second.calls.length, 1);
  assert.equal(second.calls[0].headers['Idempotency-Key'], original.headers['Idempotency-Key']);
  assert.deepEqual(second.calls[0].body, original.body);
  assert.equal(second.draft(), null, 'confirmed retry clears the draft');
});

test('editing a restored draft after an unconfirmed send starts a new request key', async t => {
  const first = visit(t, {handler: () => { throw new Error('synthetic timeout'); }});
  first.fill(); first.send(); await settle();
  const second = visit(t, {storage: first.dump()});
  second.enter('vehicle', '2016 Ford F-150');
  second.send(); await settle();
  assert.notEqual(second.calls[0].headers['Idempotency-Key'], first.calls[0].headers['Idempotency-Key']);
});

test('a draft that was never sent gets a fresh key and no retry label', async t => {
  const first = visit(t);
  first.fill();
  const second = visit(t, {storage: first.dump()});
  assert.equal(second.field('submit').textContent, 'Send request');
  second.send(); await settle();
  assert.equal(second.calls.length, 1);
});

test('blocked or corrupt storage never breaks the form', async t => {
  const blocked = visit(t, {blockedStorage: true});
  blocked.fill(); blocked.send(); await settle();
  assert.equal(blocked.calls.length, 1);
  assert.equal(blocked.field('done').hidden, false);

  const corrupt = visit(t, {storage: {[KEY]: '{not json'}});
  assert.equal(corrupt.draft(), null);
  corrupt.fill(); corrupt.send(); await settle();
  assert.equal(corrupt.calls.length, 1);
});

test('stored draft text is restored as a value, never as markup', t => {
  const payload = '<img src=x onerror=alert(1)>';
  const x = visit(t, {storage: {[KEY]: JSON.stringify({v: 1, savedAt: Date.now(), fields: {name: payload, phone: '', vehicle: '', notes: payload}})}});
  assert.equal(x.field('name').value, payload);
  assert.equal(x.d.querySelectorAll('#bookingForm img').length, 0);
});

test('the dedicated page restores a draft once its submit handler has revealed the form', t => {
  const first = visit(t, {page: 'request-a-repair.html'});
  first.fill();
  const second = visit(t, {page: 'request-a-repair.html', storage: first.dump()});
  assert.equal(second.form.hidden, false, 'form revealed by the readiness check');
  assert.equal(second.field('name').value, 'Synthetic Visitor');
  assert.equal(second.d.getElementById('request-draft-note').hidden, false);
  assert.equal(second.calls.length, 0);
});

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
function visit(t, {page = 'request-a-repair.html', search = '', storage = null, session = {}, handler, blockedStorage = false} = {}) {
  const errors = [], console = new VirtualConsole();
  console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(read(page), {url: 'https://preview.invalid/' + (page === 'index.html' ? '' : page) + search, runScripts: 'outside-only', virtualConsole: console});
  const w = dom.window, d = w.document, calls = [];
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  if (storage) for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  Object.assign(w.sessionStorage, session);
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

// Open copies share localStorage. Pass {silent: true} for a browser that never delivers a
// change notice: saving one request per draft must not depend on tabs hearing each other.
function shareStorage(...tabs) {
  const {silent = false} = tabs.at(-1).w ? {} : tabs.pop();
  const data = new Map(Object.entries(tabs[0].dump()));
  for (const tab of tabs) {
    const change = (key, value) => {
      const oldValue = data.get(key) ?? null;
      if (value === null) data.delete(key); else data.set(key, value);
      if (!silent) for (const other of tabs) if (other !== tab) {
        other.w.dispatchEvent(new other.w.StorageEvent('storage', {key, oldValue, newValue: value}));
      }
    };
    Object.defineProperty(tab.w, 'localStorage', {value: {
      get length() { return data.size; },
      key: index => [...data.keys()][index] ?? null,
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => change(key, String(value)),
      removeItem: key => change(key, null)
    }});
  }
  return data;
}

// The documented intake rule: one saved request per key. A retry must repeat the
// customer's fields and submitted time. The traffic source is not compared.
function intake({loseFirstReply = false} = {}) {
  const saved = new Map();
  let lose = loseFirstReply;
  const handler = options => {
    const key = options.headers['Idempotency-Key'];
    const {channel, gclid, garageClaimHash, ...fields} = JSON.parse(options.body);
    const prior = saved.get(key), details = JSON.stringify(fields);
    if (prior && prior.details !== details) return {ok: false, status: 409, json: async () => ({ok: false})};
    if (!prior) saved.set(key, {details, channel, id: `synthetic-receipt-${saved.size + 1}`});
    if (lose) { lose = false; throw new Error('synthetic lost reply'); }
    return {ok: true, status: prior ? 200 : 201, json: async () => ({ok: true, received: true, id: saved.get(key).id, ...(prior ? {duplicate: true} : {})})};
  };
  return {saved, handler};
}

function recordEvents(...tabs) {
  const events = [];
  for (const tab of tabs) {
    tab.w.PT_TRACK = name => events.push(name);
    for (const name of ['pt:submit-attempted', 'pt:submit-unconfirmed']) tab.form.addEventListener(name, () => events.push(name));
  }
  return name => events.filter(event => event === name).length;
}

// Hold the short wait before a repeated receipt is counted, then release it on demand.
function holdCount(tab) {
  const real = tab.w.setTimeout.bind(tab.w), held = [];
  tab.w.setTimeout = (work, ms, ...rest) => ms === 2000 ? held.push(work) : real(work, ms, ...rest);
  return () => held.splice(0).map(work => work()).length;
}

const keyOf = (tab, call = 0) => tab.calls[call].headers['Idempotency-Key'];
const received = tab => tab.field('done').hidden === false;

test('every copy of a draft already has the same key before anyone presses Send', async t => {
  const server = intake();
  const a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler}), c = visit(t, {storage: a.dump(), handler: server.handler});
  shareStorage(a, b, c, {silent: true});
  const release = [a, b, c].map(holdCount);
  assert.equal(b.field('submit').textContent, 'Send request', 'an unsent draft is not a retry');
  a.send(); b.send(); c.send();
  await settle();
  assert.equal(new Set([a, b, c].map(tab => keyOf(tab))).size, 1);
  assert.deepEqual(b.calls[0].body, a.calls[0].body);
  assert.deepEqual(c.calls[0].body, a.calls[0].body);
  assert.equal(server.saved.size, 1);
  assert.ok(received(a) && received(b) && received(c), 'each copy shows the receipt it got');
  assert.deepEqual(release.map(run => run()), [0, 1, 1], 'only repeats wait before they are counted');
});

test('copies sent at the same moment count one success once they hear about it', async t => {
  const server = intake();
  const a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler}), c = visit(t, {storage: a.dump(), handler: server.handler});
  const shared = shareStorage(a, b, c), notices = [];
  b.w.addEventListener('storage', event => { if (event.key !== KEY) notices.push([event.key, event.newValue]); });
  const count = recordEvents(a, b, c), release = [a, b, c].map(holdCount);
  a.send(); b.send(); c.send();
  await settle();
  release.forEach(run => run());
  assert.equal(server.saved.size, 1);
  assert.equal(count('pt:submit-attempted'), 3);
  assert.equal(count('form_submit_success'), 1);
  // The notice is a one-way mark that is gone again, so nothing outlives the receipt.
  assert.equal(shared.size, 0);
  assert.equal(notices.length, 2);
  assert.match(notices[0][1], /^[0-9a-z]{1,7}$/);
  assert.equal(notices[1][1], null);
  for (const secret of [keyOf(a), keyOf(a).slice(0, 7), 'Synthetic', '555', 'receipt']) assert.ok(!JSON.stringify(notices[0][1]).includes(secret));
});

test('a second open copy adopts an unchanged pending send without resubmitting on its own', async t => {
  const a = visit(t, {handler: () => { throw Error('lost reply'); }});
  a.fill();
  const b = visit(t, {storage: a.dump()});
  const shared = shareStorage(a, b);
  a.send(); await settle();
  assert.equal(b.calls.length, 0);
  b.send(); await settle();
  assert.equal(b.calls.length, 1);
  assert.equal(keyOf(b), keyOf(a));
  assert.deepEqual(b.calls[0].body, a.calls[0].body);
  a.w.dispatchEvent(new a.w.Event('pagehide'));
  assert.equal(shared.has(KEY), false, 'closing the first copy does not bring the received request back');
});

test('two confirmed replays count once and each waits for its own response', async t => {
  const server = intake({loseFirstReply: true});
  const a = visit(t, {handler: server.handler});
  a.fill(); a.send(); await settle();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  const shared = shareStorage(a, b), count = recordEvents(a, b), release = holdCount(b);
  a.send(); await settle();
  assert.equal(received(a), true);
  assert.equal(received(b), false, 'another copy never shows a receipt it did not get');
  assert.equal(count('form_submit_success'), 1);
  b.send(); await settle();
  assert.equal(received(b), true);
  assert.equal(release(), 1);
  assert.equal(count('form_submit_success'), 1);
  assert.equal(server.saved.size, 1);
  assert.equal(shared.size, 0, 'nothing stays on the device after a receipt');
});

test('delayed success uses the submitted category even if the field changes before counting', async t => {
  const x = visit(t, {search:'?service=engine', handler: () => reply({...receipt, duplicate:true})});
  const events = [], release = holdCount(x);
  x.w.PT_TRACK = (event, params) => { if (event === 'form_submit_success') events.push(params.service); };
  x.fill(); x.send(); await settle();
  assert.equal(received(x), true);
  assert.deepEqual(events, []);
  x.field('service').value = 'brakes';
  assert.equal(release(), 1);
  x.w.dispatchEvent(new x.w.Event('pagehide'));
  assert.deepEqual(events, ['Engine']);
});

test('a repeated receipt is still counted when no other copy says it was, even if the page closes first', async t => {
  // The copy that first sent this request is gone, so no one else can count it.
  const server = intake({loseFirstReply: true});
  const gone = visit(t, {handler: server.handler});
  gone.fill(); gone.send(); await settle();
  const b = visit(t, {storage: gone.dump(), handler: server.handler});
  const count = recordEvents(b), release = holdCount(b);
  assert.equal(b.field('submit').textContent, 'Retry request');
  b.send(); await settle();
  assert.equal(received(b), true, 'the visitor never waits for the count');
  assert.equal(count('form_submit_success'), 0);
  b.w.dispatchEvent(new b.w.Event('pagehide'));
  assert.equal(count('form_submit_success'), 1);
  release();
  assert.equal(count('form_submit_success'), 1);
  assert.equal(server.saved.size, 1);
});

test('a lost reply retried in another tab counts two attempts, one unconfirmed send and one success', async t => {
  const server = intake({loseFirstReply: true});
  const a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  shareStorage(a, b);
  const count = recordEvents(a, b), release = holdCount(b);
  a.send(); await settle();
  b.send(); await settle(); release();
  assert.equal(keyOf(b), keyOf(a));
  assert.equal(received(a), false, 'the first tab never claims a receipt it did not get');
  assert.equal(received(b), true);
  assert.equal(count('pt:submit-attempted'), 2);
  assert.equal(count('pt:submit-unconfirmed'), 1);
  assert.equal(count('form_submit_success'), 1);
});

test('the same details sent again after a receipt are a new request, even with an old copy still open', async t => {
  const server = intake();
  const a = visit(t, {handler: server.handler});
  a.fill();
  const stale = visit(t, {storage: a.dump(), handler: server.handler});
  const shared = shareStorage(a, stale);
  a.send(); await settle();
  const again = visit(t, {storage: Object.fromEntries(shared), handler: server.handler});
  shareStorage(again, stale);
  const count = recordEvents(a, stale, again);
  assert.equal(again.field('name').value, '', 'the received request is not offered again');
  again.fill(); again.send(); await settle();
  assert.equal(received(again), true);
  assert.notEqual(keyOf(again), keyOf(a));
  assert.equal(server.saved.size, 2, 'the shop gets the second request too');
  assert.equal(count('form_submit_success'), 1);
});

test('closing a blank tab keeps the details and retry key that another tab saved', async t => {
  const server = intake({loseFirstReply: true});
  const blank = visit(t), a = visit(t, {handler: server.handler});
  const shared = shareStorage(a, blank);
  a.fill(); a.send(); await settle();
  blank.w.dispatchEvent(new blank.w.Event('pagehide'));
  assert.ok(shared.has(KEY));
  const reopened = visit(t, {storage: Object.fromEntries(shared), handler: server.handler});
  assert.equal(reopened.field('submit').textContent, 'Retry request');
  reopened.send(); await settle();
  assert.equal(keyOf(reopened), keyOf(a));
  assert.equal(server.saved.size, 1);
  // A tab that was cleared is blank again, so it must not remove a later draft either.
  const typed = visit(t);
  typed.fill();
  const cleared = visit(t, {storage: typed.dump()});
  cleared.field('draft-clear').click();
  const later = visit(t);
  const slot = shareStorage(cleared, later);
  later.fill();
  cleared.w.dispatchEvent(new cleared.w.Event('pagehide'));
  assert.ok(slot.has(KEY));
  // Emptying the form in the tab that saved the draft still removes it.
  const c = visit(t);
  c.fill();
  for (const id of ['name', 'phone', 'vehicle']) c.enter(id, '');
  assert.equal(c.draft(), null);
});

test('an unused timestamp already 30 minutes off when saved is replaced, but a sent key is kept', async t => {
  const minutes = n => new Date(Date.now() - n * 60000).toISOString();
  const first = visit(t);
  first.fill();
  const draft = first.draft();
  assert.equal(draft.attempt, null, 'nothing has been sent yet');
  const aged = age => ({[KEY]: JSON.stringify({...draft, next: {...draft.next, submitted_at: minutes(age)}})});
  const soon = visit(t, {storage: aged(29)});
  soon.send(); await settle();
  assert.equal(keyOf(soon), draft.next.key);
  const later = visit(t, {storage: aged(31)});
  assert.equal(later.draft().next.key === draft.next.key, false);
  later.send(); await settle();
  assert.equal(keyOf(later), later.calls[0].headers['Idempotency-Key']);
  assert.notEqual(keyOf(later), draft.next.key);
  assert.ok(Date.now() - Date.parse(later.calls[0].body.submitted_at) < 60000, 'the shop sees when it was really sent');
  // A device clock that was wrong while typing must not keep an old key fresh.
  const ahead = visit(t, {storage: aged(-60 * 24 * 365)});
  ahead.send(); await settle();
  assert.notEqual(keyOf(ahead), draft.next.key);
  assert.ok(Math.abs(Date.now() - Date.parse(ahead.calls[0].body.submitted_at)) < 60000);
  // A malformed reservation was replaced with a distinct identity. The older
  // valid copy must not borrow or delete it merely because the fields match.
  const old = visit(t, {storage: aged(1)}), renewed = visit(t, {storage: aged(31)});
  const own = old.draft().next, replacement = renewed.draft().next;
  const shared = shareStorage(renewed, old);
  old.send(); await settle();
  assert.equal(keyOf(old), own.key);
  assert.equal(JSON.parse(shared.get(KEY)).next.key, replacement.key);
  renewed.send(); await settle();
  assert.equal(keyOf(renewed), replacement.key);
  assert.notEqual(keyOf(old), keyOf(renewed));
  assert.equal(shared.size, 0);
  const sent = {fingerprint: draft.next.fingerprint, key: draft.next.key, submitted_at: minutes(6 * 24 * 60)};
  const retry = visit(t, {storage: {[KEY]: JSON.stringify({...draft, attempt: sent, next: null})}});
  retry.send(); await settle();
  assert.equal(keyOf(retry), sent.key);
  assert.equal(retry.calls[0].body.submitted_at, sent.submitted_at);
});

test('drafts pass between the previous script and this one in both directions', async t => {
  const x = visit(t, {handler: () => { throw Error('offline'); }});
  x.fill();
  const unsent = x.draft();
  assert.deepEqual(Object.keys(unsent).sort(), ['attempt', 'fields', 'next', 'savedAt', 'v']);
  assert.equal(unsent.v, 1);
  assert.equal(unsent.attempt, null, 'the previous script reads this as never sent');
  x.send(); await settle();
  const sent = x.draft();
  assert.deepEqual(Object.keys(sent.attempt).sort(), ['fingerprint', 'key', 'submitted_at']);
  // Drafts written by the previous script have no "next" value.
  const {next: _, ...oldSent} = sent, {next: __, ...oldUnsent} = unsent;
  const retry = visit(t, {storage: {[KEY]: JSON.stringify(oldSent)}});
  retry.send(); await settle();
  assert.equal(keyOf(retry), keyOf(x));
  assert.deepEqual(retry.calls[0].body, x.calls[0].body);
  const a = visit(t, {storage: {[KEY]: JSON.stringify(oldUnsent)}});
  const b = visit(t, {storage: a.dump()});
  shareStorage(a, b);
  a.send(); b.send(); await settle();
  assert.equal(keyOf(a), keyOf(b), 'opening an old unsent draft gives later copies one key');
});

test('a different draft survives when an earlier tab receives its receipt', async t => {
  let finish;
  const a = visit(t, {handler: () => new Promise(resolve => { finish = resolve; })});
  a.fill();
  const b = visit(t, {storage: a.dump()});
  shareStorage(a, b);
  a.send(); await settle();
  b.enter('vehicle', 'Another vehicle');
  finish(reply()); await settle();
  assert.equal(b.draft()?.fields.vehicle, 'Another vehicle');
  b.send(); await settle();
  assert.notEqual(keyOf(a), keyOf(b));
  assert.equal(received(b), true);
});

test('a received form is left blank, so going back cannot refill and resend it', async t => {
  const x = visit(t);
  const events = [];
  x.w.PT_TRACK = (name, values) => events.push([name, values.service]);
  x.field('service').value = 'brakes';
  x.fill(); x.enter('notes', 'Front brakes'); x.enter('vin', '1HGCM82633A004352');
  x.send(); await settle();
  assert.equal(received(x), true);
  for (const id of ['name', 'phone', 'vehicle', 'notes', 'vin']) assert.equal(x.field(id).value, '', id);
  assert.deepEqual(events.at(-1), ['form_submit_success', 'Brakes'], 'the count keeps its service label');
  // A request that is not confirmed keeps everything the visitor typed.
  const failed = visit(t, {handler: () => { throw Error('offline'); }});
  failed.fill(); failed.send(); await settle();
  assert.equal(failed.field('name').value, 'Synthetic Visitor');
});

test('clearing storage never hides the first confirmation, saved earlier or not', async t => {
  for (const lost of [true, false]) {
    const server = intake({loseFirstReply: true});
    const x = visit(t, {handler: options => {
      if (!lost && x.calls.length === 1) throw Error('never arrived');
      return server.handler(options);
    }});
    if (!lost) server.handler = intake().handler;
    const count = recordEvents(x);
    x.fill(); x.send(); await settle();
    x.w.localStorage.clear();
    x.send(); await settle();
    assert.equal(received(x), true);
    assert.equal(keyOf(x, 1), keyOf(x, 0));
    assert.equal(count('form_submit_success'), 1, `lost reply: ${lost}`);
  }
});

test('a visitor clearing storage during a send still gets the single success', async t => {
  let finish;
  const x = visit(t, {handler: () => new Promise(resolve => { finish = resolve; })});
  const count = recordEvents(x);
  x.fill(); x.send(); await settle();
  x.w.localStorage.clear();
  finish(reply()); await settle();
  assert.equal(received(x), true);
  assert.equal(count('form_submit_success'), 1);
});

test('the retry explanation scrolls into view only while the visitor stays on Retry', async t => {
  for (const moved of [true, false]) {
    let reject;
    const x = visit(t, {handler: () => new Promise((_, fail) => { reject = fail; })});
    const scrolls = [];
    x.field('status').scrollIntoView = options => scrolls.push(options.block);
    x.fill(); x.field('submit').focus(); x.send(); await settle();
    if (moved) x.form.querySelector('a[href^="tel:"]').focus();
    reject(Error('offline')); await settle();
    assert.deepEqual(scrolls, moved ? [] : ['nearest']);
  }
});

test('the retry explanation scrolls into view when Safari leaves the tapped button unfocused', async t => {
  for (const focus of [null, 'vehicle']) {
    const x = visit(t, {handler: () => { throw Error('offline'); }});
    const scrolls = [];
    x.field('status').scrollIntoView = options => scrolls.push(options.block);
    x.fill();
    if (focus) x.field(focus).focus(); else x.d.activeElement.blur();
    x.send(); await settle();
    assert.deepEqual(scrolls, ['nearest']);
  }
});

test('both repair entry documents limit asset referrers before the first resource', () => {
  for (const file of ['index.html', 'request-a-repair.html']) {
    const html = read(file);
    const policy = html.indexOf('<meta name="referrer" content="strict-origin">');
    assert.ok(policy >= 0 && policy < html.search(/<(link|script|img)\b/i));
  }
});

// Advance each document's entire clock, including new Date(), without changing
// the reservation relative to the time at which the draft was actually saved.
function atTime(tab, milliseconds) {
  const RealDate = tab.w.Date;
  tab.w.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [milliseconds])); }
    static now() { return milliseconds; }
  };
}

for (const silent of [false, true]) {
  test(`an idle draft sent after 31 minutes saves once even after the first receipt clears storage (silent=${silent})`, async t => {
    const server = intake();
    const a = visit(t, {page: 'index.html', handler: server.handler});
    a.fill();
    const original = a.draft().next;
    const b = visit(t, {storage: a.dump(), handler: server.handler});
    const store = shareStorage(a, b, {silent});
    const release = holdCount(b), count = recordEvents(a, b);
    const start = Date.parse(original.submitted_at);
    atTime(a, start + 31 * 60000);
    atTime(b, start + (silent ? 48 : 95) * 60000);
    a.send(); await settle();
    assert.equal(received(a), true);
    assert.equal(received(b), false);
    assert.equal(b.calls.length, 0, 'a storage notice never submits or confirms another copy');
    assert.equal(store.size, 0);
    const age = a.w.Date.now() - Date.parse(a.calls[0].body.submitted_at);
    assert.ok(age >= 0 && age < 30 * 60000);
    b.send(); await settle();
    assert.equal(server.saved.size, 1);
    assert.equal(keyOf(a), keyOf(b));
    assert.deepEqual(b.calls[0].body, a.calls[0].body);
    assert.equal(received(b), true);
    assert.equal(store.size, 0);
    release();
    if (!silent) assert.equal(count('form_submit_success'), 1);
  });
}

test('a tab still open across the time limit keeps the timestamp of a received request', async t => {
  const server = intake();
  const a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  const start = Date.parse(a.draft().next.submitted_at);
  const store = shareStorage(a, b);
  atTime(a, start + 29 * 60000);
  atTime(b, start + 31 * 60000);
  a.send(); await settle();
  b.w.dispatchEvent(new b.w.Event('pagehide'));
  assert.equal(store.size, 0, 'closing the idle tab must not restore private details');
  b.send(); await settle();
  assert.equal(server.saved.size, 1);
  assert.deepEqual(b.calls[0].body, a.calls[0].body);
  assert.equal(received(b), true);
});

test('an aged unsent draft restored in a new document shares its identity with its open copy', async t => {
  const server = intake(), seed = visit(t);
  seed.fill();
  const draft = seed.draft();
  const earlier = Date.now() - 31 * 60000;
  draft.savedAt = earlier;
  draft.next.submitted_at = new Date(earlier).toISOString();
  const storage = {[KEY]: JSON.stringify(draft)};
  const a = visit(t, {storage, handler: server.handler});
  const b = visit(t, {storage, handler: server.handler});
  shareStorage(a, b, {silent: true});
  a.send(); await settle(); b.send(); await settle();
  assert.equal(server.saved.size, 1);
  assert.equal(keyOf(a), keyOf(b));
  assert.equal(received(b), true);
  assert.ok(Date.now() - Date.parse(a.calls[0].body.submitted_at) < 30 * 60000);
});

test('edited details after a long pause remain a distinct request', async t => {
  const server = intake(), a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  shareStorage(a, b);
  const later = Date.now() + 31 * 60000;
  atTime(a, later); atTime(b, later);
  a.send(); await settle();
  b.enter('vehicle', 'A different vehicle');
  b.send(); await settle();
  assert.equal(server.saved.size, 2);
  assert.notEqual(keyOf(a), keyOf(b));
  assert.ok(received(a) && received(b));
});

test('closing a silent, stale tab leaves a cleared or different draft alone', async t => {
  const a = visit(t);
  a.fill();
  const b = visit(t, {storage: a.dump()}), c = visit(t);
  const store = shareStorage(a, b, c, {silent: true});
  a.send(); await settle();
  atTime(b, Date.now() + 45 * 60000);
  b.w.dispatchEvent(new b.w.Event('pagehide'));
  assert.equal(store.size, 0);
  c.enter('name', 'A new visitor');
  const other = store.get(KEY);
  b.w.dispatchEvent(new b.w.Event('pagehide'));
  assert.equal(store.get(KEY), other);
});

test('a delayed repeat cannot erase a newer request with identical visible fields', async t => {
  const server = intake(), a = visit(t, {handler: server.handler});
  a.fill();
  const old = visit(t, {storage: a.dump(), handler: server.handler}), fresh = visit(t, {handler: server.handler});
  const store = shareStorage(a, old, fresh);
  a.send(); await settle();
  fresh.fill();
  const newer = store.get(KEY);
  assert.notEqual(JSON.parse(newer).next.key, keyOf(a));
  old.send(); await settle();
  assert.equal(received(old), true);
  assert.equal(store.get(KEY), newer);
  fresh.send(); await settle();
  assert.equal(server.saved.size, 2);
  assert.equal(store.size, 0);
});

test('an edit in a second copy does not save details from a received request', async t => {
  const a = visit(t);
  a.fill();
  const b = visit(t, {storage: a.dump()});
  shareStorage(a, b);
  a.send(); await settle();
  b.enter('name', 'Another visitor');
  assert.equal(b.draft().attempt, null);
  assert.equal(JSON.stringify(b.draft()).includes('Synthetic Visitor'), false);
});

test('silent copies in different time windows cannot save twice or claim an unverified receipt', async t => {
  const server = intake(), a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  const start = Date.parse(a.draft().next.submitted_at);
  shareStorage(a, b, {silent: true});
  atTime(a, start + 29 * 60000);
  atTime(b, start + 31 * 60000);
  a.send(); await settle(); b.send(); await settle();
  assert.equal(server.saved.size, 1);
  assert.equal(keyOf(a), keyOf(b));
  assert.ok(received(a));
  assert.equal(received(b), false);
  assert.match(b.field('status').textContent, /could not confirm.*other tab.*receipt/i);
  assert.equal(b.field('vehicle').value, '2014 Honda Civic');
});

// Multiple documents may hold the same draft, then edit it into separate requests.
// Only the tab's opaque retry pointer follows it through a reload.
function reloadTab(t, tab, shared, handler) {
  tab.w.dispatchEvent(new tab.w.Event('pagehide'));
  return visit(t, {storage: Object.fromEntries(shared), session: {...tab.w.sessionStorage}, handler});
}

for (const failure of ['lost response', '503']) {
  for (const silent of [false, true]) {
    test(`a separate receipt preserves a retry across reload after ${failure} (silent=${silent})`, async t => {
      const server = intake({loseFirstReply: failure === 'lost response'});
      const a = visit(t, {page: 'index.html', handler: server.handler});
      a.fill();
      const b = visit(t, {storage: a.dump(), handler: failure === '503'
        ? () => ({ok: false, status: 503}) : server.handler});
      const shared = shareStorage(a, b, {silent});
      b.enter('vehicle', 'Second vehicle');
      b.send(); await settle();
      assert.equal(b.field('submit').textContent, 'Retry request');
      const pending = shared.get(KEY);
      a.send(); await settle();
      assert.ok(received(a));
      assert.equal(shared.get(KEY), pending, 'the other receipt leaves this retry intact');
      const retry = reloadTab(t, b, shared, server.handler);
      assert.equal(retry.field('vehicle').value, 'Second vehicle');
      assert.equal(retry.field('submit').textContent, 'Retry request');
      retry.send(); await settle();
      assert.equal(keyOf(retry), keyOf(b));
      assert.deepEqual(retry.calls[0].body, b.calls[0].body);
      assert.notEqual(keyOf(retry), keyOf(a));
      assert.ok(received(retry));
      assert.equal(server.saved.size, 2);
      assert.deepEqual(retry.dump(), {});
    });
  }
}

for (const identical of [true, false]) {
  test(`a silent old copy cannot borrow or erase a fresh reservation (identical=${identical})`, async t => {
    const server = intake();
    const a = visit(t, {handler: server.handler});
    a.fill();
    const b = visit(t, {storage: a.dump(), handler: server.handler});
    const fresh = visit(t, {handler: server.handler});
    const shared = shareStorage(a, b, fresh, {silent: true});
    a.send(); await settle();
    fresh.fill();
    if (!identical) fresh.enter('vehicle', 'New request');
    const untouched = shared.get(KEY);
    const freshKey = JSON.parse(untouched).next.key;
    b.send(); await settle();
    assert.equal(keyOf(b), keyOf(a));
    assert.deepEqual(b.calls[0].body, a.calls[0].body);
    assert.equal(server.saved.size, 1);
    assert.equal(shared.get(KEY), untouched);
    assert.equal(shared.size, 1);
    fresh.send(); await settle();
    assert.equal(keyOf(fresh), freshKey);
    assert.notEqual(keyOf(fresh), keyOf(b));
    assert.equal(server.saved.size, 2);
    assert.equal(shared.size, 0);
  });
}

for (const silent of [false, true]) {
  test(`delayed receipt removes only the first contact after the editing tab closes (silent=${silent})`, async t => {
    let release;
    const a = visit(t, {handler: () => new Promise(resolve => { release = resolve; })});
    a.fill();
    const b = visit(t, {storage: a.dump()});
    const shared = shareStorage(a, b, {silent});
    a.send(); await settle();
    b.enter('name', 'Next visitor');
    b.enter('phone', '2025550199');
    b.enter('vehicle', 'Next vehicle');
    b.w.dispatchEvent(new b.w.Event('pagehide'));
    const edited = shared.get(KEY);
    b.w.close();
    release(reply()); await settle();
    assert.ok(received(a));
    assert.equal(shared.get(KEY), edited);
    assert.equal(shared.size, 1);
    assert.doesNotMatch(JSON.stringify([...shared]), /Synthetic Visitor|555-0100|5550100/);
    assert.ok(!JSON.stringify([...shared]).includes(keyOf(a)));
    const fresh = visit(t, {storage: Object.fromEntries(shared)});
    assert.equal(fresh.field('name').value, 'Next visitor');
    assert.equal(fresh.field('phone').value, '2025550199');
    assert.equal(fresh.draft().attempt, null);
    fresh.send(); await settle();
    assert.equal(keyOf(fresh), JSON.parse(edited).next.key);
    assert.deepEqual(fresh.dump(), {});
  });
}

test('an old Clear button cannot delete a newer pending request', async t => {
  const seed = visit(t);
  seed.fill();
  const stale = visit(t, {storage: seed.dump()});
  const fresh = visit(t, {storage: seed.dump(), handler: () => { throw Error('offline'); }});
  const shared = shareStorage(stale, fresh, {silent: true});
  fresh.enter('vehicle', 'Edited vehicle');
  fresh.send(); await settle();
  const expected = shared.get(KEY);
  stale.field('draft-clear').click();
  stale.w.dispatchEvent(new stale.w.Event('pagehide'));
  assert.equal(shared.get(KEY), expected);
  assert.equal(stale.field('vehicle').value, '');
});

for (const first of ['original', 'edited']) {
  test(`two lost responses recover independently when the ${first} tab sends first`, async t => {
    const server = intake();
    const drop = options => { server.handler(options); throw Error('lost'); };
    const a = visit(t, {handler: drop});
    a.fill();
    const b = visit(t, {storage: a.dump(), handler: drop});
    const shared = shareStorage(a, b, {silent: true});
    if (first === 'original') { a.send(); await settle(); }
    b.enter('vehicle', 'Second vehicle');
    b.send(); await settle();
    if (first === 'edited') { a.send(); await settle(); }
    assert.equal(server.saved.size, 2);
    assert.equal(shared.size, 2, 'only the overlapping retry needs a separate record');
    for (const tab of [a, b]) {
      const session = JSON.stringify({...tab.w.sessionStorage});
      assert.doesNotMatch(session, /Synthetic Visitor|5550100|555-0100|vehicle|receipt/);
      assert.ok(!session.includes(keyOf(tab)));
    }
    const again = [a, b].map(tab => reloadTab(t, tab, shared, server.handler));
    const reloaded = shareStorage(...again, {silent: true});
    for (const i of first === 'original' ? [1, 0] : [0, 1]) {
      const tab = again[i], original = [a, b][i];
      assert.equal(tab.field('submit').textContent, 'Retry request');
      tab.send(); await settle();
      assert.ok(received(tab));
      assert.equal(keyOf(tab), keyOf(original));
      assert.deepEqual(tab.calls[0].body, original.calls[0].body);
      assert.ok(!JSON.stringify([...reloaded]).includes(keyOf(tab)));
    }
    assert.equal(server.saved.size, 2);
    assert.equal(reloaded.size, 0);
  });
}

test('a displaced send keeps its exact time for a silent copy after the half-hour boundary', async t => {
  const server = intake({loseFirstReply: true});
  const a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  const c = visit(t, {storage: a.dump()});
  const shared = shareStorage(a, b, c, {silent: true});
  a.send(); await settle();
  c.enter('vehicle', 'Separate unsent draft');
  const untouched = shared.get(KEY);
  atTime(b, Date.now() + 61 * 60000);
  b.send(); await settle();
  assert.deepEqual(b.calls[0].body, a.calls[0].body);
  assert.equal(keyOf(b), keyOf(a));
  assert.equal(server.saved.size, 1);
  assert.ok(received(b));
  assert.equal(shared.get(KEY), untouched);
  assert.equal(shared.size, 1);
});

test('a receipt strips only its nested attempt from a previously saved mixed draft', async t => {
  let release;
  const a = visit(t, {handler: () => new Promise(resolve => { release = resolve; })});
  a.fill(); a.send(); await settle();
  const next = visit(t);
  next.enter('name', 'Separate visitor');
  const newer = next.draft();
  a.w.localStorage.setItem(KEY, JSON.stringify({...newer, attempt: a.draft().attempt}));
  release(reply()); await settle();
  assert.deepEqual(a.draft(), newer);
  assert.doesNotMatch(JSON.stringify(a.dump()), /Synthetic Visitor|5550100/);
});

test('expired displaced retries are removed even when the originating tab is gone', async t => {
  const a = visit(t, {handler: () => { throw Error('offline'); }});
  a.fill();
  const b = visit(t, {storage: a.dump()});
  const shared = shareStorage(a, b);
  a.send(); await settle();
  b.enter('name', 'Visitor Two');
  const storage = Object.fromEntries(shared);
  const extra = Object.keys(storage).find(k => k !== KEY);
  assert.ok(extra);
  storage[extra] = JSON.stringify({...JSON.parse(storage[extra]), savedAt: Date.now() - 8 * DAY});
  const fresh = visit(t, {storage});
  assert.equal(fresh.field('name').value, 'Visitor Two');
  assert.deepEqual(Object.keys(fresh.dump()), [KEY]);
});

test('editing a recovered retry keeps a different unsent draft intact', async t => {
  const a = visit(t, {handler: () => { throw Error('offline'); }});
  a.fill();
  const b = visit(t, {storage: a.dump()});
  const shared = shareStorage(a, b, {silent: true});
  b.enter('vehicle', 'Separate unsent draft');
  const untouched = shared.get(KEY);
  a.send(); await settle();
  const recovered = reloadTab(t, a, shared);
  assert.equal(recovered.field('submit').textContent, 'Retry request');
  recovered.enter('vehicle', 'Corrected vehicle');
  assert.equal(recovered.w.localStorage.getItem(KEY), untouched);
  const again = visit(t, {storage: recovered.dump(), session: {...recovered.w.sessionStorage}});
  assert.equal(again.field('vehicle').value, 'Corrected vehicle');
  assert.equal(again.field('submit').textContent, 'Send request');
  again.send(); await settle();
  assert.ok(received(again));
  assert.notEqual(keyOf(again), keyOf(a));
  assert.equal(again.w.localStorage.getItem(KEY), untouched);
  assert.ok(!JSON.stringify(again.dump()).includes(keyOf(again)));
  // Another tab can still point at the original attempt. Its own receipt
  // clears that snapshot without removing the third, unsent request.
  const original = visit(t, {storage: again.dump(), session: {...a.w.sessionStorage}});
  assert.equal(original.field('submit').textContent, 'Retry request');
  original.send(); await settle();
  assert.ok(received(original));
  assert.equal(keyOf(original), keyOf(a));
  assert.deepEqual(original.calls[0].body, a.calls[0].body);
  assert.deepEqual(original.dump(), {[KEY]: untouched});
});

test('a late conflict in a silent tab cannot offer a received contact to a fresh visitor', async t => {
  const server = intake(), a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  const shared = shareStorage(a, b, {silent: true});
  a.send(); await settle();
  atTime(b, Date.now() + 31 * 60000);
  b.send(); await settle();
  assert.equal(server.saved.size, 1);
  assert.equal(received(b), false);
  assert.equal(b.field('name').value, 'Synthetic Visitor');
  assert.equal(shared.size, 0, 'the failed stale copy does not repersist received contact details');
  const fresh = visit(t, {storage: Object.fromEntries(shared)});
  assert.equal(fresh.field('name').value, '');
  assert.equal(fresh.field('phone').value, '');
});

test('two open retries of one saved attempt clear their own temporary pointers', async t => {
  const server = intake({loseFirstReply: true});
  const a = visit(t, {handler: server.handler});
  a.fill();
  const b = visit(t, {storage: a.dump(), handler: server.handler});
  const shared = shareStorage(a, b);
  a.send(); await settle();
  b.send(); await settle();
  a.send(); await settle();
  assert.equal(server.saved.size, 1);
  assert.equal(shared.size, 0);
  for (const tab of [a, b]) assert.deepEqual(Object.keys(tab.w.sessionStorage).filter(k => k.startsWith(KEY)), []);
});

// A retry belongs to the saved request. A second tab can restore the same
// pointer from a failed send, a copied session, or the original draft.
for (const opening of ['both send', 'copied session', 'restored retry', 'already open']) {
  for (const silent of [false, true]) {
    for (const editFirst of [false, true]) {
      test(`diverging copies keep both requests (${opening}, silent=${silent}, editFirst=${editFirst})`, async t => {
        const server = intake({loseFirstReply: true});
        const a = visit(t, {page: 'index.html', handler: server.handler});
        a.fill();
        const before = a.dump();
        const early = opening === 'both send' || opening === 'already open';
        let reject = opening === 'both send';
        const open = () => visit(t, {storage: early ? before : a.dump(),
          session: opening === 'copied session' ? {...a.w.sessionStorage} : {},
          handler: options => {
            if (!reject) return server.handler(options);
            reject = false;
            return {ok: false, status: 503};
          }});
        if (!early) { a.send(); await settle(); }
        const b = open(), shared = shareStorage(a, b, {silent});
        if (early) { a.send(); await settle(); }
        if (reject) {
          b.send(); await settle();
          assert.equal(keyOf(b), keyOf(a));
          assert.deepEqual(b.calls[0].body, a.calls[0].body);
        }
        const [editor, keeper] = editFirst ? [a, b] : [b, a];
        const original = keyOf(a), x = a.calls[0].body;
        editor.enter('vehicle', 'Other vehicle');
        editor.send(); await settle();
        assert.ok(received(editor));
        assert.notEqual(editor.calls.at(-1).headers['Idempotency-Key'], original);
        assert.equal(server.saved.size, 2);
        assert.ok(!JSON.stringify([...shared]).includes('Other vehicle'));
        const restored = reloadTab(t, keeper, shared, server.handler);
        assert.equal(restored.field('vehicle').value, x.vehicle);
        assert.equal(restored.field('submit').textContent, 'Retry request');
        restored.send(); await settle();
        assert.equal(keyOf(restored), original);
        assert.deepEqual(restored.calls[0].body, x);
        assert.ok(received(restored));
        assert.equal(server.saved.size, 2);
        assert.deepEqual(restored.dump(), {}, 'both receipts remove all contact details');
      });
    }
  }
}

for (const firstReceipt of ['original', 'edit']) {
  for (const silent of [false, true]) {
    test(`a late receipt clears only its own attempt (first=${firstReceipt}, silent=${silent})`, async t => {
      const server = intake();
      const releases = [];
      const wait = options => {
        const response = server.handler(options);
        return new Promise(resolve => releases.push(() => resolve(response)));
      };
      const a = visit(t, {handler: wait});
      a.fill(); a.send(); await settle();
      const b = visit(t, {storage: a.dump(), session: {...a.w.sessionStorage}, handler: wait});
      const shared = shareStorage(a, b, {silent});
      b.enter('name', 'Other contact');
      b.enter('phone', '2395550199');
      b.enter('vehicle', 'Other vehicle');
      b.send(); await settle();
      const first = firstReceipt === 'original' ? 0 : 1;
      releases[first](); await settle();
      const completed = [a, b][first], pending = [b, a][first];
      assert.ok(received(completed));
      const remaining = JSON.stringify([...shared]);
      assert.ok(!remaining.includes(keyOf(completed)));
      assert.ok(!remaining.includes(completed.calls[0].body.name));
      assert.ok(!remaining.includes(completed.calls[0].body.phone));
      const again = reloadTab(t, pending, shared, server.handler);
      assert.equal(again.field('vehicle').value, pending.calls[0].body.vehicle);
      const live = shareStorage(again, pending, {silent});
      releases[1 - first](); await settle();
      assert.equal(live.size, 0);
      again.send(); await settle();
      assert.ok(received(again));
      assert.equal(keyOf(again), keyOf(pending));
      assert.deepEqual(again.calls[0].body, pending.calls[0].body);
      assert.equal(server.saved.size, 2);
      assert.equal(live.size, 0);
    });
  }
}

for (const silent of [false, true]) {
  for (const edit of ['vehicle', 'service']) {
    test(`an archived retry forks without touching a third draft (${edit}, silent=${silent})`, async t => {
      const server = intake(), lost = options => { server.handler(options); throw Error('lost'); };
      const a = visit(t, {handler: lost});
      a.fill();
      const other = visit(t, {storage: a.dump()});
      let shared = shareStorage(a, other, {silent});
      other.enter('vehicle', 'Unsent third vehicle');
      const third = shared.get(KEY);
      a.send(); await settle();
      const session = {...a.w.sessionStorage};
      const b = visit(t, {page: 'index.html', search: edit === 'service' ? '?service=diesel' : '',
        session, storage: Object.fromEntries(shared), handler: lost});
      const original = visit(t, {session, storage: b.dump(), handler: server.handler});
      shared = shareStorage(b, original, {silent});
      if (edit === 'vehicle') b.enter('vehicle', 'Other vehicle');
      b.enter('notes', 'Other notes');
      b.send(); await settle();
      assert.notEqual(keyOf(a), keyOf(b));
      assert.equal(shared.get(KEY), third);
      const again = [original, b].map(tab => reloadTab(t, tab, shared, server.handler));
      shared = shareStorage(...again, {silent});
      for (const [i, tab] of again.entries()) {
        assert.equal(tab.field('submit').textContent, 'Retry request');
        tab.send(); await settle();
        assert.ok(received(tab));
        assert.deepEqual(tab.calls[0].body, [a, b][i].calls[0].body);
        assert.equal(keyOf(tab), keyOf([a, b][i]));
        assert.ok(!JSON.stringify([...shared]).includes(keyOf(tab)));
      }
      assert.equal(server.saved.size, 2);
      assert.deepEqual([...shared], [[KEY, third]]);
    });
  }
}

test('a retry does not extend the original storage lifetime', async t => {
  const server = intake({loseFirstReply: true});
  const first = visit(t, {handler: server.handler});
  first.fill(); first.send(); await settle();
  const initial = first.dump(), pending = first.draft();
  const later = visit(t, {storage: initial, handler: () => ({ok: false, status: 503})});
  atTime(later, pending.savedAt + 6 * DAY);
  later.send(); await settle();
  assert.equal(keyOf(later), keyOf(first));
  assert.deepEqual(later.dump(), initial);
  const expired = visit(t, {storage: {[KEY]: JSON.stringify({...later.draft(), savedAt: Date.now() - 8 * DAY})},
    session: {...first.w.sessionStorage}});
  assert.equal(expired.field('phone').value, '');
  assert.deepEqual(expired.dump(), {});
});

for (const unavailable of ['session', 'quota']) {
  test(`a failed storage write cannot sacrifice the original pending request (${unavailable})`, async t => {
    const server = intake({loseFirstReply: true});
    const a = visit(t, {handler: server.handler});
    a.fill();
    const b = visit(t, {storage: a.dump(), handler: server.handler});
    const shared = shareStorage(a, b);
    if (unavailable === 'session') for (const tab of [a, b]) {
      Object.defineProperty(tab.w, 'sessionStorage', {get() { throw Error('session storage unavailable'); }});
    }
    a.send(); await settle();
    const pending = shared.get(KEY);
    if (unavailable === 'quota') b.w.localStorage.setItem = () => { throw Error('full'); };
    b.enter('vehicle', 'Other vehicle');
    b.send(); await settle();
    assert.ok(received(b));
    assert.equal(shared.get(KEY), pending);
    const retry = visit(t, {storage: Object.fromEntries(shared), handler: server.handler});
    assert.equal(retry.field('vehicle').value, a.calls[0].body.vehicle);
    retry.send(); await settle();
    assert.ok(received(retry));
    assert.equal(keyOf(retry), keyOf(a));
    assert.equal(server.saved.size, 2);
    assert.deepEqual(retry.dump(), {});
  });
}

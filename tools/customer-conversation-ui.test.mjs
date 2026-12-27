// Synthetic browser boundary: a memory-only API, no live intake, provider or customer message.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
import {JSDOM} from 'jsdom';
import axe from 'axe-core';
import {mountConversation} from '../customer-conversation.js';
import {mockApi} from './customer-conversation-mock.mjs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const html = read('customer-conversation.html'), css = read('customer-conversation.css'), script = read('customer-conversation.js');
const endpoint = 'https://chat.fixingfortmyers.com', page = endpoint + '/repair-conversation';
const settle = async () => { for (let i = 0; i < 25; i += 1) await new Promise(setImmediate); };
const attack = '<img src=x onerror="window.hacked=1"><script>window.hacked=1</script>';

/** One phone or computer: its cookies are shared by its tabs, and its script can never see them. */
const device = () => ({cookies: {}});
function open(t, {api = mockApi(), hash = '', on = device(), config = {enabled: true, endpoint}, storage = {}, fault, fine = false, noStorage = false, start = true} = {}) {
  const dom = new JSDOM(html, {url: page + hash, runScripts: 'outside-only', pretendToBeVisual: true}), w = dom.window, d = w.document, requests = [];
  Object.defineProperty(w, 'crypto', {value: webcrypto}); w.matchMedia = () => ({matches: fine}); w.confirm = () => true;
  if (noStorage) Object.defineProperty(w, 'sessionStorage', {get() { throw Error('blocked'); }}); else for (const [key, value] of Object.entries(storage)) w.sessionStorage.setItem(key, value);
  const x = {w, d, api, requests, on, fault};
  w.fetch = async (address, options) => {
    const url = new URL(address), body = options.body && JSON.parse(options.body), entry = {address, method: options.method, options, body, hash: w.location.hash}; requests.push(entry);
    const broken = await x.fault?.(entry, 'before');
    if (broken) throw new w.TypeError('synthetic network failure');
    const reply = broken === undefined && x.answer?.(entry) || api.handle({method: options.method, path: url.pathname + url.search, headers: Object.fromEntries(Object.entries(options.headers).map(([k, v]) => [k.toLowerCase(), v])), cookies: options.credentials === 'same-origin' ? on.cookies : {}, body});
    if (reply.setCookie) { if (reply.setCookie.value) on.cookies[reply.setCookie.name] = reply.setCookie.value; else delete on.cookies[reply.setCookie.name]; }
    if (await x.fault?.(entry, 'after')) throw new w.TypeError('synthetic lost reply');
    return {ok: reply.status < 300, status: reply.status, headers: new Headers(reply.headers), json: async () => JSON.parse(JSON.stringify(reply.body))};
  };
  t.after(() => { x.app?.destroy(); dom.window.close(); });
  x.mount = () => { x.app = mountConversation(w, config); return x.app.ready; };
  x.shown = () => ['unavailable', 'step-open', 'step-link', 'step-thread'].filter(name => !d.getElementById(name).hidden && !d.getElementById(name).closest('[hidden]'));
  x.texts = () => [...d.querySelectorAll('.rc-message p')].map(node => node.textContent);
  x.status = () => d.getElementById('conversation-status').textContent;
  x.press = async id => { d.getElementById(id).click(); await settle(); };
  x.type = text => { const box = d.getElementById('message-text'); box.value = text; box.dispatchEvent(new w.Event('input', {bubbles: true})); };
  x.send = async text => { x.type(text); d.getElementById('composer').dispatchEvent(new w.Event('submit', {bubbles: true, cancelable: true})); await settle(); };
  x.saved = () => Object.fromEntries(Object.entries({...w.sessionStorage}));
  if (start) x.started = x.mount();
  return x;
}
async function opened(t, options = {}) {
  const api = options.api || mockApi(), record = options.record || api.create(), token = options.token || api.link(record);
  const x = open(t, {...options, api, hash: '#k=' + token}); await x.started; await x.press('open-button');
  assert.deepEqual(x.shown(), ['step-thread']); return Object.assign(x, {record, token});
}

test('as shipped the page is closed, makes no request and keeps the form and phone number', async t => {
  const w = {}; new Function('window', read('customer-conversation-config.js'))(w);
  assert.deepEqual(w.PT_CUSTOMER_CONVERSATION_CONFIG, {enabled: false, endpoint: '', marketing: false});
  const x = open(t, {config: w.PT_CUSTOMER_CONVERSATION_CONFIG, hash: '#k=' + 'A'.repeat(43)}); await x.started;
  assert.deepEqual(x.shown(), ['unavailable']); assert.equal(x.requests.length, 0);
  assert.ok(x.d.querySelector('#unavailable a[href="/request-a-repair"]')); assert.ok(x.d.querySelector('#unavailable a[href^="tel:"]'));
});

test('an API on another host or a page inside a frame stays closed', async t => {
  const other = open(t, {config: {enabled: true, endpoint: 'https://chat.example.com'}, hash: '#k=' + 'A'.repeat(43)}); await other.started;
  assert.deepEqual(other.shown(), ['unavailable']); assert.equal(other.requests.length, 0);
  const x = open(t, {start: false, hash: '#k=' + 'A'.repeat(43)});
  const framed = new Proxy(x.w, {get: (target, key) => key === 'top' ? {} : typeof target[key] === 'function' ? target[key].bind(target) : target[key]});
  await mountConversation(framed, {enabled: true, endpoint}).ready;
  assert.deepEqual(x.shown(), ['unavailable']); assert.equal(x.requests.length, 0);
});

test('opening a link sends nothing until the customer presses the button, so scanners change nothing', async t => {
  const api = mockApi(), record = api.create(), token = api.link(record), x = open(t, {api, hash: '#k=' + token}); await x.started; await settle();
  assert.deepEqual(x.shown(), ['step-open']); assert.equal(x.requests.length, 0); assert.equal(x.d.activeElement.id, 'open-heading');
  await x.press('open-button');
  const [first] = x.requests; assert.equal(first.method, 'POST'); assert.equal(first.address, endpoint + '/repair-conversations/session'); assert.deepEqual(first.body, {token});
  assert.equal(first.hash, '', 'the key left the address before the request'); assert.equal(x.w.location.hash, '#c=' + record.id);
});

test('the key never reaches an address, header, referrer, storage or the page itself', async t => {
  const x = await opened(t); await x.send('Hello'); await x.app.poll(); await settle();
  assert.ok(x.requests.length >= 3);
  for (const {address, options} of x.requests) {
    assert.ok(!address.includes(x.token)); assert.ok(!JSON.stringify(options.headers).includes(x.token)); assert.equal(options.referrerPolicy, 'no-referrer'); assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'error'); assert.equal(options.headers['X-PT-Conversation'], '1');
  }
  assert.equal(x.requests.filter(r => r.options.body?.includes(x.token)).length, 1, 'sent once, in the body');
  x.type('A draft'); const cookie = Object.values(x.on.cookies)[0], [[name, kept], ...others] = Object.entries(x.saved());
  assert.equal(others.length, 0); assert.equal(name, 'pt-repair-chat-v3:' + x.record.id); assert.deepEqual(JSON.parse(kept), {outbox: [], draft: 'A draft'}, 'only unsent text is kept');
  for (const where of [JSON.stringify(x.saved()), JSON.stringify({...x.w.localStorage}), x.d.documentElement.outerHTML, x.w.location.href]) { assert.ok(!where.includes(x.token)); assert.ok(!where.includes(cookie)); }
});

test('reloading keeps the conversation open without the link', async t => {
  const x = await opened(t); await x.send('Before reload');
  const y = open(t, {api: x.api, on: x.on, hash: x.w.location.hash, storage: x.saved()}); await y.started; await settle();
  assert.deepEqual(y.shown(), ['step-thread']); assert.deepEqual(y.texts(), ['Before reload']); assert.ok(y.requests.every(r => r.method === 'GET'));
});

test('the same link opens the same history in a new browser', async t => {
  const x = await opened(t); await x.send('From my phone'); x.api.add(x.record, 'shop', 'Bring it by at ten');
  const laptop = await opened(t, {api: x.api, record: x.record, token: x.token, on: device()});
  assert.deepEqual(laptop.texts(), ['From my phone', 'Bring it by at ten']);
  assert.match(laptop.d.getElementById('conversation-subtitle').textContent, /2018 Example Sedan/);
  assert.deepEqual([...laptop.d.querySelectorAll('.rc-who')].map(n => n.textContent), ['You', 'Tony']);
});

test('without the cookie, the address alone opens nothing', async t => {
  const x = await opened(t), stranger = open(t, {api: x.api, hash: '#c=' + x.record.id}); await stranger.started; await settle();
  assert.deepEqual(stranger.shown(), ['step-link']); assert.match(stranger.d.getElementById('link-heading').textContent, /Open your link again/); assert.deepEqual(stranger.texts(), []);
});

test('no link, a cut-off link and an unknown link each say what to do next', async t => {
  for (const [hash, words] of [['', /Open the link from the shop/], ['#k=short', /incomplete/]]) {
    const x = open(t, {hash}); await x.started; assert.deepEqual(x.shown(), ['step-link']); assert.match(x.d.getElementById('link-heading').textContent, words); assert.equal(x.requests.length, 0); assert.equal(x.w.location.hash, '');
    assert.ok(x.d.querySelector('#step-link a[href="/request-a-repair"]')); assert.ok(x.d.querySelector('#step-link a[href^="tel:"]'));
  }
  const x = open(t, {hash: '#k=' + 'A'.repeat(43)}); await x.started; await x.press('open-button');
  assert.deepEqual(x.shown(), ['step-link']); assert.match(x.d.getElementById('link-text').textContent, /still saved with the shop/);
});

test('a dropped connection while opening keeps the key for another press', async t => {
  let fail = true; const api = mockApi(), record = api.create(), x = open(t, {api, hash: '#k=' + api.link(record), fault: (_r, when) => when === 'before' && fail}); await x.started;
  await x.press('open-button'); assert.deepEqual(x.shown(), ['step-open']); assert.match(x.status(), /press Open conversation again/); assert.equal(x.d.getElementById('open-button').disabled, false);
  fail = false; await x.press('open-button'); assert.deepEqual(x.shown(), ['step-thread']); assert.equal(x.status(), '');
});

test('sending never creates a repair request and calls only conversation routes', async t => {
  const x = await opened(t); await x.send('One'); await x.send('Two'); await x.app.poll(); await settle();
  for (const {address} of x.requests) assert.match(address, /^https:\/\/chat\.fixingfortmyers\.com\/repair-conversations\//);
  assert.doesNotMatch(script + html, /\/hooks\/lead|webform|bookingForm/);
});

test('a reply lost after saving is sent again under the same operation and saved once', async t => {
  const x = await opened(t); let drop = true;
  x.fault = (r, when) => when === 'after' && r.method === 'POST' && drop && !(drop = false);
  await x.send('Only once');
  assert.deepEqual(x.texts(), ['Only once']); assert.match(x.d.querySelector('.rc-when').textContent, /Not sent yet/);
  await x.app.poll(); await settle();
  assert.deepEqual(x.record.messages.map(m => m.body), ['Only once']); assert.deepEqual(x.texts(), ['Only once']); assert.equal(x.status(), '');
});

test('an unsent message survives a reload and keeps its operation', async t => {
  const x = await opened(t); x.fault = (r, when) => when === 'before' && r.method === 'POST';
  await x.send('Written in a tunnel'); x.type('and a half-typed draft');
  const operation = x.requests.at(-1).body.operationId, storage = x.saved(); x.app.destroy();
  const y = open(t, {api: x.api, on: x.on, hash: x.w.location.hash, storage}); await y.started; await settle();
  assert.deepEqual(x.record.messages.map(m => [m.body, m.operationId]), [['Written in a tunnel', operation]]);
  assert.equal(y.d.getElementById('message-text').value, 'and a half-typed draft'); assert.deepEqual(y.texts(), ['Written in a tunnel']);
});

test('messages typed quickly arrive once each, in the order typed', async t => {
  const x = await opened(t);
  for (const text of ['one', 'two', 'three', 'four']) { x.type(text); x.d.getElementById('composer').dispatchEvent(new x.w.Event('submit', {bubbles: true, cancelable: true})); }
  assert.deepEqual(x.texts(), ['one', 'two', 'three', 'four'], 'shown at once');
  await settle(); await settle();
  assert.deepEqual(x.record.messages.map(m => m.body), ['one', 'two', 'three', 'four']); assert.deepEqual(x.texts(), ['one', 'two', 'three', 'four']);
});

test('a shop reply saved just before a customer message is not skipped', async t => {
  const x = await opened(t); x.fault = (r, when) => { if (when === 'before' && r.method === 'POST') x.api.add(x.record, 'shop', 'Crossed in the air'); };
  await x.send('My message'); assert.deepEqual(x.texts(), ['Crossed in the air', 'My message']);
});

test('two tabs in one browser can both send', async t => {
  const x = await opened(t), y = open(t, {api: x.api, on: x.on, hash: '#k=' + x.token}); await y.started; await y.press('open-button');
  await x.send('Tab one'); await y.send('Tab two'); await x.app.poll(); await settle();
  assert.deepEqual(x.record.messages.map(m => m.body), ['Tab one', 'Tab two']); assert.deepEqual(x.texts(), ['Tab one', 'Tab two']);
});

test('markup in any field shows as text and never runs', async t => {
  const api = mockApi(), record = api.create({vehicle: attack}); api.add(record, 'shop', attack).authorName = attack; api.add(record, 'customer', attack);
  const x = await opened(t, {api, record}); await x.send(attack); await settle();
  assert.deepEqual(x.texts(), [attack, attack, attack]); assert.equal(x.d.querySelector('.rc-message img, .rc-message script, #conversation-subtitle img'), null); assert.equal(x.w.hacked, undefined);
  assert.doesNotMatch(script, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|\beval\b/);
});

test('long histories open on the newest page and load earlier messages on request', async t => {
  const api = mockApi(), record = api.create(); for (let i = 1; i <= 120; i += 1) api.add(record, i % 2 ? 'customer' : 'shop', 'm' + i);
  const x = await opened(t, {api, record}); assert.equal(x.texts().length, 50); assert.equal(x.texts()[0], 'm71'); assert.equal(x.d.getElementById('earlier-button').hidden, false);
  await x.press('earlier-button'); await x.press('earlier-button');
  assert.deepEqual(x.texts(), Array.from({length: 120}, (_, i) => 'm' + (i + 1))); assert.equal(x.d.getElementById('earlier-button').hidden, true);
  for (let i = 121; i <= 240; i += 1) api.add(record, 'shop', 'm' + i);
  await x.app.poll(); await settle(); assert.equal(x.texts().length, 240); assert.equal(x.texts().at(-1), 'm240');
});

test('a link turned off mid-conversation clears the messages and keeps what was not sent', async t => {
  const x = await opened(t); await x.send('Private words'); x.api.turnOff(x.record); await x.send('Written too late');
  assert.deepEqual(x.shown(), ['step-link']); assert.deepEqual(x.texts(), []); assert.ok(!x.d.documentElement.outerHTML.includes('Private words')); assert.match(x.status(), /Not sent yet: Written too late/); assert.equal(x.d.activeElement.id, 'link-heading');
  const again = await opened(t, {api: x.api, record: x.record, on: x.on, storage: x.saved()}); await settle();
  assert.deepEqual(again.texts(), ['Private words', 'Written too late'], 'a new link in the same tab sends it');
});

test('a refused message can be edited, and later ones still go through', async t => {
  const x = await opened(t); x.answer = r => r.body?.body === 'bad' && {status: 422, body: {ok: false, code: 'invalid_message'}};
  await x.send('bad'); await x.send('good'); assert.deepEqual(x.record.messages.map(m => m.body), ['good']);
  const failed = x.d.querySelector('.rc-failed'); assert.match(failed.textContent, /edit it and send again/); [...failed.querySelectorAll('button')].find(b => b.textContent === 'Edit').click();
  assert.equal(x.d.getElementById('message-text').value, 'bad'); assert.deepEqual(x.texts(), ['good']);
});

test('being asked to slow down pauses sending and keeps the message', async t => {
  const x = await opened(t); let limited = true; x.answer = r => limited && r.method === 'POST' && {status: 429, body: {ok: false, code: 'slow_down'}, headers: {'Retry-After': '1'}};
  await x.send('Patience'); const posts = () => x.requests.filter(r => r.method === 'POST' && r.address.endsWith('/messages')).length;
  assert.match(x.status(), /Waiting a moment/); assert.equal(posts(), 1); await x.app.poll(); await settle(); assert.equal(posts(), 1, 'no hammering while paused');
  limited = false; await new Promise(done => setTimeout(done, 1050)); await x.app.poll(); await settle(); assert.deepEqual(x.record.messages.map(m => m.body), ['Patience']);
});

test('a stale protection value is refreshed once and the message still saves once', async t => {
  const x = await opened(t); let stale = true; x.answer = r => stale && r.method === 'POST' && (stale = false, {status: 403, body: {ok: false, code: 'refresh_needed'}});
  await x.send('Still here'); assert.deepEqual(x.record.messages.map(m => m.body), ['Still here']);
});

test('a slow answer for a closed conversation cannot disturb the next one', async t => {
  const x = await opened(t); let release; x.fault = (r, when) => when === 'before' && r.address.includes(x.record.id + '/messages?after') ? new Promise(done => { release = () => done(true); }) : undefined;
  const poll = x.app.poll(); await settle(); const other = x.api.create(); x.api.add(other, 'shop', 'About B');
  x.w.location.hash = '#k=' + x.api.link(other); await new Promise(done => setTimeout(done, 20)); await settle(); await x.press('open-button'); release(); await poll; await settle();
  assert.deepEqual(x.shown(), ['step-thread']); assert.deepEqual(x.texts(), ['About B']); assert.equal(x.status(), ''); assert.equal(x.d.activeElement.id, 'messages', 'focus follows the conversation, without opening the phone keyboard');
});

test('too many tries at opening says to wait, and the button still works later', async t => {
  let limited = true; const api = mockApi(), x = open(t, {api, hash: '#k=' + api.link(api.create())}); await x.started; x.answer = () => limited && {status: 429, body: {ok: false, code: 'slow_down'}, headers: {'Retry-After': '300'}};
  await x.press('open-button'); assert.match(x.status(), /Wait a few minutes/); limited = false; await x.press('open-button'); assert.deepEqual(x.shown(), ['step-thread']);
});

test('switching to another repair link in the same tab never mixes the two', async t => {
  const x = await opened(t); await x.send('About car A'); await x.send('More about car A'); x.type('draft A');
  const other = x.api.create({vehicle: '2021 Example Truck'}); x.api.add(other, 'shop', 'About truck B');
  x.w.location.hash = '#k=' + x.api.link(other); await new Promise(done => setTimeout(done, 20)); await settle();
  assert.deepEqual(x.shown(), ['step-open']); assert.deepEqual(x.texts(), []); assert.equal(x.d.getElementById('message-text').value, '');
  await x.press('open-button'); assert.deepEqual(x.texts(), ['About truck B']); await x.send('For B');
  assert.deepEqual(x.record.messages.map(m => m.body), ['About car A', 'More about car A']); assert.deepEqual(other.messages.map(m => m.body), ['About truck B', 'For B']);
});

test('Close on this device ends the session, clears the tab and leaves the history with the shop', async t => {
  const x = await opened(t); await x.send('Kept by the shop'); x.type('draft'); await x.press('sign-out-button');
  assert.deepEqual(x.shown(), ['step-link']); assert.deepEqual(x.on.cookies, {}); assert.deepEqual(x.saved(), {}); assert.equal(x.w.location.hash, ''); assert.deepEqual(x.texts(), []); assert.equal(x.record.messages.length, 1);
});

test('blocked browser storage does not stop reading or sending', async t => {
  const x = await opened(t, {noStorage: true}); await x.send('Works anyway'); assert.deepEqual(x.record.messages.map(m => m.body), ['Works anyway']);
});

test('Enter sends with a keyboard and starts a new line on a phone', async t => {
  const enter = async (x, extra = {}) => { x.type('Hello'); const event = new x.w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true, cancelable: true, ...extra}); x.d.getElementById('message-text').dispatchEvent(event); await settle(); return event.defaultPrevented; };
  const phone = await opened(t); assert.equal(await enter(phone), false); assert.equal(phone.record.messages.length, 0);
  const desk = await opened(t, {fine: true}); assert.equal(await enter(desk, {shiftKey: true}), false); assert.equal(await enter(desk, {isComposing: true}), false); assert.equal(await enter(desk), true); assert.equal(desk.record.messages.length, 1);
});

test('the page says a person answers, that nobody is texted, and that a message is not an appointment', async t => {
  const x = await opened(t), text = x.d.body.textContent;
  assert.match(text, /with Tony/); assert.match(text, /We don't text you when Tony replies/); assert.match(text, /can't confirm an appointment\. Tony confirms by phone/); assert.match(text, /anyone who has it can read and reply/);
  assert.doesNotMatch(text, /Bay One|AI assistant/i);
});

test('no accessibility violations in the closed, link, open and message views', async t => {
  const audit = async (x, view) => { const dom = new JSDOM(x.d.documentElement.outerHTML, {runScripts: 'outside-only', pretendToBeVisual: true}); dom.window.eval(axe.source); const {violations} = await dom.window.axe.run(dom.window.document, {rules: {'color-contrast': {enabled: false}}}); dom.window.close(); assert.deepEqual(Array.from(violations, v => v.id), [], view); };
  const closed = open(t, {config: {enabled: false}}); await closed.started; await audit(closed, 'closed');
  const api = mockApi(), link = open(t, {api, hash: '#k=' + api.link(api.create())}); await link.started; await audit(link, 'open step');
  const none = open(t); await none.started; await audit(none, 'no link');
  const x = await opened(t); await x.send('Hello'); x.api.add(x.record, 'shop', 'Hi'); await x.app.poll(); await settle(); await audit(x, 'messages');
});

test('text, buttons and fields meet phone sizes and contrast in the Bay One colors', () => {
  const rule = selector => css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'))[1];
  const size = (selector, property) => Number(rule(selector).match(new RegExp(property + ':(\\d+)px'))[1]);
  assert.ok(size('.rc-input-row textarea', 'font-size') >= 16, 'iPhones zoom the page below 16px'); for (const name of ['.rc-send', '.rc-call', '.rc-chip', '.rc-primary', '.rc-link-button']) assert.ok(Math.max(...['min-height', 'height'].map(p => Number(rule(name).match(new RegExp('(?:^|;)' + p + ':(\\d+)px'))?.[1] || 0))) >= 44, name);
  assert.match(css, /height:100dvh/); assert.match(css, /env\(safe-area-inset-bottom\)/); assert.match(css, /overflow-wrap:anywhere/);
  const light = hex => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= .03928 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  for (const [front, back, what] of [['#e4edf5', '#162b3a', 'shop bubble'], ['#e4edf5', '#164054', 'own bubble'], ['#a7bdcc', '#164054', 'time'], ['#f7c76d', '#162b3a', 'name'], ['#70e4ef', '#164054', 'you'], ['#fbd48b', '#132432', 'notice'], ['#9db4c4', '#0b1722', 'footer'], ['#9bddf0', '#0b1722', 'footer button'], ['#08202a', '#78e2e8', 'send'], ['#a9cedc', '#1c1115', 'subtitle'], ['#f9cc80', '#101e2b', 'status'], ['#89a3b5', '#08151f', 'placeholder'], ['#a7bdcc', '#101e2b', 'label']]) assert.ok(contrast(front, back) >= 4.5, `${what}: ${contrast(front, back).toFixed(2)}`);
  const widget = read('bay-one-widget.css'); for (const color of ['#0b1420', '#162b3a', '#164054', '#78e2e8', '#101e2b', '#08151f', '#70e4ef', '#132432', '#fbd48b']) assert.ok(widget.includes(color) && css.includes(color), color + ' is shared with the Bay One chat');
});

test('the policy in the page allows only its own host', () => {
  const d = new JSDOM(html).window.document, policy = d.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
  assert.match(policy, /default-src 'none'/); assert.match(policy, /script-src 'self';/); assert.match(policy, /connect-src 'self';/); assert.match(policy, /form-action 'none'/); assert.doesNotMatch(policy, /unsafe|data:|http/);
  assert.equal(d.querySelector('meta[name="referrer"]').content, 'no-referrer'); assert.match(d.querySelector('meta[name="robots"]').content, /noindex/); assert.equal(d.querySelector('script:not([src]), [style], style'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const html = read('oil-change-fort-myers.html');
const url = 'https://fixingfortmyers.com/oil-change-fort-myers';
const offer = '/request-a-repair?service=maintenance&offer=liquimoly-labor50';

function planner(t) {
  const { window } = new JSDOM(html, { url, runScripts: 'outside-only' });
  const doc = window.document;
  const byId = key => doc.getElementById('oil-' + key);
  const panel = byId('use');
  const requests = [];
  window.fetch = (...args) => requests.push(args);
  window.XMLHttpRequest.prototype.open = (...args) => requests.push(args);
  window.navigator.sendBeacon = (...args) => requests.push(args);
  assert.ok(panel.hidden, 'no inert inputs without JavaScript');
  assert.equal(panel.querySelector('form'), null);
  assert.ok(doc.querySelector('#oil-prepay-offer a').getAttribute('href') === offer);
  window.eval(read('oil-use.js'));
  assert.equal(panel.hidden, false);
  const input = (key, value) => {
    const el = byId(key);
    el.value = value;
    el.dispatchEvent(new window.Event('input', {bubbles: true}));
  };
  t.after(() => {
    assert.deepEqual(requests, []);
    assert.equal(window.location.href, url);
    assert.equal(window.localStorage.length + window.sessionStorage.length, 0);
    assert.equal(doc.cookie, '');
    window.close();
  });
  return { window, doc, byId, input, panel };
}

test('oil review validates input, explains driving conditions and keeps a fixed offer destination', t => {
  const {byId, input, panel} = planner(t);
  byId('review').click();
  assert.ok(byId('results').hidden);
  input('trip', 'short');
  input('miles', '-1');
  byId('review').click();
  assert.ok(byId('results').hidden);
  input('miles', '85000');
  input('car', '2021 Example <b>Turbo</b>');
  input('tow', 'often');
  input('mods', 'modified');
  for (const el of panel.querySelectorAll('[type=checkbox]')) el.click();
  byId('review').click();
  assert.equal(byId('results').hidden, false);
  for (const hint of ['short trips','idles','steady drives','dusty','track','towing','modifications','receipt']) {
    assert.ok(byId('tips').textContent.includes(hint), hint);
  }
  assert.ok(byId('summary').value.includes('Example <b>Turbo</b>'));
  assert.equal(panel.querySelector('b'), null);
  assert.ok(byId('summary').value.includes('85000 miles'));
  assert.equal(byId('qualify').querySelector('a').getAttribute('href'), offer);
  assert.equal(byId('qualify').hidden, false);
  assert.equal(byId('inspect').hidden, true);
  input('interval', '6 months');
  assert.ok(byId('results').hidden);
  assert.equal(byId('summary').value, '');
  byId('clear').click();
  assert.equal(byId('trip').value, '');
  assert.equal(byId('car').value, '');
  assert.equal(panel.querySelector(':checked[type=checkbox]'), null);
});

test('oil concerns show immediate guidance and replace the result promotion', t => {
  const {byId, input} = planner(t);
  for (const [concern, expected] of [['pressure', /tow/], ['flakes', /restarting/], ['level', /overfill/]]) {
    input('concern', concern);
    assert.equal(byId('warning').hidden, false);
    assert.match(byId('warning').textContent, expected);
    input('trip', 'mixed');
    byId('review').click();
    assert.ok(byId('qualify').hidden);
    assert.equal(byId('inspect').hidden, false);
    assert.match(byId('tips').textContent, expected);
    byId('clear').click();
    assert.ok(byId('warning').hidden);
  }
});

test('only explicit copy shares the current note, with manual selection if clipboard fails', async t => {
  const {window, doc, byId, input} = planner(t);
  const notes = [];
  Object.defineProperty(window.navigator, 'clipboard', {value: {writeText: async note => notes.push(note)}});
  input('trip', 'long');
  input('grade', '0W-20');
  input('interval', '12 months');
  byId('review').click();
  assert.equal(doc.activeElement, byId('result-title'));
  assert.deepEqual(notes, []);
  byId('copy').click();
  await new Promise(setImmediate);
  assert.deepEqual(notes, [byId('summary').value]);
  assert.match(notes[0], /0W-20.*12 months/);
  window.navigator.clipboard.writeText = async () => { throw Error('denied'); };
  byId('copy').click();
  await new Promise(setImmediate);
  assert.equal(doc.activeElement, byId('summary'));
  assert.equal(byId('summary').selectionEnd, byId('summary').value.length);
});

// The invitation must stay hidden until the private conversation is switched on and tested live.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const page = read('request-a-repair.html'), script = read('repair-conversation-invite.js'), shipped = read('customer-conversation-config.js');
const APPROVED = 'One private conversation for your repair. Message the shop and pick up where you left off.';
function show(t, config) {
  const dom = new JSDOM(page, {url: 'https://fixingfortmyers.com/request-a-repair', runScripts: 'outside-only'}); t.after(() => dom.window.close());
  let requests = 0; dom.window.fetch = () => { requests += 1; }; if (typeof config === 'string') dom.window.eval(config); else dom.window.PT_CUSTOMER_CONVERSATION_CONFIG = config;
  dom.window.eval(script); assert.equal(requests, 0); const slot = dom.window.document.querySelector('[data-repair-conversation-invite]');
  return {slot, words: slot.textContent.replace(/\s+/g, ' ').replace('repair.Message', 'repair. Message').trim(), d: dom.window.document};
}

test('as shipped, the page shows and says nothing about private conversations', t => {
  const {slot, words} = show(t, shipped); assert.equal(slot.hidden, true); assert.equal(words, '');
  assert.ok(!page.includes('One private conversation'), 'the copy is not in the page source for search engines either');
});

test('nothing but the marketing switch set to true shows it', t => {
  for (const config of [undefined, {}, {enabled: true, endpoint: 'https://chat.fixingfortmyers.com'}, {marketing: false}, {marketing: 'true'}, {marketing: 1}]) {
    const {slot, words} = show(t, config); assert.equal(slot.hidden, true, JSON.stringify(config)); assert.equal(words, '');
  }
});

test('switched on, it shows the approved words and how to get a link', t => {
  const {slot, words, d} = show(t, {enabled: false, endpoint: '', marketing: true}); assert.equal(slot.hidden, false); assert.ok(words.startsWith(APPROVED), words); assert.match(words, /Ask Tony for your link\. No account needed\.$/);
  assert.doesNotMatch(words, /instant|immediate|24\/7|text you|notif|appointment|\bAI\b|Bay One/i); assert.equal(slot.querySelector('a'), null, 'there is no public link to a private conversation');
  assert.equal(d.getElementById('bookingForm').querySelector('[data-repair-conversation-invite]'), null, 'it is not part of the form');
});

test('search titles, descriptions and structured data are untouched', () => {
  const d = new JSDOM(page).window.document; for (const node of d.querySelectorAll('title, meta, script[type="application/ld+json"]')) assert.doesNotMatch(node.outerHTML, /private conversation/i);
});

test('the switch loads before the invitation, once, and the form scripts are unchanged', () => {
  const names = [...new JSDOM(page).window.document.querySelectorAll('script[src]')].map(node => node.getAttribute('src').split('?')[0]);
  assert.deepEqual(names, ['/customer-conversation-config.js', '/repair-conversation-invite.js', '/repair-dialog.js', '/contact-config.js', '/request-form-v1.js', '/site.js', '/my-garage-config.js', '/layout-navigation.js']);
});

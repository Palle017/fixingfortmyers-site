// Homepage Order Parts CTA sits next to Call Tony and opens the dedicated /parts module.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import { assertNoPrivateAddress } from './private-address.mjs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const BANNED = /\bshop\b|\bmobile\b|\bpick-?up\b|by appointment|24\/7/i;

test('homepage places Order Parts next to Call Tony without changing the ranking H1 or snippet', () => {
  const html = read('index.html');
  const document = new JSDOM(html).window.document;
  assert.equal(document.querySelector('h1')?.textContent.trim(), 'Engine, Transmission & Diesel Repair in Fort Myers');
  assert.equal(document.title, 'Auto Repair Fort Myers, FL | Engine, Transmission & Diesel');
  const actions = [...document.querySelectorAll('.home-callback .home-start__actions a')];
  const call = actions.find(anchor => anchor.textContent.trim() === 'Call Tony');
  const parts = actions[actions.indexOf(call) + 1];
  assert.equal(call?.getAttribute('href'), 'tel:+12393972048');
  assert.equal(parts?.textContent.trim(), 'Order Parts');
  assert.equal(parts?.getAttribute('href'), '/parts');
  assert.equal(fs.existsSync(new URL('../parts.html', import.meta.url)), true);
});

test('Order Parts page explains downtime, pricing and the Tony confirmation rule', () => {
  const html = read('parts.html');
  const document = new JSDOM(html).window.document;
  const main = document.getElementById('main-content').textContent;
  assert.equal(document.querySelector('h1')?.textContent.trim(), 'Order parts before your visit');
  for (const phrase of [
    'Stop losing your car for days waiting on parts',
    'book time',
    '$160/hr',
    '20% parts markup',
    'waiving the 20% parts markup for now',
    'Bilstein shocks and struts',
    'Tony reviews and confirms fitment and final pricing before anything is ordered or charged'
  ]) assert.ok(main.includes(phrase), `missing ${phrase}`);
  assert.equal(document.getElementById('parts-name')?.required, true);
  assert.equal(document.getElementById('parts-phone')?.required, true);
  assert.equal(document.getElementById('parts-email')?.required, false);
  assert.equal(document.getElementById('parts-vehicle')?.required, true);
  assert.equal(document.getElementById('parts-description')?.required, true);
  assert.equal(document.getElementById('parts-preference')?.value, 'recommendation');
  assert.deepEqual([...document.getElementById('parts-preference').options].map(option => option.textContent), [
    'Our best recommendation (default)',
    'OEM',
    'Budget-friendly — let’s talk options'
  ]);
  const googleFacing = [
    document.title,
    document.querySelector('meta[name="description"]').getAttribute('content'),
    document.querySelector('meta[property="og:title"]').getAttribute('content'),
    document.querySelector('meta[property="og:description"]').getAttribute('content'),
    document.querySelector('meta[name="twitter:title"]').getAttribute('content'),
    document.querySelector('meta[name="twitter:description"]').getAttribute('content')
  ];
  for (const text of googleFacing) {
    assert.doesNotMatch(text, BANNED);
    assert.ok([...text].length <= (text === document.title || text.includes('Order Parts |') ? 60 : 160) || text.length <= 160);
    assertNoPrivateAddress(assert, text);
  }
  assert.ok([...document.title].length <= 60);
  assert.ok([...document.querySelector('meta[name="description"]').getAttribute('content')].length <= 160);
  assertNoPrivateAddress(assert, html);
});

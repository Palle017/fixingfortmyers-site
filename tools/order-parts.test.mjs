// Homepage Order Parts CTA sits next to Call Tony and opens the dedicated /parts module.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import { assertNoPrivateAddress } from './private-address.mjs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const BANNED = /\bshop\b|\bmobile\b|\bpick-?up\b|by appointment|24\/7/i;

test('the two header actions share the blue button treatment, including on the current parts page', t => {
  const {window} = new JSDOM(read('parts.html'));
  t.after(() => window.close());
  const {document} = window;
  const style = document.createElement('style');
  style.textContent = read('layout-navigation.css');
  document.head.append(style);
  const parts = document.querySelector('.pt-layout-parts');
  const request = document.querySelector('.pt-layout-request');
  const button = window.getComputedStyle(parts);
  const reference = window.getComputedStyle(request);
  assert.equal(button.backgroundColor, 'rgb(58, 190, 255)');
  assert.equal(button.color, 'rgb(6, 18, 30)');
  assert.equal(button.minHeight, '48px');
  for (const key of ['backgroundColor', 'color', 'borderRadius', 'padding', 'minHeight', 'fontSize', 'fontWeight', 'gap', 'whiteSpace']) {
    assert.equal(button[key], reference[key], key);
  }
  const rules = [...style.sheet.cssRules];
  for (const action of [parts, request]) {
    const selector = '.' + action.className + ':hover';
    const hover = rules.find(rule => rule.selectorText?.split(',').some(s => s.trim() === selector));
    assert.equal(hover?.style.backgroundColor, 'rgb(139, 219, 255)', selector);
  }
});

test('homepage places Order Parts next to Call Tony without changing the ranking H1 or snippet', () => {
  const html = read('index.html');
  const document = new JSDOM(html).window.document;
  assert.equal(document.querySelector('h1')?.textContent.trim(), 'Engine, Transmission & Diesel Repair in Fort Myers');
  assert.equal(document.title, 'Perfect Timing Performance and Auto Repair | Fort Myers, FL');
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
    'Why order parts through us',
    'keep your car from coming back',
    'losing more time off the road',
    'turns one repair into a second visit',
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

test('shared navigation offers Order Parts and keeps both quote links on the same request path', () => {
  const root = new URL('../', import.meta.url);
  const files = [
    ...fs.readdirSync(root).filter(name => name.endsWith('.html')),
    ...fs.readdirSync(new URL('blog/', root)).filter(name => name.endsWith('.html')).map(name => 'blog/' + name)
  ];
  let checked = 0;
  for (const file of files) {
    const html = fs.readFileSync(new URL(file, root), 'utf8');
    assert.doesNotMatch(html, /Request a parts quote/, file + ': leftover parts-quote label');
    if (!html.includes('class="pt-layout-navigation"')) continue;
    const {window} = new JSDOM(html);
    const {document} = window;
    const request = document.querySelector('.pt-layout-navigation > a.pt-layout-request');
    assert.equal(request?.textContent.trim(), 'Request a quote', file + ': header quote label');
    const contact = [...document.querySelectorAll('.pt-layout-panel a')].filter(a => a.textContent.trim() === 'Request a quote');
    assert.equal(contact.length, 1, file + ': one quote link in the Contact menu');
    assert.equal(contact[0].getAttribute('href'), request.getAttribute('href'), file + ': same quote destination');
    if (file === 'index.html') assert.equal(request.getAttribute('href'), '#contact');
    for (const link of document.querySelectorAll('footer a, .mobile-contact-bar a')) {
      assert.doesNotMatch(link.textContent.trim(), /^Request (?:a )?repair$/i, file + ': old navigation label');
    }
    const headerParts = document.querySelector('.pt-layout-navigation > a.pt-layout-parts');
    assert.equal(headerParts?.getAttribute('href'), '/parts', file + ': header Order Parts link');
    assert.equal(headerParts?.textContent.trim(), 'Order Parts', file + ': header Order Parts label');
    assert.match(html, /layout-navigation\.css\?v=20270102-display/, file + ': navigation CSS cache key');
    assert.ok([...document.querySelectorAll('a[href="/parts"]')].some(anchor => anchor.textContent.replace(/\s+/g, ' ').trim().startsWith('Order Parts')), file + ': Order Parts is reachable');
    if (file === 'parts.html') assert.equal(headerParts.getAttribute('aria-current'), 'page');
    window.close();
    checked += 1;
  }
  assert.ok(checked >= 70, `only ${checked} pages have the shared navigation`);
});

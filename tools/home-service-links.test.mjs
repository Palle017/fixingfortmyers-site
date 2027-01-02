// Homepage hero: a clear repair request precedes the service browsing links.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import { assertNoPrivateAddress } from './private-address.mjs';

const root = new URL('../', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');

const links = [
  ['Brakes', 'Brake repair in Fort Myers', '/brake-repair-fort-myers'],
  ['Diagnostics', 'Auto diagnostics in Fort Myers', '/auto-diagnostics-fort-myers'],
  ['Module Programming', 'Module programming in Fort Myers', '/module-programming-fort-myers'],
  ['Engine', 'Engine repair in Fort Myers', '/engine-repair-fort-myers'],
  ['Transmission', 'Transmission repair in Fort Myers', '/transmission-repair-fort-myers'],
  ['Diesel', 'Diesel repair in Fort Myers', '/diesel-repair-fort-myers'],
  ['A/C', 'A/C repair in Fort Myers', '/ac-repair-fort-myers'],
  ['Car Audio', 'Car audio installation in Fort Myers', '/car-audio-installation-fort-myers'],
  ['Detailing', 'Car detailing in Fort Myers', '/detailing-fort-myers'],
];

test('homepage keeps all nine service links after its primary repair request', () => {
  const html = read('index.html');
  assert.match(html, /<h1 id="home-title">Engine, Transmission &amp; Diesel Repair in Fort Myers<\/h1>\s*<p class="home-start__tagline">Car trouble has terrible timing\. Luckily, you’ve got Perfect Timing\.<\/p>/);
  const document = new JSDOM(html).window.document;
  assert.equal(document.title, 'Perfect Timing Performance and Auto Repair | Fort Myers, FL');
  const heading = document.getElementById('home-title');
  const row = document.querySelector('.home-start__services');
  const primary = document.querySelector('.home-start__actions .btn--primary');
  assert.equal(primary?.getAttribute('href'), '#contact');
  const heroActions = [...document.querySelectorAll('.home-start__actions a')];
  const heroCall = heroActions.find(anchor => anchor.getAttribute('href') === 'tel:+12393972048');
  const heroParts = heroActions[heroActions.indexOf(heroCall) + 1];
  const heroText = heroActions[heroActions.indexOf(heroCall) + 2];
  assert.equal(heroCall?.className, 'home-start__schedule-link');
  assert.equal(heroCall?.textContent.trim(), 'Call Tony');
  assert.equal(heroParts?.textContent.trim(), 'Order Parts');
  assert.equal(heroParts?.getAttribute('href'), '/parts');
  assert.equal(heroParts?.className, heroCall.className);
  assert.equal(heroText?.textContent.trim(), 'Text Tony');
  assert.equal(heroText?.getAttribute('href'), 'sms:+12393972048?&body=Hi%20Tony%2C%20I%27d%20like%20help%20with%20my%20vehicle%3A%20');
  assert.equal(heroText?.className, heroCall.className);
  assert.ok(heading.compareDocumentPosition(primary) & 4, 'heading precedes the repair request');
  assert.ok(primary.compareDocumentPosition(row) & 4, 'repair request precedes secondary service navigation');
  assert.equal(row?.classList.contains('home-start__services'), true);
  assert.equal(row.querySelectorAll('a[href^="tel:"], a[href^="sms:"], button').length, 0);
  assertNoPrivateAddress(assert, row.textContent);
  const anchors = [...row.querySelectorAll(':scope > a')];
  assert.deepEqual(anchors.map(anchor => [anchor.textContent.trim(), anchor.getAttribute('aria-label'), anchor.getAttribute('href')]), links);
  for (const [, , href] of links) {
    assert.equal(fs.existsSync(new URL(`.${href}.html`, root)), true, href);
  }
  const bundleHref = [...document.querySelectorAll('link[data-css-sources]')].find(link => link.getAttribute('data-css-sources').split(' ').includes('home-clean.css'))?.getAttribute('href');
  const bundle = read(bundleHref.split('?')[0].replace(/^\//, ''));
  assert.match(bundle, /\.home-start__services\{[^}]*display:flex[^}]*flex-wrap:wrap/);
  assert.match(read('home-clean.css'), /\.home-start__services\{[^}]*display:flex[^}]*flex-wrap:wrap/);
});

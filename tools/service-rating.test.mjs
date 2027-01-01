// The workshop and engine pages show the same real Google rating and quote as the homepage, linked to the profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import { assertNoPrivateAddress } from './private-address.mjs';
const read = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const home = read('index.html');
for (const page of ['workshop.html','engine-repair-fort-myers.html']) test(`${page}: hero shows the homepage's real Google rating`, () => {
  const d = new JSDOM(read(page)).window.document;
  const p = d.querySelector('.service-hero .service-rating');
  assert.ok(p);
  const a = p.querySelector('a');
  assert.match(a.href, /^https:\/\/www\.google\.com\/maps\/place\/Perfect\+Timing/);
  assert.match(a.textContent, /★ 4\.8 from ~70 Google reviews/);
  assert.ok(home.includes('★ 4.8</strong> from ~70 Google reviews'), 'rating must match the homepage');
  const quote = p.textContent.match(/“([^”]+)”/)[1];
  assert.ok(home.includes(`“${quote}”`), 'quote must be an existing homepage review');
});

const googleReviews = 'https://www.google.com/maps/place/Perfect+Timing+Auto+Repair+LLC/data=!4m2!3m1!1s0x88db6ffa0afe8209:0x90e69f392087435b';
const ratingLine = /★ 4\.8 on Google from Fort Myers drivers\. Read the reviews\./;

test('walnut blasting: hero offers Text Tony and the Google rating line', () => {
  const doc = new JSDOM(read('walnut-blasting-fort-myers.html')).window.document;
  const hero = doc.querySelector('.service-hero');
  const actions = [...hero.querySelectorAll('.service-hero__actions a')];
  assert.equal(actions[0].textContent.trim(), 'Request walnut blasting');
  assert.equal(actions[0].getAttribute('href'), '/request-a-repair?service=walnut');
  assert.match(hero.textContent, /engine size and mileage.*if you know them/i);
  const call = actions.find(a => a.getAttribute('href') === 'tel:+12393972048');
  const text = actions.find(a => a.getAttribute('href')?.startsWith('sms:+12393972048'));
  assert.equal(call?.textContent.trim(), 'Call (239) 397-2048');
  assert.equal(text?.textContent.trim(), 'Text Tony');
  assert.match(text?.className || '', /btn--outline/);
  assert.ok(actions.indexOf(text) === actions.indexOf(call) + 1, 'Text Tony sits next to the call button');
  const rating = hero.querySelector('.service-rating a');
  assert.equal(rating?.getAttribute('href'), googleReviews);
  assert.match(rating?.textContent || '', ratingLine);
  assert.ok(hero.querySelector('.service-hero__actions').compareDocumentPosition(rating) & 4, 'rating line sits under the hero buttons');
});

test('check engine light: repair links open the diagnostics form and Text Tony follows Call', () => {
  const html = read('check-engine-light-diagnosis-fort-myers.html');
  const doc = new JSDOM(html).window.document;
  assert.equal(doc.title, 'Check Engine Light Diagnosis in Fort Myers | Perfect Timing');
  const description = 'Check engine light diagnosis in Fort Myers. No code needed. Tony explains the cost first and credits the first hour of testing toward an approved repair.';
  assert.equal(doc.querySelector('meta[name="description"]')?.getAttribute('content'), description);
  assert.equal(doc.querySelector('meta[property="og:title"]')?.getAttribute('content'), 'Check Engine Light Diagnosis in Fort Myers | Perfect Timing');
  assert.equal(doc.querySelector('meta[property="og:description"]')?.getAttribute('content'), description);
  assert.equal(doc.querySelector('meta[name="twitter:title"]')?.getAttribute('content'), 'Check Engine Light Diagnosis in Fort Myers | Perfect Timing');
  assert.equal(doc.querySelector('meta[name="twitter:description"]')?.getAttribute('content'), description);
  assertNoPrivateAddress(assert, html);
  assert.doesNotMatch(html, /penguin-ac/);
  const repairLinks = [...doc.querySelectorAll('a[href^="/request-a-repair"]')];
  assert.equal(repairLinks.length, 6, 'nav, mobile menu, hero, mid-page CTA, footer, and mobile bar');
  for (const link of repairLinks) assert.equal(link.getAttribute('href'), '/request-a-repair?service=diagnostics');
  const hero = doc.querySelector('.service-hero');
  assert.equal(hero.querySelector('.service-hero__actions a').textContent.trim(), 'Request a diagnosis');
  assert.match(hero.textContent, /don[’']t need a fault code/i);
  assert.match(hero.textContent, /if you approve the repair, we credit the first hour/i);
  assert.ok(doc.querySelector('main a[href="/auto-diagnostics-fort-myers#diagnostic-hour"]'));
  assert.doesNotMatch(html, /href="\/\?service=diagnostics#contact"/);
  const actions = [...doc.querySelector('.service-hero__actions').querySelectorAll('a')];
  const call = actions.find(a => a.getAttribute('href') === 'tel:+12393972048');
  const text = actions[actions.indexOf(call) + 1];
  assert.equal(call?.textContent.trim(), 'Call the shop (239) 397-2048');
  assert.equal(call?.className, 'btn btn--outline');
  assert.equal(text?.textContent.trim(), 'Text Tony');
  assert.equal(text?.getAttribute('href'), 'sms:+12393972048?&body=Hi%20Tony%2C%20I%27d%20like%20help%20with%20my%20vehicle%3A%20');
  const homeText = [...new JSDOM(read('index.html')).window.document.querySelectorAll('.home-start__actions a')].find(a => a.textContent.trim() === 'Text Tony');
  assert.equal(text?.className, homeText?.className, 'Text Tony uses the homepage hero class');
  assert.equal(homeText?.className, 'home-start__schedule-link');
  const bundleHref = doc.querySelector('link[data-css-sources*="clean-layout.css"]')?.getAttribute('href').split('?')[0].replace(/^\//, '');
  const textLinkRule = /\.service-hero__actions \.home-start__schedule-link\{[^}]*color:#a6dfff[^}]*font-weight:600/;
  assert.match(read('clean-layout.css'), textLinkRule);
  assert.match(read(bundleHref), textLinkRule);
});

test('diagnosis and programming descriptions agree with the page and service data', t => {
  for (const file of ['check-engine-light-diagnosis-fort-myers.html', 'module-programming-fort-myers.html']) {
    const dom = new JSDOM(read(file));
    t.after(() => dom.window.close());
    const d = dom.window.document;
    const description = d.querySelector('meta[name="description"]').content;
    const nodes = [...d.querySelectorAll('script[type="application/ld+json"]')].flatMap(script => {
      const data = JSON.parse(script.textContent);
      return data['@graph'] || [data];
    });
    for (const type of ['Service', 'WebPage']) {
      assert.equal(nodes.find(node => node['@type'] === type)?.description, description, file);
    }
    for (const selector of ['meta[property="og:description"]', 'meta[name="twitter:description"]']) {
      assert.equal(d.querySelector(selector).content, description);
    }
    if (file.startsWith('module-')) {
      assert.match(description, /compatibility before buying a new or used module/i);
      assert.match(d.querySelector('main').textContent, /support depends on the vehicle/i);
      assert.doesNotMatch(description, /we.ll program it/i);
    } else {
      const faq = nodes.find(node => node['@type'] === 'FAQPage');
      const answer = faq.mainEntity.find(q => q.name.includes('keep driving')).acceptedAnswer.text;
      assert.equal(d.querySelector('.faq-item p').textContent, answer);
      for (const copy of [answer, d.querySelector('.service-hero__desc').textContent]) {
        assert.match(copy, /light flashes.*pull over.*turn off the engine.*roadside/i);
      }
    }
  }
});

test('engine repair: Request Repair links open the dedicated form for the engine service', () => {
  const html = read('engine-repair-fort-myers.html');
  const doc = new JSDOM(html).window.document;
  const repairLinks = [...doc.querySelectorAll('a')].filter(a => /^Request(?: a)? [Rr]epair$/.test(a.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(repairLinks.length, 6, 'nav, mobile menu, hero, mid-page CTA, footer, and mobile bar');
  for (const link of repairLinks) assert.equal(link.getAttribute('href'), '/request-a-repair?service=engine');
  assert.equal(doc.querySelectorAll('a[href*="service=engine#contact"]').length, 0);
  assert.doesNotMatch(html, /service=engine#contact/);
});

test('no-start diagnosis: repair links keep the service, the hero note is plain, and Text the shop sits beside Call', () => {
  const doc = new JSDOM(read('no-start-diagnosis-fort-myers.html')).window.document;
  const repairLinks = [...doc.querySelectorAll('a')].filter(a => /^Request(?: a)? [Rr]epair$/.test(a.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(repairLinks.length, 6, 'nav, mobile menu, hero, mid-page CTA, footer, and mobile bar');
  for (const link of repairLinks) assert.equal(link.getAttribute('href'), '/request-a-repair?service=no-start');
  assert.equal(doc.querySelectorAll('a[href*="service=electrical"]').length, 0);
  const hero = doc.querySelector('.service-hero');
  assert.equal(hero.querySelector('.service-contact-note')?.textContent.trim(), 'Send what you know. Tony reviews it and calls you back to confirm.');
  assert.doesNotMatch(hero.textContent, /AI assistant/);
  const actions = [...hero.querySelectorAll('.service-hero__actions a')];
  const call = actions.find(a => a.getAttribute('href') === 'tel:+12393972048');
  const text = actions.find(a => a.getAttribute('href')?.startsWith('sms:+12393972048'));
  assert.equal(call?.textContent.trim(), 'Call the shop (239) 397-2048');
  assert.equal(text?.textContent.trim(), 'Text the shop');
  assert.equal(text?.className, 'btn btn--outline');
  assert.equal(actions.indexOf(text), actions.indexOf(call) + 1, 'Text the shop sits next to the call button');
});

test('walnut blasting: inquiry block offers Google review proof and a direct text action', () => {
  const doc = new JSDOM(read('walnut-blasting-fort-myers.html')).window.document;
  const block = [...doc.querySelectorAll('.service-panel')].find(el => el.querySelector('h2')?.textContent?.includes('Tell us about your engine'));
  assert.ok(block, 'walnut inquiry block exists');
  assert.equal(block.querySelector('a[href^="sms:"]')?.getAttribute('href'), 'sms:+12393972048?&body=Hi%20Tony%2C%20I%27d%20like%20help%20with%20my%20vehicle%3A%20');
  assert.match(block.querySelector('a[href^="sms:"]')?.textContent, /Text Tony/);
  const rating = block.querySelector('.service-rating a[href^="https://www.google.com/maps/place/"]');
  assert.equal(rating?.getAttribute('href'), googleReviews);
  assert.match(rating?.textContent || '', ratingLine);
  assert.equal(block.querySelector('a[href^="/request-a-repair"]')?.getAttribute('href'), '/request-a-repair?service=walnut');
});

test('request a repair: Google rating sits under the title and above submit', () => {
  const doc = new JSDOM(read('request-a-repair.html')).window.document;
  const title = doc.getElementById('request-page-title');
  const submit = doc.querySelector('#bookingForm button[type="submit"]');
  const rating = doc.querySelector('.request-page .service-rating');
  const link = rating?.querySelector('a');
  assert.equal(title?.textContent.trim(), 'Request a repair');
  assert.ok(submit, 'submit button exists');
  assert.ok(rating, 'service-rating line exists');
  assert.equal(link?.getAttribute('href'), googleReviews);
  assert.ok(home.includes(googleReviews), 'link must be the homepage Google Maps place');
  assert.equal(link?.getAttribute('target'), '_blank');
  assert.equal(link?.getAttribute('rel'), 'noopener');
  assert.equal(rating.textContent.trim(), '★ 4.8 from ~70 Google reviews');
  assert.ok(home.includes('★ 4.8</strong> from ~70 Google reviews'), 'rating must match the homepage');
  assert.ok(title.compareDocumentPosition(rating) & 4, 'rating sits under the request page title');
  assert.ok(rating.compareDocumentPosition(submit) & 4, 'rating sits above the submit button');
});

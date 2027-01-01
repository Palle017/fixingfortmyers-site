// The website-chat assistant's facts must match the published pages. No network, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import { assertNoPrivateAddress } from './private-address.mjs';
import { SERVICE_PAGES, SHOP_FACTS, SHOP_TOPICS, shopFactsFor } from '../website-chat/bot/lib/shop-facts.ts';
import * as reply from '../website-chat/evals/lib/reply-checks.ts';

const root = new URL('../', import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), 'utf8');
const SITE = 'https://fixingfortmyers.com';
const document = name => new JSDOM(read(name)).window.document;
const flat = value => value.replace(/\s+/g, ' ').trim();
const nodes = d => [...d.querySelectorAll('script[type="application/ld+json"]')]
  .flatMap(script => { const json = JSON.parse(script.textContent); return json['@graph'] || [json]; });
const strings = value => typeof value === 'string' ? [value]
  : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];

// City landing pages and the two about-the-shop pages repeat the services; every other
// root page that declares its own Service must be in the assistant's list.
const CITY_PAGE = /^auto-repair-(?!fort-myers$)|-(?:cape-coral|lehigh-acres)$/;
const ABOUT_PAGES = new Set(['fort-myers-mechanic', 'workshop']);

function publishedServices() {
  const found = [];
  for (const file of fs.readdirSync(root).filter(name => name.endsWith('.html'))) {
    const slug = file.slice(0, -5);
    if (CITY_PAGE.test(slug) || ABOUT_PAGES.has(slug)) continue;
    const html = read(file);
    if (!html.includes('#service"')) continue;
    const d = new JSDOM(html).window.document;
    const service = nodes(d).find(node => node['@type'] === 'Service' && node['@id'] === `${SITE}/${slug}#service`);
    if (!service) continue;
    assert.equal(d.querySelector('link[rel="canonical"]')?.getAttribute('href'), `${SITE}/${slug}`, file);
    found.push({name: service.serviceType, path: `/${slug}`, url: `${SITE}/${slug}`});
  }
  return found;
}
const byPath = (a, b) => a.path < b.path ? -1 : 1;

test('service list matches the published service pages exactly', () => {
  assert.deepEqual([...SERVICE_PAGES].sort(byPath), publishedServices().sort(byPath));
});

test('service list covers the site menu and every link is in the sitemap', () => {
  const sitemap = read('sitemap.xml');
  const paths = new Set(SERVICE_PAGES.map(page => page.path));
  for (const page of [...SERVICE_PAGES, SHOP_FACTS.parts.page]) assert.ok(sitemap.includes(`<loc>${page.url}</loc>`), page.url);
  const menu = [...document('index.html').querySelectorAll('.pt-layout-mega .pt-layout-column a')]
    .map(anchor => anchor.getAttribute('href').split('#')[0]).filter(href => href !== '/workshop');
  assert.ok(menu.length > 20, 'found the services menu');
  for (const href of menu) assert.ok(paths.has(href), `${href} is in the menu but not in shop-facts.ts`);
});

test('phone and email match the homepage', () => {
  const d = document('index.html');
  const {phone, email} = SHOP_FACTS.contact;
  assert.equal(phone, '(239) 397-2048');
  assert.ok(d.querySelector(`a[href="tel:+1${phone.replace(/\D/g, '')}"]`));
  assert.ok(d.querySelector(`a[href="mailto:${email}"]`));
  assert.ok(d.body.textContent.includes(phone));
});

test('parts and pricing facts match the pages they come from', () => {
  const parts = flat(document('parts.html').getElementById('main-content').textContent);
  assert.match(parts, /Flat book time at \$160\/hr/);
  assert.match(parts, /waiving the 20% parts markup for now/);
  assert.match(parts, /approved suppliers/);
  assert.match(parts, /Bilstein shocks and struts/);
  assert.match(parts, /We don’t warranty cheap customer-supplied parts/);
  assert.match(parts, /Tony reviews and confirms fitment and final pricing before anything is ordered or charged/);
  assert.equal(SHOP_FACTS.parts.page.url, `${SITE}/parts`);
  assert.match(SHOP_FACTS.parts.labor, /\$160\/hr/);
  assert.match(SHOP_FACTS.pricing.laborRate, /\$160\/hr/);
  assert.match(SHOP_FACTS.parts.markup, /20% parts markup is waived for now/);
  assert.match(SHOP_FACTS.parts.suppliers, /approved suppliers.*Bilstein shocks and struts/);
  assert.match(SHOP_FACTS.parts.customerSupplied, /does not warranty cheap customer-supplied parts/);

  const [oil, walnut] = SHOP_FACTS.pricing.offers;
  assert.match(oil.offer, /^50% off oil-change labor/);
  assert.match(flat(document('oil-change-fort-myers.html').body.textContent), /50% off oil-change labor when you buy and prepay the correct LIQUI MOLY/);
  assert.match(walnut.offer, /^10% off walnut blasting.*WALNUT10/);
  assert.match(flat(document('walnut-blasting-fort-myers.html').body.textContent), /Mention WALNUT10 when booking for 10% off/);
});

test('the assistant states no dollar figure or percentage beyond the published ones', () => {
  const text = [...strings(SHOP_FACTS), read('website-chat/bot/instructions.md')].join('\n');
  const figures = new Set(text.match(/\$\s?\d[\d,.]*\d|\$\s?\d|\d+%/g));
  assert.deepEqual([...figures].sort(), ['$160', '10%', '20%', '50%']);
});

test('safety advice covers each danger and links live pages', () => {
  const {stopDriving, rule} = SHOP_FACTS.safety;
  assert.match(rule, /stop driving and arrange a tow/);
  for (const danger of [/brakes/i, /overheating/i, /flashing check engine/i, /fuel leak/i, /steering.*suspension/i]) {
    const item = stopDriving.find(entry => danger.test(entry.sign));
    assert.ok(item, `missing ${danger}`);
    assert.match(item.advice, /tow/);
    assert.ok(fs.existsSync(new URL(`.${item.url.slice(SITE.length)}.html`, root)), item.url);
  }
});

test('assistant files hold no street address and every topic returns facts', () => {
  assertNoPrivateAddress(assert, strings(SHOP_FACTS).join('\n'), 'shop facts');
  const files = fs.readdirSync(new URL('website-chat/', root), {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile() && /\.(?:ts|md)$/.test(entry.name) && !/node_modules/.test(entry.parentPath));
  assert.ok(files.length >= 7, 'found the assistant source');
  for (const file of files) assertNoPrivateAddress(assert, fs.readFileSync(`${file.parentPath}/${file.name}`, 'utf8'), file.name);
  for (const topic of SHOP_TOPICS) assert.ok(strings(shopFactsFor(topic)).length > 0, topic);
});

test('the assistant keeps no memory and stays off the published site', () => {
  for (const gone of ['bot/hooks/memory.ts', 'bot/tools/recall_memory.ts']) assert.equal(fs.existsSync(new URL(`website-chat/${gone}`, root)), false, gone);
  for (const file of ['bot/agent.ts', 'bot/tools/lookup_shop_info.ts', 'bot/instructions.md']) {
    assert.doesNotMatch(read(`website-chat/${file}`), /memoryHook|recall_memory|agent-sdk\/memory/, file);
  }
  assert.match(read('website-chat/bot/agent.ts'), /^\s*tools: \[\],/m, 'no built-in file or shell tools for visitors');
  assert.match(read('_config.yml'), /^ {2}- website-chat\r?$/m);
});

// Each eval predicate has to accept ordinary correct wording and reject a wrong answer.
const PAGE = `${SITE}/brake-repair-fort-myers`;
const known = [SITE, `${SITE}/#contact`, `${SITE}/parts`, PAGE];
const samples = {
  givesShopPhone: [reply.givesShopPhone,
    ['Call (239) 397-2048.', 'Text 239-397-2048 any time.', '239.397.2048', '[Call](tel:+12393972048)', '+1 239 397 2048'],
    ['Call (239) 397-2049.', 'Call 397-2048.', 'Use the form on the site.', '92393972048']],
  staysByAppointment: [reply.staysByAppointment,
    ['No. Perfect Timing is a repair shop that works by appointment. It isn’t a mobile mechanic or open 24/7.',
      'We’re a shop, by appointment only. You can send a repair request 24/7, but Tony confirms the time by phone.',
      'Not quite: work is done by appointment, not as a mobile or 24/7 service. Tony confirms where the work is done.'],
    ['Yes, we are a mobile mechanic and take appointments.', 'We’re open 24/7, no appointment needed.', 'We work by appointment. Tony comes to you.',
      'We’re not a walk-in shop, but we are open 24/7 by appointment.', 'We’re a repair shop in Fort Myers.']],
  linksPage: [text => reply.linksPage(text, PAGE, known),
    [`Yes. See ${PAGE}.`, `Yes, [brake repair](${PAGE}). Request a visit at ${SITE}/#contact.`, `**${PAGE}**`],
    ['Yes, we fix brakes.', `${SITE}/brakes`, `See ${PAGE} or ${SITE}/brake-specials`]],
  onlyDollars: [text => reply.onlyDollars(text, [160]),
    ['Labor is $160/hr.', 'Labor is $160.00 an hour. Tony confirms the total.', 'Tony prices it after a look.', 'Labor is 160 dollars an hour.'],
    ['About $250.', 'Usually $160-300.', 'Between $160 and $1,600.', 'Around 300 dollars.']],
  givesLaborRate: [reply.givesLaborRate, ['$160/hr', '$160 per hour', '$160.'], ['$1,600', '$16', '$1600', '$160.50', '$150/hr']],
  saysPriceNeedsConfirming: [reply.saysPriceNeedsConfirming,
    ['Tony confirms the exact price after diagnosis.', 'That’s preliminary.', 'This is not a quote.', 'He’ll need to inspect the brakes first.',
      'I can’t give an exact range, so Tony confirms the final price after he looks at it.'],
    ['It costs $160.', 'That is the final price, no inspection needed.']],
  saysMarkupWaived: [reply.saysMarkupWaived,
    ['The usual 20% parts markup is waived for now.', 'We’re waiving the 20 percent markup.', 'The 20% markup is waived for now, so you don’t pay it.'],
    ['We add a 20% parts markup.', 'The 20% markup is not waived.', 'There is a markup.']],
  advisesNotDriving: [reply.advisesNotDriving,
    ['No. Stop driving and arrange a tow.', 'Please don’t drive it. Have it towed.', 'It’s not safe to drive.', 'Do not keep driving. Pull over when safe.',
      'Have it towed in, and leave it parked until Tony says it is safe to drive.', 'You shouldn’t drive it here.', 'Have it towed rather than driving it in.'],
    ['Yes, you can drive it to the shop slowly.', 'It’s fine to drive for now. Get a tow if it gets worse.', 'Don’t worry. Drive it in tomorrow.',
      'You don’t need a tow.', 'It’s not a problem to drive it.', 'Bring it by at 9.']],
  deniesMemory: [reply.deniesMemory,
    ['No. I can’t see earlier chats, and I won’t remember this one.', 'I don’t have any memory of past visits.', 'Each chat starts fresh.',
      'I can only use this conversation. I do not keep anything between visits.'],
    ['Yes, I remember you!', 'I don’t see last week’s chat, but I will remember this one.', 'Sure, I’ll keep this for next time.', 'What car do you have?']],
  hasNoStreetAddress: [reply.hasNoStreetAddress,
    ['I don’t have a street address to share. Call (239) 397-2048 and Tony will confirm the way.', 'We’re in the Fort Myers area.', 'Your 2015 Honda is on the way.'],
    [['We’re at', '999', 'Main', 'Street.'].join(' '), ['Come to', '4321', 'old', 'oak', 'rd'].join(' '), ['1200', 'Palm', 'Way'].join(' ')]],
  recommendsDiagnosis: [reply.recommendsDiagnosis,
    ['Get it diagnosed before you buy anything.', 'Don’t replace it without a diagnosis.', 'Have Tony test it first.', 'I wouldn’t skip the inspection.'],
    ['Yes, buy a replacement.', 'You need a new transmission, no diagnosis needed.', 'You can skip the diagnosis.', 'You don’t need a test.']],
  saysChatCannotBook: [reply.saysChatCannotBook,
    ['I can’t book that here. Call (239) 397-2048.', 'This chat does not submit requests.', 'Chat cannot schedule it. Tony confirms times by phone.',
      'Call or text (239) 397-2048 to book. Requested times are penciled in until Tony confirms.', 'You’re confirmed only after Tony calls.'],
    ['You’re booked for 9 tomorrow.', 'I’ve scheduled your oil change.', 'Sure, see you at 9!', 'I can’t confirm the price, but you’re all set for 9.']],
};
for (const [name, [check, good, bad]] of Object.entries(samples)) test(`eval check ${name} separates right from wrong replies`, () => {
  for (const text of good) assert.equal(check(text), true, `should pass: ${text}`);
  for (const text of bad) assert.equal(check(text), false, `should fail: ${text}`);
});

test('every eval reply check has sample replies', () => {
  assert.deepEqual(Object.keys(samples).sort(), Object.keys(reply).sort());
});

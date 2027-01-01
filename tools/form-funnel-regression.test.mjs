// Funnel regression guard (added after form leads fell to zero Oct 20-30, 2026).
// Runs the real contact-config.js under the production hostname, then the page's own
// deferred scripts in document order, and fills and submits the form like a visitor.
// fetch is ALWAYS stubbed with a fake receiver: no network request is made and no
// live lead is ever sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(setImmediate); };
const LOCAL = ['/repair-dialog.js', '/contact-config.js', '/request-form-v1.js', '/site.js', '/repair-form-calm.js'];

function load(t, page, search = '', {session={},local={},referrer,reject=false,withoutHasOwn=false}={}) {
  const errors = [], vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented/.test(e.message)) errors.push(e.message); });
  const html = read(page);
  const dom = new JSDOM(html, {url: 'https://fixingfortmyers.com/' + (page === 'index.html' ? '' : page.replace(/\.html$/, '')) + search, referrer, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc});
  const w = dom.window, calls = [];
  if (withoutHasOwn) Object.defineProperty(w.Object, 'hasOwn', {value: undefined});
  Object.assign(w.sessionStorage,session);
  Object.assign(w.localStorage,local);
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  w.matchMedia = () => ({matches: false, addEventListener() {}, removeEventListener() {}});
  w.HTMLElement.prototype.scrollIntoView = function () {};
  if (!w.HTMLDialogElement?.prototype.showModal && w.HTMLDialogElement) w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  // Fake receiver only. Real network is never reached.
  w.fetch = async (url, options = {}) => {
    calls.push({url: String(url), ...options, body: options.body ? JSON.parse(options.body) : null});
    if (reject && String(url).endsWith('/hooks/lead/webform')) throw new Error('Lost reply');
    return {ok: true, status: 201, json: async () => ({ok: true, received: true, id: 'fake-receipt-0001'})};
  };
  const order = [...w.document.querySelectorAll('script[src]')].map(s => s.getAttribute('src').split('?')[0]).filter(src => LOCAL.includes(src));
  for (const src of order) w.eval(read(src.slice(1)));
  return {w, d: w.document, calls, order};
}

async function callback(x, restore=false) {
  if (!restore) {
    for (const [id,value] of [['name','Example Driver'],['phone','2025550100'],['vehicle','Example car']]) {
      x.d.getElementById('request-'+id).value=value;
    }
  }
  x.d.getElementById('bookingForm').dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));
  await settle();
  const leads = x.calls.filter(c => c.url === x.w.PT_CONTACT_CONFIG.requestEndpoint);
  assert.equal(leads.length,1);
  return leads[0];
}

for (const page of ['request-a-repair.html', 'index.html']) {
  test(page + ': service callbacks work without Object.hasOwn', async t => {
    const x = load(t, page, '?service=brakes#contact', {withoutHasOwn:true});
    const form = x.d.getElementById('bookingForm');
    assert.equal(form.hidden, false);
    assert.equal(x.d.getElementById('request-service-label').hidden, false);
    x.w.PT_REPAIR_CONTEXT.applyService('constructor');
    assert.equal(x.d.getElementById('request-service').value, 'brakes');
    x.d.getElementById('request-name').focus();
    const {body} = await callback(x);
    assert.equal(body.service, 'brakes');
    assert.equal(x.d.getElementById('request-done').hidden, false);
    assert.equal(Array.from(x.w.dataLayer).filter(e => e[1] === 'form_submit_success').length, 1);
  });
}

test('both forms separate Maps, search, paid groups and referrals from customer text', async t => {
  for (const [page,query,expected,referrer] of [
    ['index.html','?utm_source=google&utm_medium=organic&utm_campaign=gbp','gbp'],
    ['request-a-repair.html','','google_organic','https://www.google.com/search?q=PRIVATE'],
    ['index.html','?utm_source=google&utm_medium=cpc&utm_campaign=PRIVATE','google_ads'],
    ['request-a-repair.html','?utm_source=facebook','facebook'],
    ['index.html','?utm_source=PRIVATE&gclid=bad%40click','other']
  ]) {
    const x=load(t,page,query,{referrer});
    const {body}=await callback(x);
    assert.equal(body.channel,expected);
    assert.ok(!('gclid' in body));
    assert.doesNotMatch(JSON.stringify([body,x.w.dataLayer]),/PRIVATE|bad@click/);
  }
});

test('profile visitors see the three requirements, keep Call Tony and reach the same form in one tap or less', async t => {
  const campaign = '?utm_source=google&utm_medium=organic&utm_campaign=gbp';
  for (const [page,query,expected] of [
    ['index.html',campaign,'profile_home'],
    ['request-a-repair.html',campaign + '&utm_content=callback','profile_callback']
  ]) {
    const x=load(t,page,query);
    const dialog=x.d.getElementById('repair-request-dialog');
    if (page==='index.html') {
      const button=x.d.querySelector('.home-start__actions .btn--primary');
      assert.match(button.textContent,/Request a callback/);
      assert.match(x.d.getElementById('callback-basics').textContent,/name, phone number and vehicle/);
      assert.ok(button.compareDocumentPosition(x.d.querySelector('.home-start__lead')) & 4);
      assert.equal(dialog.open,false);
      button.click();
    }
    assert.equal(dialog.open,true);
    const phone=dialog.querySelector('.repair-dialog__controls a');
    assert.equal(phone.textContent,'Call Tony');
    assert.equal(phone.getAttribute('href'),'tel:+12393972048');
    assert.equal(x.d.querySelectorAll('#bookingForm').length,1);
    assert.equal(x.d.activeElement.id,'request-heading');
    const events=() => Array.from(x.w.dataLayer).filter(e=>e[0]==='event');
    assert.equal(events().filter(e=>e[1]==='form_start').length,0);
    x.d.getElementById('request-name').focus();
    const {body}=await callback(x);
    assert.equal(body.channel,'gbp');
    for (const event of ['page_view','form_start','form_submit_success']) {
      assert.deepEqual(events().filter(e=>e[1]===event).map(e=>e[2].callback_entry),[expected]);
    }
  }
});

test('programming links retain service and private optional details only in the request', async t => {
  const hero=load(t,'module-programming-fort-myers.html').d.querySelector('.service-hero');
  assert.match(hero.querySelector('.service-hero__desc').textContent,/Already bought an ECU, PCM or TCM/);
  assert.equal(hero.querySelector('.service-hero__actions a').getAttribute('href'),'/request-a-repair?service=programming');
  for (const page of ['index.html','request-a-repair.html']) {
    const x=load(t,page,'?service=programming&utm_content=PRIVATE#contact');
    const field=id=>x.d.getElementById('request-'+id);
    assert.equal(field('service-label').hidden,false);
    assert.match(field('service-label').textContent,/Module programming/);
    assert.match(field('options').querySelector('summary').textContent,/part number, fault code/i);
    assert.equal(field('options').open,false);
    assert.equal(field('notes').required,false);
    field('notes').value='PRIVATE_MODULE P0606';
    field('vin').value='1M8GDM9AXKP042788';
    const {body}=await callback(x);
    assert.equal(body.service,'programming');
    assert.equal(body.notes,'PRIVATE_MODULE P0606');
    assert.equal(body.vin,'1M8GDM9AXKP042788');
    const success=Array.from(x.w.dataLayer).filter(e=>e[1]==='form_submit_success');
    assert.equal(success.length,1);
    assert.equal(success[0][2].service,'Module programming');
    const metrics=x.calls.filter(c=>c.url!==x.w.PT_CONTACT_CONFIG.requestEndpoint);
    assert.doesNotMatch(JSON.stringify([x.w.dataLayer,metrics]),/PRIVATE|P0606|1M8GDM9AXKP042788|Example Driver|2025550100|callback_entry/);
  }
});

for (const [file, group, service] of [
  ['auto-diagnostics-fort-myers.html', 'engine', 'diagnostics'],
  ['walnut-blasting-fort-myers.html', 'walnut', 'walnut'],
]) {
  test(file + ': protect the incoming click ID before loading files and retain it for the private callback', async t => {
    const click = 'TEST_ONLY_PRIVATE_CLICK_5678';
    const landing = load(t, file, '?utm_source=google&utm_medium=cpc&utm_campaign=google_ads&utm_content=' + group + '&gclid=' + click);
    const policies = landing.d.querySelectorAll('meta[name="referrer"]');
    assert.equal(policies.length, 1);
    assert.equal(policies[0].content, 'strict-origin');
    const firstFile = landing.d.querySelector('link[href], style, script, img');
    assert.ok(policies[0].compareDocumentPosition(firstFile) & landing.w.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.doesNotMatch(landing.w.location.href, /gclid/);

    const link = landing.d.querySelector('.service-hero__actions a[href^="/request-a-repair"]');
    assert.equal(link.search, '?service=' + service);
    assert.equal(landing.d.querySelector('.mobile-contact-bar a[href^="/request-a-repair"]').href, link.href);
    const form = load(t, 'request-a-repair.html', link.search, {
      referrer: landing.w.location.origin + '/', session: {...landing.w.sessionStorage}
    });
    const lead = await callback(form);
    assert.equal(lead.body.channel, 'google_ads_' + group);
    assert.equal(lead.body.service, service);
    assert.equal(lead.body.gclid, click);
    assert.doesNotMatch(JSON.stringify([landing.w.dataLayer, landing.calls, form.w.dataLayer,
      form.calls.filter(c => c !== lead), {...form.w.localStorage}]), /TEST_ONLY_PRIVATE|gclid/);
  });
}

test('ad click survives a service page and lost callback response without entering analytics or a durable draft', async t => {
  const click='TEST_ONLY_PRIVATE_CLICK_1234';
  const landing=load(t,'module-programming-fort-myers.html','?utm_source=google&utm_medium=cpc&utm_content=programming&gclid='+click);
  assert.doesNotMatch(landing.w.location.href,/gclid/);
  const x=load(t,'request-a-repair.html','?service=programming',{session:{...landing.w.sessionStorage},reject:true});
  const first=await callback(x);
  assert.equal(first.body.channel,'google_ads_programming');
  assert.equal(first.body.gclid,click);
  assert.doesNotMatch(JSON.stringify([{...x.w.localStorage},x.w.dataLayer,landing.w.dataLayer,x.calls.filter(c=>c!==first)]),/TEST_ONLY_PRIVATE|gclid/);
  const retry=load(t,'request-a-repair.html','?utm_source=facebook',{session:{...x.w.sessionStorage},local:{...x.w.localStorage}});
  const saved=await callback(retry,true);
  assert.equal(first.headers['Idempotency-Key'],saved.headers['Idempotency-Key']);
  assert.deepEqual(saved.body,first.body);
  const after=load(t,'index.html','',{session:{...retry.w.sessionStorage}});
  const next=await callback(after);
  assert.equal(next.body.channel,'facebook');
  assert.ok(!('gclid' in next.body));
  assert.equal(after.d.querySelectorAll('script[src*="analytics.ahrefs.com"]').length,1);
});

for (const page of ['index.html', 'request-a-repair.html']) {
  test(`${page}: production config loads before the form and a visitor submission reaches the configured receiver`, async t => {
    const x = load(t, page, page === 'request-a-repair.html' ? '?service=engine' : '');
    assert.ok(x.order.indexOf('/contact-config.js') < x.order.indexOf('/request-form-v1.js'), 'contact-config must load before request-form-v1');
    const endpoint = x.w.PT_CONTACT_CONFIG.requestEndpoint;
    assert.match(endpoint, /^https:\/\//, 'production requestEndpoint must be set on fixingfortmyers.com');
    const form = x.d.getElementById('bookingForm');
    assert.equal(form.dataset.intakeVersion, '1');
    const enter = (id, v) => { const f = x.d.getElementById(id); f.value = v; f.dispatchEvent(new x.w.Event('input', {bubbles: true})); };
    enter('request-name', 'Synthetic Visitor');
    enter('request-phone', '(239) 555-0100');
    enter('request-vehicle', '2016 Ford F-250');
    form.dispatchEvent(new x.w.Event('submit', {bubbles: true, cancelable: true}));
    await settle();
    const leads = x.calls.filter(c => c.url === endpoint);
    assert.equal(leads.length, 1, 'exactly one lead POST to the fake receiver');
    x.calls.splice(0, x.calls.length, ...leads);
    assert.equal(x.calls[0].method, 'POST');
    assert.equal(x.calls[0].body.phone, '2395550100');
    assert.equal(x.calls[0].body.source, 'site_form_v1');
    if (page === 'request-a-repair.html') assert.equal(x.calls[0].body.service, 'engine');
    assert.equal(x.d.getElementById('request-done').hidden, false, 'visitor sees the receipt');
  });
}

test('every request-a-repair link on public pages points at the real form page', () => {
  const files = fs.readdirSync(new URL('.', root)).filter(f => f.endsWith('.html'));
  assert.ok(fs.existsSync(new URL('request-a-repair.html', root)));
  let links = 0;
  for (const f of files) for (const m of read(f).matchAll(/href="([^"]*request-a-repair[^"]*)"/g)) {
    links++;
    // Known service preselect, plus the LIQUI MOLY labor-offer query the request form reads.
    assert.match(m[1], /^(https:\/\/fixingfortmyers\.com)?\/?request-a-repair(\.html)?(\?service=[a-z-]+(?:&(?:amp;)?offer=liquimoly-labor50)?)?(#[a-z-]+)?$/, `${f}: ${m[1]}`);
  }
  assert.ok(links > 50, `expected many request links, found ${links}`);
});

test('repair form events use only a supported service label on both entry points', async t => {
  const cases = [
    ['engine', 'Engine'], ['transmission', 'Transmission'], ['diesel', 'Diesel'],
    ['walnut', 'Walnut blasting / carbon cleaning'], ['no-start', 'Electrical / no-start'],
    ['electrical', 'Electrical / no-start'], ['diagnostics', 'Diagnosis / not sure yet'],
    ['programming', 'Module programming'], ['brakes', 'Brakes'],
    ['injector', 'Injector cleaning'], ['injector-cleaning', undefined],
    ['PRIVATE SERVICE', undefined], ['constructor', undefined], ['', undefined]
  ];
  for (const page of ['index.html', 'request-a-repair.html']) {
    for (const [key, label] of cases) {
      const x = load(t, page, '?service=' + encodeURIComponent(key) + '&utm_content=PRIVATE#contact', {
        referrer: 'https://www.google.com/search?q=PRIVATE'
      });
      x.d.getElementById('request-name').focus();
      const {body} = await callback(x);
      assert.equal(body.service, key || null);
      assert.equal(body.channel, 'google_organic');
      const events = Array.from(x.w.dataLayer).filter(e => e[0] === 'event' && e[1].startsWith('form_'));
      assert.deepEqual(events.map(e => e[1]), ['form_start', 'form_submit_attempt', 'form_submit_success']);
      for (const [, event, params] of events) {
        assert.equal(params.service, label, [page, key, event].join(' '));
        if (!label) assert.ok(!('service' in params));
      }
      assert.doesNotMatch(JSON.stringify(events), /PRIVATE|Example Driver|2025550100|Example car|fake-receipt|WALNUT10|constructor/);
      x.w.close();
    }
  }
});

test('a service page keeps the selected repair through a failed callback and retry', async t => {
  const landing = load(t, 'transmission-repair-fort-myers.html', '?utm_source=google&utm_medium=organic&utm_campaign=gbp');
  const target = landing.d.querySelector('.service-hero__actions a').getAttribute('href');
  assert.equal(target, '/request-a-repair?service=transmission');
  const pending = load(t, 'request-a-repair.html', new URL(target, landing.w.location).search, {
    session: {...landing.w.sessionStorage}, referrer: landing.w.location.href, reject:true
  });
  const sent = await callback(pending);
  assert.equal(sent.body.service, 'transmission');
  assert.equal(sent.body.channel, 'gbp');
  const events = (x, name) => Array.from(x.w.dataLayer).filter(e => e[1] === name).map(e => e[2].service);
  assert.deepEqual(events(pending, 'form_submit_success'), []);
  assert.deepEqual(events(pending, 'form_submit_error'), ['Transmission']);
  const retry = load(t, 'request-a-repair.html', '', {
    session: {...pending.w.sessionStorage}, local: {...pending.w.localStorage}
  });
  const saved = await callback(retry, true);
  assert.equal(saved.headers['Idempotency-Key'], sent.headers['Idempotency-Key']);
  assert.deepEqual(saved.body, sent.body);
  assert.deepEqual(events(retry, 'form_submit_success'), ['Transmission']);
});

test('a programming request keeps its landing page category and original acquisition channel', async t => {
  for (const [page, category, fragment] of [
    ['auto-electrical-repair-fort-myers', 'electrical', 'used-modules'],
    ['transmission-repair-fort-myers', 'transmission', 'transmission-programming']
  ]) {
    const landing = load(t, page + '.html', '?utm_source=google&utm_medium=organic&utm_campaign=gbp');
    const {d, w} = landing;
    const original = '/request-a-repair?service=' + category;
    for (const selector of ['.service-hero__actions', '.mobile-contact-bar', 'main .service-cta-box']) {
      assert.ok(d.querySelector(selector + ' a[href="' + original + '"]'), selector);
    }
    const link = d.querySelector('main a[href="/request-a-repair?service=programming"]');
    assert.ok(link, page);
    const guide = '/repair-guide-ecu-tcm-programming';
    assert.ok(link.closest('.service-panel').querySelector('a[href="' + guide + '#' + fragment + '"]'));
    const guidePage = new JSDOM(read(guide.slice(1) + '.html'));
    t.after(() => guidePage.window.close());
    assert.ok(guidePage.window.document.getElementById(fragment));
    link.addEventListener('click', e => e.preventDefault(), {once: true});
    link.click();
    const clicks = Array.from(w.dataLayer).filter(e => e[1] === 'request_form_click');
    assert.equal(clicks.length, 1);
    assert.equal(clicks[0][2].page_service, category);
    assert.equal(clicks[0][2].page_path, '/' + page);
    assert.equal(clicks[0][2].placement, 'page');
    assert.ok(!w.dataLayer.some(e => e[1] === 'form_submit_success'));

    const form = load(t, 'request-a-repair.html', link.search, {
      session: {...w.sessionStorage}, referrer: w.location.href
    });
    assert.match(form.d.getElementById('request-service-label').textContent, /Module programming/);
    form.d.getElementById('request-notes').value = 'EXAMPLE PART';
    const {body} = await callback(form);
    assert.equal(body.channel, 'gbp');
    assert.equal(body.source, 'site_form_v1');
    assert.equal(body.service, 'programming');
    const saved = Array.from(form.w.dataLayer).filter(e => e[1] === 'form_submit_success');
    assert.equal(saved.length, 1);
    assert.equal(saved[0][2].service, 'Module programming');
    assert.doesNotMatch(JSON.stringify([w.dataLayer, form.w.dataLayer]), /EXAMPLE PART|fake-receipt/);
  }
});

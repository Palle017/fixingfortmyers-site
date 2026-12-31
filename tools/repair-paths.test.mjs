import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';
import {assertNoPrivateAddress} from './private-address.mjs';

const doc = (t,file) => {
  const dom = new JSDOM(fs.readFileSync(new URL('../'+file+'.html',import.meta.url),'utf8'));
  t.after(()=>dom.window.close());
  return dom.window.document;
};

test('diagnostic and programming links keep the selected job on the short callback form',t=>{
  for(const [page,service] of [['auto-diagnostics','diagnostics'],['module-programming','programming']]){
    const d=doc(t,page+'-fort-myers');
    for(const selector of ['.mobile-contact-bar','.pt-layout-request','.service-hero__actions']){
      const element=d.querySelector(selector);
      assert.ok(element,selector);
      const link=element.matches('a')?element:element.querySelector('a[href*="service="]');
      assert.equal(link.getAttribute('href'),'/request-a-repair?service='+service);
    }
    assert.equal(d.querySelectorAll('a[href^="/?service="]').length,0);
  }
});

test('brake customers can compare estimates and request the same service from either page', t=>{
  const home=doc(t,'index'),brakes=doc(t,'brake-repair-fort-myers'),guide=doc(t,'blog/brake-job-cost-fort-myers');
  for (const place of ['.layout-symptom-options','.home-start__services','.home-start__focus']) {
    assert.ok(home.querySelector(place+' a[href="/brake-repair-fort-myers"]'),place);
  }
  assert.match(brakes.title,/Brake Repair in Fort Myers.*Pads.*Rotors/);
  assert.match(guide.title,/Brake Job Cost in Fort Myers/);
  assert.ok(brakes.querySelector('main a[href="/blog/brake-job-cost-fort-myers"]'));
  assert.ok(guide.querySelector('article a[href="/brake-repair-fort-myers"]'));
  for (const page of [brakes,guide]) {
    const scope=page.querySelector('main');
    assert.ok(scope.querySelector('a[href="/request-a-repair?service=brakes"]'));
    assert.match(scope.textContent,/axle/i);
    assert.match(scope.textContent,/written estimate/i);
    assert.match(scope.textContent,/arrange a tow/i);
    assert.doesNotMatch(scope.textContent,/free (?:brake )?inspection|guaranteed same day|\$\d+ per axle/i);
  }
});

test('the first diagnostic hour is credited only on approved repairs and the estimate review stays separate',t=>{
  const home=doc(t,'index'),diag=doc(t,'auto-diagnostics-fort-myers'),about=doc(t,'about-perfect-timing');
  for(const [d,place] of [[home,'#second-opinion'],[diag,'#diagnostic-hour'],[about,'main']]) {
    const copy=d.querySelector(place).textContent;
    assert.match(copy,/one hour of diagnosis/i);
    assert.match(copy,/if you approve the repair, we credit that hour toward/i);
    assert.doesNotMatch(copy,/free (diagnosis|diagnostic hour|inspection)|guarantee.*first time/i);
  }
  assert.match(home.querySelector('#second-opinion').textContent,/Hands-on testing is separate/);
  assert.match(diag.querySelector('.service-hero').textContent,/dealer-level OEM/i);
  assert.match(about.querySelector('main').textContent,/family members/);
  for (const d of [home,about,doc(t,'workshop')]) {
    const copy=d.querySelector('.home-start,.proof-hero,.service-hero')?.textContent + d.querySelector('main')?.textContent;
    assert.match(copy,/workshop/i);
    assert.match(copy,/\bvan\b/i);
  }
});

test('updated search descriptions match the page and omit location instructions',t=>{
  for (const slug of ['auto-diagnostics','brake-repair','engine-repair','auto-electrical-repair','ac-repair']) {
    const d=doc(t,slug+'-fort-myers'),description=d.querySelector('meta[name="description"]').content;
    assert.equal(d.querySelector('meta[property="og:title"]').content,d.title);
    assert.equal(d.querySelector('meta[name="twitter:title"]').content,d.title);
    assert.equal(d.querySelector('meta[property="og:description"]').content,description);
    assert.equal(d.querySelector('meta[name="twitter:description"]').content,description);
    assert.ok(description.length<=160 && d.title.length<=60);
    assert.doesNotMatch(description+' '+d.title,/\bshop\b|\bmobile\b|\bpick-?up\b|by appointment|24\/7/i);
    assertNoPrivateAddress(assert,d.documentElement.outerHTML);
    assert.ok(d.querySelector('.service-hero__actions a[href="tel:+12393972048"]'));
    assert.ok(d.querySelector('.service-hero__actions a[href*="service="]'));
  }
});

test('misfire advice keeps testing, injector service and intake valve cleaning distinct', t => {
  const guide = doc(t, 'repair-guide-diagnosis-before-parts');
  const fuel = doc(t, 'fuel-system-repair-fort-myers');
  const walnut = doc(t, 'walnut-blasting-fort-myers');
  const cleaning = guide.querySelector('article section[aria-labelledby="cleaning"]');
  assert.ok(cleaning.querySelector('#cleaning'));
  assert.ok(cleaning.querySelector('a[href="/fuel-system-repair-fort-myers#injector-cleaning"]'));
  const injector = fuel.getElementById('injector-cleaning');
  assert.ok(injector.querySelector('a[href="/repair-guide-diagnosis-before-parts#cleaning"]'));
  for (const block of [cleaning, injector]) {
    assert.ok(block.querySelector('a[href="/walnut-blasting-fort-myers"]'));
    assert.match(block.textContent, /intake valves?/i);
  }
  assert.ok(guide.querySelector('.guide-request a[href="/request-a-repair?service=diagnostics"]'));
  assert.ok(injector.querySelector('a[href="/request-a-repair?service=injector"]'));
  assert.ok(walnut.querySelector('.service-hero__actions a[href="/request-a-repair?service=walnut"]'));
  assert.match(guide.querySelector('.guide-caution').textContent, /shut the engine off and arrange a tow/i);
});

test('engine estimate comparison distinguishes a written review from hands-on testing', t => {
  const guide = doc(t, 'repair-guide-diagnosis-before-parts');
  const engine = doc(t, 'engine-rebuild-vs-replacement-fort-myers');
  const hash = '#compare-engine-estimates';
  assert.ok(guide.querySelector('article a[href="/engine-rebuild-vs-replacement-fort-myers' + hash + '"]'));
  assert.ok(engine.querySelector('.service-hero a[href="' + hash + '"]'));
  const panel = engine.querySelector(hash).closest('.service-panel');
  assert.ok(panel.querySelector('a[href="/#second-opinion"]'));
  assert.match(panel.textContent, /written estimate for free.*Hands-on testing and teardown are separate/s);
  assert.match(panel.textContent, /warranty/i);
  assert.ok(engine.querySelector('.service-cta-box a[href="/request-a-repair?service=engine"]'));
  const description = engine.querySelector('meta[name="description"]').content;
  assert.ok(description.length <= 160);
  for (const node of engine.querySelectorAll('meta[property="og:description"], meta[name="twitter:description"]')) {
    assert.equal(node.content, description);
  }
  const graph = JSON.parse(engine.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
  for (const type of ['Service', 'WebPage']) {
    assert.equal(graph.find(item => item['@type'] === type).description, description);
  }
});

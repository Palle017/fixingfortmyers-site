import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {JSDOM} from 'jsdom';

const title = 'Perfect Timing Performance and Auto Repair';
const site = 'https://fixingfortmyers.com/';
const pages = [...fs.readdirSync('.'), ...fs.readdirSync('blog').map(f => 'blog/' + f)]
  .filter(f => f.endsWith('.html') && !f.startsWith('google'));

test('navigation and page previews use the website title without renaming the legal entity', () => {
  let businesses = 0, headers = 0, websites = 0;
  for (const file of pages) {
    const {window} = new JSDOM(fs.readFileSync(file, 'utf8'));
    const d = window.document;
    const home = d.querySelector('.pt-layout-brand');
    if (home) {
      headers++;
      assert.equal(home.getAttribute('aria-label'), title + ' \u2014 home', file);
      assert.equal(home.textContent.replace(/\s+/g, ' ').trim(), title, file);
      assert.equal(home.querySelector('img').getAttribute('src'), '/assets/pt-site.png', file);
      assert.equal(d.querySelector('.footer__nap strong').textContent, title, file);
      assert.equal(d.querySelector('.footer__brand-sub').textContent, 'Performance and Auto Repair', file);
    }
    if (d.querySelector('[property="og:title"]')) {
      assert.equal(d.querySelector('[property="og:site_name"]').content, title, file);
    }
    for (const tag of d.querySelectorAll('title, meta[property^="og:"], meta[name^="twitter:"]')) {
      const value = tag.content ?? tag.textContent;
      assert.doesNotMatch(value, /(?:pt-logo-new|og-card-20260906|pt-monogram|nav-pt-logo-176)\./, file);
      assert.ok(!value.includes(title + ' LLC'), file);
    }
    for (const el of d.querySelectorAll('script[type="application/ld+json"]')) {
      const data = JSON.parse(el.textContent);
      for (const item of data['@graph'] ?? [data]) {
        if (item['@type'] === 'WebSite') {
          websites++;
          assert.equal(item.name, title, file);
          assert.equal(item['@id'], site + '#website', file);
        }
        if (item['@type'] !== 'AutoRepair') continue;
        businesses++;
        assert.notEqual(item.legalName, title, file);
        assert.equal(item['@id'], site + '#business', file);
        assert.equal(item.email, 'fixingfortmyers@gmail.com', file);
        assert.equal(item.telephone, '+12393972048', file);
      }
    }
    window.close();
  }
  assert.ok(headers >= 71 && businesses >= 46 && websites > 0);
});

test('website labels remain distinct from the SMS sender and include local artwork', () => {
  const s = fs.readFileSync('site.js', 'utf8');
  assert.ok(s.includes('Repair inquiry via ' + title));
  for (const file of ['bay-one-widget.js', 'site.js']) {
    const js = fs.readFileSync(file, 'utf8');
    assert.ok(!js.includes('I agree to receive text messages from ' + title), file);
    assert.ok(js.includes('Reply STOP'), file);
  }
  for (const file of ['assets/pt-site.png', 'assets/pt-site-share.jpg']) {
    assert.ok(fs.statSync(file).size > 10000, file);
  }
});

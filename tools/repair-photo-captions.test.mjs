import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const file = path => new URL('../' + path, import.meta.url);
const page = name => new JSDOM(readFileSync(file(name + '.html'), 'utf8')).window.document;
const shop = 'https://fixingfortmyers.com';
const sitemap = new JSDOM(readFileSync(file('sitemap.xml'), 'utf8'), { contentType: 'text/xml' }).window.document;
const images = [
  ['owner-engine-stand', 768, 1024, 'engine-repair-fort-myers', 'engine-repair-cape-coral'],
  ['owner-transmission-open', 768, 1024, 'transmission-repair-fort-myers', 'transmission-repair-cape-coral'],
  ['owner-mustang-engine-bay', 1024, 768, 'no-start-diagnosis-fort-myers'],
  ['gbp-vw-bus-engine-repair', 1200, 800, 'hot-rod-restoration-fort-myers']
];

test('My Garage uses the original Mustang image as decoration', () => {
  const img = page('my-garage').querySelector('img.photo');
  assert.equal(img.getAttribute('src'), '/assets/owner-mustang-engine-bay-768.webp');
  assert.equal(img.alt, '');
  assert.deepEqual([img.width, img.height], [768, 576]);
});

function checkPhoto(doc, name, src, width, height) {
  const img = doc.querySelector('figure img[src="' + src + '"]');
  assert.ok(img, name + ' needs ' + src);
  assert.equal(img.width, width);
  assert.equal(img.height, height);
  assert.ok(img.alt.trim());
  const caption = img.closest('figure').querySelector('figcaption');
  assert.ok(caption?.textContent.trim());
  assert.doesNotMatch(caption.textContent, /retouched|original photo/i);
  for (const url of [src, ...img.srcset.split(',').map(x => x.trim().split(' ')[0]).filter(Boolean)]) {
    assert.ok(existsSync(file(url.slice(1))), url);
  }
  const loc = shop + '/' + (name === 'index' ? '' : name);
  const entry = [...sitemap.querySelectorAll('url')].find(el => el.querySelector('loc').textContent === loc);
  assert.ok(entry?.textContent.includes(shop + src), name + ' sitemap image ' + src);
}

for (const [stem, width, height, ...pages] of images) {
  for (const name of pages) {
    test(name + ' uses the same repair photo on the page and in previews', () => {
      const doc = page(name);
      const src = '/assets/' + stem + '.jpg';
      checkPhoto(doc, name, src, width, height);
      assert.equal(doc.querySelector('[property="og:image"]').content, shop + src);
      assert.equal(doc.querySelector('[name="twitter:image"]').content, shop + src);
      assert.equal(Number(doc.querySelector('[property="og:image:width"]').content), width);
      assert.equal(Number(doc.querySelector('[property="og:image:height"]').content), height);
      const data = [...doc.querySelectorAll('script[type="application/ld+json"]')].map(el => JSON.parse(el.textContent));
      const primary = data.flatMap(obj => obj['@graph'] ?? [obj]).find(obj => obj.primaryImageOfPage)?.primaryImageOfPage;
      assert.equal(primary?.contentUrl, shop + src);
      assert.equal(primary.url, shop + src);
      assert.deepEqual([primary.width, primary.height], [width, height]);
    });
  }
}

for (const name of ['index', 'workshop']) {
  test(name + ' pairs the welding line with a descriptive alt and shows genuine repairs', () => {
    const doc = page(name);
    const welder = doc.querySelector('img[src="/assets/tony-at-work.webp"]');
    assert.match(welder.alt, /Tony welding an exhaust flange/i);
    assert.match(welder.closest('figure').querySelector('figcaption').textContent, /Where there’s a will, there’s a way\..*clock gets no say\./);
    for (const [stem, width, height] of images) {
      if (stem === (name === 'index' ? 'gbp-vw-bus-engine-repair' : 'owner-mustang-engine-bay')) continue;
      checkPhoto(doc, name, '/assets/' + stem + '.jpg', width, height);
    }
    if (name === 'index') {
      assert.ok(doc.querySelector('.layout-workshop-art img[src="/assets/gbp-ram-promaster-service-van.webp"]'));
      for (const href of ['engine-repair-fort-myers','transmission-repair-fort-myers','no-start-diagnosis-fort-myers']) {
        assert.ok(doc.querySelector('figcaption a[href="/' + href + '"]'));
      }
    } else {
      checkPhoto(doc, name, '/assets/gbp-ac-vent-temperature-check.jpg', 1200, 800);
      assert.ok(doc.querySelector('.ws-gallery figure:not([hidden]) figcaption a[href="/ac-repair-fort-myers"]'));
    }
  });
}

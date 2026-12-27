import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { assertNoPrivateAddress } from './private-address.mjs';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const hub = new JSDOM(read('repair-guides.html')).window.document;
const graph = doc => JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
const articles = graph(hub).find(item => item['@type'] === 'CollectionPage').hasPart;
const sitemap = new JSDOM(read('sitemap.xml'), {contentType: 'text/xml'}).window.document;
const urls = [...sitemap.querySelectorAll('url > loc')].map(loc => loc.textContent);

for (const file of fs.readdirSync(root).filter(name => /^repair-guide-.+\.html$/.test(name))) {
  test(`${file} is discoverable from the guide library and sitemap`, () => {
    const path = '/' + file.slice(0, -5);
    const url = 'https://fixingfortmyers.com' + path;
    const html = read(file);
    assertNoPrivateAddress(assert, html, file);
    const page = new JSDOM(html).window.document;
    assert.equal(page.querySelector('link[rel="canonical"]').href, url);
    assert.equal(hub.querySelectorAll(`.guide-card h3 a[href="${path}"]`).length, 1);
    assert.equal(articles.filter(item => item.url === url).length, 1);
    assert.equal(urls.filter(loc => loc === url).length, 1);
    assert.ok(page.querySelector('main a[href="/repair-guides"]'));
    assert.ok(page.querySelector('.guide-actions a[href^="/request-a-repair?service="]'));
  });
}

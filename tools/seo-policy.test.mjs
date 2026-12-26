// Inspect the static responses that crawlers see. No scripts or network requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../', import.meta.url);
const read = file => fs.readFileSync(new URL(file, root), 'utf8');
const origin = 'https://fixingfortmyers.com';
const sitemap = new JSDOM(read('sitemap.xml'), { contentType: 'text/xml' });
const urls = [...sitemap.window.document.querySelectorAll('url > loc')].map(el => el.textContent.trim());
sitemap.window.close();

function page(path) {
  const file = path.endsWith('/') ? path + 'index' : path;
  return new JSDOM(read(file.slice(1) + '.html'));
}

function directives(doc, names) {
  const tags = [...doc.querySelectorAll('meta[name]')].filter(el => names.includes(el.name.toLowerCase()));
  return new Set(tags.flatMap(el => el.content.toLowerCase().split(/[\s,]+/).filter(Boolean)));
}

function single(doc, selector, path) {
  const matches = doc.head.querySelectorAll(selector);
  assert.equal(matches.length, 1, path + ' needs one ' + selector);
  const el = matches[0];
  const value = (el.content ?? el.getAttribute('href') ?? el.textContent).trim();
  assert.ok(value, path + ' empty ' + selector);
  return value;
}

test('robots.txt preserves the open crawl policy and sitemap declaration', () => {
  const rules = read('robots.txt').split(/\r?\n/).map(line => line.split('#')[0].trim()).filter(Boolean);
  assert.ok(rules.includes('Sitemap: ' + origin + '/sitemap.xml'));
  assert.ok(rules.some(line => /^user-agent:\s*\*$/i.test(line)));
  // Any new block requires review, including a bot-specific block.
  assert.deepEqual(rules.filter(line => /^disallow\s*:\s*\S/i.test(line)), []);
});

test('public pages have usable metadata and permit indexing and following', () => {
  const seen = new Map();
  for (const url of urls) {
    const { pathname } = new URL(url);
    assert.equal(url, origin + pathname);
    const dom = page(pathname);
    try {
      const doc = dom.window.document;
      const rules = directives(doc, ['robots', 'googlebot', 'bingbot', 'ahrefssiteaudit']);
      for (const rule of ['noindex', 'nofollow', 'none']) {
        assert.ok(!rules.has(rule), pathname + ' sets ' + rule);
      }
      assert.equal(single(doc, 'link[rel~="canonical" i]', pathname), url);
      assert.equal(single(doc, 'meta[property="og:url"]', pathname), url);
      for (const key of ['title', 'meta[name="description" i]']) {
        const value = single(doc, key, pathname).toLowerCase().replace(/\s+/g, ' ');
        const id = key + ':' + value;
        assert.ok(!seen.has(id), pathname + ' shares ' + key + ' with ' + seen.get(id));
        seen.set(id, pathname);
      }
    } finally {
      dom.window.close();
    }
  }
});

test('published guides remain discoverable even if a source file is accidentally deleted', () => {
  const hub = page('/repair-guides');
  assert.ok(urls.includes(origin + '/repair-guides'));
  const links = [...hub.window.document.querySelectorAll('a[href]')]
    .filter(link => !link.rel.toLowerCase().split(/\s+/).includes('nofollow'))
    .map(link => link.getAttribute('href'));
  hub.window.close();
  const slugs = new Set([
    'car-shakes-when-braking', 'thud-over-bumps', 'diagnosis-before-parts',
    'crooked-steering-wheel', 'oil-viscosity-florida', 'oil-additives-metal',
    'lifetime-transmission-fluid',
  ]);
  for (const file of fs.readdirSync(root)) {
    const match = /^repair-guide-(.+)\.html$/.exec(file);
    if (match) slugs.add(match[1]);
  }
  for (const slug of slugs) {
    const path = '/repair-guide-' + slug;
    assert.ok(urls.includes(origin + path), path + ' missing from sitemap');
    assert.ok(links.includes(path), path + ' missing followed library link');
  }
});

test('account, request, receipt and internal pages retain deliberate exclusions', () => {
  const policies = {
    '/my-garage': 'noindex nofollow noarchive nosnippet',
    '/customer-conversation': 'noindex nofollow noarchive',
    '/request-a-repair': 'noindex follow',
    '/request-received': 'noindex follow',
    '/owner-desk': 'noindex follow',
    '/owner-desk-privacy': 'noindex follow',
    '/where-is-tony': 'noindex nofollow',
    '/data-privacy-policy': 'noindex nofollow',
    '/data-privacy-policy/': 'noindex nofollow',
    '/workshop/': 'noindex',
    '/404': 'noindex',
  };
  for (const [path, policy] of Object.entries(policies)) {
    const dom = page(path);
    const rules = directives(dom.window.document, ['robots']);
    dom.window.close();
    assert.deepEqual(rules, new Set(policy.split(' ')), path);
    assert.ok(!urls.some(url => new URL(url).pathname === path), path + ' is listed');
  }
});

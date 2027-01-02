// An ad click ID in the landing address must not be repeated in requests for page files.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const pages = ['index.html', 'request-a-repair.html', 'module-programming-fort-myers.html'];

test('ad landing pages limit the referrer before the first file is requested', () => {
  for (const page of pages) {
    const html = read(page), policy = html.indexOf('<meta name="referrer" content="strict-origin">');
    assert.ok(policy >= 0 && policy < html.search(/<(link|script|img)\b/i), page);
  }
});

test('ad landing pages take fonts from the stylesheet, because inline fonts ignore that limit', () => {
  const css = read('self-hosted-fonts.css');
  assert.equal(css.match(/@font-face/g).length, 6);
  for (const page of pages) {
    const html = read(page);
    assert.doesNotMatch(html, /@font-face/, page);
    assert.equal(html.split('/self-hosted-fonts.css?v=20261227-referrer').length - 1, 1, page);
  }
  // Other pages still carry the same block inline. Keep the two copies identical.
  const inline = read('engine-repair-fort-myers.html').match(/<style id="self-hosted-fonts">([\s\S]*?)<\/style>/)[1];
  assert.equal(css.slice(css.indexOf('@font-face')).trim(), inline.replace(/\r\n/g, '\n').trim());
});

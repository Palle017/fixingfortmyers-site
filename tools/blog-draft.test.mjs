import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {renderDraft} from './blog-draft.mjs';

const template = readFileSync(new URL('../blog/_template.html', import.meta.url), 'utf8');
const draft = {slug:'demo-note',title:'A draft note',description:'A sample repair note.',date:'2026-12-14',body:['A test paragraph with <img src=x onerror=alert(1)>.','Second paragraph.']};

test('offline template preview renders public metadata but no active controls', () => {
  const d = new JSDOM(renderDraft(template,draft)).window.document;
  assert.equal(d.title, 'A draft note | Perfect Timing');
  assert.equal(d.querySelector('link[rel=canonical]').href, 'https://fixingfortmyers.com/blog/demo-note');
  assert.equal(d.querySelector('meta[name=robots]').content, 'noindex, nofollow');
  assert.equal(d.querySelector('time').dateTime, draft.date);
  assert.deepEqual([...d.querySelectorAll('article .guide-library > p')].map(x=>x.textContent),draft.body);
  assert.equal(d.querySelector('img[src=x], script[src], a[href], form'),null);
  assert.ok(!d.body.textContent.includes('Replace this paragraph'));
});
test('draft input rejects unsafe slugs, snippets, invalid days and empty bodies', () => {
  for (const p of [{slug:'../secret'},{slug:'index'},{title:'A mobile deal'},{date:'2026-02-30'},{body:[]}]) {
    assert.throws(()=>renderDraft(template,{...draft,...p}),/Invalid blog draft/);
  }
});

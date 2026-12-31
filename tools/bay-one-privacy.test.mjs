import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { findPrivateAddress } from './private-address.mjs';

test('Bay One explains saved chat history separately from browser sessions and repair requests', () => {
  const html = readFileSync('privacy-policy.html', 'utf8');
  const doc = new JSDOM(html).window.document;
  const section = [...doc.querySelectorAll('h2')].find(el => /Bay One AI chat/i.test(el.textContent))?.closest('section');
  assert.ok(section);
  const notice = section.textContent;
  assert.match(notice, /Grok/);
  assert.doesNotMatch(notice, /DeepSeek|(?:seven|7)[ -]days?/i);
  assert.match(notice, /saves your messages.*replies.*timestamps/i);
  assert.match(notice, /review saved conversations/i);
  assert.match(notice, /does not delete the shop.s copy/i);
  assert.match(notice, /Do not enter names, phone numbers, email addresses, VINs, license plates or street addresses in chat/);
  assert.match(notice, /Chatting alone does not submit a repair request or book a visit/);
  assert.ok(section.querySelector('a[href="#contact-us"]'));
  assert.ok(doc.querySelector('#contact-us a[href^="mailto:"]'));
  assert.equal(findPrivateAddress(html), null);
});

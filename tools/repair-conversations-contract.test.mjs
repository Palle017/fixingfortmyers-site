// The public contract for private repair conversations: complete, consistent and free of anything secret.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const contract = JSON.parse(read('docs/contracts/repair-conversations-v3.json')), words = read('docs/REPAIR-CONVERSATIONS-V3.md');

test('every customer route is separate from the private routes, and no route takes a key in its address', () => {
  for (const {path, query = []} of contract.customerRoutes) { assert.match(path, /^\/repair-conversations\//); assert.doesNotMatch(path + query, /token|key|access/i); }
  for (const {path, query = [], method, body = []} of contract.ownerRoutes) { assert.match(path, /^\/private\/repair-conversations\//); assert.doesNotMatch(path + query, /token|key|access/i); if (method === 'POST' && !path.endsWith('/summary')) assert.ok(body.includes('actorId'), path); }
  assert.ok([...contract.customerRoutes, ...contract.ownerRoutes].every(route => route.method === 'POST' || !route.sets), 'a GET never sets a cookie');
});

test('the cookie rules are the strict ones', () => {
  assert.match(contract.cookie.name, /^__Host-/); assert.deepEqual(contract.cookie.attributes, ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict']); assert.ok(contract.limits.sessionDays <= contract.limits.linkDays && contract.limits.linkDays <= contract.limits.linkDaysMax);
});

test('the written contract states the same numbers and settings', () => {
  assert.match(words, new RegExp(`Links last ${contract.limits.linkDays} days`)); assert.match(words, new RegExp(`${contract.limits.sessionDays} days at most`)); assert.match(words, new RegExp(`1 to ${contract.limits.linkDaysMax}\\. Default ${contract.limits.linkDays}`)); assert.ok(words.includes(contract.page));
  assert.match(words, /Default off/); assert.match(read('docs/CUSTOMER-CONVERSATIONS.md'), /Superseded on December 27, 2026 by \[version 3\]/);
});

test('when the page in this repository speaks version 3, its limits match', t => {
  const page = read('customer-conversation-protocol.js'); if (!page.includes(contract.version)) return t.skip('the page is still version 2');
  assert.match(page, new RegExp(`MESSAGE_MAX = ${contract.limits.messageChars};`));
});

test('nothing here is switched on, and no secret, address or person is published', () => {
  assert.match(read('customer-conversation-config.js'), /enabled:\s*false/);
  for (const text of [words, JSON.stringify(contract)]) { assert.doesNotMatch(text, /[A-Za-z0-9_-]{43,}/); assert.doesNotMatch(text, /[\w.]+@[\w.]+\.\w+|\b(?:\d{1,3}\.){3}\d{1,3}\b|[A-Z]:[\\/]|\/home\/|\.ts\.net/); }
});

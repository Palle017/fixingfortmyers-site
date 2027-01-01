import test from 'node:test';
import assert from 'node:assert/strict';
import {CONTRACT, MESSAGE_MAX, checkPage, checkReceipt, UUID, cleanMessage, configuredEndpoint, newOperationId, readFragment} from '../customer-conversation-protocol.js';

const page = 'https://chat.fixingfortmyers.com/repair-conversation', id = '11111111-1111-4111-8111-111111111111', token = 'A'.repeat(43);

test('the page stays closed unless the API is on its own host over HTTPS', () => {
  const at = (endpoint, here = page) => configuredEndpoint({enabled: true, endpoint}, here);
  assert.equal(at('https://chat.fixingfortmyers.com'), 'https://chat.fixingfortmyers.com');
  assert.equal(at('https://chat.fixingfortmyers.com', 'https://fixingfortmyers.com/customer-conversation'), null, 'the public website, with its analytics scripts, can never open one');
  for (const bad of ['http://chat.fixingfortmyers.com', 'https://chat.example.com', 'https://fixingfortmyers.com', 'https://chatfixingfortmyers.com', 'https://fixingfortmyers.com.evil.test', 'https://user:pw@chat.fixingfortmyers.com', 'https://chat.fixingfortmyers.com/api', 'https://chat.fixingfortmyers.com/?a=1', 'https://chat.fixingfortmyers.com:8443', 'http://localhost:18947', 'javascript:alert(1)', '', undefined]) assert.equal(at(bad), null, String(bad));
  assert.equal(at('http://localhost:18947', 'http://localhost:18947/customer-conversation'), 'http://localhost:18947');
  assert.equal(at('https://chat.fixingfortmyers.com', 'http://localhost:18947/'), null, 'a local preview can never reach the live API');
  for (const config of [undefined, {}, {enabled: false, endpoint: 'https://chat.fixingfortmyers.com'}, {enabled: 'true', endpoint: 'https://chat.fixingfortmyers.com'}]) assert.equal(configuredEndpoint(config, page), null);
});

test('a link fragment holds exactly one key or one conversation id', () => {
  assert.deepEqual(readFragment('#k=' + token), {kind: 'link', token}); assert.deepEqual(readFragment('#c=' + id), {kind: 'conversation', id}); assert.deepEqual(readFragment(''), {kind: 'none'});
  for (const bad of ['#k=' + token.slice(1), '#k=' + token + '&x=1', '#k=' + token + 'A', '#c=' + id.toUpperCase().replace('1', 'G'), '#token=' + token, '#k=' + 'A'.repeat(42) + '!', '#conversation=' + id + '&access=' + token]) assert.deepEqual(readFragment(bad), {kind: 'invalid'}, bad);
});

test('messages are plain text with the same limits as the API', () => {
  assert.equal(cleanMessage('  hi\r\nthere  '), 'hi\nthere'); assert.equal(cleanMessage('<b>x</b>'), '<b>x</b>'); assert.equal(cleanMessage('a'.repeat(MESSAGE_MAX)).length, MESSAGE_MAX);
  for (const bad of ['', '  \n', 'a'.repeat(MESSAGE_MAX + 1), 'x\u0000y']) assert.equal(cleanMessage(bad), null);
});

test('older phones without the newest text and id functions can still send', () => {
  const native = String.prototype.toWellFormed; String.prototype.toWellFormed = undefined;
  try { assert.equal(cleanMessage(' hi '), 'hi'); } finally { String.prototype.toWellFormed = native; }
  const old = {getRandomValues: list => crypto.getRandomValues(list)}, ids = new Set(Array.from({length: 200}, () => newOperationId(old))); assert.equal(ids.size, 200); for (const id of ids) assert.match(id, UUID);
  assert.match(newOperationId(crypto), UUID);
});

test('replies that do not match the contract, the conversation or the operation are rejected', () => {
  const good = {ok: true, version: CONTRACT, conversation: {id, vehicle: null}, csrf: 'x', more: false, lastSeq: 1, messages: [{id: 'm', seq: 1, author: 'shop', authorName: 'Tony', body: 'hi', at: '2026-12-27T12:00:00.000Z'}]};
  assert.equal(checkPage(good, id), good);
  for (const change of [{ok: false}, {version: 'repair-conversations-v2'}, {conversation: {id: '22222222-2222-4222-8222-222222222222'}}, {csrf: 1}, {lastSeq: -1}, {messages: {}}, {messages: [{...good.messages[0], author: 'guide'}]}, {messages: [{...good.messages[0], seq: 0}]}, {messages: [{...good.messages[0], at: 'soon'}]}]) assert.throws(() => checkPage({...good, ...change}, id), /unexpected_reply/, JSON.stringify(change));
  assert.equal(checkReceipt({ok: true, receipt: {operationId: 'a', seq: 4}}, 'a').seq, 4);
  assert.throws(() => checkReceipt({ok: true, receipt: {operationId: 'b', seq: 4}}, 'a')); assert.throws(() => checkReceipt({ok: true}, 'a'));
});

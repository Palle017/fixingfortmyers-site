// Synthetic, memory-only stand-in for the private conversation API. It follows contract version 3 closely enough
// to exercise the page. It is not a backend: no storage, no rate limits, no real accounts, nothing leaves this process.
import {randomBytes, randomUUID} from 'node:crypto';
import {CONTRACT} from '../customer-conversation-protocol.js';

export function mockApi({now = () => Date.now()} = {}) {
  const conversations = new Map(), links = new Map(), sessions = new Map(), secret = () => randomBytes(32).toString('base64url');
  const api = {conversations};
  api.create = ({vehicle = '2018 Example Sedan'} = {}) => {
    const record = {id: randomUUID(), vehicle, messages: []}; conversations.set(record.id, record); return record;
  };
  api.link = record => { api.turnOff(record); const token = secret(); links.set(token, record.id); return token; };
  api.turnOff = record => { for (const [token, id] of links) if (id === record.id) links.delete(token); for (const [token, session] of sessions) if (session.id === record.id) sessions.delete(token); };
  api.add = (record, author, body, operationId = randomUUID()) => {
    const item = {id: randomUUID(), seq: record.messages.length + 1, author, authorName: author === 'shop' ? 'Tony' : null, body, at: new Date(now()).toISOString(), operationId};
    record.messages.push(item); return item;
  };
  const view = (record, session, {after, before, limit = 50} = {}) => {
    const all = record.messages, pool = after !== undefined ? all.filter(m => m.seq > after) : before !== undefined ? all.filter(m => m.seq < before) : all;
    const page = after !== undefined ? pool.slice(0, limit) : pool.slice(-limit);
    return {ok: true, version: CONTRACT, conversation: {id: record.id, vehicle: record.vehicle, linkExpiresAt: '2099-01-01T00:00:00.000Z'}, csrf: session.csrf,
      messages: page.map(({operationId, ...m}) => m.author === 'customer' ? {...m, operationId} : m), more: pool.length > page.length, lastSeq: all.length};
  };
  const refuse = (status, code, headers = {}) => ({status, body: {ok: false, code}, headers});
  /** request: {method, path, headers (lower case), cookies: {name: value}, body}. Returns {status, body, headers, setCookie}. */
  api.handle = ({method, path, headers = {}, cookies = {}, body}) => {
    if (headers['x-pt-conversation'] !== '1') return refuse(403, 'origin_refused');
    const url = new URL(path, 'http://mock.invalid'), [, root, id, resource, operation] = url.pathname.split('/');
    if (root !== 'repair-conversations') return refuse(404, 'not_found');
    const cookieFor = target => '__Host-pt_rc_' + target.replaceAll('-', '');
    if (id === 'session') {
      if (method !== 'POST') return refuse(405, 'method_refused');
      const record = conversations.get(links.get(body?.token)); if (!record) return refuse(401, 'link_unavailable');
      const token = secret(), session = {id: record.id, csrf: secret()}; sessions.set(token, session);
      return {status: 200, body: view(record, session), setCookie: {name: cookieFor(record.id), value: token}};
    }
    const session = sessions.get(cookies[cookieFor(String(id))]), record = session?.id === id && conversations.get(id);
    if (!record) return refuse(401, 'link_unavailable');
    if (method === 'POST' && headers['x-pt-csrf'] !== session.csrf) return refuse(403, 'refresh_needed');
    if (resource === 'sign-out' && method === 'POST') { sessions.delete(cookies[cookieFor(id)]); return {status: 200, body: {ok: true}, setCookie: {name: cookieFor(id), value: ''}}; }
    const receipt = m => ({ok: true, receipt: {operationId: m.operationId, messageId: m.id, seq: m.seq, at: m.at}});
    if (resource === 'operations' && method === 'GET') { const saved = record.messages.find(m => m.author === 'customer' && m.operationId === operation); return saved ? {status: 200, body: receipt(saved)} : refuse(404, 'not_saved'); }
    if (resource !== 'messages') return refuse(404, 'not_found');
    if (method === 'GET') return {status: 200, body: view(record, session, Object.fromEntries([...url.searchParams].map(([k, v]) => [k, Number(v)])))};
    if (typeof body?.body !== 'string' || !body.body.trim() || body.body.length > 4000) return refuse(422, 'invalid_message');
    const earlier = record.messages.find(m => m.author === 'customer' && m.operationId === body.operationId);
    if (earlier) return earlier.body === body.body ? {status: 200, body: receipt(earlier)} : refuse(409, 'operation_conflict');
    return {status: 201, body: receipt(api.add(record, 'customer', body.body, body.operationId))};
  };
  return api;
}

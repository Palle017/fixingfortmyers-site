// Public browser half of the repair conversation contract, version 3. Storage and access checks belong to the private API.
export const CONTRACT = 'repair-conversations-v3';
export const MESSAGE_MAX = 4000;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const LINK_TOKEN = /^[A-Za-z0-9_-]{43}$/;

const loopback = host => ['localhost', '127.0.0.1'].includes(host);

/**
 * The API origin, or null to keep the page closed. The API must be on the page's own host.
 * That keeps the saved session away from the public website's analytics scripts, and lets every browser accept its cookie.
 */
export function configuredEndpoint(config, page) {
  if (config?.enabled !== true || typeof config.endpoint !== 'string') return null;
  let url, here;
  try { url = new URL(config.endpoint); here = new URL(page); } catch { return null; }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
  return url.origin === here.origin && (url.protocol === 'https:' || (url.protocol === 'http:' && loopback(url.hostname))) ? url.origin : null;
}

/** #k= is the private link's one-conversation key. #c= is only a conversation's id, which opens nothing by itself. */
export function readFragment(hash) {
  const text = String(hash).replace(/^#/, '');
  if (!text) return {kind: 'none'};
  if (text.startsWith('k=') && LINK_TOKEN.test(text.slice(2))) return {kind: 'link', token: text.slice(2)};
  if (text.startsWith('c=') && UUID.test(text.slice(2))) return {kind: 'conversation', id: text.slice(2)};
  return {kind: 'invalid'};
}

/** Accepts plain text the same way the API does, so a message is never refused after it looks sent. */
export function cleanMessage(value) {
  const typed = String(value), text = (typed.toWellFormed ? typed.toWellFormed() : typed).replace(/\r\n?/g, '\n').trim();
  return text && text.length <= MESSAGE_MAX && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) ? text : null;
}

/** One id per message, kept through every retry. Older phones have no randomUUID. */
export function newOperationId(crypto) {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16)); bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  return [...bytes].map((byte, index) => ([4, 6, 8, 10].includes(index) ? '-' : '') + byte.toString(16).padStart(2, '0')).join('');
}

/** A reply that does not match the contract is treated as no reply. */
export function checkPage(data, id) {
  const whole = value => Number.isSafeInteger(value) && value >= 0;
  const good = data?.ok === true && data.version === CONTRACT && UUID.test(data.conversation?.id) && (!id || data.conversation.id === id)
    && typeof data.csrf === 'string' && typeof data.more === 'boolean' && whole(data.lastSeq) && Array.isArray(data.messages)
    && data.messages.every(item => typeof item?.id === 'string' && whole(item.seq) && item.seq > 0 && ['customer', 'shop'].includes(item.author)
      && typeof item.body === 'string' && !Number.isNaN(Date.parse(item.at)));
  if (!good) throw Error('unexpected_reply');
  return data;
}

export function checkReceipt(data, operationId) {
  if (data?.ok !== true || data.receipt?.operationId !== operationId || !Number.isSafeInteger(data.receipt.seq)) throw Error('unexpected_reply');
  return data.receipt;
}

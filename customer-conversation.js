// Customer side of a private repair conversation. It never creates a repair request: it only opens one that the shop linked.
// The link's key goes from the address to one POST and is then forgotten. The browser keeps an HttpOnly cookie that this script cannot read.
import {MESSAGE_MAX, checkPage, checkReceipt, cleanMessage, configuredEndpoint, newOperationId, readFragment} from './customer-conversation-protocol.js';

const DRAFTS = 'pt-repair-chat-v3:', FAST = 15_000, SLOW = 60_000, QUIET_AFTER = 600_000;
const bySeq = (a, b) => a.seq - b.seq;

class Refused extends Error {
  constructor(status, code, wait) { super(code); this.status = status; this.code = code; this.wait = wait; }
}

export function mountConversation(w, config = w.PT_CUSTOMER_CONVERSATION_CONFIG) {
  const d = w.document, $ = id => d.getElementById(id);
  const endpoint = configuredEndpoint(config, w.location.href);
  // A page that frames this one could trick someone into pressing Send, so it stays closed inside a frame.
  if (!endpoint || w.top !== w.self) return {ready: Promise.resolve(), destroy() {}};

  const steps = ['step-open', 'step-link', 'step-thread'], messages = new Map();
  let id = null, csrf = '', token = '', lastSeq = 0, earlier = false, outbox = [], draft = '';
  let busy = false, sending = false, stopped = false, timer = null, lastNews = Date.now(), pausedUntil = 0, generation = 0;

  $('unavailable').hidden = true;
  $('conversation-app').hidden = false;

  const say = text => { if ($('conversation-status').textContent !== text) $('conversation-status').textContent = text; };
  function show(step, heading) {
    for (const name of steps) $(name).hidden = name !== step;
    $('thread-footer').hidden = step !== 'step-thread';
    if (heading) $(heading).focus({preventScroll: true});
  }

  // ---- network ----

  async function call(path, body) {
    const controller = new w.AbortController(), limit = w.setTimeout(() => controller.abort(), 15_000);
    try {
      const response = await w.fetch(endpoint + '/repair-conversations/' + path, {
        method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
        headers: {'X-PT-Conversation': '1', ...(body ? {'Content-Type': 'application/json'} : {}), ...(body && csrf ? {'X-PT-CSRF': csrf} : {})},
        credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Refused(response.status, String(data?.code || ''), Number(response.headers?.get('Retry-After')) || 0);
      return data;
    } finally { w.clearTimeout(limit); }
  }

  // ---- unsent text, kept for this tab only. No key, cookie or received message is ever stored here. ----

  function keep() {
    if (!id) return;
    try {
      if (outbox.length || draft) w.sessionStorage.setItem(DRAFTS + id, JSON.stringify({outbox: outbox.map(({operationId, body}) => ({operationId, body})), draft}));
      else w.sessionStorage.removeItem(DRAFTS + id);
    } catch { /* Sending still works. Only recovery after a reload is lost. */ }
  }
  function recover() {
    outbox = []; draft = '';
    try {
      const saved = JSON.parse(w.sessionStorage.getItem(DRAFTS + id) || '{}');
      for (const item of Array.isArray(saved.outbox) ? saved.outbox.slice(0, 50) : []) {
        if (typeof item?.operationId === 'string' && typeof item.body === 'string' && cleanMessage(item.body)) outbox.push({operationId: item.operationId, body: item.body, state: 'waiting'});
      }
      if (typeof saved.draft === 'string') draft = saved.draft.slice(0, MESSAGE_MAX);
    } catch { /* Nothing usable was kept. */ }
    $('message-text').value = draft;
  }

  // ---- drawing. Every word from the server or the customer goes in as text, never as markup. ----

  const clock = value => new w.Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}).format(new Date(value));
  function bubble({mine, name, body, note, item}) {
    const row = d.createElement('li'), label = d.createElement('span'), text = d.createElement('p'), foot = d.createElement('span');
    row.className = 'rc-message ' + (mine ? 'rc-mine' : 'rc-shop'); label.className = 'rc-who'; foot.className = 'rc-when';
    label.textContent = mine ? 'You' : name || 'Perfect Timing'; text.textContent = body; foot.textContent = note;
    row.append(label, text, foot);
    if (item?.state === 'failed') {
      row.classList.add('rc-failed');
      for (const [words, act] of [['Try again', () => { item.state = 'waiting'; draw(); void flush(); }], ['Edit', () => edit(item)]]) {
        const button = d.createElement('button'); button.type = 'button'; button.className = 'rc-link-button'; button.textContent = words;
        button.addEventListener('click', act); row.append(button);
      }
    }
    return row;
  }
  function draw({stick = false} = {}) {
    const box = $('messages'), atEnd = stick || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    const saved = [...messages.values()].sort(bySeq), done = new Set(saved.map(item => item.operationId).filter(Boolean));
    outbox = outbox.filter(item => !done.has(item.operationId));
    const list = $('message-list'), rows = new Map([...list.children].map(row => [row.dataset.key, row])), wanted = [];
    for (const item of saved) wanted.push(['s' + item.seq, () => bubble({mine: item.author === 'customer', name: item.authorName, body: item.body, note: clock(item.at)})]);
    for (const item of outbox) wanted.push(['o' + item.operationId + item.state + Boolean(item.tried), () => bubble({mine: true, body: item.body, item, note: {waiting: item.tried ? 'Not sent yet. Trying again…' : 'Sending…', saved: 'Saved', failed: item.reason}[item.state]})]);
    // Rows that are already right stay in place, so a screen reader announces only what is new.
    const next = wanted.map(([key, make]) => { const row = rows.get(key) || make(); row.dataset.key = key; return row; });
    for (const row of [...list.children]) if (!next.includes(row)) row.remove();
    next.forEach((row, index) => { if (list.children[index] !== row) list.insertBefore(row, list.children[index] || null); });
    $('earlier-button').hidden = !earlier; $('messages-empty').hidden = next.length > 0;
    if (atEnd) { box.scrollTop = box.scrollHeight; $('jump-button').hidden = true; }
    keep();
    return atEnd;
  }

  // ---- reading ----

  /** Returns whether anything new arrived. direction says which end of the history the page belongs to. */
  function take(data, direction) {
    checkPage(data, id);
    csrf = data.csrf;
    const news = data.messages.filter(item => !messages.has(item.seq));
    for (const item of data.messages) messages.set(item.seq, item);
    if (direction !== 'earlier') lastSeq = Math.max(lastSeq, ...data.messages.map(item => item.seq));
    if (direction !== 'news') earlier = data.more;
    return news;
  }
  async function catchUp() {
    const mark = generation;
    for (let page = 0; page < 40; page += 1) {
      const data = await call(id + '/messages?after=' + lastSeq);
      if (mark !== generation) return;
      const news = take(data, 'news'), fromShop = news.some(item => item.author === 'shop');
      if (news.length) lastNews = Date.now();
      if (!draw() && fromShop) $('jump-button').hidden = false;
      if (!data.more) return;
    }
  }
  async function poll() {
    if (stopped || busy || !id || d.visibilityState === 'hidden') return;
    busy = true;
    const mark = generation;
    try { await catchUp(); if (mark === generation && !outbox.length) say(''); }
    catch (error) { if (mark === generation) trouble(error, 'New messages could not be loaded. Trying again shortly.'); }
    // A read that ends after the conversation was closed or switched belongs to the old one and changes nothing.
    if (mark !== generation) return;
    busy = false; void flush();
  }
  function schedule() {
    w.clearTimeout(timer);
    if (stopped || !id) return;
    timer = w.setTimeout(async () => { await poll(); schedule(); }, Date.now() - lastNews > QUIET_AFTER ? SLOW : FAST);
  }

  /** True when the conversation is closed for this browser and nothing more should be tried. */
  function trouble(error, words) {
    if (error instanceof Refused && error.status === 401) { closed(); return true; }
    if (error instanceof Refused && error.status === 429) { pausedUntil = Date.now() + Math.max(1, error.wait) * 1000; say('That was a lot at once. Waiting a moment before trying again.'); return false; }
    say(words); return false;
  }

  // ---- sending: one at a time, in the order typed, always under the operation id it started with ----

  async function flush() {
    if (sending || stopped || !id || Date.now() < pausedUntil) return;
    const mark = generation, item = outbox.find(entry => entry.state === 'waiting');
    if (!item) return;
    sending = true;
    let again = false;
    try {
      checkReceipt(await post(item), item.operationId);
      if (mark !== generation) return;
      item.state = 'saved'; lastNews = Date.now(); draw(); say(''); again = true;
      // Read from the last message seen, not from this receipt, so a reply saved in between is never skipped.
      await catchUp().catch(error => { if (error instanceof Refused) throw error; });
    } catch (error) {
      if (mark !== generation) return;
      if (item.state === 'saved') trouble(error, 'Your message is saved. New messages will load shortly.');
      else if (error instanceof Refused && [409, 413, 422].includes(error.status)) {
        item.state = 'failed';
        item.reason = error.code === 'conversation_full' ? 'Not sent. This conversation is full, so please call Tony.' : 'Not sent. Please edit it and send again.';
        draw(); say('');
      } else { item.tried = true; if (!trouble(error, 'Not sent yet. Your message is kept here and will be tried again.')) draw(); }
    } finally { if (mark === generation) sending = false; }
    if (again) void flush();
  }
  async function post(item) {
    const body = {operationId: item.operationId, body: item.body};
    try { return await call(id + '/messages', body); }
    catch (error) {
      if (!(error instanceof Refused) || error.code !== 'refresh_needed') throw error;
      // Another tab opened the link again. Reading once picks up the current value, and the same operation is sent again.
      await catchUp();
      return call(id + '/messages', body);
    }
  }
  function edit(item) {
    outbox = outbox.filter(entry => entry !== item);
    const box = $('message-text'); box.value = [box.value.trim(), item.body].filter(Boolean).join('\n').slice(0, MESSAGE_MAX); draft = box.value;
    draw(); box.focus(); void flush();
  }

  // ---- opening and closing ----

  function reset() {
    generation += 1; w.clearTimeout(timer); messages.clear(); $('message-list').replaceChildren();
    id = null; csrf = ''; lastSeq = 0; earlier = false; outbox = []; draft = ''; busy = false; sending = false; pausedUntil = 0;
    $('message-text').value = ''; $('conversation-subtitle').textContent = 'Private, with Tony at Perfect Timing'; say('');
  }
  function closed({heading = "This link isn't working", text = 'It may have expired, or the shop may have replaced it or turned it off. Messages you already sent are still saved with the shop.'} = {}) {
    const unsent = outbox.filter(item => item.state !== 'saved').map(item => item.body);
    reset(); token = '';
    $('link-heading').textContent = heading; $('link-text').textContent = text;
    if (unsent.length) say('Not sent yet: ' + unsent.join(' / '));
    show('step-link', 'link-heading');
  }
  function begin(data) {
    id = checkPage(data).conversation.id;
    w.history.replaceState(null, '', w.location.pathname + '#c=' + id);
    if (data.conversation.vehicle) $('conversation-subtitle').textContent = data.conversation.vehicle + ' · Private, with Tony';
    recover(); take(data, 'latest'); lastNews = Date.now();
    show('step-thread'); draw({stick: true}); schedule(); void flush();
  }
  async function openLink() {
    if (busy || !token) return;
    busy = true; $('open-button').disabled = true; say('Opening your conversation…');
    // The key leaves the address bar and the history entry before anything is sent.
    w.history.replaceState(null, '', w.location.pathname);
    const mark = generation;
    try {
      const data = await call('session', {token});
      if (mark !== generation) return;
      token = ''; say(''); begin(data);
      // On a phone the keyboard stays down until the customer wants to write.
      $(w.matchMedia?.('(pointer:fine)').matches ? 'message-text' : 'messages').focus({preventScroll: true});
    } catch (error) {
      if (mark !== generation) return;
      if (error instanceof Refused && error.status === 429) say('Too many tries for now. Wait a few minutes, then press Open conversation again.');
      else trouble(error, 'It could not be opened. Check your connection, then press Open conversation again.');
    }
    finally { if (mark === generation) busy = false; $('open-button').disabled = false; }
  }
  async function start() {
    const fragment = readFragment(w.location.hash);
    reset(); token = '';
    if (fragment.kind === 'link') { token = fragment.token; show('step-open', 'open-heading'); return; }
    if (fragment.kind === 'none') return closed({heading: 'Open the link from the shop', text: 'Each repair has its own private link. Open the one Tony sent you to see your messages.'});
    if (fragment.kind === 'invalid') { w.history.replaceState(null, '', w.location.pathname); return closed({heading: 'This link is incomplete', text: 'Part of the link is missing. Open it again from the original message, or copy all of it.'}); }
    const mark = generation;
    say('Loading your conversation…');
    for (const name of steps) $(name).hidden = true;
    try { const data = checkPage(await call(fragment.id + '/messages'), fragment.id); if (mark === generation) { say(''); begin(data); } }
    catch (error) {
      if (mark !== generation) return;
      if (error instanceof Refused && error.status === 401) return closed({heading: 'Open your link again', text: 'This conversation is closed on this device. Open the link the shop sent you to see the same messages.'});
      say('Your conversation could not be loaded. Trying again shortly.');
      timer = w.setTimeout(() => { if (!stopped && mark === generation) void start(); }, FAST);
    }
  }

  // ---- controls ----

  $('open-button').addEventListener('click', () => void openLink());
  function submit() {
    if (!id) return;
    const body = cleanMessage($('message-text').value);
    if (!body) { if ($('message-text').value.trim()) say('Please shorten your message to ' + MESSAGE_MAX + ' characters or fewer.'); return; }
    outbox.push({operationId: newOperationId(w.crypto), body, state: 'waiting'});
    $('message-text').value = ''; draft = ''; draw({stick: true}); void flush();
  }
  $('composer').addEventListener('submit', event => { event.preventDefault(); submit(); });
  $('message-text').addEventListener('input', () => { draft = $('message-text').value; keep(); });
  $('message-text').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    // On a phone, Return starts a new line and the arrow sends.
    if (event.ctrlKey || event.metaKey || (!event.shiftKey && w.matchMedia?.('(pointer:fine)').matches)) { event.preventDefault(); submit(); }
  });
  $('jump-button').addEventListener('click', () => draw({stick: true}));
  $('messages').addEventListener('scroll', () => { const box = $('messages'); if (box.scrollHeight - box.scrollTop - box.clientHeight < 80) $('jump-button').hidden = true; });
  $('earlier-button').addEventListener('click', async () => {
    if (busy || !messages.size) return;
    busy = true; $('earlier-button').disabled = true;
    const box = $('messages'), height = box.scrollHeight, mark = generation;
    try { const data = await call(id + '/messages?before=' + Math.min(...messages.keys())); if (mark === generation) { take(data, 'earlier'); draw(); box.scrollTop += box.scrollHeight - height; } }
    catch (error) { if (mark === generation) trouble(error, 'Earlier messages could not be loaded. Please try again.'); }
    finally { if (mark === generation) busy = false; $('earlier-button').disabled = false; }
  });
  $('sign-out-button').addEventListener('click', async () => {
    if (!id) return;
    if (outbox.some(item => item.state !== 'saved') && !w.confirm('A message has not been sent yet. Close anyway?')) return;
    const mark = generation;
    try { await call(id + '/sign-out', {}); }
    catch (error) { if (mark !== generation) return; if (!(error instanceof Refused && error.status === 401)) { say('It could not be closed. Check your connection and try again.'); return; } }
    if (mark !== generation) return;
    try { w.sessionStorage.removeItem(DRAFTS + id); } catch { /* Nothing was kept. */ }
    outbox = []; w.history.replaceState(null, '', w.location.pathname);
    closed({heading: 'Closed on this device', text: 'Your messages are still saved with the shop. Open your link again whenever you need them.'});
  });
  const wake = () => { if (d.visibilityState !== 'hidden' && id) { void poll(); schedule(); } };
  const changed = () => { if (!w.location.hash || readFragment(w.location.hash).id !== id) void start(); };
  d.addEventListener('visibilitychange', wake); w.addEventListener('online', wake); w.addEventListener('hashchange', changed);

  return {
    ready: start(), poll,
    destroy() { stopped = true; w.clearTimeout(timer); d.removeEventListener('visibilitychange', wake); w.removeEventListener('online', wake); w.removeEventListener('hashchange', changed); },
  };
}

if (typeof window !== 'undefined' && window.document?.getElementById('conversation-app')) mountConversation(window);

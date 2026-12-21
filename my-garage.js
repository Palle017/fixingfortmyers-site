// Only the callback receipt proof can cross pages. Account data, Google
// credentials, message drafts and retry IDs never go into browser storage.
(() => {
  'use strict';
  const claims = window.PT_GARAGE;
  if (!claims) return;
  const $ = id => document.getElementById(id);
  const apiOrigin = 'https://garage-api.fixingfortmyers.com';
  const dateInFlorida = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/New_York'}).format(new Date());
  const shortDate = new Intl.DateTimeFormat('en-US', {dateStyle:'medium', timeZone:'UTC'});
  const timestamp = new Intl.DateTimeFormat('en-US', {dateStyle:'medium', timeStyle:'short'});
  const miles = value => value == null ? '' : Number(value).toLocaleString('en-US') + ' mi';
  const mileage = id => $(id).value === '' ? null : $(id).valueAsNumber;
  const element = (tag, text) => {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  };
  const status = (id, text = '', error = false) => {
    $(id).textContent = text;
    $(id).classList.toggle('error', error);
  };
  const report = (text, error = false) => status('garage-status', text, error);
  const drafts = new Map();
  let session = null, thread = '', busy = false, generation = 0;
  let messageVersion = 0, reading = false, claimTimer;

  async function api(path, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const options = {
        method: body === undefined ? 'GET' : 'POST', credentials:'include',
        cache:'no-store', redirect:'error', referrerPolicy:'no-referrer', signal:controller.signal
      };
      if (body !== undefined) {
        options.headers = {'Content-Type':'application/json'};
        options.body = JSON.stringify(body);
      }
      const response = await fetch(apiOrigin + '/garage/' + path, options);
      if (!response.ok) throw Object.assign(new Error('Garage request failed'), {status:response.status});
      const data = await response.json();
      if (data?.ok !== true) throw new Error('Missing receipt');
      return data;
    } finally {
      clearTimeout(timer);
    }
  }

  function lock(value) {
    busy = value;
    for (const control of document.querySelectorAll('#garage :is(input,select,textarea,button),#sign-out,#retry-session')) {
      control.disabled = value;
    }
  }

  function invalidateMessages() {
    messageVersion++;
    reading = false;
  }

  function clearPrivateView() {
    generation++;
    invalidateMessages();
    clearTimeout(claimTimer);
    session = null;
    thread = '';
    drafts.clear();
    $('garage').hidden = $('account').hidden = $('sign-in').hidden = $('claim').hidden = true;
    $('welcome').hidden = false;
    $('garage-unavailable').hidden = true;
    for (const id of ['google-button','account-name','vehicle','claim-vehicle','request','history-list','mileage',
      'request-status','concern','messages','message-state','vehicle-status','history-status','claim-status','reply-status']) {
      $(id).replaceChildren();
    }
    for (const form of document.forms) form.reset();
    $('add-vehicle').open = $('add-history').open = false;
    $('reply-count').textContent = '0 / 2,000';
    $('reply-form').querySelector('button').textContent = 'Send message';
  }

  function sessionFailure(message) {
    clearPrivateView();
    report(message, true);
    $('retry-session').hidden = false;
    $('retry-session').focus();
  }

  function prepareGoogle() {
    if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const timeout = setTimeout(() => { script.remove(); reject(new Error('Sign-in timed out')); }, 15000);
      script.src = 'https://accounts.google.com/gsi/client';
      // Pass the site origin to the Google library, never the page path or query.
      script.referrerPolicy = 'strict-origin-when-cross-origin';
      script.async = true;
      script.onload = () => { clearTimeout(timeout); resolve(window.google?.accounts?.id); };
      script.onerror = () => { clearTimeout(timeout); script.remove(); reject(new Error('Sign-in unavailable')); };
      document.head.append(script);
    });
  }

  async function signedOut(data, notice) {
    clearPrivateView();
    $('sign-in').hidden = false;
    showClaim();
    const turn = generation;
    try {
      if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(data.googleClientId) ||
          typeof data.nonce !== 'string' || !data.nonce.trim()) throw new Error('Sign-in unavailable');
      const googleId = await prepareGoogle();
      if (turn !== generation) return;
      googleId.initialize({
        client_id:data.googleClientId, nonce:data.nonce, auto_select:false, ux_mode:'popup',
        callback:result => {
          if (turn !== generation || busy) return;
          if (!result?.credential) return sessionFailure('Sign-in didn’t finish. Please try again.');
          mutate('google', {credential:result.credential}, {success:'Signed in.'});
        }
      });
      googleId.renderButton($('google-button'), {type:'standard',size:'large',theme:'outline',text:'signin_with'});
      report(notice);
    } catch {
      if (turn === generation) sessionFailure('Google sign-in is unavailable. Try again or request a callback as a guest.');
    }
  }

  function showClaim() {
    clearTimeout(claimTimer);
    const pending = claims.pending();
    $('claim').hidden = !(session && pending);
    $('sign-in-claim').hidden = !pending;
    if (!pending) return;
    claimTimer = setTimeout(() => {
      showClaim();
      if (!claims.pending()) report('The time to link this request has passed. Your callback request is still saved.');
    }, pending.expiresAt - Date.now());
    if (!session) return;
    const previous = $('claim-vehicle').value;
    $('claim-vehicle').replaceChildren(new Option('Add the vehicle on my request', ''));
    for (const vehicle of session.vehicles) $('claim-vehicle').add(new Option(vehicle.label, vehicle.id));
    if (session.vehicles.some(v => v.id === previous)) $('claim-vehicle').value = previous;
  }

  function displayHistory() {
    const vehicle = session.vehicles.find(v => v.id === $('vehicle').value);
    $('history').hidden = !vehicle;
    if (!vehicle) return;
    $('mileage').textContent = miles(vehicle.mileage) || 'Mileage not recorded';
    $('history-date').max = dateInFlorida();
    const entries = session.history.filter(h => h.vehicleId === vehicle.id).sort((a,b) => b.date.localeCompare(a.date));
    $('empty-history').hidden = !!entries.length;
    $('history-list').replaceChildren(...entries.map(entry => {
      const li = document.createElement('li');
      const time = element('time', shortDate.format(new Date(entry.date + 'T00:00:00Z')));
      time.dateTime = entry.date;
      const source = entry.source === 'shop' ? 'Perfect Timing' : 'Added by you';
      const detail = element('p', [source,miles(entry.mileage)].filter(Boolean).join(' · '));
      detail.className = 'hint';
      li.append(time, element('p', entry.summary), detail);
      return li;
    }));
  }

  function selectVehicle(requestId) {
    displayHistory();
    const requests = session.requests.filter(r => r.vehicleId === $('vehicle').value);
    $('empty-requests').hidden = !!requests.length;
    $('conversation').hidden = !requests.length;
    $('request').replaceChildren(...requests.map(request =>
      new Option(timestamp.format(new Date(request.receivedAt)), request.id)
    ));
    if (requests.some(r => r.id === requestId)) $('request').value = requestId;
    selectRequest();
  }

  function displayGarage(data, {vehicleId,requestId} = {}) {
    if (!data.account?.id || ![data.vehicles,data.requests,data.history].every(Array.isArray) ||
        !data.requests.every(r => /^[A-Za-z0-9_-]{1,128}$/.test(r.id))) throw new Error('Invalid account');
    if (session && session.account.id !== data.account.id) clearPrivateView();
    const selected = vehicleId || data.requests.find(r => r.id === requestId)?.vehicleId ||
      $('vehicle').value || data.requests[0]?.vehicleId;
    const previous = thread;
    session = data;
    $('welcome').hidden = true;
    $('google-button').replaceChildren();
    $('account-name').textContent = session.account.name || 'Signed in';
    $('garage').hidden = $('account').hidden = false;
    $('empty-vehicles').hidden = !!data.vehicles.length;
    $('choose-vehicle').hidden = !data.vehicles.length;
    $('add-vehicle').open = !data.vehicles.length && !claims.pending();
    $('vehicle').replaceChildren(...data.vehicles.map(v => new Option(v.label, v.id)));
    if (data.vehicles.some(v => v.id === selected)) $('vehicle').value = selected;
    showClaim();
    selectVehicle(requestId || previous);
  }

  async function refreshSession(notice = '', selection = {}) {
    const turn = generation;
    $('retry-session').hidden = true;
    try {
      const data = await api('session');
      if (turn !== generation) return;
      if (data.account === null) {
        const message = session ? 'Your session ended. Sign in again to continue.' :
          selection.login ? 'Sign-in didn’t finish. Allow cookies for this site and try again.' : notice;
        await signedOut(data, message);
      } else {
        displayGarage(data, selection);
        report(selection.logout ? 'You’re still signed in. Try signing out again.' : notice, !!selection.logout);
      }
    } catch {
      if (turn === generation) sessionFailure('We couldn’t load My Garage. Check your connection and try again.');
    }
  }

  function messagesPath() {
    return 'requests/' + encodeURIComponent(thread) + '/messages';
  }

  function showDraft() {
    const draft = drafts.get(thread);
    $('reply-body').value = draft?.body || '';
    $('reply-count').textContent = $('reply-body').value.length.toLocaleString('en-US') + ' / 2,000';
    $('reply-form').querySelector('button').textContent = draft?.operationId ? 'Retry message' : 'Send message';
    status('reply-status', draft?.operationId ? 'Delivery is unconfirmed. Retry to check the same message.' : '', !!draft?.operationId);
  }

  function selectRequest() {
    invalidateMessages();
    const request = session.requests.find(r => r.id === $('request').value);
    if (thread !== request?.id) {
      $('messages').replaceChildren();
      thread = request?.id || '';
      showDraft();
    }
    if (!request) return;
    $('request-status').textContent = request.status;
    $('concern').textContent = request.concern;
    readMessages(true);
  }

  async function readMessages(manual = false) {
    if (!session || !thread || reading || document.hidden || (busy && !manual)) return;
    const version = ++messageVersion;
    reading = true;
    if (manual) status('message-state', 'Checking messages…');
    try {
      const result = await api(messagesPath());
      if (version !== messageVersion) return;
      const messages = result.messages.slice(-100);
      const list = $('messages');
      const draft = drafts.get(thread);
      if (draft?.operationId && messages.some(m => m.role === 'customer' &&
          m.operationId === draft.operationId && m.body === draft.body.trim())) {
        drafts.delete(thread);
        showDraft();
        status('reply-status','Message sent.');
      }
      const newest = list.lastElementChild?.dataset.message;
      if (messages.at(-1)?.id !== newest || list.children.length !== messages.length) {
        const follow = !newest || list.scrollHeight - list.scrollTop - list.clientHeight < 48;
        const existing = new Map([...list.children].map(node => [node.dataset.message, node]));
        const rows = messages.map(message => {
          if (existing.has(message.id)) return existing.get(message.id);
          if (!['customer','staff'].includes(message.role)) throw new Error('Unexpected sender');
          const li = document.createElement('li');
          li.className = message.role;
          li.dataset.message = message.id;
          const time = element('time', timestamp.format(new Date(message.createdAt)));
          time.dateTime = message.createdAt;
          li.append(element('strong', message.role === 'customer' ? 'You' : 'Mechanic'), time, element('p', message.body));
          return li;
        });
        for (const old of existing.values()) if (!rows.includes(old)) old.remove();
        for (const row of rows) if (!row.isConnected) list.append(row);
        if (follow) list.scrollTop = list.scrollHeight;
      }
      status('message-state', !messages.length ? 'No messages yet. Send the first message below.' :
        messages.length === 100 ? 'Showing the latest 100 messages.' : '');
    } catch (error) {
      if (version !== messageVersion) return;
      if (error.status === 401 || error.status === 403) return expired();
      status('message-state', 'Couldn’t refresh messages. Check your connection and try Refresh.', true);
    } finally {
      if (version === messageVersion) reading = false;
    }
  }

  function expired() {
    clearPrivateView();
    report('Your session ended. Sign in again to continue.');
    return refreshSession($('garage-status').textContent);
  }

  async function mutate(path, body, {success, slot, after} = {}) {
    if (busy) return;
    lock(true);
    invalidateMessages();
    report('');
    if (slot) status(slot, 'Saving…');
    if (path === 'google') report('Signing in…');
    if (path === 'logout') {
      claims.clear();
      clearPrivateView();
      report('Signing out…');
    }
    const turn = generation;
    try {
      const result = await api(path, body);
      if (turn !== generation) return;
      const selection = after?.(result) || {};
      if (path === 'logout') window.google?.accounts?.id?.disableAutoSelect?.();
      if (slot) status(slot);
      await refreshSession(success, {...selection, login:path === 'google', logout:path === 'logout'});
      if (session && slot === 'reply-status') {
        status(slot, success);
        report('');
      }
    } catch (error) {
      if (turn !== generation) return;
      if (path === 'google') return sessionFailure('We couldn’t verify your sign-in. Please try again.');
      if (path === 'logout') return sessionFailure('We couldn’t verify sign-out. Try again before leaving this device.');
      if (error.status === 401 || error.status === 403) return expired();
      if (path === 'claim' && [400,404,409,410].includes(error.status)) {
        claims.clear();
        showClaim();
        report('This request can no longer be linked. Your callback request is still saved.', true);
      } else if (slot === 'reply-status') {
        showDraft();
        if (error.status === 409) status(slot, 'Check the conversation before editing and resending this message.', true);
      } else {
        status(slot, 'Couldn’t verify the change. Check the details and your connection before trying again.', true);
      }
    } finally {
      lock(false);
      if (slot === 'reply-status' && session) $('reply-body').focus();
    }
  }

  $('retry-session').onclick = () => { report('Loading My Garage…'); refreshSession(); };
  $('sign-out').onclick = () => mutate('logout', {}, {success:'Signed out.'});
  $('dismiss-claim').onclick = () => {
    claims.clear();
    showClaim();
    report('Your request is still saved as a guest request.');
    $('add-vehicle').querySelector('summary').focus();
  };
  $('claim-form').onsubmit = event => {
    event.preventDefault();
    const claim = claims.pending();
    if (!session || !claim) {
      showClaim();
      return report('The time to link this request has passed. Your callback request is still saved.', true);
    }
    const {requestId,secret} = claim;
    const vehicleId = $('claim-vehicle').value;
    mutate('claim', {requestId,secret,...(vehicleId ? {vehicleId} : {})}, {
      success:'Request linked. You can now message your mechanic.', slot:'claim-status',
      after:() => { claims.clear(); return {requestId}; }
    });
  };
  $('vehicle-form').onsubmit = event => {
    event.preventDefault();
    const label = $('vehicle-label').value.trim();
    if (!label) return status('vehicle-status', 'Enter a vehicle.', true);
    mutate('vehicles', {label, mileage:mileage('vehicle-mileage')}, {
      success:'Vehicle saved.', slot:'vehicle-status',
      after:result => { $('vehicle-form').reset(); return {vehicleId:result.vehicle?.id}; }
    });
  };
  $('history-form').onsubmit = event => {
    event.preventDefault();
    const vehicleId = $('vehicle').value, date = $('history-date').value, summary = $('history-summary').value.trim();
    if (!summary || !date || date > dateInFlorida()) return status('history-status','Enter a service date through today and the work performed.', true);
    mutate('history', {vehicleId,date,mileage:mileage('history-mileage'),summary}, {
      slot:'history-status', success:'Service saved.',
      after:() => { $('history-form').reset(); $('add-history').open = false; }
    });
  };
  $('vehicle').onchange = () => {
    $('history-form').reset();
    $('add-history').open = false;
    status('history-status');
    selectVehicle();
  };
  $('request').onchange = () => selectRequest();
  $('refresh-messages').onclick = () => readMessages(true);
  $('reply-body').oninput = () => {
    const body = $('reply-body').value;
    if (drafts.get(thread)?.body.trim() !== body.trim()) drafts.set(thread, {body});
    $('reply-count').textContent = body.length.toLocaleString('en-US') + ' / 2,000';
    $('reply-form').querySelector('button').textContent = 'Send message';
    status('reply-status');
  };
  $('reply-form').onsubmit = event => {
    event.preventDefault();
    const body = $('reply-body').value.trim();
    if (!session || !thread || busy) return;
    if (!body || body.length > 2000) return status('reply-status','Enter a message of up to 2,000 characters.',true);
    const prior = drafts.get(thread);
    const operationId = (prior?.body.trim() === body && prior.operationId) || crypto.randomUUID();
    drafts.set(thread, {body, operationId});
    mutate(messagesPath(), {operationId,body}, {
      slot:'reply-status', success:'Message sent.',
      after:() => { drafts.delete(thread); showDraft(); }
    });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) invalidateMessages();
    else if (!busy) readMessages();
  });
  setInterval(() => readMessages(), 20000);
  window.addEventListener('pagehide', clearPrivateView);
  window.addEventListener('pageshow', event => { if (event.persisted) refreshSession(); });
  $('garage-unavailable').hidden = true;
  report('Loading My Garage…');
  refreshSession();
})();

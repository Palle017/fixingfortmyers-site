// Separate opt-in from the callback receiver and its legacy Google autofill setting.
// Enable only after the authenticated API and Google web client are ready.
(() => {
  'use strict';
  const enabled = false;
  const origins = ['https://fixingfortmyers.com', 'https://www.fixingfortmyers.com'];
  if (!enabled || !origins.includes(location.origin) || window.top !== window) return;

  // Only a digest goes on a new guest lead. A retry uses the same in-memory
  // pair. The guest can explicitly pass the original to this tab's Garage.
  const key = 'pt-garage-claim-v1';
  const lifetime = 30 * 60 * 1000;
  const valid = value => value && /^[A-Za-z0-9_-]{1,128}$/.test(value.requestId || '') &&
    /^[A-Za-z0-9_-]{43}$/.test(value.secret || '') && Number.isSafeInteger(value.expiresAt) &&
    value.expiresAt > Date.now() && value.expiresAt <= Date.now() + lifetime;

  async function newClaim() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const secret = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    return {secret, hash, expiresAt: Date.now() + lifetime};
  }

  function clear() {
    try { sessionStorage.removeItem(key); } catch { /* Storage can be unavailable. */ }
  }

  function pending() {
    try {
      const item = JSON.parse(sessionStorage.getItem(key));
      if (valid(item)) return item;
    } catch { /* Invalid or blocked storage cannot be used to link a request. */ }
    clear();
    return null;
  }

  function offer(container, requestId, {secret, expiresAt}) {
    const item = {requestId, secret, expiresAt};
    if (!valid(item)) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn--secondary';
    button.id = 'request-garage';
    button.textContent = 'Save to My Garage';
    const help = document.createElement('p');
    help.className = 'request-hint';
    help.setAttribute('role', 'status');
    help.textContent = 'Optional. Sign in and link this request in this tab within 30 minutes to message your mechanic.';
    button.addEventListener('click', () => {
      if (!valid(item)) {
        help.textContent = 'The time to link this request has passed. Your callback request is still saved.';
        button.hidden = true;
        return;
      }
      try {
        sessionStorage.setItem(key, JSON.stringify(item));
        location.assign('/my-garage');
      } catch {
        help.textContent = 'This browser could not open My Garage. Your callback request is still saved.';
      }
    });
    container.append(button, help);
  }

  window.PT_GARAGE = Object.freeze({newClaim, offer, pending, clear});
  const link = document.getElementById('garage-link');
  if (link) link.hidden = false;
})();

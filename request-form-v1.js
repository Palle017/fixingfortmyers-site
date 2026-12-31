// Callback request: name, phone and vehicle, plus optional VIN, callback time,
// notes and a hidden service from ?service=. A half-filled draft is kept only in this
// browser's localStorage (never sent until submit) and nothing is written to logs.
(() => {
  'use strict';
  const form = document.getElementById('bookingForm');
  if (form?.dataset.intakeVersion !== '1') return;
  const $ = id => document.getElementById(id);
  const submit = $('request-submit');
  const status = $('request-status');
  const endpoint = String(window.PT_CONTACT_CONFIG?.requestEndpoint || '').trim();
  const preferences = new Set(['asap', 'today', 'tomorrow', 'next_week', 'specific']);
  let inFlight = false, attempt = null;
  const newRequestKey = () => {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    // Older mobile browsers provide random bytes without the UUID convenience method.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  };
  const offer = document.getElementById('request-oil-offer');
  if (offer) offer.hidden = new URLSearchParams(location.search).get('offer') !== 'liquimoly-labor50';
  // Known service keys stay canonical. Anything else must already be a short plain string.
  const serviceLabels = {
    ac:'A/C repair', battery:'Battery', brakes:'Brakes', cooling:'Cooling system',
    detailing:'Detailing', diagnostics:'Diagnostics or general repair', diesel:'Diesel repair',
    electrical:'Electrical repair', engine:'Engine repair', injector:'Injector cleaning',
    maintenance:'Oil change or maintenance', 'no-start':'No-start diagnosis',
    programming:'Module programming · ECU, PCM or TCM', transmission:'Transmission repair',
    walnut:'Walnut blasting'
  };
  const serviceValue = raw => {
    const trimmed = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!trimmed) return '';
    const key = trimmed.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(serviceLabels, key)) return key;
    return /^[A-Za-z0-9][A-Za-z0-9 .,&/+'-]*$/.test(trimmed) ? trimmed : '';
  };
  const serviceField = $('request-service');
  if (serviceField) serviceField.value = serviceValue(new URLSearchParams(location.search).get('service'));
  // Display only a fixed label. Never echo query text or replace a customer's notes.
  const serviceLabel = $('request-service-label');
  const summary = $('request-options')?.querySelector('summary');
  const notesLabel = form.querySelector('label[for="request-notes"]');
  const notesHelp = $('request-notes-help');
  const defaultCopy = [summary, notesLabel, notesHelp].map(node => node?.textContent);
  const renderService = () => {
    const key = serviceField?.value;
    const label = Object.prototype.hasOwnProperty.call(serviceLabels, key) ? serviceLabels[key] : '';
    if (serviceLabel) {
      serviceLabel.textContent = label ? 'Service · ' + label : '';
      serviceLabel.hidden = !label;
    }
    const copy = key === 'programming' ? [
      'Add a part number, fault code or callback time (optional)',
      'Part number, fault code or symptoms (optional)',
      'If you know, tell Tony whether the module is new or used and what happened after installation.'
    ] : key === 'brakes' ? [
      'Add brake symptoms, a quote or callback time (optional)',
      'Which brakes or symptoms? (optional)',
      'Front or rear if known. Mention any noise, vibration, warning lights or parts on a written estimate.'
    ] : key === 'diagnostics' ? [
      'Add symptoms, fault codes or callback time (optional)',
      'Symptoms, code or suggested repair (optional)',
      'Tell Tony what happened first and what has already been tried. Leave out private chat links and account details.'
    ] : defaultCopy;
    if (summary) summary.textContent = copy[0];
    if (notesLabel) notesLabel.textContent = copy[1];
    if (notesHelp) notesHelp.textContent = copy[2];
  };
  serviceField?.addEventListener('pt:service', renderService);
  const notes = $('request-notes');
  const notesValue = () => {
    const text = String(notes?.value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
    return text || null;
  };
  // Scripted prefills and restored drafts can exceed the textarea's maxlength.
  // Keep the whole draft editable and never send a silently shortened request.
  const validateNotes = () => {
    if (!notes) return true;
    const tooLong = notes.value.length > 2000;
    notes.setCustomValidity(tooLong ? 'Your notes are preserved. Please shorten them to 2,000 characters or fewer before sending.' : '');
    if (tooLong) notes.setAttribute('aria-invalid', 'true');
    else notes.removeAttribute('aria-invalid');
    return !tooLong;
  };
  // Keep native constraints for no-JS users; JS adds all three inline errors at once.
  form.noValidate = true;
  if (endpoint) form.action = endpoint;
  // Accept the way people (and phone autofill) type numbers: "(239) 555-0100", "239-555-0100",
  // "239.555.0100", "+1 239 555 0100", "1-239-555-0100". Send the canonical 10 digits or +1 plus 10 digits.
  const normalizePhone = value => {
    // Contact cards and messaging apps can paste nonbreaking hyphens or typographic
    // dashes. Strip separators only. Keep letters and extensions for validation.
    const compact = String(value).replace(/[\s().\u2010-\u2015\u2212-]/g, '');
    return /^1[0-9]{10}$/.test(compact) ? '+' + compact : compact;
  };
  const rules = {
    'request-name': value => value.trim() ? '' : 'Enter your name.',
    'request-phone': value => /^(?:\+1)?[0-9]{10}$/.test(normalizePhone(value)) ? '' : 'Enter 10 digits, e.g. (239) 555-0123, or +1 followed by 10 digits.',
    'request-vehicle': value => value.trim() ? '' : 'Enter your vehicle’s year, make and model.'
  };
  const validate = id => {
    const input = $(id), message = rules[id](input.value);
    $(id + '-error').textContent = message;
    $(id + '-error').hidden = !message;
    input.setAttribute('aria-invalid', String(Boolean(message)));
    return !message;
  };
  for (const id of Object.keys(rules)) {
    $(id).addEventListener('blur', () => validate(id));
    $(id).addEventListener('input', () => {
      if ($(id).getAttribute('aria-invalid') === 'true' && !rules[id]($(id).value)) validate(id);
    });
  }
  const vin = $('request-vin');
  const normalizeVin = () => { vin.value = vin.value.toUpperCase(); };
  vin.addEventListener('input', normalizeVin);
  vin.addEventListener('blur', () => {
    normalizeVin();
    $('request-vin-help').textContent = vin.value && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin.value)
      ? 'A VIN usually has 17 letters and numbers (no I, O or Q). You can still send this request.'
      : 'Optional. Your VIN helps Tony price the exact part faster.';
    // Advisory only. Never set custom validity or block submission on VIN format.
  });
  form.querySelectorAll('[name="callback_preference"]').forEach(radio => radio.addEventListener('change', () => {
    $('request-callback-time').hidden = !form.querySelector('#callback-specific').checked;
  }));
  // Draft saving (Raj, Dec 14, 2026): a half-filled request survives a reload or an
  // interrupted mobile visit. The draft lives only in this browser's localStorage, is
  // never sent anywhere until the visitor submits, expires after 7 days, and is removed
  // after a confirmed receipt or when the visitor presses Clear.
  const draftKey = 'pt-repair-draft-v1';
  const draftMaxAge = 7 * 24 * 60 * 60 * 1000;
  // Optional details (VIN, callback choice) are kept too so a restored draft matches
  // an earlier unconfirmed send exactly and can reuse its retry key.
  const draftFields = {name: 'request-name', phone: 'request-phone', vehicle: 'request-vehicle', notes: 'request-notes', vin: 'request-vin'};
  const draftStore = () => { try { return window.localStorage; } catch (_) { return null; } };
  // A draft is editable until it is sent. A pending send is a snapshot shared
  // by all its copies until that key is acknowledged, cleared or expires.
  // A tab can inherit another tab's sessionStorage. The random pointer locates
  // a record on reload but never gives a tab permission to overwrite a send.
  const retryPrefix = draftKey + ':retry:';
  const validSlot = slot => typeof slot === 'string' && /^[0-9a-f-]{36}$/i.test(slot);
  const tabSlot = () => { try { return window.sessionStorage.getItem(retryPrefix); } catch (_) { return null; } };
  const pointTo = slot => {
    try {
      if (slot) window.sessionStorage.setItem(retryPrefix, slot);
      else window.sessionStorage.removeItem(retryPrefix);
      return true;
    } catch (_) { return false; }
  };
  const retrySlots = () => {
    try {
      const store = draftStore();
      return Array.from({length: store.length}, (_, i) => store.key(i)).filter(name => name?.startsWith(retryPrefix));
    } catch (_) { return []; }
  };
  const readDraft = (name = draftKey) => {
    const store = draftStore();
    let raw;
    try {
      raw = store?.getItem(name);
      if (!raw) return null;
      const draft = JSON.parse(raw);
      if (Number.isFinite(draft?.savedAt) && Math.abs(Date.now() - draft.savedAt) <= draftMaxAge &&
          draft.fields && typeof draft.fields === 'object') return draft;
    } catch (_) { /* Ignore malformed or inaccessible storage. */ }
    try { if (raw && store.getItem(name) === raw) store.removeItem(name); } catch (_) { /* Optional storage. */ }
    return null;
  };
  const identity = draft => (draft?.next ?? draft?.attempt)?.key;
  const pending = draft => draft?.attempt && !draft.next;
  const pointer = draft => draft?.next?.slot ?? draft?.slot;
  const linkedDraft = key => {
    const slot = tabSlot();
    if (!key || !validSlot(slot)) return null;
    const draft = readDraft(retryPrefix + slot);
    return identity(draft) === key && draft.slot === slot ? draft : null;
  };
  const pendingFor = key => {
    for (const name of [draftKey, ...retrySlots()]) {
      const draft = readDraft(name);
      if (pending(draft) && draft.attempt.key === key) return draft;
    }
    return null;
  };
  const forget = (key, names = [draftKey, ...retrySlots()]) => {
    if (!key) return;
    if (attempt?.key === key && attempt.slot === tabSlot()) pointTo(null);
    const store = draftStore();
    for (const name of names) {
      try {
        const raw = store.getItem(name), saved = JSON.parse(raw);
        if (identity(saved) !== key && saved?.attempt?.key !== key) continue;
        if (store.getItem(name) !== raw) continue;
        if (pointer(saved) === tabSlot() && identity(saved) === key) pointTo(null);
        if (identity(saved) === key) store.removeItem(name);
        else {
          // Older copies could nest an unrelated attempt in an edited draft.
          saved.attempt = null;
          delete saved.slot;
          store.setItem(name, JSON.stringify(saved));
        }
      } catch (_) { /* Storage failure must not hide an acknowledged receipt. */ }
    }
  };
  let draftNote = null, draftDone = false;
  // The retry key is made with the saved details, not when Send is pressed. Every tab
  // that opens this draft then has the same key, so the intake keeps one request even
  // if the tabs cannot see each other. A new draft or changed details get a new key.
  // Refresh only the time for an idle draft. Two copies must never invent two keys.
  const timeWindow = 30 * 60 * 1000;
  let reserved = null;
  const isFor = (record, fingerprint) => record?.fingerprint === fingerprint && typeof record.submitted_at === 'string' &&
    typeof record.key === 'string' && /^[A-Za-z0-9-]{1,128}$/.test(record.key);
  // A reservation must have been valid when saved, even if the visitor returned
  // much later. Discard malformed timestamps or inconsistent device clocks.
  const savedReservation = (draft, fingerprint) => isFor(draft?.next, fingerprint) &&
    Math.abs(draft.savedAt - Date.parse(draft.next.submitted_at)) < timeWindow;
  const reserve = (fingerprint, now = Date.now()) => {
    if (!isFor(reserved, fingerprint)) {
      // Bind even silent copies before the first send. Keep the retry key out of the pointer.
      reserved = {fingerprint, key: newRequestKey(), slot: newRequestKey(), submitted_at: new Date(now).toISOString()};
    } else {
      // Use the same half-hour boundary in every copy, even without storage events.
      // A sent attempt always keeps its exact timestamp because intake compares it.
      const start = Date.parse(reserved.submitted_at);
      const windows = Math.floor((now - start) / timeWindow);
      if (windows) reserved = {...reserved, submitted_at: new Date(start + windows * timeWindow).toISOString()};
    }
    return reserved;
  };
  // The tab that counts a receipt tells other open copies, so none counts it again. The
  // notice is only a short one-way mark of the key, with no details, key or receipt, and
  // it is removed at once: nothing stays on the device after a receipt.
  const receivedKey = 'pt-repair-received';
  const counted = new Set();
  const markOf = key => {
    let hash = 2166136261;
    for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619) >>> 0;
    return hash.toString(36);
  };
  const isCounted = key => counted.has(markOf(key));
  const noteCounted = key => {
    counted.add(markOf(key));
    try { draftStore().setItem(receivedKey, markOf(key)); draftStore().removeItem(receivedKey); }
    catch (_) { /* Without storage there is no shared copy to tell. */ }
  };
  window.addEventListener('storage', event => {
    if (event.key === receivedKey && event.newValue) counted.add(event.newValue);
    // Remember a matching send before its receipt clears storage. Never send or
    // display a receipt on the strength of a notification from a different tab.
    if ((event.key === draftKey || event.key?.startsWith(retryPrefix)) &&
        event.newValue && reserved && !attempt && !inFlight && !draftDone) {
      try {
        const saved = JSON.parse(event.newValue);
        if (identity(saved) === reserved.key) resume(saved);
      } catch (_) { /* Ignore malformed storage notices. */ }
    }
  });
  const draftText = value => typeof value === 'string' ? value : '';
  const collectDraft = () => {
    const fields = {};
    for (const [name, id] of Object.entries(draftFields)) fields[name] = String($(id)?.value ?? '');
    fields.service = String(serviceField?.value ?? '');
    fields.callback_preference = callbackPreference();
    fields.callback_at = String($('request-callback-at')?.value ?? '');
    return fields;
  };
  // A separate record must be reachable after reload. If storage is unavailable,
  // leave existing records alone and let the visitor send from memory.
  const writeDraft = (draft, slot, separate) => {
    const before = tabSlot(), linked = pointTo(slot);
    if (separate && !linked) return false;
    if (linked && (separate || pending(draft))) draft.slot = slot;
    try {
      draftStore().setItem(separate ? retryPrefix + slot : draftKey, JSON.stringify(draft));
      return true;
    } catch (_) { pointTo(before); return false; }
  };
  const saveDraft = () => {
    if (draftDone || form.hidden || inFlight) return;
    const fields = collectDraft(), prior = reserved;
    const typed = ['name', 'phone', 'vehicle', 'notes', 'vin'].some(name => fields[name].trim());
    if (!typed) {
      forget(prior?.key);
      attempt = reserved = null;
      return;
    }
    const fingerprint = JSON.stringify(payload());
    // A blur, pagehide or equivalent edit must not reclaim another tab's slot.
    if (prior?.fingerprint === fingerprint) return;
    attempt = null;
    submit.textContent = 'Send request';
    const savedAt = Date.now(), next = reserve(fingerprint, savedAt);
    const saved = readDraft(), previous = linkedDraft(prior?.key);
    const updated = {v: 1, savedAt, fields, attempt: null, next};
    // Leave an unrelated draft or a pending send without a usable pointer
    // in place. An edit of a displaced request starts a separate draft too.
    if (previous || (saved && prior && identity(saved) !== prior.key) ||
        (pending(saved) && !validSlot(saved.slot))) {
      if (writeDraft(updated, next.slot, true) && previous?.next) {
        const name = retryPrefix + previous.slot;
        if (readDraft(name)?.next?.key === prior.key) forget(prior.key, [name]);
      }
      return;
    }
    if (pending(saved)) {
      // Preserve the entire original snapshot before moving on, even if the
      // editor shares its pointer. Never refresh the original expiry.
      try { draftStore().setItem(retryPrefix + saved.slot, JSON.stringify(saved)); }
      catch (_) { return; }
    }
    writeDraft(updated, next.slot, false);
  };
  const saveDraftBeforeSend = () => {
    if (isCounted(attempt.key)) return;
    const {fingerprint, key, data: {submitted_at}} = attempt;
    const saved = readDraft(), same = identity(saved) === key;
    const existing = same ? saved : linkedDraft(key) || pendingFor(key);
    if (pending(existing)) {
      if (validSlot(existing.slot)) pointTo(existing.slot);
      attempt.slot = existing.slot;
      return;
    }
    // Only an unsent draft with this identity may become a pending send.
    const slot = validSlot(reserved.slot) ? reserved.slot : newRequestKey();
    const draft = {v: 1, savedAt: Date.now(), fields: collectDraft(),
      attempt: {fingerprint, key, submitted_at}, next: null};
    if (writeDraft(draft, slot, !same)) {
      attempt.slot = slot;
      attempt.provisional = !existing;
    }
  };
  const hideDraftNote = () => { if (draftNote) draftNote.hidden = true; };
  const showDraftNote = () => {
    if (!draftNote) {
      draftNote = document.createElement('p');
      draftNote.id = 'request-draft-note';
      draftNote.className = 'request-hint';
      draftNote.setAttribute('role', 'status');
      draftNote.append('We restored the request you started earlier on this device. ');
      const clear = document.createElement('button');
      clear.type = 'button';
      clear.id = 'request-draft-clear';
      clear.textContent = 'Clear';
      clear.style.cssText = 'background:none;border:0;padding:0;font:inherit;color:inherit;text-decoration:underline;cursor:pointer';
      clear.addEventListener('click', () => {
        for (const id of Object.values(draftFields)) if ($(id)) $(id).value = '';
        if (serviceField) serviceField.value = serviceValue(new URLSearchParams(location.search).get('service'));
        renderService();
        const asap = form.querySelector('#callback-asap');
        if (asap) asap.checked = true;
        const at = $('request-callback-at');
        if (at) at.value = '';
        const time = $('request-callback-time');
        if (time) time.hidden = true;
        forget(reserved?.key);
        attempt = reserved = null;
        hideDraftNote();
        clearStatus();
        submit.textContent = 'Send request';
        $('request-name')?.focus();
      });
      draftNote.append(clear);
    }
    const anchor = form.querySelector('.request-fields');
    if (draftNote.parentNode !== form) form.insertBefore(draftNote, anchor || form.firstChild);
    draftNote.hidden = false;
  };
  const restoreDraft = () => {
    const slot = tabSlot();
    let draft = readDraft();
    for (const name of retrySlots()) {
      const retry = readDraft(name); // Also expire abandoned retries after seven days.
      if (slot && name === retryPrefix + slot && retry?.slot === slot) draft = retry;
    }
    const target = pointer(draft);
    if (validSlot(target)) pointTo(target);
    else if (slot) pointTo(null);
    if (!draft) return;
    const fields = draft.fields;
    let restored = false;
    for (const [name, id] of Object.entries(draftFields)) {
      const input = $(id), value = draftText(fields[name]);
      // Never overwrite something already on the form, such as a service prefill.
      if (input && value.trim()) {
        // Browsers can refill fields themselves on reload; still tell the visitor.
        if (!input.value) input.value = value;
        if (input.value === value) restored = true;
      }
    }
    if (serviceField && !serviceField.value && serviceValue(fields.service)) {
      serviceField.value = serviceValue(fields.service);
      restored = true;
    }
    if (preferences.has(fields.callback_preference) && fields.callback_preference !== 'asap') {
      const radio = form.querySelector('[name="callback_preference"][value="' + fields.callback_preference + '"]');
      if (radio) {
        radio.checked = true;
        const time = $('request-callback-time');
        if (time) time.hidden = fields.callback_preference !== 'specific';
        const at = $('request-callback-at');
        if (at && fields.callback_preference === 'specific') at.value = draftText(fields.callback_at);
      }
    }
    if ((fields.notes || fields.vin || (fields.callback_preference && fields.callback_preference !== 'asap')) && $('request-options')) {
      $('request-options').open = true;
    }
    // Reuse the idempotency key of an earlier, unconfirmed send of the same details,
    // so resubmitting a restored draft is a retry and the intake does not save it twice.
    if (resume(draft)) submit.textContent = 'Retry request';
    else if (savedReservation(draft, JSON.stringify(payload()))) reserved = draft.next;
    else {
      // A service link or browser prefill can change the restored details.
      // Fork from the displayed record without replacing a different draft.
      if (identity(draft)) reserved = {key: identity(draft)};
      saveDraft();
    }
    if (restored) showDraftNote();
  };

  const callbackPreference = () => {
    const value = form.querySelector('[name="callback_preference"]:checked')?.value;
    return preferences.has(value) ? value : 'asap';
  };
  const payload = () => {
    const preference = callbackPreference();
    const localTime = preference === 'specific' ? $('request-callback-at').value : '';
    const date = localTime ? new Date(localTime) : null;
    return {
      name: $('request-name').value.trim(), phone: normalizePhone($('request-phone').value),
      vehicle: $('request-vehicle').value.trim(), vin: vin.value.trim().toUpperCase() || null,
      callback_preference: preference,
      callback_at: date && Number.isFinite(date.getTime()) ? date.toISOString() : null,
      service: serviceValue(serviceField?.value) || null,
      notes: notesValue(),
      source: 'site_form_v1'
    };
  };
  // Continue an unconfirmed send of exactly these details. A retry still needs its own
  // reply from the intake before this tab shows a receipt.
  const resume = draft => {
    const prior = draft?.attempt, data = payload(), fingerprint = JSON.stringify(data);
    if (draft?.next || !isFor(prior, fingerprint) || (reserved && reserved.key !== prior.key)) return false;
    const {key, submitted_at} = prior;
    reserved = {fingerprint, key, submitted_at, slot: draft.slot};
    if (validSlot(draft.slot)) pointTo(draft.slot);
    attempt = {fingerprint, key, slot: draft.slot, restored: true, data: {...data, submitted_at}};
    return true;
  };
  // A handoff is not a manual edit. Replacing a pending snapshot here would
  // turn Retry into a second request before the first one has a receipt.
  form.addEventListener('pt:before-repair-prefill', event => {
    if (inFlight || attempt?.unconfirmed || attempt?.restored) event.preventDefault();
  });
  // Only fixed categories already accepted by site.js may reach analytics.
  // The private request can contain a free-text service, so never pass it through.
  const eventServices = new Map([
    ['programming', 'Module programming'], ['brakes', 'Brakes'],
    ['diagnostics', 'Diagnosis / not sure yet'], ['engine', 'Engine'],
    ['transmission', 'Transmission'], ['diesel', 'Diesel'],
    ['electrical', 'Electrical / no-start'], ['no-start', 'Electrical / no-start'],
    ['walnut', 'Walnut blasting / carbon cleaning'],
    ['injector', 'Injector cleaning']
  ]);
  const track = (event, key = serviceField?.value) => {
    const params = {placement:'form'};
    const label = eventServices.get(key);
    if (label) params.service = label;
    try { window.PT_TRACK?.(event, params); }
    catch (_) { /* Optional analytics must never block a request or its receipt. */ }
  };
  let formStartSent = false;
  const startForm = () => {
    if (formStartSent) return;
    formStartSent = true;
    track('form_start');
  };
  for (const eventName of ['input', 'change', 'focusin']) form.addEventListener(eventName, startForm);
  for (const eventName of ['input', 'change']) form.addEventListener(eventName, saveDraft);
  window.addEventListener('pagehide', saveDraft);

  const clearStatus = () => {
    if (!inFlight) status.textContent = validateNotes() ? '' : notes.validationMessage;
  };
  form.addEventListener('input', clearStatus);
  form.addEventListener('change', clearStatus);
  const confirm = (data, receipt, claim) => {
    if (offer) offer.hidden = true;
    const done = $('request-done'), heading = $('request-done-heading');
    heading.textContent = 'Request received.';
    const summary = document.createElement('p');
    summary.textContent = 'Your callback request is saved. This is not a confirmed appointment.';
    const preference = document.createElement('p');
    const when = {asap:'as soon as possible', today:'today', tomorrow:'tomorrow', next_week:'next week', specific:'a specific time'}[data.callback_preference];
    const chosenTime = data.callback_at ? new Date(data.callback_at).toLocaleString() : '';
    preference.textContent = `Preferred callback: ${chosenTime || when}. Timing depends on availability.`;
    const actions = document.createElement('div');
    actions.className = 'request-actions';
    const call = document.createElement('a');
    call.className = 'btn btn--primary';
    call.href = 'tel:+12393972048';
    call.textContent = 'Call Tony · (239) 397-2048';
    actions.append(call);
    const reminder = document.createElement('p');
    reminder.textContent = 'Need a quicker response? Call the shop. Please speak with Tony before heading over.';
    done.replaceChildren(heading, summary, preference, actions, reminder);
    // A bounded reference helps the shop locate the saved request, without
    // putting customer details into a URL, analytics or browser storage.
    if (/^[A-Za-z0-9_-]{1,128}$/.test(receipt.id.trim())) {
      const reference = document.createElement('p');
      reference.className = 'request-hint';
      reference.textContent = `Request reference: ${receipt.id.trim()}`;
      done.append(reference);
      if (claim) {
        try { window.PT_GARAGE?.offer(done, receipt.id.trim(), claim); }
        catch { /* The guest receipt always stands on its own. */ }
      }
    }
    draftDone = true;
    forget(attempt.key);
    // Browsers can refill a form after Back. Leave nothing there to send a second time.
    for (const id of Object.values(draftFields)) if ($(id)) $(id).value = '';
    hideDraftNote();
    form.hidden = true;
    $('request-heading').hidden = true;
    $('request-review-note').hidden = true;
    done.hidden = false;
    status.textContent = '';
    $('repair-request-dialog')?.setAttribute('aria-labelledby', 'request-done-heading');
    const opener = document.querySelector('.request-page__open');
    if (opener) {
      opener.href = '/request-a-repair';
      opener.textContent = 'Start another repair request';
    }
    heading.focus();
  };
  // Count each saved request once. A repeat means the intake already had this request, not
  // that anyone counted it, so wait briefly for another copy's notice and then count it.
  // Only a notice stops the count. Missing storage never does.
  const countReceipt = (key, repeat, service) => {
    const count = () => {
      if (isCounted(key)) return;
      noteCounted(key);
      track('form_submit_success', service);
    };
    if (!repeat) { count(); return; }
    setTimeout(count, 2000);
    window.addEventListener('pagehide', count, {once: true});
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (inFlight || form.hidden) return;
    const invalid = Object.keys(rules).filter(id => !validate(id));
    if (invalid.length) { $(invalid[0]).focus(); track('form_validation_error'); return; }
    if (!validateNotes()) {
      const options = $('request-options');
      if (options) options.open = true;
      status.textContent = notes.validationMessage;
      notes.focus();
      track('form_validation_error');
      return;
    }
    const data = payload(), fingerprint = JSON.stringify(data);
    if (attempt?.fingerprint !== fingerprint) {
      // Only restoration can adopt a saved identity. Once bound, use that key
      // even if another request with identical fields now occupies the draft.
      if (!isFor(reserved, fingerprint) && (identity(readDraft()) === reserved?.key || linkedDraft(reserved?.key))) saveDraft();
      if (!isFor(reserved, fingerprint) || !resume(pendingFor(reserved.key))) {
        const {key, submitted_at} = reserve(fingerprint);
        attempt = {fingerprint, key, data: {...data, submitted_at}, prepareClaim: true};
      }
    }
    saveDraftBeforeSend();
    const current = attempt;
    if (!current.attributed) {
      current.attributed = true;
      try {
        const source = window.PT_REQUEST_ATTRIBUTION?.(current.key, current.restored);
        if (source?.channel) current.data.channel = source.channel;
        if (source?.gclid) current.data.gclid = source.gclid;
      } catch (_) { /* Attribution never blocks a callback or changes its retry key. */ }
    }
    if (!endpoint) {
      status.textContent = 'Online requests are temporarily unavailable. Your details are still here. Please try again or call (239) 397-2048.';
      submit.textContent = 'Retry request';
      track('form_submit_error');
      return;
    }
    inFlight = true;
    // Freeze the submitted snapshot while waiting. Otherwise edits made during
    // a slow response could disappear when the earlier request is acknowledged.
    const hadFormFocus = form.contains(document.activeElement);
    const dialog = form.closest('dialog');
    const controls = [...form.querySelectorAll('input, textarea, select, button')]
      .map(control => ({control, disabled:control.disabled}));
    controls.forEach(({control}) => { control.disabled = true; });
    submit.textContent = 'Sending…';
    form.setAttribute('aria-busy', 'true');
    status.textContent = 'Sending your request. Keep this page open.';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    let awaitingReceipt = false, conflict = false;
    try {
      // Do not re-key a failed or restored draft, or put the proof in the draft.
      if (current.prepareClaim && window.PT_GARAGE) {
        current.prepareClaim = false;
        try {
          current.claim = await window.PT_GARAGE.newClaim();
          current.data.garageClaimHash = current.claim.hash;
        } catch { /* Unsupported Web Crypto still allows ordinary guest intake. */ }
      }
      const body = JSON.stringify(current.data);
      track('form_submit_attempt');
      awaitingReceipt = true;
      form.dispatchEvent(new Event('pt:submit-attempted'));
      const response = await fetch(endpoint, {
        method:'POST', headers:{'Content-Type':'application/json', 'Idempotency-Key':current.key},
        body, credentials:'omit', referrerPolicy:'no-referrer', signal:controller.signal
      });
      conflict = response.status === 409;
      // Do not retain a stale, conflicting copy after another tab cleared it.
      // Its fields remain visible here. Never remove a different pending retry.
      if (conflict && current.provisional) forget(current.key, [retryPrefix + current.slot]);
      if (!response.ok) throw new Error('http_failure');
      const receipt = await response.json();
      if (receipt?.ok !== true || receipt.received !== true || typeof receipt.id !== 'string' || !receipt.id.trim()) throw new Error('unacknowledged');
      awaitingReceipt = false;
      // The intake had this request before this page sent it: another copy or an earlier visit did.
      const repeat = (receipt.duplicate === true || response.status === 200) && !current.unconfirmed;
      confirm(current.data, receipt, repeat ? null : current.claim);
      countReceipt(current.key, repeat, current.data.service);
      attempt = null;
    } catch (_) {
      if (awaitingReceipt) {
        current.unconfirmed = true;
        form.dispatchEvent(new Event('pt:submit-unconfirmed'));
      }
      status.textContent = conflict
        ? 'We could not confirm this copy. Check your other tab for a receipt or call (239) 397-2048 before sending again.'
        : (navigator.onLine === false ? 'You appear to be offline. ' : controller.signal.aborted ? 'This is taking longer than expected. ' : '') +
          'We could not confirm your request. Your details are still here. Retry this request, or call (239) 397-2048.';
      submit.textContent = 'Retry request';
      // A backend error body or thrown exception may contain PII: log a fixed message only.
      console.error('Repair request submission failed.');
      track('form_submit_error');
    } finally {
      clearTimeout(timeout);
      inFlight = false;
      controls.forEach(({control, disabled}) => { control.disabled = disabled; });
      form.removeAttribute('aria-busy');
      if (form.hidden) submit.textContent = 'Send request';
      else if (hadFormFocus && (!dialog || dialog.open) &&
               (document.activeElement === document.body || document.activeElement === dialog ||
                (dialog && document.activeElement === $('request-heading')))) {
        submit.focus();
      }
      // Safari does not focus a tapped button. Skip only if the visitor moved to
      // something that stayed usable during the send, such as the call link.
      const focused = document.activeElement;
      const stayed = !focused || [document.body, dialog, $('request-heading')].includes(focused) ||
        controls.some(({control}) => control === focused);
      if (status.textContent && stayed && (!dialog || dialog.open)) {
        status.scrollIntoView?.({block:'nearest', inline:'nearest'});
      }
    }
  });
  const loadFallback = $('request-load-fallback');
  if (loadFallback && endpoint) {
    form.hidden = false;
    loadFallback.hidden = true;
  }
  // Restore after the readiness check so a draft is only offered on a usable form.
  if (!form.hidden) {
    restoreDraft();
    if (!validateNotes()) status.textContent = notes.validationMessage;
  }
  renderService();
})();

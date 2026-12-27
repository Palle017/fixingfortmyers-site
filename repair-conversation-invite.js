// Public invitation to the private repair conversation. It stays invisible until marketing:true is set in
// customer-conversation-config.js, which happens only after the conversation has been tested live.
(() => {
  'use strict';
  if (window.PT_CUSTOMER_CONVERSATION_CONFIG?.marketing !== true) return;
  for (const slot of document.querySelectorAll('[data-repair-conversation-invite]')) {
    const title = document.createElement('strong');
    title.textContent = 'One private conversation for your repair.';
    slot.replaceChildren(title, 'Message the shop and pick up where you left off. Ask Tony for your link. No account needed.');
    slot.hidden = false;
  }
})();

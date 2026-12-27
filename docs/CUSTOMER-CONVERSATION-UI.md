# Customer conversation page: prepared, inactive

The customer's side of a private repair conversation, contract version 3 (`docs/REPAIR-CONVERSATIONS-V3.md`). As shipped it is closed: `customer-conversation-config.js` is `{enabled:false, endpoint:'', marketing:false}`, the page shows only the repair form link and phone number, and it makes no request.

## Where it runs

`customer-conversation.html`, `.css`, `.js` and `-protocol.js` are the reviewed source. The private API copies them with its own small script and serves them from its own host. On the public website the page always stays closed, even if `enabled` is set, because the script accepts an API only on the page's own host. That keeps customers' messages away from the public site's analytics scripts.

## What the customer sees

1. **The link from Tony** opens "Open your repair conversation" with one button. Nothing is sent before the button is pressed, so link previews and mail scanners change nothing.
2. **The conversation**: vehicle, saved messages, "Message Tony", and an arrow to send. New replies load every 15 seconds while the page is open, and every minute after 10 quiet minutes.
3. **Coming back**: a refresh keeps it open. The same link opens the same messages on another phone or computer.
4. **Close on this device** ends the session in this browser. The messages stay with the shop.

The page says plainly that anyone with the link can read and reply, that the shop does not text when Tony replies, and that a message cannot confirm an appointment.

## Look

It follows the site's Ask Bay One chat: same colors, corners, bubbles, composer and send button. It carries the shop's logo and name instead of Bay One's, because Tony answers here and the page must not suggest that an assistant does. Text is 16px or larger where people type, so iPhones do not zoom, and every control is at least 44px.

## When something goes wrong

| Case | Result |
| --- | --- |
| Connection drops while sending | The message stays on screen, is tried again and is saved once |
| Page reloads with an unsent message | It is kept in that tab and sent under its original id |
| Shop reply crosses a customer message | Both appear, in saved order |
| Link expired, replaced or turned off | Messages leave the screen, unsent words are shown, and the customer is told to call Tony |
| Incomplete link | The page says part of it is missing |
| Two repairs in one browser | Each opens with its own link and its own session |
| Browser storage blocked | Reading and sending still work |

Only unsent text is kept in the tab. The link's key, the session and received messages are never stored by the script.

## What changed from version 2

The seven-question guide, the lead creation, the bearer key in tab storage and the Copy private return link button are gone. New repairs start with the ordinary form. Unsent-message recovery, receipts, plain-text display and reading from the last seen message are kept.

## Check it

```
npm ci
node --test tools/customer-conversation-protocol.test.mjs tools/customer-conversation-ui.test.mjs
node tools/preview-customer-conversations.mjs --port=18947
```

The preview runs on this computer only, with synthetic messages in memory. Open the link it prints in Chrome, Edge or Firefox. Safari refuses secure cookies on `http://localhost`, so test Safari on staging.

**Still to do in real browsers:** iPhone Safari, Android Chrome, the on-screen keyboard, VoiceOver or TalkBack, and link previews in the texting app Tony uses. The automated checks use a simulated browser.

## Before it is switched on

The release order and rollback are in the contract. Update the privacy policy first. Suggested wording for the shop to review:

> **Private repair conversations.** If Tony sends you a private link, messages you write there are saved with your repair request and read by our repair team. Anyone who has the link can read and reply until it expires or we turn it off. We use one essential cookie to keep the conversation open in your browser. These messages do not enroll you in text messaging or confirm a visit. Contact us to have a conversation removed.

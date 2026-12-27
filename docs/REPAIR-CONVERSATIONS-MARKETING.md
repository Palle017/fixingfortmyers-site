# Private repair conversations: customer-facing copy, switched off

Nothing here is visible. The invitation appears on `/request-a-repair` only when `customer-conversation-config.js` has `marketing:true`. As shipped that switch is missing or false, and the words are not in the page source.

## Website invitation

Approved line:

> **One private conversation for your repair.** Message the shop and pick up where you left off.

Added after it, because the page would otherwise not say how to start:

> Ask Tony for your link. No account needed.

There is no button. A private conversation opens only from the link Tony sends.

## Ready for later, not published anywhere

**Text Tony can paste with the link** (he sends it himself):

> Hi, it's Tony at Perfect Timing. Here's your private link for messages about your repair. Keep it to yourself, since anyone with it can read them: [link]

**On the phone:**

> I'll text you a private link. You can message me there about this repair, and it keeps everything in one place.

**Social or Google post:**

> One private conversation for your repair. Message us and pick up where you left off. No account needed.

## Do not claim

- An instant or guaranteed reply, or that Tony is always online. He answers when he can.
- That customers are notified. No text or email is sent when Tony replies.
- That a message books, confirms or changes an appointment. Tony confirms by phone.
- That only the customer can read it. Anyone who has the link can.
- That it is encrypted end to end, or that it is an AI chat.

## Before the switch goes on

1. The conversation is live in production.
2. A real iPhone and a real Android phone have each opened a link, sent a message, received Tony's reply, been refreshed and reopened the link in another browser.
3. Turning a link off closed both phones.
4. The privacy policy covers these messages.
5. Raj approves the words above.

Then set `marketing:true` in its own reviewed pull request. Leave `enabled` and `endpoint` alone: the conversation runs on the private API's host, never on this website.

To add it to the homepage later, place `<p class="request-oil-offer" data-repair-conversation-invite hidden></p>` under the form note and load the same two scripts. It is left out now because open pull requests are changing that page.

**Turn it off:** set `marketing:false`. Do this first whenever the conversation itself is switched off.

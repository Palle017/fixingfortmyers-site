# Private repair conversations: contract version 3

Prepared source only. Everything is off, nothing is deployed, and no migration has run.

Each repair inquiry gets one private, saved conversation. Tony makes a link on the repair card, copies it and sends it to the customer himself. The customer opens it without an account, reads and replies, and gets the same history back on any phone or computer. Tony reads and replies from the card.

Machine-readable limits, routes and refusal codes: [`contracts/repair-conversations-v3.json`](contracts/repair-conversations-v3.json).

## What replaces version 2, and why

Version 2 ([CUSTOMER-CONVERSATIONS.md](CUSTOMER-CONVERSATIONS.md), PRs #163 to #165) was never switched on. Version 3 builds on it.

| | Version 2 | Version 3 |
| --- | --- | --- |
| Start | The page asks seven questions and creates a lead | The conversation attaches to an inquiry that already exists. The page can never create a lead |
| Which inquiries | Website only | Website, Beside and Zoho cards, by their permanent source id |
| Access after opening | 43-character key kept in tab storage and sent as a bearer header | Key swapped once for an HttpOnly cookie. No script can read either |
| New browser | Needed the customer to save the link from inside the page | The same link opens the same history |
| Where the page runs | The public website, calling another host | The API's own host |
| Links per inquiry | One, made by the customer's browser | One at a time, made by the server when Tony asks. New link and Turn off are on the card |

Kept from version 2: durable append-only messages, one operation id per send, saved receipts, plain-text display, a separate service credential, no paid model, and no appointment or text-permission controls.

Version 2's routes and tables are not reused. Version 3 uses `/repair-conversation`, `/repair-conversations/`, `/private/repair-conversations/` and `rc_*` tables, so the two cannot collide if a private branch still holds the older package. Release only one of them.

## Why the customer page is not on the public website

The public pages load analytics scripts. A page on the same host shares its powers with them: any of those scripts could use a customer's session. Browsers such as Safari also refuse a cookie from an unrelated API host. So the API serves its own copy of the page, with nothing else on that host, and refuses every call from the public website.

`customer-conversation.html` in this repository stays the reviewed source of that page. On the public website it is only a closed notice with the form and phone number.

A subdomain such as `chat.fixingfortmyers.com` is the natural address. Setting it up is Raj's decision and an account step. Without it the page still works on the API's existing HTTPS host.

## How access works

1. **Link.** The server makes a 256-bit random key and returns `…/repair-conversation#k=<key>` once. The database keeps only its SHA-256. The part after `#` is never sent to a server by a browser, so it stays out of request logs, referrers and analytics.
2. **Opening.** Loading the page changes nothing. Link previews and mail scanners can fetch it freely. The customer presses **Open conversation**, the page removes the key from the address and sends it in one POST.
3. **Session.** The answer sets `__Host-pt_rc_<id>`: `Secure`, `HttpOnly`, `SameSite=Strict`, this host only, 30 days at most and never longer than the link. The database keeps only its hash. Each conversation has its own cookie, checked against its own id on every call.
4. **Ending.** Links last 90 days unless Tony turns them off or makes a new one. Either closes every browser that used the old link, at once. **Close on this device** ends one browser's session.

An unknown, expired, replaced or turned-off link gives the same answer, so nobody can learn which it was.

## Protections

| Risk | What stops it |
| --- | --- |
| One customer reaching another's conversation | Session, link and conversation must match inside the same database statement that reads or writes |
| Another site sending as the customer | Exact origin, `Sec-Fetch-Site`, a custom header, JSON only, `SameSite=Strict` and a per-session CSRF value. There is no CORS: preflights are refused |
| A turned-off link used at the same moment | The insert itself checks the link again |
| Double sends, retries, two tabs | One operation id per message. A repeat returns the first receipt. Changed text under the same id is refused |
| Lost order | Order is assigned by the database in the insert, with no gaps |
| Script or markup in a message | Stored as typed, shown as text only, addresses are not clickable, strict content policy, no framing |
| Guessing and flooding | Limits per address for wrong links, per session, per conversation and per staff member. Wrong guesses never lock out a customer with a good link. Addresses are stored only as a keyed hash |
| A browser reaching the private routes | Dedicated service credential, and any request with an `Origin` or cookie is refused |
| Leaks through errors or logs | Fixed words only. No message, name, key or database error |

## Rules for the Owner Desk

- Its server holds the credential, uses the existing sign-in and allowlist, looks the card up itself, and sends only the card's source id, the vehicle and the reply. Staff notes, stages, quotes, parts and phone numbers stay where they are.
- The browser never supplies a staff id, a source id or a conversation id.
- Opening the conversation on screen marks those messages read. A hidden tab does not.
- The full link shows once, right after it is made. Later the card shows whether it is on, when it expires and when it was last opened.

## What it does not do

No text, email or push goes to anyone: Tony sends the link, the customer checks back, and Tony sees an unread count on the card. It does not confirm appointments ([BOOKING-CONTRACT-V1.md](BOOKING-CONTRACT-V1.md) still rules), prove who is typing, accept photos, or change lead intake, guest forms, quotes or Beside. Anyone who has the link can read and reply until it is turned off.

## Data

The migration only creates tables: `rc_conversations`, `rc_links`, `rc_sessions`, `rc_messages`, `rc_rate_limits`, `rc_audit`. It changes no existing table. Saved messages cannot be edited. They are kept until an operator erases one conversation on purpose. Expired sessions and counters are removed as links are opened. A retention period is still Raj's and Tony's decision.

## Settings

All on the private API. Missing or unsafe values keep the feature closed.

| Name | Value |
| --- | --- |
| `REPAIR_CONVERSATIONS_ENABLED` | Exactly `true` to switch on. Default off |
| `CONVERSATION_PAGE_URL` | The page's full HTTPS address, ending in `/repair-conversation` |
| `CONVERSATION_OWNER_SERVICE_TOKEN` | New random secret, 43 characters or more, used for nothing else |
| `CONVERSATION_RATE_SALT` | New random secret, 32 characters or more |
| `CONVERSATION_LINK_DAYS` | Optional, 1 to 180. Default 90 |
| `CONVERSATION_DEDICATED_HOST` | `true` when the page has its own hostname. That host then serves nothing else |

The Owner Desk needs the same service secret, the API's HTTPS origin and its own flag, all on its server.

## Release order

1. This contract.
2. The customer page.
3. The private API patch, reconciled with the current private source, flag off. Then the additive migration on a synthetic staging database.
4. The private Owner Desk patch, flag off.
5. Staging with synthetic data: real phone, real browser, real sign-in, link previews from the texting app Tony uses.
6. Raj's approval to switch on in production. Then one real, consenting conversation.
7. Only then the public invitation.

## Rollback

Set `REPAIR_CONVERSATIONS_ENABLED` to anything but `true`. Every route disappears at once, lead intake is untouched and all messages stay saved. Turn off the Owner Desk flag and the public invitation as well. Changing the service secret cuts the Owner Desk's access immediately. Removing the tables deletes conversations permanently and is never part of a normal rollback.

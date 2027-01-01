# Owner Desk Conversation button: private review gate

Prepared source, switched off and not deployed. This record tracks a private Owner Desk patch, as earlier releases did. No private source, customer record or credential is in this repository. It depends on the version 3 contract and the conversation API patch.

| Item | Evidence |
| --- | --- |
| Patch | `0001-Add-the-repair-conversation-window-switched-off.patch` |
| SHA-256 | `a33fd212b49d337a7c51116ea7a1338415815172cfa2bf4f00c25d90d5ee0fc7` |
| Base | None. The private source was not available, so the patch adds new files only and applies on any revision |
| Replaces | The October 23 conversation panel in `OWNER-DESK-CONVERSATIONS-RELEASE-20261023.md`, if it was merged. Show only one |

## What Tony gets

- A **Conversation** button on each repair card, with "2 new" when the customer has written.
- A window to read and reply. Messages count as read once they are on screen.
- **Create link**, **Copy link**, **New link** and **Turn off**. The last two ask first. The full link shows once, right after it is made.
- Plain words about reach: nothing is sent from here, so Tony texts the link himself, and a reply waits until the customer opens the link.

It works for website, Beside and Zoho cards, matched only by their permanent source id. Notes, stages, quotes, parts, Junk, card order, source sync and the Beside workflow are not touched. The Owner Desk stores nothing new and needs no migration.

## Checked with synthetic data only

| Check | Result |
| --- | --- |
| Server handler and window tests, Node 24 | 26 passed |
| Strict TypeScript | Passed |
| Accessibility rules on the button and open window | No violations. Colors were not part of this check |
| Whole journey with the real API module and customer page | 6 passed |

They cover: flag off, people outside the allowlist, forged staff, card, source or conversation ids, other sites and subdomains, unsafe API addresses, redirects, leaks in errors, staff notes never sent, lost answers without double sends, hidden tabs, stored markup and switching cards.

## Not checked

- The real Owner Desk source, its sign-in, card fields, styles, build and route layout. The wiring in the integration guide has to be fitted to them.
- A real browser or phone, and a signed-in dashboard.
- An independent human review. The author reviewed this code.

## Gates

1. The conversation API is reviewed and running on synthetic staging.
2. Fit the wiring to the current source, then run its full tests, type check and build.
3. Test signed in as Tony on a phone, and once as someone outside the allowlist.
4. Raj approves the production switch. Record the deployed version and results here.

Rollback: set `OWNER_CONVERSATIONS_ENABLED=false`. The button disappears and no request is made.

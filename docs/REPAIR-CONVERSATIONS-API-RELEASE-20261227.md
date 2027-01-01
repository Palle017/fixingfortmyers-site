# Repair conversations API: private review gate

Prepared source, switched off. Not deployed, no migration run, no secret created. This record tracks a private patch under the same process as earlier Cloud Intake and Owner Desk releases, because backend source stays out of this public repository. It depends on [the version 3 contract](REPAIR-CONVERSATIONS-V3.md).

| Item | Evidence |
| --- | --- |
| Patch | `0001-Add-private-repair-conversations-switched-off.patch` |
| SHA-256 | `fba22df636c928b82f51bdb948dd7ff37f190b1387e1d099e55076a905dcbbb9` |
| Base | None. The private source was not available, so the patch adds new files only and applies on any revision |
| Customer page inside | Public commit `7cdb3f6064ce7940633e693de7d0267bec379d0b`. Refresh it after that pull request merges |
| Handed over | In the private review package, not attached here |

## What it adds

A self-contained module, one migration file kept outside every migrations folder, the served customer page, tests and an integration guide. Mounting it takes one import and one line in the existing Worker. With the flag off it answers nothing.

## Checked with synthetic data only

| Check | Result |
| --- | --- |
| Module tests on SQLite, Node 24 | 54 passed, 1 skipped because it needs Cloudflare's runtime |
| The same tests on Cloudflare's local D1, plus the module inside Cloudflare's local runtime | 47 passed, 8 skipped because they need SQLite files or many fast steps |
| Whole journey with the real customer page and Owner Desk parts | 6 passed |
| Deliberate mistakes put into the code of all three parts | 49 of 50 caught by a test. The other is covered by a second check in the same request |

They cover: one conversation per inquiry, hashed keys, expiry, replacement and turning off, isolation between customers in every route, scanners and previews, cross-site requests, refused preflights, stored markup, simultaneous and repeated sends, four connections racing on one database, paging, unread counts, limits, oversized and broken requests, database failure, six random runs against a model, and leads left unchanged.

A review of the design against attack changed three things: the page moved off the public website's host, wrong guesses from one address can no longer lock out a customer with a good link, and an optional setting keeps uploaded files off the conversation host.

## Not checked

- The real Cloud Intake source, its binding names, its migration journal and anything it serves on the same host.
- A deployed Worker, hosted D1, a custom hostname, or whether the host passes the visitor's address in `CF-Connecting-IP`.
- Whether the private October version 2 package was merged or deployed.
- An independent human review. The author reviewed this code.

## Gates

1. Review the patch and reconcile it with the deployed source and live migration journal.
2. Synthetic staging with the flag off, then on. Follow the checks in the integration guide.
3. Raj approves creating the two new secrets, the hostname and the production switch, each separately.
4. Record the deployed version and results here.

Rollback: set `REPAIR_CONVERSATIONS_ENABLED=false`. Leads, conversations and every other route stay as they are.

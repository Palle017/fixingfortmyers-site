# Site agent instructions — Perfect Timing Auto Repair

## Hard rules
- No shop, mobile, pickup, by appointment or 24/7 wording in Google-facing text only: `<title>`, meta description, og/twitter tags and JSON-LD (including hours data). Visible page text is fine. "Pickups" meaning pickup trucks and BBB's own URL category are allowed.
- Never publish a street address anywhere in the repo or site, docs and tests included. Use `tools/private-address.mjs` for checks.
- Don't edit or remove the penguin-ac ad.
- No automatic junk or spam filtering of leads. Google review requests go out only when Tony presses the button.
- Never commit keys, passwords or tokens.
- Every change goes through a PR with CI build and verify passing. Lead Mechanic reviews and merges; authors never merge their own.
- Freeze until Dec 7, 2026: no edits to the homepage H1, title, meta or intro (re-rank watch after PR #252), so ranking changes can be attributed.

## Owner stop instruction — October 20, 2026
Tony authorized removal of all remaining Bay One traces from the public website and instructed this assistant not to touch FixingFortMyers.com afterward. Completing and verifying that removal is the final authorized site change. Do not initiate further website edits or deployments without a new explicit instruction from Tony. This supersedes earlier open-ended authorizations for this assistant to continue website work.

**Scope clarification (Raj, IT owner of FixingFortMyers.com and this repo — October 21, 2026):** Tony's stop instruction above applies to Tony's own assistants. Raj's agents (Lead Mechanic, fixingphotos, Grok Bot, Openclaw, Claude) continue working under Raj's authority. All of their changes still go through pull requests, and Lead Mechanic reviews and merges them.

These instructions apply to every AI coding agent and human developer equally. The work is AI-vendor agnostic (owner decision 2026-10-17): no step may depend on one vendor's chat, connector, memory or quota, and any agent may pick up the runbook.

This is a **PUBLIC static GitHub Pages repository**, not the secret-bearing Cloud Intake or Owner Dashboard deployment. Preserve all live intake endpoints, customer receipts, email/SMS consent, idempotent retries, other active business projects, and existing LIQUI MOLY offer.

## Booking scope is locked by the owner
Read `docs/BOOKING-CONTRACT-V1.md` before any calendar, booking, request form, Bay One, Owner Dashboard or customer-scheduling change. The 24/7 **penciled in → call Tony → verbally confirmed** workflow is approved; do not replace it with a fixed-hours scheduler, Calendly, Square, Google Appointment Schedule, duplicate form, automatic quote/charge, or AI-led approval.

Read `docs/BOOKING-ROLLOUT-RUNBOOK.md` for execution order and `docs/BOOKING-RELEASE-STATUS.md` for actual completed/pending evidence.

## Technical guardrails
- The static site must not contain Google Calendar OAuth tokens, service account JSON, private operator secrets, customer records or Site backend source.
- Use a clean isolated git worktree. The user's old Windows checkout has unrelated uncommitted work; do not reset it or overwrite other branches.
- Build/test on Node 24: `npm ci`; `npm test`. The CSS builder `npm run build:styles` can rewrite unrelated HTML/bundles; stage only the needed and existing output assets, verify all referenced asset paths exist before PR and again in GitHub Actions.
- New backend writes require the real Google authorization and exact Site/D1 deployment; mocked tests do not establish production function. Preserve lead before tentative event, no confirmed appointment unless Tony actually verbally confirmed.
- Do not send real customer messages, invoices, call providers, create calendar events, switch paid tiers, or mutate production D1 without an owner-approved specific test/deploy process.
- Record exact receipts/commits/remaining gates; never claim a background job succeeded without independent readback. Preserve existing customer data.

## Finish your git work

Before you end a task: commit your work to a branch, check it for secrets, push it, and open a PR. Never leave uncommitted files. Before you start a task, finish or report any open branch on the same topic. Keep one branch per task.

_Source: wording proposed by Claude and approved by Raj on 2026-12-22 with "Yes go aheaf" (project message cmsg_01Y8RZH6or2qdQPGDYnQwFCuHKsi2mSK28XGZnK2iu7JF7)._

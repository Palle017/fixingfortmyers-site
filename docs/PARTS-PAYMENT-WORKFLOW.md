# Parts prepayment and website intake

## Release status · December 29, 2026

This change adds a public regression check and records how the website hands off to Owner Desk. It makes no customer-facing change. Private app deployment, provider testing and payment activation remain pending. Keep server source, configuration, customer records, invoice links and the detailed operations runbook in the private project.

## Integration contract

1. Preserve the existing website receipt, repair ID, guest and account paths. Keep phone and text imports tied to their original records. A form, chat, call or account visit cannot authorize an invoice.
2. A parts refresh can update recommendations for review. It cannot send a message, initiate payment or change a previously approved quote.
3. Tony reviews the itemized selling prices, quantities, tax and shipping in the private repair card. Only his explicit approval can start the parts invoice and consented delivery. Keep labor separate.
4. Use one Zoho invoice with its own Stripe gateway. Customer delivery uses the verified invoice link. A page view, redirect or payment button click cannot mark the invoice paid.
5. Verify the amount and payment against both providers before notifying Tony to order. Preserve the [booking contract](BOOKING-CONTRACT-V1.md) throughout. Payment never confirms an appointment.
6. Contact preferences must be current. Preserve opt-outs, avoid duplicate messages, and leave WhatsApp off.

## Verification and release

Run `node --test tools/parts-payment-boundary.test.mjs` from the repository root or use `npm test`. The check scans root browser scripts for direct billing dependencies. It cannot prove server authorization, production configuration or actual delivery.

Before enabling the private feature, require an independent review, a fictional customer on controlled channels, verified test-mode payment, duplicate and refund checks, and an authorized release. Record the private release and rollback evidence separately. Publishing the static site neither installs the workflow nor migrates a database.

## Rollback

Reverting this documentation and test has no payment effect. If the private workflow needs to stop, suspend new approvals and delivery in the private application, preserve reconciliation and duplicate protection, and reconcile outstanding invoices before resuming.

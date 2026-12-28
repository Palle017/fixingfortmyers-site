# Website measurement setup

The custom intake counter and Google Analytics are separate systems. A populated
`dataLayer` in the browser does **not** prove that Google received anything.

## Current configuration

- `contact-config.js` must run before `site.js` on every measured page. Both can
  use `defer` in that order. Existing preview hosts do not send analytics.
- `ga4MeasurementId` is `G-0PR5LCGYF9` on the production domain only. The owner’s
  existing fixingfortmyers.com web stream was verified in the business Google
  account on October 21, 2026 (property `555288685`, stream `15820110182`).
  Preview hosts remain blank. This verified configuration is not proof of
  processed Google events; read back collection in the actual property.
- Custom events use the existing configured intake endpoint and unchanged
  `{event, event_id, page, source}` body. The live cloud implementation is not
  in this checkout, so its page/source allowlists were **not** expanded.
- The receiver retains `/`, `/module-programming-fort-myers`,
  `/repair-guide-ecu-tcm-programming`, `/parts`, legacy `/parts-quote`, and
  `/other` buckets. These remain coarse even though all pages can now call it.
- GA4/local diagnostics use the exact canonical path of each known content
  page. Unknown paths become `/other`; queries, fragments, raw referrers and
  customer text are excluded. Keep the explicit page allowlist current when
  adding a page.
- Anonymous acquisition uses one allowlisted category in tab-scoped
  `sessionStorage` (`pt-metric-source-v1`). Internal navigation and a missing
  referrer preserve it; a new explicit campaign or external arrival replaces
  it. There is no custom visitor ID or persistent local-storage identifier.
- Saved callback attribution is separate. Both request forms send a fixed
  `channel` along with the first private submission. The original request key
  and the customer's fields still identify a retry. An unknown campaign is
  `other`. Anonymous metrics and GA4 retain the broad `google` category.

## Tracking a callback to a campaign

| Incoming link | Saved channel |
| --- | --- |
| `?utm_source=google&utm_medium=organic&utm_campaign=gbp` | `gbp` |
| Ordinary Google Search referrer or `?utm_source=google&utm_medium=organic` | `google_organic` |
| `?utm_source=google&utm_medium=cpc&utm_content=rebuild` | `google_ads_rebuild` |
| Recognized Google ad without an approved group | `google_ads` |

Use a fixed `utm_content` for each Google Ads group. Allowed values are
`engine`, `rebuild`, `replacement`, `programming`, `cooling` and `walnut`.
A recognized `utm_campaign` is also accepted when content has no matching group.
Campaign tags and referrers are attribution signals, not verified ad spend or
customer identity. A new external source replaces the previous tab attribution.

The browser removes `gclid` from the displayed URL before loading GA4 and
Ahrefs. A validated Google click ID may accompany the private callback.
It stays out of the persistent draft, usage reports and the dashboard handoff.
No conversion upload is performed. A restored retry without the original tab
source keeps the same request key and omits uncertain attribution.

## Finish GA4 in the owner's account

1. Keep the verified GA4 web stream's measurement ID in the production branch
   of `contact-config.js` only. Do not replace it with a new property or stream.
2. Disable Enhanced Measurement's automatic form tracking, outbound link/site
   search measurement, and history-based pageviews for this stream. This site
   deliberately sends bounded events and sanitized manual pageviews; automatic
   events could duplicate them or collect URL/link values outside that contract.
   Confirm any existing tag-manager containers do not add a second tag.
3. Keep the site's privacy disclosure accurate for the measurement actually
   enabled. `privacy-policy.html` separately describes Google Analytics cookies
   and the existing custom counters; customer repair contents are excluded.
4. Mark `form_submit_success` as the repair-request key event. It fires only
   after the intake returns a positive saved receipt, not when a user opens the
   form, presses Send, or opens an unsent SMS/email draft. Do not also count a
   thank-you page view as another conversion for the same request.
   Open copies of the form in one browser count the same saved receipt once. This
   is still a browser count: a closed page or a blocked tag can change it. Use the
   saved repair requests in Owner Desk as the exact number. Receipt IDs are never
   included in an analytics event. `phone_click`
   remains a separate interaction and does not establish an answered call.
5. In Traffic acquisition, compare Session source / medium and Session campaign.
   On a new tagged or external arrival, the site sets native campaign fields
   before the first Google hit. Google Search maps to google / organic, tagged
   profile links to google / organic with campaign gbp, and recognized Google
   Ads to google / cpc with campaign google_ads. Untagged Google links alone
   cannot reliably separate Maps, Search and the business profile. Other
   referrals use fixed source categories. No raw URLs, click IDs or arbitrary
   campaign text are passed to analytics. Internal navigation keeps the saved
   form channel without starting another campaign. Direct means no usable
   signal. This change cannot recover attribution missing from old sessions.
   For saved requests use the Owner Desk breakdown, which retains the last
   recognized source in the tab. Blocked analytics and abandoned forms make
   a count of sessions different from a count of saved requests. The optional
   event-scoped dimension `lead_source` provides a coarser category.
6. Validate one owner-authorized test request in Realtime/DebugView and the
   actual intake, then confirm only one key event. Also check phone/text clicks
   separately; a click does not prove a completed call or sent message.
   Keep test/debug events identifiable and do not present them as customer work.
   A loaded tag or a network response alone is not proof that GA4 processed an
   event. Verify receipt in the owner's actual property.

Success stays in the existing receipt view so selected uploads finish and
customers can add another photo. There is no redirect to `/request-received`.
That page remains useful for viewing a stored receipt, not as proof that an
unconfirmed submission was received. No receipt ID or customer data enters an
analytics event.

## Runtime diagnosis

Read `window.PT_ANALYTICS_STATUS` in the browser console. It contains only fixed
public categories:

- `ga4: not_configured` / `invalid_id`: Google collection is not enabled.
- `ga4: preview_disabled`: this host is intentionally not measured.
- `ga4: loading`, `tag_loaded_unverified`, or `tag_load_failed`: script state;
  even a loaded script still requires Google-account confirmation of receipt.
- `customMetrics: configured_unverified`: an endpoint is configured, not a
  claim that its server accepted or stored events.
- `page`, `receiverPage`, `source`: the safe values selected for this page.

The custom endpoint retries a failed event once with the same event ID. Its
availability and schema must be verified by the cloud deployment owner before
claiming successful collection. To get exact-page custom counters, update and
test both the cloud allowlist/storage and this client in a coordinated release.

## Verification performed locally

The analytics and attribution tests use mocked HTTP only. They cover source
continuity, different www/non-www navigation, blocked storage, path and parameter
privacy, a legitimate blank GA4 configuration, manual pageview behavior, receipt
acknowledgment, and separation of lead-channel data from anonymous analytics.
Repair and dialog regression tests preserve submission and in-place receipt flows.

Google's manual pageview guidance:
https://developers.google.com/analytics/devguides/collection/ga4/views

Google's configuration reference:
https://developers.google.com/analytics/devguides/collection/ga4/reference/config

## Calls by service page (added 2026-10-30)
`phone_click`, `text_click`, `email_click` and `request_form_click` now carry `page_service`, a fixed key from the page path (`engine`, `transmission`, `diesel`, `ac`, … or `none`). No visitor data is included.
1. In GA4 Admin → Custom definitions, add the event-scoped dimension `page_service`.
2. Mark `phone_click` as a key event next to `form_submit_success`. Calls are the main conversion on mobile.
3. Owner-only: set the Google Business Profile website link to `https://fixingfortmyers.com/?utm_source=google&utm_medium=organic&utm_campaign=gbp` so profile visits split from regular search.

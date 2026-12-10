# Tracking & conversions

Three layers, all consent-aware:

1. **First-party funnel analytics** (always on, privacy-friendly) — powers the admin dashboard. No cookies, no IP addresses; an anonymous per-tab session ID in `sessionStorage` links page views to form starts. Stored in `tracking_events`.
2. **Browser tags** — GA4 (`gtag.js`), Google Tag Manager and the Meta Pixel. Loaded **only after** the visitor accepts the matching cookie category. Google Consent Mode v2 defaults are set to *denied* before anything loads.
3. **Server-side conversions** — Meta Conversions API and GA4 Measurement Protocol, sent only if configured **and** the visitor consented to that category (the identifiers used — `_fbp`, `_fbc`, `_ga` client ID — are only stored when consent was given).

## Funnel stages (dashboard)

| # | Stage | Event | Recorded by |
|---|---|---|---|
| 1 | Landing page views | `landing_view` | browser beacon |
| 2 | Lead form starts | `lead_form_start` | browser beacon (first focus) |
| 3 | Leads captured | `lead_submit` | server (once per lead) |
| 4 | Framework downloads | `lead_magnet_download` | server (download endpoint) |
| 5 | Application page visits | `application_page_view` | browser beacon |
| 6 | Application form starts | `application_start` | browser beacon |
| 7 | Applications submitted | `application_submit` | server |
| 8 | Qualified applications | `qualified_application` | server (rules or manual) |
| 9 | Booking interactions | `booking_click` | browser beacon |
| 10 | Calls booked | `booking_complete` | server (embed verification / webhook / manual) |
| 11 | Calls completed | `call_completed` | server (admin marks session completed) |
| 12 | Clients converted | `sale` | server (pipeline → Won) |

Supporting events: `thankyou_view`, `cta_click` (with a label per CTA), `lead_magnet_click`, `application_step`, `booking_page_view`, `confirmation_view`, `booking_canceled`.

Server events use a `dedupe_key`, so each conversion is counted exactly once even if a page is reloaded or a webhook is retried.

## Platform mapping

| Funnel event | GA4 (gtag / GTM `dataLayer`) | Meta |
|---|---|---|
| Lead | `generate_lead` | `Lead` |
| Application submitted | `application_submit` | `SubmitApplication` |
| Qualified (server only) | `qualify_lead` | `QualifiedApplication` (custom) |
| Booked | `booking_complete` | `Schedule` |
| Client won (server only) | `purchase` (value, EUR) | `Purchase` (value, EUR) |
| Application page view | `view_application_page` | `ViewContent` |
| Form/booking interactions | `form_start`, `application_start`, `booking_click`, `file_download` | `ApplicationStart`, `BookingClick` (custom) |

Every event is also pushed to `dataLayer` as `sk_<event>` with `sk_event_id`, so GTM users can build their own tags without code changes. If GTM fires GA4, leave the GA4 ID empty in the admin to avoid double counting.

## No duplicate conversions

- The **thank-you page** emits the browser `Lead` conversion only on the first render for that lead (`leads.conversion_rendered_at`); refreshes and re-visits don’t re-fire.
- Browser and server share one **event ID** per conversion — `lead_<lead id>`, `app_<application id>`, `booking_<booking id>`, `qualified_<application id>`, `sale_<application id>` — so Meta de-duplicates Pixel + CAPI and GA4 de-duplicates by `transaction_id` for purchases.
- Server deliveries are recorded in `conversion_deliveries` with a unique `(destination, event_id)`; each conversion is sent at most once per platform.
- The browser only marks a conversion as fired once a tag is actually loaded *and* consented.

## UTM & attribution

UTM parameters and the referrer are captured on landing (kept in `sessionStorage`), stored on the lead and on the application, and the application links in the nurture emails carry `utm_source=email&utm_medium=nurture&utm_campaign=30k-client-ecosystem`. The application page links include a signed `ref` token so an applicant is matched to their original lead even on another device.

## Testing

- GA4: Admin → DebugView (install the *Google Analytics Debugger* extension).
- Meta: Events Manager → *Test events* — set the test event code in Integrations, then remove it.
- Dashboard: Admin → Funnel analytics shows first-party events immediately and the delivery status of server-side conversions.

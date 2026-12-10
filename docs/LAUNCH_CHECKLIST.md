# Launch checklist

The funnel works end-to-end out of the box, but some things can only come from Sofia. Nothing below has been invented; each item shows a clearly-labelled placeholder (or is hidden) until it is provided. The **Overview** page in the admin tracks most of these automatically.

## 1. Assets Sofia must supply

| Item | Where | Until then |
|---|---|---|
| **The €30K Client Ecosystem PDF** | Admin → Funnel content → Media & lead magnet → *Upload PDF* (tick “Make active”) | Leads download a one-page PDF marked **PLACEHOLDER** |
| **Hero portrait** (warm, authentic, ≥1200×1500) | Media → upload, then Funnel content → Landing → Hero → image | Labelled placeholder frame |
| Application page portrait, About/authority portrait, book cover, social share images (1200×630) | Media, then the matching image fields | Labelled placeholders |
| **Testimonials** — real words, written approval | Funnel content → Testimonials (tick *verified*, then *published*) | “Testimonial placeholder” cards (or hidden, see step 4) |

## 2. Facts Sofia must confirm

- [ ] **Jo’s case study.** Seeded from the brief: ≈€10K/month starting point, flagship offer €6K → €15K, €85K collected in under 90 days, shown with a “results are not typical” disclaimer. Confirm Jo’s written permission to publish (and whether to use the full name), then record it in *Approval record*. Add the actual strategic changes (left blank on purpose). Untick *Published* if approval is pending.
- [ ] **Credentials** (BSc Psychology, Master’s in Executive Coaching, MBA, former Head of HR at a tech company in Amsterdam, international speaker, author of *The Freedom Office*) — check wording in Funnel content → About Sofia.
- [ ] **Programme details** — name, investment, duration, deliverables, terms in Funnel content → Application page → *Programme*. Empty fields are not shown. Leave the section off until ready.
- [ ] Read every email in Admin → Email automation and adjust the voice. Send yourself a test of each.

## 3. Accounts & integrations

- [ ] **Email delivery** — Postmark (recommended), Resend or SMTP. Authenticate the sending domain (SPF, DKIM, DMARC). See [INTEGRATIONS.md](INTEGRATIONS.md#1-email-delivery).
- [ ] **Sender** — from name/address, reply-to, and the address for internal notifications (Settings → Sender).
- [ ] **Calendly** — a private “Strategy session” event type, the link, a personal access token and the webhook (button in Integrations). Or another scheduler via *external link*.
- [ ] **Analytics** — GA4 and/or GTM, Meta Pixel; optional Conversions API. See [TRACKING.md](TRACKING.md).
- [ ] Optional: email platform sync (Mailchimp, Brevo, Kit or a webhook), Cloudflare Turnstile.

## 4. Legal & compliance

- [ ] Settings → Privacy: legal entity, registered address, privacy contact email, retention periods, policy date.
- [ ] **Have the privacy policy reviewed** by a qualified adviser (the page is a structured template).
- [ ] Settings → Brand: business postal address (shown in marketing email footers — required in many countries).
- [ ] Decide on the opt-in format (separate checkboxes recommended for the EU).
- [ ] Settings → Display: turn **off** placeholders so any asset still missing is hidden instead of labelled.

## 5. Qualification

- [ ] Settings → Qualification: choose which revenue bands / readiness answers qualify, which are flagged for review. By default nobody is rejected automatically.
- [ ] Settings → Application options: adjust the answer choices if needed.

## 6. Final checks

- [ ] Submit the lead form with a real address → receive the framework email → download works → nurture emails appear in the queue.
- [ ] Apply with a test application → qualification as expected → book a test slot → confirmation + internal notification emails arrive → booking appears in the admin. Cancel the test booking in Calendly → status updates.
- [ ] Unsubscribe link in a nurture email works.
- [ ] GA4 DebugView / Meta Events Manager *Test events* show the conversions once (not twice).
- [ ] Delete sample data (if any) on the Overview page.
- [ ] Remove `ADMIN_BOOTSTRAP_PASSWORD` from the environment; confirm backups are running.

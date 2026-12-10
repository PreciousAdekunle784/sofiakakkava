# Integrations

Every integration is configured in **Admin → Integrations** (owner/admin roles). Secrets entered there are encrypted at rest (AES-256-GCM) and only ever shown masked. Equivalent environment variables (see [ENVIRONMENT.md](ENVIRONMENT.md)) take precedence.

## 1. Email delivery

Choose one provider. Until then the provider is **log**: emails are queued and recorded but **not delivered** (the thank-you page still provides the download).

| Provider | Setup |
|---|---|
| **Postmark** (recommended for deliverability) | Create a server → copy the *Server API token*. Verify your sender signature/domain. If your account separates streams, set `POSTMARK_MESSAGE_STREAM` to a broadcast stream for marketing. |
| **Resend** | Create an API key, verify the domain. |
| **SMTP** | Host, port (587 STARTTLS or 465 with `SMTP_SECURE=true`), user, password. Google Workspace needs an app password. |

Then:

1. Settings → Sender: *From address* on the verified domain, reply-to, notification address.
2. Authenticate the domain: SPF, DKIM (from the provider) and a DMARC record.
3. Integrations → *Send test email*.
4. **Bounces & complaints:** set an *email webhook secret*, then in Postmark (Webhooks → Bounce + Spam complaint) or Resend (Webhooks → `email.bounced`, `email.complained`) add  
   `https://YOUR-DOMAIN/webhooks/email?key=YOUR_SECRET`  
   Bounced/complaining addresses are suppressed automatically (and in the email platform, if connected).

### How sending works

- Every email is written to a durable queue (`email_sends`) first, then sent by the scheduler (every 60 s) — a provider outage only delays mail; failures retry with exponential back-off up to 5 times.
- The **delivery email** (Email 1) is sent to everyone who requests the framework. **Emails 2–7 are only sent to leads who opted in** to the series; unsubscribed, bounced or complained addresses are never mailed.
- Marketing emails carry `List-Unsubscribe` and one-click unsubscribe headers plus a footer link.
- Opens (pixel) and clicks (signed redirect — not an open redirect) are tracked if enabled.

## 2. Email marketing platform (optional)

Copies each lead — with consent status and UTM source — to your platform. Opt-outs are mirrored automatically.

| Platform | What happens |
|---|---|
| **Webhook** (Zapier, Make, n8n, CRM) | JSON `POST` with `event: lead.created` / `lead.unsubscribed`, signed in `X-Signature-SHA256` (HMAC-SHA256 of the body with your secret). |
| **Mailchimp** | Upserted into the audience: opted-in → *subscribed*, others → *transactional* (never receive campaigns). Opt-outs → *unsubscribed*. Optional tags. API key must include the `-usXX` suffix. |
| **Brevo** | Contact created/updated; added to the list only with consent; removed from the list on opt-out. |
| **Kit** | Only opted-in leads are added (Kit subscribers are marketing contacts); opt-outs are unsubscribed. Optional form and tag. |

> If your platform also sends the nurture series, pause the built-in sequence (Email automation → *Pause sequence*) so nobody receives both. The delivery email always comes from the funnel.

Failed syncs are retried automatically every 6 hours; the status is visible on each lead.

## 3. Scheduling — Calendly

1. In Calendly create a private event type (e.g. “Private strategy session”, 45 min). Add any intake questions there if you want, but the application already collects the essentials.
2. Integrations → Scheduling → *Calendly*, paste the event link (`https://calendly.com/you/strategy-session`).
3. Create a **personal access token** (Calendly → Integrations → API & Webhooks) and paste it. Click *Test Calendly connection*.
4. Click **Create webhook automatically** (requires a paid Calendly plan and the site running on public HTTPS). The signing key is stored for you. Or create it manually pointing to `https://YOUR-DOMAIN/webhooks/calendly` with `invitee.created` and `invitee.canceled`, and paste its signing key.

What happens:

- Qualified applicants see the calendar embedded, prefilled with their name and email and tagged with their application ID (`utm_content`).
- When they book, the page confirms immediately; the booking is **verified against the Calendly API** (with a token) and/or the **signed webhook** — forged booking notifications are rejected.
- Bookings link to the application, move it to *Call booked*, send the branded confirmation (optional) and a reminder before the session (optional, hours configurable), and notify Sofia.
- Cancellations and reschedules sync back automatically.

**Other schedulers** (Acuity, SavvyCal, Cal.com…): choose *Another scheduler* and paste the booking URL. Qualified applicants get a button to it; record sessions manually on the application (*Record a session booked outside the funnel*).

**No scheduler yet:** qualified applicants see the fallback message (editable) and Sofia can invite them later from the application (*Save decision* with “email the booking invitation”).

## 4. Analytics & advertising

See [TRACKING.md](TRACKING.md) for the event map. In Integrations → Analytics:

- **GA4 measurement ID** (`G-…`) and/or **GTM container ID** (`GTM-…`). If GTM also fires GA4, leave the GA4 field empty.
- **Meta Pixel ID**.
- **Meta Conversions API**: in Events Manager → Settings → *Generate access token*. Enable “Send conversions via Meta Conversions API”. Use a *test event code* while testing, then remove it.
- **GA4 Measurement Protocol**: GA4 Admin → Data streams → *Measurement Protocol API secrets*. Used for events the browser never sees (qualified application, call completed, client won).
- Keep the **consent banner** on for EU traffic.

## 5. Spam protection

Always on: hidden honeypot field, signed minimum-completion-time check, per-IP rate limits. Optionally add **Cloudflare Turnstile**: create a widget (Managed mode) for your domain, paste the site key and secret key.

## 6. Background jobs / cron

The scheduler runs inside the web process (`RUN_SCHEDULER=true`). On hosts that sleep idle processes, also call:

```bash
curl -X POST -H "X-Cron-Secret: $CRON_SECRET" https://YOUR-DOMAIN/internal/cron
```

every 5 minutes (set `CRON_SECRET` first), or run `npm run worker` as a separate always-on process.

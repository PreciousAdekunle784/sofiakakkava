# Environment variables

All secrets come from the environment (or, for integration credentials, from **Admin → Integrations**, where they are stored AES-256-GCM encrypted with `APP_ENCRYPTION_KEY`). When both exist, the **environment variable wins** and the admin shows the field as “set in environment”.

Nothing secret is ever sent to the browser. The only values rendered into pages are public IDs (GA4 measurement ID, GTM container ID, Meta Pixel ID, Turnstile site key, Calendly scheduling URL).

## Required in production

The server refuses to start with `NODE_ENV=production` unless these are set.

| Variable | Purpose |
|---|---|
| `BASE_URL` | Public origin, e.g. `https://apply.sofiakakkava.com`. Used for email links, webhooks, sitemap and the Origin check. Must be `https://` in production. |
| `SESSION_SECRET` | ≥ 32 chars. Signs CSRF tokens and signed links (download, unsubscribe, booking). `openssl rand -hex 32` |
| `APP_ENCRYPTION_KEY` | Exactly 64 hex chars. Encrypts admin-entered integration secrets. `openssl rand -hex 32` |
| `IP_HASH_SALT` | Salt for hashing IP addresses (raw IPs are never stored). `openssl rand -hex 32` |

> **Rotating keys.** Changing `SESSION_SECRET` invalidates links already sent in emails (download, unsubscribe, booking). Changing `APP_ENCRYPTION_KEY` makes admin-stored secrets unreadable — re-enter them in Admin → Integrations afterwards.

## Server

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | — | `production` enables secure cookies, caching and startup checks. |
| `PORT` | `3000` | HTTP port. |
| `TRUST_PROXY` | `1` in production | Number of reverse proxies (needed for correct client IPs → rate limiting, and secure cookies behind TLS termination). |
| `DATABASE_PATH` | `./storage/funnel.db` | SQLite file. **Must be on a persistent volume.** |
| `UPLOAD_DIR` | `./storage/uploads` | Uploaded images and the lead-magnet PDF. **Persistent volume.** |
| `ADMIN_SESSION_TTL_HOURS` | `12` | Admin session lifetime. |
| `RUN_SCHEDULER` | `true` | Run email queue / reminders / retention inside the web process. Set `false` if you run `npm run worker` separately. |
| `SCHEDULER_INTERVAL_SECONDS` | `60` | Scheduler tick. |
| `CRON_SECRET` | — | Enables `POST /internal/cron` (header `X-Cron-Secret`). Useful on hosts that sleep idle apps. |
| `ADMIN_BOOTSTRAP_EMAIL` / `_PASSWORD` / `_NAME` | — | Creates the first **owner** on boot when no admin exists. Remove the password afterwards. |
| `DISABLE_RATE_LIMIT` | — | `true` disables rate limiting outside production (load testing only). Ignored in production. |

## Email delivery

| Variable | Purpose |
|---|---|
| `EMAIL_PROVIDER` | `log` (development — nothing is delivered), `smtp`, `postmark` (recommended) or `resend`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | SMTP credentials (Google Workspace, Microsoft 365, etc.). |
| `POSTMARK_SERVER_TOKEN`, `POSTMARK_MESSAGE_STREAM` | Postmark server token; optional stream (use a *broadcast* stream for the nurture series if your Postmark account requires it). |
| `RESEND_API_KEY` | Resend API key. |
| `EMAIL_WEBHOOK_SECRET` | Protects `/webhooks/email?key=…` (bounces & complaints). |

Sender name/address/reply-to are set in **Admin → Settings → Sender** (not secrets).

## Email platform sync (optional)

| Variable | Purpose |
|---|---|
| `ESP_PROVIDER` | `none`, `webhook`, `mailchimp`, `brevo`, `kit`. |
| `ESP_WEBHOOK_URL`, `ESP_WEBHOOK_SECRET` | Generic JSON webhook (Zapier / Make / n8n / CRM), signed with `X-Signature-SHA256`. |
| `MAILCHIMP_API_KEY`, `MAILCHIMP_LIST_ID` | Mailchimp audience. Leads without marketing consent are added as *transactional* only. |
| `BREVO_API_KEY`, `BREVO_LIST_ID` | Brevo list. |
| `KIT_API_KEY`, `KIT_FORM_ID` | Kit (ConvertKit) form. |

## Scheduling

| Variable | Purpose |
|---|---|
| `CALENDLY_PERSONAL_ACCESS_TOKEN` | Verifies bookings made in the embed and lets the admin create the webhook subscription. |
| `CALENDLY_WEBHOOK_SIGNING_KEY` | Verifies `Calendly-Webhook-Signature` on `/webhooks/calendly`. Stored automatically if you create the webhook from the admin. |

## Analytics & ads

| Variable | Purpose |
|---|---|
| `META_CAPI_ACCESS_TOKEN` | Meta Conversions API (server-side events, de-duplicated with the Pixel by event ID). |
| `META_TEST_EVENT_CODE` | Optional — routes CAPI events to Events Manager → Test events. Remove after testing. |
| `META_GRAPH_VERSION` | Graph API version, default `v23.0`. |
| `GA4_API_SECRET` | GA4 Measurement Protocol API secret. |

GA4 measurement ID, GTM ID and Meta Pixel ID are public and are set in **Admin → Integrations**.

## Spam protection

| Variable | Purpose |
|---|---|
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile secret (site key is set in the admin). Optional — honeypot, timing check and rate limits are always on. |

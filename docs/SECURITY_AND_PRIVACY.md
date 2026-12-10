# Security & privacy

## Secrets

- All secrets come from environment variables or are entered in the admin and stored **AES-256-GCM encrypted** with `APP_ENCRYPTION_KEY`. They are never rendered back (only a masked hint), never logged, and never sent to the browser.
- Public pages only ever contain public identifiers (GA4/GTM/Pixel IDs, Turnstile site key, Calendly link). The test suite asserts no secret-looking values appear in public HTML.
- `.env` is git-ignored; `.env.example` documents every variable with empty values.

## Admin authentication & authorisation

- Passwords hashed with **scrypt** (per-user salt); minimum 12 characters with mixed character classes; timing-safe comparison, including for unknown emails.
- Lockout after 5 failed attempts (15 minutes) plus per-IP login rate limiting.
- Server-side sessions: random 256-bit token in an `HttpOnly`, `SameSite=Strict`, `Secure` (production) cookie scoped to `/admin`; only its SHA-256 hash is stored. Sessions expire, are rotated on login, revoked on password change, and can be revoked individually from *My account*.
- **Role-based access control** (owner, admin, editor, viewer) checked on every route.
- Every admin action is written to the **audit log** with user, action, entity and a hashed IP.

## Request security

- **CSRF**: signed tokens on every form (including multipart uploads), plus an **Origin check** rejecting cross-site POSTs.
- **Content-Security-Policy** with per-request nonces; third-party script/frame origins are only allowed when that integration is switched on. `frame-ancestors 'self'`, HSTS (production), `nosniff`, strict referrer policy via Helmet.
- **Input validation & sanitisation** on the server for every field (length limits, enumerated options for multiple-choice answers, email/URL validation). All output is escaped by default in templates; admin-editable copy supports only a tiny, escaped formatting syntax (no raw HTML).
- **Spam & abuse**: honeypot, signed minimum completion time, optional Cloudflare Turnstile, per-IP rate limits on lead, application, booking, download, unsubscribe, tracking and webhook endpoints.
- **Webhooks**: Calendly signatures verified (HMAC-SHA256, 3-minute tolerance, constant-time compare); email webhooks require a secret; the cron endpoint requires `X-Cron-Secret`.
- **Links in emails** (download, unsubscribe, booking, application reference) are signed and purpose-bound; click tracking only redirects to signed URLs (no open redirect).
- **Uploads**: type detected from file content (JPEG/PNG/WebP/AVIF/PDF only; SVG refused), size limits, random stored names outside the web root, served with `nosniff`.
- **CSV exports** neutralise spreadsheet formula injection.
- SQL uses prepared statements throughout.

## GDPR / privacy features

- **Consent capture**: privacy consent (required) and email-series consent (separate, optional by default) with the **exact wording**, timestamp and hashed IP stored on the lead. Applications store their own consent.
- **No marketing email without consent**: only the requested framework is sent to non-consenting leads; nurture emails are gated at send time, so a later unsubscribe or bounce always wins.
- **Unsubscribe**: one-click (`List-Unsubscribe-Post`) and a footer link; mirrored to the connected email platform.
- **Cookie consent banner** (accept / reject / preferences for analytics and marketing) with Google Consent Mode v2; no third-party tags load before consent.
- **Data minimisation**: raw IP addresses are never stored (salted hashes only); first-party analytics uses no cookies.
- **Subject access**: export everything held about a lead as JSON from the lead page.
- **Erasure**: permanently erase a lead (and linked applications) or a single application; anonymous counts are kept.
- **Retention**: inactive leads and applications that did not become clients are erased automatically after the periods set in Settings → Privacy (default 24 / 36 months); raw analytics events are pruned after 25 months.
- **Privacy policy** page generated from settings — must be completed and legally reviewed before launch.

## Operational recommendations

- Run behind HTTPS only; keep `TRUST_PROXY` correct so rate limits see real client IPs.
- Restrict who has *owner* and *admin* roles; remove departed users promptly.
- Back up the database and uploads daily, encrypted, off-server (see [DEPLOYMENT.md](DEPLOYMENT.md)).
- Keep dependencies updated (`npm audit`, `npm outdated`).

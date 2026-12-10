# Database

SQLite (WAL mode, foreign keys on). Schema lives in versioned migrations under `migrations/`; they are applied automatically at start and recorded in `schema_migrations`. Run manually with `npm run migrate`.

## Tables

| Table | Purpose |
|---|---|
| `admin_users` | Admin accounts: email, name, scrypt hash, role (owner/admin/editor/viewer), lockout counters. |
| `admin_sessions` | Server-side sessions (SHA-256 of the token), expiry, user agent, hashed IP. |
| `audit_logs` | Every admin and system action. |
| `leads` | Lead-magnet sign-ups: name, email, website/Instagram, source & UTM, consent record, status (active/unsubscribed/bounced/complained/erased), sequence status, downloads, ESP sync status, `is_sample`. |
| `applications` | The 15 answers, qualification status/source/reasons, pipeline stage, follow-up date, deal value, UTM, consent, `is_sample`. |
| `notes` | Internal notes & activity on leads and applications. |
| `bookings` | Strategy sessions (Calendly / manual / external): invitee, times, status, verification flag, reminder/confirmation timestamps. |
| `email_sequences` | The nurture sequence (active/paused). |
| `email_templates` | Nurture and transactional emails: subject, preview text, body, CTA, delay, consent requirement, active flag. |
| `email_sends` | Durable send queue and delivery log: schedule, status, attempts, errors, provider message ID, open/click tracking. |
| `email_events` | Opens, clicks, deliveries, bounces, complaints, unsubscribes. |
| `testimonials` | Client testimonials (publishable only when verified). |
| `case_studies` | Client stories with metrics, disclaimer, verification and featured flag. |
| `media` | Uploaded images and lead-magnet PDFs. |
| `funnel_content` | Admin overrides of page copy (defaults live in `src/services/contentSchema.js`). |
| `settings` | Configuration and encrypted integration secrets. |
| `tracking_events` | First-party funnel events (deduplicated conversions via `dedupe_key`). |
| `conversion_deliveries` | Server-side conversion deliveries, unique per destination + event ID. |

Sample data created by `npm run seed:sample` is flagged with `is_sample = 1` and excluded from metrics by default.

## Adding a migration

Create `migrations/002_<description>.sql`. It runs once, inside a transaction. Never edit a migration that has already been applied in production.

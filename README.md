# Sofia Kakkava — Client Acquisition Funnel

A complete, self-hosted client-acquisition system for Sofia Kakkava’s business strategy and executive coaching practice:

1. **Lead magnet landing page** — *The €30K Client Ecosystem* (`/`)
2. **Thank-you & delivery page** with backup download (`/thank-you`)
3. **7-email nurture system** — consent-aware, scheduled, tracked, editable in the admin
4. **Premium application page** (`/apply`)
5. **15-question, 5-step application form** with configurable qualification (`/apply/application`)
6. **Booking** — Calendly embed (verified via API + signed webhooks), external scheduler link, or fallback instructions
7. **Confirmation page** (`/apply/confirmed/…`)
8. **Secure admin dashboard** (`/admin`) — overview, leads, applications pipeline, bookings, email automation, funnel content, media, testimonials, case studies, integrations, settings, users & roles, audit log
9. **Analytics** — first-party funnel tracking plus GA4, GTM, Meta Pixel and server-side Meta CAPI / GA4 Measurement Protocol with shared event IDs (no duplicate conversions), consent-gated

Built with Node.js, Express, EJS (server-rendered, fast, SEO-friendly) and SQLite (single file, WAL mode, versioned migrations). No front-end framework, no CDN dependencies, self-hosted fonts.

---

## Quick start (local)

```bash
npm install
```

```bash
cp .env.example .env    # for local development you can leave everything blank
```

```bash
npm run create-admin    # creates the first (owner) account
```

```bash
npm run dev             # http://localhost:3000  ·  admin at /admin
```

Optional — preview the dashboard with clearly-labelled sample data (`is_sample = 1`, `@example.com`, “(Sample)” names; excluded from metrics unless you tick *Include sample data*):

```bash
npm run seed:sample
```

Remove it again from **Admin → Overview → Delete sample data**, or:

```bash
npm run seed:sample -- --remove
```

In development the app runs with throwaway keys and the **log** email provider (emails are recorded in the queue but not delivered).

## Tests

```bash
npm test          # 26 end-to-end tests: lead capture, persistence, email queue & consent gates, unsubscribe,
                  # applications & qualification, Calendly webhook signatures, booking, admin auth/lockout,
                  # RBAC, CSRF, Origin check, honeypot, rate limits, secret encryption, CSV safety, GDPR erasure
```

```bash
npm run test:ui   # Playwright browser checks on desktop + mobile (needs Playwright available)
```

## Documentation

| Doc | What’s inside |
|---|---|
| [docs/LAUNCH_CHECKLIST.md](docs/LAUNCH_CHECKLIST.md) | **Start here.** What Sofia must supply or confirm before going live. |
| [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | Every environment variable. |
| [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) | Email delivery, email platforms, Calendly, GA4/GTM/Meta, Turnstile. |
| [docs/ADMIN_GUIDE.md](docs/ADMIN_GUIDE.md) | Using the dashboard: roles, leads, pipeline, emails, content, qualification. |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Production deployment, backups, scaling. |
| [docs/TRACKING.md](docs/TRACKING.md) | Funnel events, conversion de-duplication, consent mode. |
| [docs/SECURITY_AND_PRIVACY.md](docs/SECURITY_AND_PRIVACY.md) | Security controls and GDPR features. |
| [docs/DATABASE.md](docs/DATABASE.md) | Schema and migrations. |

## Project structure

```
migrations/            Versioned SQL migrations (applied automatically on start)
public/                Static assets: css, js (site, application, booking, admin), fonts, favicon
scripts/               migrate · create-admin · seed-sample · worker
src/
  app.js, server.js    Express app + process entry
  config.js, db.js     Environment config, SQLite + migration runner
  lib/                 crypto, validation, formatting, CSV, rate limiting
  middleware/          security (CSP, CSRF, Origin), auth/RBAC, spam, view locals
  routes/              public funnel, webhooks, admin/*
  services/            leads, applications, qualification, bookings, emails, mailer, tracking,
                       analytics, content (+ schema of every editable field), settings, storage, audit…
  views/               EJS pages, partials and admin templates
tests/                 node:test end-to-end suite + Playwright UI checks
storage/               Local database & uploads (git-ignored; use a persistent volume in production)
```

## What is deliberately *not* invented

- **Photographs** — labelled placeholders until real images are uploaded (Admin → Funnel content → Media).
- **The lead-magnet PDF** — leads receive a clearly-marked placeholder PDF until the real framework is uploaded.
- **Testimonials** — none are shown until real, client-approved quotes are added and marked *verified*. The system refuses to publish unverified proof.
- **Jo’s case study** — seeded from the brief (≈€10K/month start, flagship €6K → €15K, €85K collected in under 90 days) with a context disclaimer. Confirm Jo’s written approval before launch (see the launch checklist).
- **Programme details** — name, price, duration, deliverables and terms are empty until Sofia enters them; empty fields are hidden from the page.
- **Booking** — no fake calendar. Without Calendly (or another scheduler) qualified applicants see Sofia’s fallback instructions.
- **Legal text** — the privacy policy is a structured template that must be completed and reviewed.

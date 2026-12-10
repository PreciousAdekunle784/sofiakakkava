# Admin guide

Sign in at **`/admin`**. Sessions last 12 hours (configurable), five wrong passwords lock an account for 15 minutes, and every change is written to the **Audit log**.

## Creating accounts

- First account: `npm run create-admin` (or `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` on first boot).
- More people: **Users & permissions** (owner only). Passwords need ≥ 12 characters with letters and numbers/symbols.
- Forgotten password: `npm run create-admin -- --email someone@example.com --reset`.

| Role | Can |
|---|---|
| **Owner** | Everything, including users. |
| **Admin** | Everything except managing users: integrations, settings, exports, erasure. |
| **Editor** | Edit content and emails, manage leads/applications/bookings, contact applicants. No exports, settings or integrations. |
| **Viewer** | Read-only dashboard. |

Permissions are enforced on the server for every request, not just hidden in the interface.

## Overview & analytics

- **Overview** — KPIs for the selected period (leads, downloads, applications, qualified/unqualified, calls booked/completed, clients, follow-ups due), stage-to-stage conversion, daily charts, latest applications, upcoming sessions, and a **launch checklist**.
- **Funnel analytics** — the full 12-stage funnel (landing views → clients), conversion from the previous stage and from the start, sources, campaigns (UTM), email performance and server-side conversion delivery status.
- Sample data is excluded unless *Include sample data* is ticked.

## Leads

Search and filter by status, email consent, download, source, application and date; export CSV (owner/admin). Each lead shows acquisition data, the exact consent wording they agreed to, every email (scheduled / sent / opened / clicked), the funnel journey and private notes.

Actions: re-send the framework, pause / resume / stop the sequence, unsubscribe, **export the person’s data (JSON)** for subject-access requests, and **erase** (type `ERASE`) for erasure requests.

## Applications (pipeline)

Tabs for *Pending review*, *Qualified* and *Unqualified*, plus filters for stage, revenue band and follow-ups due.

On an application:

- All 15 answers, numbered.
- **Qualification** — how each enabled criterion evaluated, and a manual decision (*Pending / Qualified / Not a fit*). When qualifying manually you can send the booking invitation email.
- **Pipeline** — New → Reviewing → Contacted → Call booked → Call completed → Proposal sent → Won / Lost. Optional deal value when won (feeds the *Clients converted* metric and the server-side *Purchase* conversion).
- **Follow-up date** with a reminder note (shows as *due* in the list and on the overview).
- **Email the applicant** directly from the record (logged in the activity feed; moves *New/Reviewing* to *Contacted*).
- **Strategy session** — booked sessions, mark completed / no-show / cancelled, copy their personal booking link, or record a session booked elsewhere.

## Qualification criteria (Settings → Qualification)

For **monthly revenue**, **investment readiness** and **time operating**, choose which answers *qualify* and which are *flagged for review*.

- Applicants who meet **every** enabled criterion are qualified automatically (if *auto-qualify* is on) and taken straight to the booking calendar.
- Everyone else is **pending** and receives a warm “we review every application personally” email. Nobody is rejected automatically unless you switch on *auto-mark flagged applicants as not a fit*.
- Changing the answer options (Settings → Application options) keeps the form, the rules and the validation in sync.

## Email automation

- The 7-email nurture series with timing (*send after sign-up*), status, sent count, open and click rates.
- **Edit** subject, preview text, body (simple formatting — `*italic*`, `**bold**`, `## heading`, `- list`, `> quote`, links), button label/link and timing. Merge tags: `{{first_name}}`, `{{framework_link}}`, `{{apply_link}}`, `{{sender_name}}`; fallback with `{{first_name|there}}`. Live preview and *Send test*.
- Activate/deactivate individual emails or **pause the whole sequence** (held emails resume afterwards, spaced by the minimum gap). The delivery email cannot be deactivated.
- **Transactional emails** — application received (qualified / under review), booking confirmation, reminder, and internal notifications to Sofia.
- **Queue & delivery log** — scheduled, sent, failed, skipped and cancelled emails with reasons; retry or cancel; *Process due emails now*.
- Settings → Email timing: minimum gap between nurture emails, optional send hour, stop the series when a lead applies.

## Funnel content

Every headline, paragraph, list, CTA label and image on every page is editable (Landing, About Sofia, Thank-you, Application page incl. programme details, Application form questions & helper text, Booking & confirmation, Global). Changes are live on save; *Restore default* returns a field to the original copy. Use `*asterisks*` for the gold italic serif accent.

- **Media & lead magnet** — upload images (JPG/PNG/WebP/AVIF, verified by content) and the framework PDF; switch the active PDF.
- **Testimonials** — require *verified* (client approval) before they can be published; choose landing, apply page or both.
- **Case studies** — require *verified* and a context disclaimer before publishing; one featured story appears in the “Real results” sections.

## Integrations & settings

See [INTEGRATIONS.md](INTEGRATIONS.md). Settings also cover brand details, sender, privacy & consent wording, retention periods and placeholder display.

-- Sofia Kakkava funnel — initial schema
-- All timestamps are stored as ISO-8601 UTC strings.

-- ───────────────────────────── Admin & security ─────────────────────────────
CREATE TABLE admin_users (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  email           TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name            TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('owner','admin','editor','viewer')),
  is_active       INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TEXT,
  last_login_at   TEXT,
  password_changed_at TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE admin_sessions (
  id           TEXT PRIMARY KEY,            -- sha256 of the session token (raw token only lives in the cookie)
  user_id      INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ip_hash      TEXT,
  user_agent   TEXT
);
CREATE INDEX idx_admin_sessions_user ON admin_sessions(user_id);

CREATE TABLE audit_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  user_email  TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   TEXT,
  details     TEXT,
  ip_hash     TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_audit_created ON audit_logs(created_at);

-- ───────────────────────────── Leads ─────────────────────────────
CREATE TABLE leads (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id            TEXT NOT NULL UNIQUE,
  first_name           TEXT NOT NULL,
  email                TEXT NOT NULL UNIQUE COLLATE NOCASE,
  website              TEXT,
  source               TEXT,          -- derived acquisition source (utm_source / referrer / direct)
  utm_source           TEXT,
  utm_medium           TEXT,
  utm_campaign         TEXT,
  utm_content          TEXT,
  utm_term             TEXT,
  referrer             TEXT,
  landing_path         TEXT,
  privacy_consent_at   TEXT NOT NULL,
  marketing_consent    INTEGER NOT NULL DEFAULT 0,
  marketing_consent_at TEXT,
  consent_text         TEXT,          -- exact wording shown at the time of consent
  consent_ip_hash      TEXT,
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','unsubscribed','bounced','complained','erased')),
  sequence_status      TEXT NOT NULL DEFAULT 'active' CHECK (sequence_status IN ('active','paused','completed','stopped','not_enrolled')),
  enrolled_at          TEXT,
  download_count       INTEGER NOT NULL DEFAULT 0,
  first_downloaded_at  TEXT,
  last_downloaded_at   TEXT,
  unsubscribed_at      TEXT,
  conversion_rendered_at TEXT,        -- guards against duplicate browser conversion events
  esp_sync_status      TEXT,          -- null | synced | failed | skipped
  esp_synced_at        TEXT,
  esp_last_error       TEXT,
  submission_count     INTEGER NOT NULL DEFAULT 1,
  tracking_ids         TEXT,          -- JSON {ga_client_id,fbp,fbc,ua}; only stored when tracking consent was given
  is_sample            INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_leads_created ON leads(created_at);
CREATE INDEX idx_leads_status ON leads(status);

-- ───────────────────────────── Applications ─────────────────────────────
CREATE TABLE applications (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  public_id             TEXT NOT NULL UNIQUE,
  lead_id               INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  full_name             TEXT NOT NULL,
  email                 TEXT NOT NULL COLLATE NOCASE,
  business_name         TEXT NOT NULL,
  website               TEXT,
  industry              TEXT NOT NULL,
  years_operating       TEXT NOT NULL,
  monthly_revenue       TEXT NOT NULL,
  primary_offer         TEXT NOT NULL,
  flagship_price        TEXT NOT NULL,
  growth_constraint     TEXT NOT NULL,
  tried_already         TEXT NOT NULL,
  target_outcome        TEXT NOT NULL,
  why_now               TEXT NOT NULL,
  investment_readiness  TEXT NOT NULL,
  additional_info       TEXT,
  qualification_status  TEXT NOT NULL DEFAULT 'pending' CHECK (qualification_status IN ('pending','qualified','unqualified')),
  qualification_source  TEXT NOT NULL DEFAULT 'rules' CHECK (qualification_source IN ('rules','manual')),
  qualification_reasons TEXT,         -- JSON array describing how each criterion evaluated
  pipeline_stage        TEXT NOT NULL DEFAULT 'new' CHECK (pipeline_stage IN ('new','reviewing','contacted','call_booked','call_completed','proposal_sent','won','lost')),
  next_follow_up_at     TEXT,
  last_contacted_at     TEXT,
  deal_value            REAL,
  converted_at          TEXT,
  utm_source            TEXT,
  utm_medium            TEXT,
  utm_campaign          TEXT,
  consent_at            TEXT NOT NULL,
  tracking_ids          TEXT,
  ip_hash               TEXT,
  is_sample             INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);
CREATE INDEX idx_apps_created ON applications(created_at);
CREATE INDEX idx_apps_status ON applications(qualification_status);
CREATE INDEX idx_apps_email ON applications(email);

-- Internal notes for leads and applications
CREATE TABLE notes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('lead','application')),
  entity_id   INTEGER NOT NULL,
  author_id   INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  author_name TEXT,
  kind        TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note','email','status','follow_up')),
  body        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_notes_entity ON notes(entity_type, entity_id);

-- ───────────────────────────── Bookings ─────────────────────────────
CREATE TABLE bookings (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id       INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  lead_id              INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  provider             TEXT NOT NULL DEFAULT 'calendly' CHECK (provider IN ('calendly','manual','external')),
  provider_event_uri   TEXT UNIQUE,
  provider_invitee_uri TEXT UNIQUE,
  invitee_name         TEXT,
  invitee_email        TEXT COLLATE NOCASE,
  start_time           TEXT,
  end_time             TEXT,
  status               TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','canceled','rescheduled','completed','no_show')),
  cancel_url           TEXT,
  reschedule_url       TEXT,
  cancel_reason        TEXT,
  verified             INTEGER NOT NULL DEFAULT 0,   -- 1 once confirmed against the provider API/webhook
  confirmation_sent_at TEXT,
  reminder_sent_at     TEXT,
  completed_at         TEXT,
  is_sample            INTEGER NOT NULL DEFAULT 0,
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
CREATE INDEX idx_bookings_app ON bookings(application_id);
CREATE INDEX idx_bookings_start ON bookings(start_time);

-- ───────────────────────────── Email automation ─────────────────────────────
CREATE TABLE email_sequences (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  key         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT,
  is_active   INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE email_templates (
  id                         INTEGER PRIMARY KEY AUTOINCREMENT,
  sequence_id                INTEGER REFERENCES email_sequences(id) ON DELETE CASCADE,
  key                        TEXT NOT NULL UNIQUE,
  kind                       TEXT NOT NULL DEFAULT 'sequence' CHECK (kind IN ('sequence','transactional')),
  position                   INTEGER NOT NULL DEFAULT 0,
  name                       TEXT NOT NULL,
  subject                    TEXT NOT NULL,
  preheader                  TEXT,
  body                       TEXT NOT NULL,
  cta_label                  TEXT,
  cta_url                    TEXT,
  delay_hours                INTEGER NOT NULL DEFAULT 0,   -- hours after enrolment
  requires_marketing_consent INTEGER NOT NULL DEFAULT 1,
  is_active                  INTEGER NOT NULL DEFAULT 1,
  admin_note                 TEXT,                         -- internal guidance, never sent
  updated_by                 TEXT,
  created_at                 TEXT NOT NULL,
  updated_at                 TEXT NOT NULL
);

CREATE TABLE email_sends (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id         INTEGER REFERENCES email_templates(id) ON DELETE SET NULL,
  template_key        TEXT,
  lead_id             INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  application_id      INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  booking_id          INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  to_email            TEXT NOT NULL,
  subject             TEXT,
  scheduled_for       TEXT NOT NULL,
  status              TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','sending','sent','failed','skipped','canceled')),
  attempts            INTEGER NOT NULL DEFAULT 0,
  last_error          TEXT,
  skip_reason         TEXT,
  provider            TEXT,
  provider_message_id TEXT,
  tracking_token      TEXT NOT NULL UNIQUE,
  sent_at             TEXT,
  opened_at           TEXT,
  open_count          INTEGER NOT NULL DEFAULT 0,
  clicked_at          TEXT,
  click_count         INTEGER NOT NULL DEFAULT 0,
  is_sample           INTEGER NOT NULL DEFAULT 0,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE INDEX idx_sends_due ON email_sends(status, scheduled_for);
CREATE INDEX idx_sends_lead ON email_sends(lead_id);
-- A lead is enrolled into each nurture email at most once (the delivery email, nurture_1, may be re-sent on request).
CREATE UNIQUE INDEX uq_sends_sequence ON email_sends(template_key, lead_id) WHERE lead_id IS NOT NULL AND template_key LIKE 'nurture_%' AND template_key != 'nurture_1';

CREATE TABLE email_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  send_id    INTEGER REFERENCES email_sends(id) ON DELETE CASCADE,
  lead_id    INTEGER REFERENCES leads(id) ON DELETE CASCADE,
  type       TEXT NOT NULL CHECK (type IN ('sent','delivered','open','click','bounce','complaint','unsubscribe','failed')),
  url        TEXT,
  meta       TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_email_events_send ON email_events(send_id);
CREATE INDEX idx_email_events_type ON email_events(type, created_at);

-- ───────────────────────────── Funnel content ─────────────────────────────
CREATE TABLE testimonials (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  name         TEXT NOT NULL,
  role_title   TEXT,
  quote        TEXT NOT NULL,
  photo_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  source_note  TEXT,              -- where/when approval was obtained (internal)
  is_verified  INTEGER NOT NULL DEFAULT 0,
  is_published INTEGER NOT NULL DEFAULT 0,
  is_sample    INTEGER NOT NULL DEFAULT 0,
  show_on      TEXT NOT NULL DEFAULT 'both' CHECK (show_on IN ('landing','apply','both')),
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE case_studies (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  client_name      TEXT NOT NULL,
  headline         TEXT NOT NULL,
  summary          TEXT,
  starting_point   TEXT,
  strategic_changes TEXT,         -- one change per line
  metrics          TEXT,          -- JSON [{value,label}]
  disclaimer       TEXT,
  photo_media_id   INTEGER REFERENCES media(id) ON DELETE SET NULL,
  source_note      TEXT,
  is_verified      INTEGER NOT NULL DEFAULT 0,
  is_published     INTEGER NOT NULL DEFAULT 0,
  is_featured      INTEGER NOT NULL DEFAULT 0,
  is_sample        INTEGER NOT NULL DEFAULT 0,
  position         INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);

CREATE TABLE media (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL CHECK (kind IN ('image','lead_magnet')),
  stored_name   TEXT NOT NULL UNIQUE,
  original_name TEXT,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  alt_text      TEXT,
  created_by    TEXT,
  created_at    TEXT NOT NULL
);

CREATE TABLE funnel_content (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT,
  is_secret  INTEGER NOT NULL DEFAULT 0,  -- secret values are AES-256-GCM encrypted at rest
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- ───────────────────────────── Analytics ─────────────────────────────
CREATE TABLE tracking_events (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  event_name     TEXT NOT NULL,
  session_id     TEXT,
  page           TEXT,
  label          TEXT,
  lead_id        INTEGER REFERENCES leads(id) ON DELETE SET NULL,
  application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  utm_source     TEXT,
  utm_medium     TEXT,
  utm_campaign   TEXT,
  referrer       TEXT,
  dedupe_key     TEXT UNIQUE,
  value          REAL,
  is_sample      INTEGER NOT NULL DEFAULT 0,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_events_name_date ON tracking_events(event_name, created_at);
CREATE INDEX idx_events_session ON tracking_events(session_id);

-- Outbound server-side conversion deliveries (Meta CAPI / GA4 Measurement Protocol)
CREATE TABLE conversion_deliveries (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  destination TEXT NOT NULL,      -- meta_capi | ga4_mp
  event_name  TEXT NOT NULL,
  event_id    TEXT NOT NULL,
  status      TEXT NOT NULL,      -- sent | failed | skipped
  response    TEXT,
  created_at  TEXT NOT NULL,
  UNIQUE(destination, event_id)
);

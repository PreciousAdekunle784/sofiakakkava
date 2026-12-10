'use strict';
/**
 * Background jobs. Runs in-process every SCHEDULER_INTERVAL_SECONDS (default 60) unless
 * RUN_SCHEDULER=false — in which case run `npm run worker` separately, or call
 * POST /internal/cron with the X-Cron-Secret header from an external cron.
 */
const db = require('../db');
const settings = require('./settings');
const emails = require('./emails');
const contactSync = require('./contactSync');
const auth = require('./auth');
const leads = require('./leads');

let timer = null;
let lastDaily = 0;

/** Data-retention policy: erases inactive personal data older than the configured period. */
function applyRetention() {
  const d = db.get();
  const leadMonths = settings.int('privacy.retention_months_leads', 0);
  const appMonths = settings.int('privacy.retention_months_applications', 0);
  let erased = 0;
  if (leadMonths > 0) {
    const cutoff = new Date(Date.now() - leadMonths * 30 * 86400_000).toISOString();
    // Leads without an application, not updated since the cutoff.
    const rows = d.prepare(`SELECT id FROM leads WHERE status != 'erased' AND updated_at < ? AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.lead_id = leads.id)`).all(cutoff);
    for (const r of rows) {
      leads.erase(r.id);
      erased++;
    }
  }
  if (appMonths > 0) {
    const cutoff = new Date(Date.now() - appMonths * 30 * 86400_000).toISOString();
    // Applications that never became clients (clients are kept for contractual/accounting reasons).
    const rows = d.prepare(`SELECT id FROM applications WHERE full_name != '[erased]' AND updated_at < ? AND pipeline_stage != 'won'`).all(cutoff);
    for (const r of rows) {
      leads.eraseApplication(r.id);
      erased++;
    }
  }
  // Raw analytics events are pruned after 25 months.
  d.prepare('DELETE FROM tracking_events WHERE created_at < ? AND dedupe_key IS NULL').run(new Date(Date.now() - 760 * 86400_000).toISOString());
  return erased;
}

async function tick() {
  const result = {};
  try {
    result.reminders = emails.queueBookingReminders();
    result.emails = await emails.processDue(100);
    if (Date.now() - lastDaily > 6 * 3600_000) {
      lastDaily = Date.now();
      result.espRetried = await contactSync.retryFailed();
      auth.purgeExpiredSessions();
      result.retentionErased = applyRetention();
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[scheduler] tick failed', e);
    result.error = e.message;
  }
  return result;
}

function start(intervalMs) {
  if (timer) return;
  timer = setInterval(() => tick(), intervalMs);
  timer.unref();
  setTimeout(() => tick(), 2000).unref();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = null;
}

module.exports = { start, stop, tick, applyRetention };

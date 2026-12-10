'use strict';
/**
 * Idempotent default data: email sequence + templates and the documented Jo case study.
 * Safe to run on every boot — it only inserts rows that do not exist yet.
 */
const db = require('../db');
const { NURTURE, TRANSACTIONAL } = require('./defaultEmails');

function seedDefaults() {
  const d = db.get();
  const now = db.now();
  d.transaction(() => {
    let seq = d.prepare('SELECT id FROM email_sequences WHERE key = ?').get('nurture');
    if (!seq) {
      const r = d
        .prepare('INSERT INTO email_sequences (key, name, description, is_active, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
        .run('nurture', 'The €30K Client Ecosystem — nurture', 'Lead magnet delivery followed by six nurture emails leading to the application.', now, now);
      seq = { id: r.lastInsertRowid };
    }
    const insert = d.prepare(`INSERT INTO email_templates
      (sequence_id, key, kind, position, name, subject, preheader, body, cta_label, cta_url, delay_hours, requires_marketing_consent, is_active, admin_note, updated_by, created_at, updated_at)
      VALUES (@sequence_id, @key, @kind, @position, @name, @subject, @preheader, @body, @cta_label, @cta_url, @delay_hours, @requires_marketing_consent, 1, @admin_note, 'seed', @now, @now)`);
    const exists = d.prepare('SELECT 1 FROM email_templates WHERE key = ?');
    NURTURE.forEach((t, i) => {
      if (exists.get(t.key)) return;
      insert.run({ sequence_id: seq.id, kind: 'sequence', position: i + 1, requires_marketing_consent: 1, admin_note: '', ...t, now });
    });
    TRANSACTIONAL.forEach((t, i) => {
      if (exists.get(t.key)) return;
      insert.run({ sequence_id: null, kind: 'transactional', position: 100 + i, delay_hours: 0, requires_marketing_consent: 0, admin_note: '', ...t, now });
    });

    const hasCase = d.prepare('SELECT 1 FROM case_studies LIMIT 1').get();
    if (!hasCase) {
      d.prepare(`INSERT INTO case_studies
        (client_name, headline, summary, starting_point, strategic_changes, metrics, disclaimer, source_note, is_verified, is_published, is_featured, is_sample, position, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, 0, 1, ?, ?)`).run(
        'Jo',
        '€85K collected in under 90 days.',
        'Jo’s business was already established, generating approximately €10K in monthly revenue. Through the work, Jo’s flagship offer moved from €6K to €15K — and €85K was collected in under 90 days.',
        'Approximately €10K monthly revenue',
        '',
        JSON.stringify([
          { value: '~€10K', label: 'Monthly revenue at the starting point' },
          { value: '€6K → €15K', label: 'Flagship offer price' },
          { value: '€85K', label: 'Collected in under 90 days' },
        ]),
        'Individual result. Jo’s outcome reflects an established business, its market and the implementation of strategic changes. It is not typical and it is not a guarantee of what any other client will achieve.',
        'Figures provided as a documented case study in the project brief. Confirm Jo’s written approval to publish (name and figures) before launch, and add the specific strategic changes.',
        now,
        now
      );
    }
  })();
}

module.exports = { seedDefaults };

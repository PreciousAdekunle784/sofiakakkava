'use strict';
/**
 * Configurable qualification rules — Sofia decides the criteria in Settings → Qualification.
 *
 * Each enabled criterion maps an answer to: meets | flag | neutral.
 *  - All enabled criteria "meet" and auto_qualify is on  → qualified (invited to book).
 *  - Any criterion "flagged" and auto_unqualify is on      → unqualified (off by default).
 *  - Otherwise                                             → pending (manual review).
 * Nobody is rejected automatically unless Sofia explicitly enables auto_unqualify.
 */
const settings = require('./settings');

const CRITERIA = {
  monthly_revenue: 'Monthly revenue',
  investment_readiness: 'Investment readiness',
  years_operating: 'Time operating',
};

function evaluate(app, cfg = settings.json('qualification.config')) {
  const reasons = [];
  let enabled = 0;
  let meets = 0;
  let flags = 0;
  for (const [field, label] of Object.entries(CRITERIA)) {
    const rule = cfg.criteria && cfg.criteria[field];
    if (!rule || !rule.enabled) continue;
    enabled++;
    const answer = app[field];
    let result = 'neutral';
    if ((rule.qualifying || []).includes(answer)) {
      result = 'meets';
      meets++;
    } else if ((rule.flag || []).includes(answer)) {
      result = 'flag';
      flags++;
    }
    reasons.push({ field, label, answer, result });
  }
  let status = 'pending';
  if (enabled > 0 && meets === enabled && cfg.auto_qualify) status = 'qualified';
  else if (flags > 0 && cfg.auto_unqualify) status = 'unqualified';
  const summary = enabled === 0 ? 'No criteria enabled — manual review.' : `${meets}/${enabled} criteria met${flags ? `, ${flags} flagged` : ''}.`;
  return { status, reasons, summary };
}

module.exports = { evaluate, CRITERIA };

'use strict';
/** Signed, unguessable public links. Tokens embed public ids only (never numeric ids or PII). */
const config = require('../config');
const { sign, verify } = require('../lib/crypto');

const leadToken = (lead, purpose) => sign({ l: lead.public_id }, purpose);
const appToken = (app) => sign({ a: app.public_id }, 'application');

module.exports = {
  downloadToken: (lead) => leadToken(lead, 'download'),
  downloadUrl: (lead) => `${config.baseUrl}/download/${leadToken(lead, 'download')}`,
  unsubscribeUrl: (lead) => `${config.baseUrl}/unsubscribe/${leadToken(lead, 'unsubscribe')}`,
  unsubscribeToken: (lead) => leadToken(lead, 'unsubscribe'),
  refToken: (lead) => leadToken(lead, 'ref'),
  applyUrl: (lead) => `${config.baseUrl}/apply?utm_source=email&utm_medium=nurture&utm_campaign=30k-client-ecosystem${lead ? `&ref=${leadToken(lead, 'ref')}` : ''}`,
  appToken,
  bookingUrl: (app) => `${config.baseUrl}/apply/book/${appToken(app)}`,
  confirmationUrl: (app) => `${config.baseUrl}/apply/confirmed/${appToken(app)}`,
  thankYouToken: (lead) => sign({ l: lead.public_id, t: Date.now() }, 'thankyou'),

  readLead: (token, purpose, maxAgeMs) => {
    const d = verify(token, purpose, maxAgeMs);
    return d && d.l ? d.l : null;
  },
  readApp: (token) => {
    const d = verify(token, 'application');
    return d && d.a ? d.a : null;
  },
};

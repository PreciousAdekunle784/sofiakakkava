'use strict';
/**
 * Sends new leads to an external email-marketing system (ESP).
 * Providers: webhook (Zapier/Make/n8n — HMAC-signed), mailchimp, brevo, kit.
 * Marketing consent is passed through explicitly so the ESP never mails non-consenting leads.
 */
const crypto = require('crypto');
const db = require('../db');
const settings = require('./settings');

function provider() {
  return process.env.ESP_PROVIDER || settings.get('esp.provider') || 'none';
}

async function request(url, { method = 'POST', headers = {}, body }) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 250)}`);
  return text;
}

/** A lead who unsubscribed, bounced or complained must be suppressed in the ESP too. */
function suppressed(lead) {
  return ['unsubscribed', 'bounced', 'complained'].includes(lead.status);
}

function payloadFor(lead) {
  return {
    event: suppressed(lead) ? 'lead.unsubscribed' : 'lead.created',
    lead: {
      id: lead.public_id,
      first_name: lead.first_name,
      email: lead.email,
      website: lead.website || null,
      marketing_consent: !!lead.marketing_consent,
      status: lead.status,
      unsubscribed_at: lead.unsubscribed_at || null,
      consent_text: lead.consent_text,
      consent_at: lead.marketing_consent_at || lead.privacy_consent_at,
      source: lead.source,
      utm: { source: lead.utm_source, medium: lead.utm_medium, campaign: lead.utm_campaign, content: lead.utm_content, term: lead.utm_term },
      lead_magnet: 'The €30K Client Ecosystem',
      created_at: lead.created_at,
    },
  };
}

async function pushLead(lead) {
  const p = provider();
  if (p === 'none') return { status: 'skipped' };
  if (p === 'webhook') {
    const url = process.env.ESP_WEBHOOK_URL || settings.get('esp.webhook_url');
    if (!url) throw new Error('Webhook URL not configured');
    const body = payloadFor(lead);
    const secret = settings.secret('esp_webhook_secret');
    const headers = {};
    if (secret) headers['X-Signature-SHA256'] = crypto.createHmac('sha256', secret).update(JSON.stringify(body)).digest('hex');
    await request(url, { headers, body });
    return { status: 'synced' };
  }
  if (p === 'mailchimp') {
    const key = settings.secret('mailchimp_api_key');
    const list = process.env.MAILCHIMP_LIST_ID || settings.get('esp.mailchimp_list_id');
    if (!key || !list) throw new Error('Mailchimp API key or audience ID not configured');
    const dc = key.split('-')[1];
    if (!dc) throw new Error('Mailchimp API key must include the data-centre suffix (e.g. -us21)');
    const hash = crypto.createHash('md5').update(lead.email.toLowerCase()).digest('hex');
    const auth = { Authorization: `Basic ${Buffer.from(`any:${key}`).toString('base64')}` };
    // Non-consenting leads are stored as "transactional" so Mailchimp campaigns never reach them;
    // unsubscribes/bounces/complaints force the member to "unsubscribed".
    const member = { email_address: lead.email, status_if_new: lead.marketing_consent ? 'subscribed' : 'transactional', merge_fields: { FNAME: lead.first_name } };
    if (suppressed(lead)) member.status = 'unsubscribed';
    await request(`https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(list)}/members/${hash}`, { method: 'PUT', headers: auth, body: member });
    if (suppressed(lead)) return { status: 'synced' };
    const tags = settings.get('esp.mailchimp_tags').split(',').map((t) => t.trim()).filter(Boolean);
    if (tags.length) await request(`https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(list)}/members/${hash}/tags`, { headers: auth, body: { tags: tags.map((name) => ({ name, status: 'active' })) } });
    return { status: 'synced' };
  }
  if (p === 'brevo') {
    const key = settings.secret('brevo_api_key');
    const list = process.env.BREVO_LIST_ID || settings.get('esp.brevo_list_id');
    if (!key) throw new Error('Brevo API key not configured');
    if (suppressed(lead)) {
      if (list) await request(`https://api.brevo.com/v3/contacts/lists/${encodeURIComponent(list)}/contacts/remove`, { headers: { 'api-key': key }, body: { emails: [lead.email] } }).catch((e) => { if (!/HTTP 400/.test(e.message)) throw e; });
      return { status: 'synced' };
    }
    await request('https://api.brevo.com/v3/contacts', {
      headers: { 'api-key': key },
      body: { email: lead.email, attributes: { FIRSTNAME: lead.first_name }, listIds: lead.marketing_consent && list ? [Number(list)] : undefined, updateEnabled: true },
    });
    return { status: 'synced' };
  }
  if (p === 'kit') {
    const key = settings.secret('kit_api_key');
    if (!key) throw new Error('Kit API key not configured');
    const headers = { 'X-Kit-Api-Key': key };
    if (suppressed(lead)) {
      const found = JSON.parse(await request(`https://api.kit.com/v4/subscribers?email_address=${encodeURIComponent(lead.email)}`, { method: 'GET', headers }));
      const sub = found.subscribers && found.subscribers[0];
      if (sub) await request(`https://api.kit.com/v4/subscribers/${sub.id}/unsubscribe`, { headers, body: {} });
      return { status: 'synced' };
    }
    if (!lead.marketing_consent) return { status: 'skipped' }; // Kit subscribers are marketing contacts by definition
    await request('https://api.kit.com/v4/subscribers', { headers, body: { email_address: lead.email, first_name: lead.first_name, state: 'active' } });
    const formId = process.env.KIT_FORM_ID || settings.get('esp.kit_form_id');
    if (formId) await request(`https://api.kit.com/v4/forms/${encodeURIComponent(formId)}/subscribers`, { headers, body: { email_address: lead.email } });
    const tagId = settings.get('esp.kit_tag');
    if (tagId) await request(`https://api.kit.com/v4/tags/${encodeURIComponent(tagId)}/subscribers`, { headers, body: { email_address: lead.email } });
    return { status: 'synced' };
  }
  throw new Error(`Unknown ESP provider ${p}`);
}

/** Syncs a lead and records the outcome on the lead row. Never throws. */
async function syncLead(leadId) {
  const d = db.get();
  const lead = d.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead || lead.is_sample) return;
  try {
    const r = await pushLead(lead);
    d.prepare('UPDATE leads SET esp_sync_status = ?, esp_synced_at = ?, esp_last_error = NULL WHERE id = ?').run(r.status, db.now(), leadId);
  } catch (e) {
    d.prepare(`UPDATE leads SET esp_sync_status = 'failed', esp_last_error = ? WHERE id = ?`).run(String(e.message).slice(0, 300), leadId);
  }
}

/** Retries failed syncs (called by the scheduler). */
async function retryFailed() {
  if (provider() === 'none') return 0;
  const rows = db.get().prepare(`SELECT id FROM leads WHERE esp_sync_status = 'failed' AND status != 'erased' AND is_sample = 0 LIMIT 20`).all();
  for (const r of rows) await syncLead(r.id);
  return rows.length;
}

module.exports = { syncLead, retryFailed, provider, payloadFor };

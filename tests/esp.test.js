'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const crypto = require('crypto');
const { start, client } = require('./helpers');

let srv;
let hook;
const received = [];
before(async () => {
  srv = await start();
  hook = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      received.push({ body, sig: req.headers['x-signature-sha256'] });
      res.end('ok');
    });
  });
  await new Promise((r) => hook.listen(0, '127.0.0.1', r));
  const settings = require('../src/services/settings');
  settings.setMany({ 'esp.provider': 'webhook', 'esp.webhook_url': `http://127.0.0.1:${hook.address().port}/hook` }, 'test');
  settings.setSecret('esp_webhook_secret', 'esp-secret', 'test');
});
after(async () => {
  hook.close();
  await srv.close();
});

const waitFor = async (fn, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return false;
};

test('new leads and unsubscribes are pushed to the ESP webhook, signed', async () => {
  const c = client(srv.base);
  const token = await c.csrf('/');
  await c.post('/lead', { form: { _csrf: token, first_name: 'Esp', email: 'esp@example.com', privacy_consent: 'yes', marketing_consent: 'yes' } });
  assert.ok(await waitFor(() => received.length >= 1), 'lead.created delivered');
  const first = JSON.parse(received[0].body);
  assert.equal(first.event, 'lead.created');
  assert.equal(first.lead.marketing_consent, true);
  assert.equal(received[0].sig, crypto.createHmac('sha256', 'esp-secret').update(received[0].body).digest('hex'));

  const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get('esp@example.com');
  require('../src/services/emails').unsubscribe(lead.id, 'test');
  assert.ok(await waitFor(() => received.some((r) => JSON.parse(r.body).event === 'lead.unsubscribed')), 'lead.unsubscribed delivered');
  assert.equal(srv.db.prepare('SELECT esp_sync_status FROM leads WHERE id = ?').get(lead.id).esp_sync_status, 'synced');
});

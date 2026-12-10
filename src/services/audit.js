'use strict';
const db = require('../db');
const { hashIp } = require('../lib/crypto');

function log(req, action, entityType = null, entityId = null, details = null) {
  const user = req && req.admin;
  try {
    db.get()
      .prepare('INSERT INTO audit_logs (user_id, user_email, action, entity_type, entity_id, details, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(user ? user.id : null, user ? user.email : null, action, entityType, entityId === null ? null : String(entityId), details ? JSON.stringify(details) : null, req ? hashIp(req.ip) : null, db.now());
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[audit] failed to write log', e.message);
  }
}

function system(action, entityType, entityId, details) {
  log(null, action, entityType, entityId, details);
}

module.exports = { log, system };

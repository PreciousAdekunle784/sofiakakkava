'use strict';
const db = require('../db');
const { schema, index } = require('./contentSchema');
const { clean, safeUrl } = require('../lib/validate');

let cache = null;
function load() {
  if (!cache) {
    cache = new Map();
    for (const r of db.get().prepare('SELECT key, value FROM funnel_content').all()) cache.set(r.key, r.value);
  }
  return cache;
}
function invalidate() {
  cache = null;
}

function raw(key) {
  const c = load();
  if (c.has(key)) return c.get(key);
  const f = index.get(key);
  if (!f) return '';
  return f.type === 'list' ? JSON.stringify(f.default || []) : f.default ?? '';
}

function get(key) {
  return raw(key) ?? '';
}

function list(key) {
  try {
    const v = JSON.parse(raw(key) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function on(key) {
  return raw(key) === 'true';
}

/** Returns a media id for image fields ('' when not set). */
function image(key) {
  return raw(key) || '';
}

function isCustomised(key) {
  return load().has(key);
}

function save(key, value, user) {
  db.get()
    .prepare(`INSERT INTO funnel_content (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(key, value, user, db.now());
}

/** Validates and persists one admin content group submitted as a form body. */
function saveGroup(groupName, body, user) {
  const group = schema.find((g) => g.group === groupName);
  if (!group) throw new Error('Unknown content group');
  const changed = [];
  db.get().transaction(() => {
    for (const section of group.sections) {
      for (const f of section.fields) {
        const formKey = f.key.replace(/\./g, '__');
        let value;
        if (f.type === 'toggle') {
          value = body[formKey] === 'true' ? 'true' : 'false';
        } else if (f.type === 'list') {
          const rows = Array.isArray(body[formKey]) ? body[formKey] : Object.values(body[formKey] || {});
          const items = rows
            .map((row) => {
              const item = {};
              for (const sub of f.itemFields) item[sub.name] = clean(row?.[sub.name], { max: 1200, multiline: !!sub.multiline });
              return item;
            })
            .filter((item) => Object.values(item).some(Boolean))
            .slice(0, 30);
          value = JSON.stringify(items);
        } else if (f.type === 'image') {
          const v = clean(body[formKey], { max: 20 });
          value = /^\d*$/.test(v) ? v : '';
        } else if (/_url$/.test(f.key)) {
          value = safeUrl(body[formKey]);
        } else {
          value = clean(body[formKey], { max: f.type === 'textarea' ? 4000 : 400, multiline: f.type === 'textarea' });
        }
        if (value !== raw(f.key)) {
          save(f.key, value, user);
          changed.push(f.key);
        }
      }
    }
  })();
  invalidate();
  return changed;
}

function resetKey(key, user) {
  db.get().prepare('DELETE FROM funnel_content WHERE key = ?').run(key);
  invalidate();
  return user;
}

module.exports = { get, list, on, image, raw, save, saveGroup, resetKey, isCustomised, invalidate, schema };

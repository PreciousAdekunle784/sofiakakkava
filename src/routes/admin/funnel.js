'use strict';
/** Funnel content editor, media library & lead magnet, testimonials and case studies. */
const express = require('express');
const multer = require('multer');
const db = require('../../db');
const audit = require('../../services/audit');
const content = require('../../services/content');
const settings = require('../../services/settings');
const storage = require('../../services/storage');
const { clean, toInt } = require('../../lib/validate');
const { requirePermission } = require('../../middleware/auth');
const { verifyCsrfAfterUpload } = require('../../middleware/security');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: storage.LIMITS.lead_magnet, files: 1, fields: 20 } });

router.get('/', (req, res) => {
  const d = db.get();
  res.render('admin/funnel', {
    title: 'Funnel content',
    groups: content.schema,
    customised: Object.fromEntries(d.prepare('SELECT key, updated_at, updated_by FROM funnel_content').all().map((r) => [r.key, r])),
    counts: {
      testimonials: d.prepare('SELECT COUNT(*) n FROM testimonials').get().n,
      testimonialsPublished: d.prepare('SELECT COUNT(*) n FROM testimonials WHERE is_published = 1').get().n,
      cases: d.prepare('SELECT COUNT(*) n FROM case_studies').get().n,
      media: d.prepare(`SELECT COUNT(*) n FROM media WHERE kind = 'image'`).get().n,
    },
    leadMagnet: storage.getMedia(settings.get('leadmagnet.media_id')),
  });
});

// ── Content groups ──
router.get('/content/:group', (req, res) => {
  const group = content.schema.find((g) => g.group === req.params.group);
  if (!group) return res.status(404).render('admin/not-found', { title: 'Not found' });
  const images = db.get().prepare(`SELECT * FROM media WHERE kind = 'image' ORDER BY created_at DESC`).all();
  res.render('admin/content-edit', { title: group.title, group, content, images, imageUrl: storage.imageUrl });
});

router.post('/content/:group', requirePermission('edit_content'), (req, res) => {
  const group = content.schema.find((g) => g.group === req.params.group);
  if (!group) return res.status(404).render('admin/not-found', { title: 'Not found' });
  const changed = content.saveGroup(group.group, req.body, req.admin.email);
  if (changed.length) audit.log(req, 'content.updated', 'content_group', group.group, { keys: changed });
  res.flash('success', changed.length ? `Saved ${changed.length} change(s). The live page is updated.` : 'No changes to save.');
  res.redirect(303, `/admin/funnel/content/${group.group}`);
});

router.post('/content/:group/reset', requirePermission('edit_content'), (req, res) => {
  const key = String(req.body.key || '');
  const group = content.schema.find((g) => g.group === req.params.group);
  if (group && group.sections.some((s) => s.fields.some((f) => f.key === key))) {
    content.resetKey(key);
    audit.log(req, 'content.reset', 'content', key);
    res.flash('success', 'Field restored to its default text.');
  }
  res.redirect(303, `/admin/funnel/content/${req.params.group}`);
});

// ── Media library & lead magnet ──
router.get('/media', (req, res) => {
  const d = db.get();
  res.render('admin/media', {
    title: 'Media & lead magnet',
    images: d.prepare(`SELECT * FROM media WHERE kind = 'image' ORDER BY created_at DESC`).all(),
    pdfs: d.prepare(`SELECT * FROM media WHERE kind = 'lead_magnet' ORDER BY created_at DESC`).all(),
    activeId: settings.get('leadmagnet.media_id'),
    imageUrl: storage.imageUrl,
  });
});

function handleUpload(kind) {
  return (req, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.flash('error', err.code === 'LIMIT_FILE_SIZE' ? 'File is too large.' : 'Upload failed.');
        return res.redirect(303, '/admin/funnel/media');
      }
      return verifyCsrfAfterUpload(req, res, (csrfErr) => {
        if (csrfErr) {
          res.flash('error', csrfErr.message);
          return res.redirect(303, '/admin/funnel/media');
        }
        try {
          if (!req.file) throw new Error('Choose a file to upload.');
          const id = storage.saveUpload({ buffer: req.file.buffer, originalName: req.file.originalname, kind, altText: clean(req.body.alt_text, { max: 200 }), user: req.admin.email });
          if (kind === 'lead_magnet' && req.body.activate === '1') settings.set('leadmagnet.media_id', String(id), req.admin.email);
          audit.log(req, 'media.uploaded', 'media', id, { kind, name: req.file.originalname });
          res.flash('success', kind === 'lead_magnet' ? 'Lead magnet uploaded.' : 'Image uploaded. Select it in any image field under Funnel content.');
        } catch (e) {
          res.flash('error', e.message);
        }
        return res.redirect(303, '/admin/funnel/media');
      });
    });
  };
}

router.post('/media/image', requirePermission('edit_content'), handleUpload('image'));
router.post('/media/lead-magnet', requirePermission('edit_content'), handleUpload('lead_magnet'));

router.post('/media/:id/activate', requirePermission('edit_content'), (req, res) => {
  const m = storage.getMedia(req.params.id);
  if (m && m.kind === 'lead_magnet') {
    settings.set('leadmagnet.media_id', String(m.id), req.admin.email);
    audit.log(req, 'leadmagnet.activated', 'media', m.id);
    res.flash('success', `“${m.original_name}” is now the framework every lead receives.`);
  }
  res.redirect(303, '/admin/funnel/media');
});

router.post('/media/:id/delete', requirePermission('edit_content'), (req, res) => {
  const m = storage.getMedia(req.params.id);
  if (!m) return res.redirect(303, '/admin/funnel/media');
  if (String(m.id) === settings.get('leadmagnet.media_id')) {
    res.flash('error', 'This is the active lead magnet. Activate another file first.');
    return res.redirect(303, '/admin/funnel/media');
  }
  storage.deleteMedia(m.id);
  audit.log(req, 'media.deleted', 'media', m.id);
  res.flash('success', 'File deleted. Any field that used it now shows its placeholder.');
  res.redirect(303, '/admin/funnel/media');
});

// ── Testimonials ──
router.get('/testimonials', (req, res) => {
  res.render('admin/testimonials', { title: 'Testimonials', rows: db.get().prepare('SELECT * FROM testimonials ORDER BY position, id').all() });
});

router.get('/testimonials/:id', (req, res) => {
  const row = req.params.id === 'new' ? { id: 'new', is_verified: 0, is_published: 0, show_on: 'both', position: 0 } : db.get().prepare('SELECT * FROM testimonials WHERE id = ?').get(toInt(req.params.id));
  if (!row) return res.status(404).render('admin/not-found', { title: 'Not found' });
  res.render('admin/testimonial-edit', { title: row.id === 'new' ? 'New testimonial' : row.name, row, errors: {}, images: db.get().prepare(`SELECT * FROM media WHERE kind = 'image' ORDER BY created_at DESC`).all(), imageUrl: storage.imageUrl });
});

router.post('/testimonials/:id', requirePermission('edit_content'), (req, res) => {
  const isNew = req.params.id === 'new';
  const v = {
    name: clean(req.body.name, { max: 120 }), role_title: clean(req.body.role_title, { max: 160 }), quote: clean(req.body.quote, { max: 2000, multiline: true }),
    source_note: clean(req.body.source_note, { max: 500 }), is_verified: req.body.is_verified === '1' ? 1 : 0, show_on: ['landing', 'apply', 'both'].includes(req.body.show_on) ? req.body.show_on : 'both',
    position: toInt(req.body.position, 0, { min: 0, max: 999 }), photo_media_id: /^\d+$/.test(req.body.photo_media_id || '') ? Number(req.body.photo_media_id) : null,
  };
  v.is_published = req.body.is_published === '1' ? 1 : 0;
  const errors = {};
  if (!v.name) errors.name = 'Name is required.';
  if (!v.quote) errors.quote = 'Quote is required.';
  if (v.is_published && !v.is_verified) errors.is_published = 'Only verified, approved testimonials can be published. Confirm approval first.';
  if (Object.keys(errors).length) return res.status(422).render('admin/testimonial-edit', { title: 'Testimonial', row: { ...v, id: req.params.id }, errors, images: db.get().prepare(`SELECT * FROM media WHERE kind = 'image'`).all(), imageUrl: storage.imageUrl });
  const d = db.get();
  const now = db.now();
  let id = toInt(req.params.id);
  if (isNew) {
    id = d.prepare('INSERT INTO testimonials (name, role_title, quote, photo_media_id, source_note, is_verified, is_published, show_on, position, created_at, updated_at) VALUES (@name, @role_title, @quote, @photo_media_id, @source_note, @is_verified, @is_published, @show_on, @position, @now, @now)').run({ ...v, now }).lastInsertRowid;
  } else {
    d.prepare('UPDATE testimonials SET name=@name, role_title=@role_title, quote=@quote, photo_media_id=@photo_media_id, source_note=@source_note, is_verified=@is_verified, is_published=@is_published, show_on=@show_on, position=@position, updated_at=@now WHERE id=@id').run({ ...v, now, id });
  }
  audit.log(req, isNew ? 'testimonial.created' : 'testimonial.updated', 'testimonial', id, { published: v.is_published });
  res.flash('success', 'Testimonial saved.');
  res.redirect(303, '/admin/funnel/testimonials');
});

router.post('/testimonials/:id/delete', requirePermission('edit_content'), (req, res) => {
  db.get().prepare('DELETE FROM testimonials WHERE id = ?').run(toInt(req.params.id));
  audit.log(req, 'testimonial.deleted', 'testimonial', req.params.id);
  res.flash('success', 'Testimonial deleted.');
  res.redirect(303, '/admin/funnel/testimonials');
});

// ── Case studies ──
router.get('/case-studies', (req, res) => {
  res.render('admin/case-studies', { title: 'Case studies', rows: db.get().prepare('SELECT * FROM case_studies ORDER BY is_featured DESC, position, id').all() });
});

router.get('/case-studies/:id', (req, res) => {
  const row = req.params.id === 'new' ? { id: 'new', metrics: '[]', is_verified: 0, is_published: 0, is_featured: 0, position: 0 } : db.get().prepare('SELECT * FROM case_studies WHERE id = ?').get(toInt(req.params.id));
  if (!row) return res.status(404).render('admin/not-found', { title: 'Not found' });
  res.render('admin/case-study-edit', { title: row.id === 'new' ? 'New case study' : row.client_name, row, metrics: safeJson(row.metrics), errors: {}, images: db.get().prepare(`SELECT * FROM media WHERE kind = 'image'`).all(), imageUrl: storage.imageUrl });
});

function safeJson(s) {
  try {
    const v = JSON.parse(s || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

router.post('/case-studies/:id', requirePermission('edit_content'), (req, res) => {
  const isNew = req.params.id === 'new';
  const rows = Array.isArray(req.body.metrics) ? req.body.metrics : Object.values(req.body.metrics || {});
  const metrics = rows.map((m) => ({ value: clean(m && m.value, { max: 40 }), label: clean(m && m.label, { max: 120 }) })).filter((m) => m.value || m.label).slice(0, 6);
  const v = {
    client_name: clean(req.body.client_name, { max: 120 }), headline: clean(req.body.headline, { max: 200 }), summary: clean(req.body.summary, { max: 3000, multiline: true }),
    starting_point: clean(req.body.starting_point, { max: 300 }), strategic_changes: clean(req.body.strategic_changes, { max: 3000, multiline: true }), metrics: JSON.stringify(metrics),
    disclaimer: clean(req.body.disclaimer, { max: 1000, multiline: true }), source_note: clean(req.body.source_note, { max: 500 }),
    is_verified: req.body.is_verified === '1' ? 1 : 0, is_published: req.body.is_published === '1' ? 1 : 0, is_featured: req.body.is_featured === '1' ? 1 : 0,
    position: toInt(req.body.position, 0, { min: 0, max: 999 }), photo_media_id: /^\d+$/.test(req.body.photo_media_id || '') ? Number(req.body.photo_media_id) : null,
  };
  const errors = {};
  if (!v.client_name) errors.client_name = 'Client name is required.';
  if (!v.headline) errors.headline = 'Headline is required.';
  if (v.is_published && !v.is_verified) errors.is_published = 'Only verified results with client approval can be published.';
  if (v.is_published && !v.disclaimer) errors.disclaimer = 'Published results need a context disclaimer (results are not typical or guaranteed).';
  if (Object.keys(errors).length) return res.status(422).render('admin/case-study-edit', { title: 'Case study', row: { ...v, id: req.params.id }, metrics, errors, images: db.get().prepare(`SELECT * FROM media WHERE kind = 'image'`).all(), imageUrl: storage.imageUrl });
  const d = db.get();
  const now = db.now();
  let id = toInt(req.params.id);
  d.transaction(() => {
    if (v.is_featured) d.prepare('UPDATE case_studies SET is_featured = 0').run();
    if (isNew) {
      id = d.prepare(`INSERT INTO case_studies (client_name, headline, summary, starting_point, strategic_changes, metrics, disclaimer, source_note, is_verified, is_published, is_featured, position, photo_media_id, created_at, updated_at)
        VALUES (@client_name, @headline, @summary, @starting_point, @strategic_changes, @metrics, @disclaimer, @source_note, @is_verified, @is_published, @is_featured, @position, @photo_media_id, @now, @now)`).run({ ...v, now }).lastInsertRowid;
    } else {
      d.prepare(`UPDATE case_studies SET client_name=@client_name, headline=@headline, summary=@summary, starting_point=@starting_point, strategic_changes=@strategic_changes, metrics=@metrics, disclaimer=@disclaimer,
        source_note=@source_note, is_verified=@is_verified, is_published=@is_published, is_featured=@is_featured, position=@position, photo_media_id=@photo_media_id, updated_at=@now WHERE id=@id`).run({ ...v, now, id });
    }
  })();
  audit.log(req, isNew ? 'case_study.created' : 'case_study.updated', 'case_study', id, { published: v.is_published });
  res.flash('success', 'Case study saved.');
  res.redirect(303, '/admin/funnel/case-studies');
});

router.post('/case-studies/:id/delete', requirePermission('edit_content'), (req, res) => {
  db.get().prepare('DELETE FROM case_studies WHERE id = ?').run(toInt(req.params.id));
  audit.log(req, 'case_study.deleted', 'case_study', req.params.id);
  res.flash('success', 'Case study deleted.');
  res.redirect(303, '/admin/funnel/case-studies');
});

module.exports = router;

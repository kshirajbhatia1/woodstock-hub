'use strict';

// Admin routes for posts and evidence: list, create, edit, review, approve,
// send back, unpublish and delete. The same router serves both kinds.
const express = require('express');
const v = require('../../lib/validate');
const { can, allowedStatuses } = require('../../lib/permissions');
const { forbidden } = require('../../lib/auth');
const { cleanRichText, toPlainText } = require('../../lib/sanitize');
const { pagination } = require('../../lib/view-helpers');
const {
  KINDS, HUB_KEYS, SERVICE_CATEGORY_KEYS, EVIDENCE_TYPE_KEYS, STATUS_KEYS,
} = require('../../lib/constants');

function requestedStatus(body, user) {
  const allowed = allowedStatuses(user);
  const wanted = v.oneOf(body.status, STATUS_KEYS, 'draft');
  // A contributor who asks to publish is sent to the approval queue instead.
  return allowed.includes(wanted) ? wanted : 'pending';
}

function commonFields(body, subjects) {
  const hub = v.oneOf(body.hub, HUB_KEYS, 'general');
  const subjectId = v.id(body.subject_id);
  return {
    hub,
    service_category: hub === 'service' ? v.oneOf(body.service_category, SERVICE_CATEGORY_KEYS, null) : null,
    subject_id: subjectId && subjects.byId(subjectId) ? subjectId : null,
    tags: v.text(body.tags, 400),
    consent: v.checkbox(body.consent),
  };
}

function parsePost(req, existing, subjects) {
  const b = req.body || {};
  const values = {
    title: v.text(b.title, 150),
    excerpt: v.text(b.excerpt, 300),
    body_html: cleanRichText(b.body_html),
    author_name: v.text(b.author_name, 80),
    author_grade: v.text(b.author_grade, 20) || null,
    cover_alt: v.text(b.cover_alt, 200) || null,
    cover_image: existing ? existing.cover_image : null,
    ...commonFields(b, subjects),
    status: requestedStatus(b, req.user),
  };
  if (v.checkbox(b.remove_cover)) values.cover_image = null;
  if (req.upload) values.cover_image = req.upload.filename;

  const errors = {};
  if (req.uploadError) errors.cover = req.uploadError;
  if (!values.title) errors.title = 'Give the post a title.';
  if (!values.author_name) errors.author_name = 'Enter the student author’s name (it is only shown publicly with consent).';
  if (values.status !== 'draft' && toPlainText(values.body_html, 1000).length < 40) {
    errors.body_html = 'Write the article (at least a few sentences) before submitting it.';
  }
  if (values.cover_image && !values.cover_alt) errors.cover_alt = 'Describe the cover image for people using screen readers.';
  if (!values.excerpt) values.excerpt = toPlainText(values.body_html, 200);
  return { values, errors };
}

function parseEvidence(req, existing, subjects) {
  const b = req.body || {};
  const values = {
    title: v.text(b.title, 150),
    type: v.oneOf(b.type, EVIDENCE_TYPE_KEYS, 'photo'),
    description: v.multiline(b.description, 1500),
    reflection: v.multiline(b.reflection, 8000),
    link_url: v.webUrl(b.link_url) || null,
    student_name: v.text(b.student_name, 120),
    student_grade: v.text(b.student_grade, 20) || null,
    event_date: v.isoDate(b.event_date) || null,
    file_alt: v.text(b.file_alt, 200) || null,
    file: existing ? existing.file : null,
    ...commonFields(b, subjects),
    status: requestedStatus(b, req.user),
  };
  if (v.checkbox(b.remove_file)) values.file = null;
  if (req.upload) values.file = req.upload.filename;

  const errors = {};
  if (req.uploadError) errors.file = req.uploadError;
  if (!values.title) errors.title = 'Give the evidence a title.';
  if (b.link_url && !values.link_url) errors.link_url = 'Enter a full web address starting with https://';

  if (values.status !== 'draft') {
    const fileName = values.file || '';
    const isImage = /\.(jpg|png|webp|gif)$/.test(fileName);
    if (values.type === 'photo' && !isImage) errors.file = 'Upload the photo (JPG, PNG, WEBP or GIF).';
    if (values.type === 'report' && !fileName && !values.link_url) errors.file = 'Upload the report (PDF) or add a link to it.';
    if (values.type === 'video' && !values.link_url && !/\.mp4$/.test(fileName)) {
      errors.link_url = 'Add a link to the video (YouTube or Vimeo work best) or upload an MP4.';
    }
    if (values.type === 'reflection' && values.reflection.length < 40) {
      errors.reflection = 'Write the reflection (a few sentences at least).';
    }
  }
  if (values.type === 'photo' && values.file && !values.file_alt) {
    errors.file_alt = 'Describe the photo for people using screen readers.';
  }
  return { values, errors };
}

module.exports = function contentRoutes({ models, uploader }, kind) {
  const router = express.Router();
  const { content, subjects, audit } = models;
  const K = KINDS[kind];
  const parse = kind === 'post' ? parsePost : parseEvidence;
  const upload = kind === 'post' ? uploader.image('cover') : uploader.any('file');
  const formView = kind === 'post' ? 'admin/post-form' : 'admin/evidence-form';
  const noun = kind === 'post' ? 'post' : 'evidence item';

  function loadItem(req, res, next) {
    const id = v.id(req.params.id);
    const item = id ? content.getById(kind, id) : null;
    if (!item) return next();
    req.item = item;
    return next();
  }

  function renderForm(res, { item = null, values, errors = {}, status = 200 }) {
    return res.status(status).render(formView, {
      title: item ? `Edit ${noun}` : kind === 'post' ? 'Write a post' : 'Add evidence',
      kind,
      K,
      item,
      values,
      errors,
      subjects: subjects.list(),
      statuses: allowedStatuses(res.locals.currentUser),
    });
  }

  function logStatus(user, action, item) {
    audit.log(user, `${action} ${noun}`, kind, item.id, item.title);
  }

  // --- List -----------------------------------------------------------------
  router.get('/', (req, res) => {
    const status = v.oneOf(req.query.status, STATUS_KEYS, '');
    const q = v.text(req.query.q, 100);
    const mineOnly = !can.editAny(req.user) || req.query.mine === '1';
    const perPage = 20;
    const page = v.page(req.query.page);
    const { items, total } = content.list(
      kind,
      { status, q, createdBy: mineOnly ? req.user.id : null },
      { limit: perPage, offset: (page - 1) * perPage, order: 'updated' }
    );
    res.render('admin/content-list', {
      title: K.plural,
      kind,
      K,
      items,
      total,
      filters: { status, q, mine: mineOnly && can.editAny(req.user) ? '1' : '' },
      mineOnly,
      pager: pagination(total, page, perPage),
    });
  });

  // --- Create ---------------------------------------------------------------
  router.get('/new', (req, res) => {
    const values =
      kind === 'post'
        ? { hub: req.query.hub || 'thought', author_name: req.user.name, author_grade: req.user.grade || '', status: can.approve(req.user) ? 'draft' : 'pending' }
        : { type: 'photo', hub: 'service', student_name: req.user.name, student_grade: req.user.grade || '', status: can.approve(req.user) ? 'draft' : 'pending' };
    renderForm(res, { values });
  });

  router.post('/', upload, (req, res) => {
    const { values, errors } = parse(req, null, subjects);
    if (Object.keys(errors).length) return renderForm(res, { values, errors, status: 400 });
    const id = content.save(kind, null, values, req.user);
    const item = content.getById(kind, id);
    logStatus(req.user, values.status === 'published' ? 'published' : values.status === 'pending' ? 'submitted' : 'drafted', item);
    req.flash('success', flashFor(values.status, noun));
    return res.redirect(`${K.adminPath}/${id}/${values.status === 'draft' ? 'edit' : 'review'}`);
  });

  // --- Edit -----------------------------------------------------------------
  router.get('/:id/edit', loadItem, (req, res, next) => {
    if (!req.item) return next();
    if (!can.editItem(req.user, req.item)) return next(forbidden('Published work can only be changed by an admin.'));
    const values = { ...req.item, tags: req.item.tags.map((t) => t.name).join(', ') };
    return renderForm(res, { item: req.item, values });
  });

  router.post('/:id', loadItem, (req, res, next) => {
    if (!req.item) return next();
    if (!can.editItem(req.user, req.item)) return next(forbidden('Published work can only be changed by an admin.'));
    return upload(req, res, (err) => {
      if (err) return next(err);
      const { values, errors } = parse(req, req.item, subjects);
      if (Object.keys(errors).length) return renderForm(res, { item: req.item, values, errors, status: 400 });
      content.save(kind, req.item.id, values, req.user);
      const changed = values.status !== req.item.status;
      logStatus(
        req.user,
        changed ? (values.status === 'published' ? 'published' : values.status === 'pending' ? 'submitted' : 'moved to draft') : 'edited',
        { ...req.item, title: values.title }
      );
      req.flash('success', changed ? flashFor(values.status, noun) : 'Changes saved.');
      return res.redirect(`${K.adminPath}/${req.item.id}/${values.status === 'draft' ? 'edit' : 'review'}`);
    });
  });

  // --- Review (preview with approval actions) --------------------------------
  router.get('/:id/review', loadItem, (req, res, next) => {
    if (!req.item) return next();
    if (!can.viewItem(req.user, req.item)) return next(forbidden());
    return res.render('admin/review-item', { title: `Review: ${req.item.title}`, kind, K, item: req.item });
  });

  // --- Approval actions -------------------------------------------------------
  function approverAction(handler) {
    return [
      loadItem,
      (req, res, next) => {
        if (!req.item) return next();
        if (!can.approve(req.user)) return next(forbidden('Only admins and the department sponsor can approve work.'));
        handler(req, res);
        return res.redirect(v.safeNext(req.body.return_to, `${K.adminPath}/${req.item.id}/review`));
      },
    ];
  }

  router.post('/:id/approve', approverAction((req) => {
    content.approve(kind, req.item.id, req.user);
    logStatus(req.user, 'approved', req.item);
    req.flash('success', `Approved and published “${req.item.title}”.`);
  }));

  router.post('/:id/send-back', approverAction((req) => {
    const note = v.multiline(req.body.note, 1000) || 'Please revise and resubmit.';
    content.sendBack(kind, req.item.id, req.user, note);
    logStatus(req.user, 'sent back', req.item);
    req.flash('success', `Sent “${req.item.title}” back to the author with your note.`);
  }));

  router.post('/:id/unpublish', approverAction((req) => {
    content.unpublish(kind, req.item.id, req.user);
    logStatus(req.user, 'unpublished', req.item);
    req.flash('success', `“${req.item.title}” is no longer public. It is now a draft.`);
  }));

  router.post('/:id/delete', loadItem, (req, res, next) => {
    if (!req.item) return next();
    if (!can.deleteItem(req.user, req.item)) return next(forbidden());
    content.remove(kind, req.item.id);
    logStatus(req.user, 'deleted', req.item);
    req.flash('success', `Deleted “${req.item.title}”.`);
    return res.redirect(K.adminPath);
  });

  return router;
};

function flashFor(status, noun) {
  if (status === 'published') return `The ${noun} is published.`;
  if (status === 'pending') return `Submitted. The ${noun} is now waiting for approval.`;
  return 'Saved as a draft.';
}

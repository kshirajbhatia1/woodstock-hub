'use strict';

const express = require('express');
const v = require('../lib/validate');
const { pagination } = require('../lib/view-helpers');
const { HUB_KEYS, EVIDENCE_TYPE_KEYS, SERVICE_CATEGORY_KEYS } = require('../lib/constants');

const TAG_RE = /^[a-z0-9-]{1,40}$/;

/** Mixes posts and evidence into one list, newest first. */
function merge(...lists) {
  return lists.flat().sort((a, b) => String(b.published_at).localeCompare(String(a.published_at)));
}

module.exports = function publicRoutes({ models, db }) {
  const router = express.Router();
  const { content, subjects, users } = models;
  const uploadInfo = db.prepare('SELECT original_name, mime, size FROM uploads WHERE filename = ?');

  router.get('/', (req, res) => {
    res.render('home', {
      title: null,
      latest: content.listPublished('post', {}, { limit: 3 }).items,
      evidence: content.listPublished('evidence', {}, { limit: 4 }).items,
      counts: content.hubCounts(),
    });
  });

  // --- Blog -----------------------------------------------------------------
  router.get('/blog', (req, res) => {
    const filters = {
      hub: v.oneOf(req.query.hub, HUB_KEYS, ''),
      q: v.text(req.query.q, 100),
      tag: TAG_RE.test(req.query.tag || '') ? req.query.tag : '',
    };
    const perPage = 9;
    const page = v.page(req.query.page);
    const { items, total } = content.listPublished('post', filters, { limit: perPage, offset: (page - 1) * perPage });
    res.render('blog/index', {
      title: 'Blog',
      items,
      total,
      filters,
      tag: filters.tag ? content.tagBySlug(filters.tag) : null,
      popularTags: content.popularTags('post', 14),
      pager: pagination(total, page, perPage),
    });
  });

  router.get('/blog/:slug', (req, res, next) => {
    const post = content.getPublishedBySlug('post', req.params.slug);
    if (!post) return next();
    const related = content.listPublished('post', { hub: post.hub, excludeId: post.id }, { limit: 3 }).items;
    return res.render('blog/show', { title: post.title, post, related });
  });

  // --- Evidence library -----------------------------------------------------
  router.get('/evidence', (req, res) => {
    const filters = {
      type: v.oneOf(req.query.type, EVIDENCE_TYPE_KEYS, ''),
      hub: v.oneOf(req.query.hub, HUB_KEYS, ''),
      q: v.text(req.query.q, 100),
      tag: TAG_RE.test(req.query.tag || '') ? req.query.tag : '',
    };
    const perPage = 12;
    const page = v.page(req.query.page);
    const { items, total } = content.listPublished('evidence', filters, { limit: perPage, offset: (page - 1) * perPage });
    res.render('evidence/index', {
      title: 'Evidence library',
      items,
      total,
      filters,
      tag: filters.tag ? content.tagBySlug(filters.tag) : null,
      popularTags: content.popularTags('evidence', 14),
      pager: pagination(total, page, perPage),
    });
  });

  router.get('/evidence/:slug', (req, res, next) => {
    const item = content.getPublishedBySlug('evidence', req.params.slug);
    if (!item) return next();
    const fileInfo = item.file ? uploadInfo.get(item.file) || null : null;
    const related = content.listPublished('evidence', { hub: item.hub, excludeId: item.id }, { limit: 3 }).items;
    return res.render('evidence/show', { title: item.title, item, fileInfo, related });
  });

  // --- Hubs -----------------------------------------------------------------
  router.get('/thought-leadership', (req, res) => {
    const subject = req.query.subject ? subjects.bySlug(req.query.subject) : null;
    const filters = { hub: 'thought', subjectId: subject ? subject.id : null };
    const articles = content.listPublished('post', filters, { limit: 12 });
    const evidence = content.listPublished('evidence', filters, { limit: 6 });
    res.render('hubs/thought', {
      title: 'Thought Leadership',
      hub: 'thought',
      subject,
      subjectsWithArticles: subjects.withThoughtArticles(),
      articles,
      evidence,
    });
  });

  router.get('/service-hub', (req, res) => {
    const sections = SERVICE_CATEGORY_KEYS.map((category) => {
      const posts = content.listPublished('post', { hub: 'service', category }, { limit: 6 }).items;
      const evidence = content.listPublished('evidence', { hub: 'service', category }, { limit: 6 }).items;
      return { category, items: merge(posts, evidence).slice(0, 6) };
    });
    const otherPosts = content.listPublished('post', { hub: 'service' }, { limit: 30 }).items;
    const otherEvidence = content.listPublished('evidence', { hub: 'service' }, { limit: 30 }).items;
    const other = merge(otherPosts, otherEvidence).filter((i) => !i.service_category).slice(0, 6);
    res.render('hubs/service', { title: 'Service Hub', hub: 'service', sections, other });
  });

  router.get('/innovation-hub', (req, res) => {
    const posts = content.listPublished('post', { hub: 'innovation' }, { limit: 24 }).items;
    const evidence = content.listPublished('evidence', { hub: 'innovation' }, { limit: 24 }).items;
    res.render('hubs/innovation', { title: 'Innovation Hub', hub: 'innovation', items: merge(posts, evidence).slice(0, 24) });
  });

  // --- About ----------------------------------------------------------------
  router.get('/about', (req, res) => {
    res.render('about', { title: 'About & Team', team: users.team() });
  });

  return router;
};

'use strict';

const express = require('express');
const { requireLogin, requirePermission } = require('../../lib/auth');
const { can } = require('../../lib/permissions');

module.exports = function adminRoutes(deps) {
  const router = express.Router();
  const { content, audit } = deps.models;

  // Everything under /admin needs a signed-in, active account.
  router.use(requireLogin);
  router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    res.locals.adminSection = req.path.split('/')[1] || 'dashboard';
    res.locals.pendingCount = can.approve(req.user) ? content.stats().pending : 0;
    next();
  });

  router.get('/', (req, res) => {
    if (can.approve(req.user)) {
      return res.render('admin/dashboard', {
        title: 'Dashboard',
        stats: content.stats(),
        queue: content.pendingQueue(10),
        activity: audit.recent(8),
      });
    }
    const mine = (kind) => content.list(kind, { createdBy: req.user.id }, { limit: 10, order: 'updated' }).items;
    const myItems = [...mine('post'), ...mine('evidence')]
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
      .slice(0, 10);
    return res.render('admin/dashboard-contributor', {
      title: 'Dashboard',
      myStats: content.myStats(req.user.id),
      myItems,
    });
  });

  // The department-sponsor view: everything awaiting approval, with privacy checks.
  router.get('/review', requirePermission(can.approve), (req, res) => {
    res.render('admin/review', {
      title: req.user.role === 'sponsor' ? 'Sponsor review' : 'Review queue',
      queue: content.pendingQueue(200),
      recent: content.recentlyPublished(10),
    });
  });

  router.use('/posts', require('./content')(deps, 'post'));
  router.use('/evidence', require('./content')(deps, 'evidence'));
  router.use('/uploads', require('./uploads')(deps));
  router.use('/users', require('./users')(deps));
  router.use('/account', require('./account')(deps));

  return router;
};

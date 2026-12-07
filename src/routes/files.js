'use strict';

// Serves uploaded files. Visitors only get files that belong to published,
// consented content; signed-in team members can see everything for review.
const path = require('path');
const express = require('express');
const { FILENAME_RE } = require('../lib/uploads');

module.exports = function fileRoutes({ db, config }) {
  const router = express.Router();
  const find = db.prepare('SELECT filename, original_name, mime, is_public FROM uploads WHERE filename = ?');

  router.get('/uploads/:name', (req, res, next) => {
    const { name } = req.params;
    if (!FILENAME_RE.test(name)) return next();
    const file = find.get(name);
    if (!file || (!file.is_public && !req.user)) return next(); // 404, so private files can't be probed

    const headers = {
      'Content-Type': file.mime,
      'Cache-Control': file.is_public ? 'public, max-age=86400' : 'private, no-store',
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    };
    if (file.mime === 'application/pdf') {
      headers['Content-Disposition'] = `inline; filename="${file.original_name.replace(/"/g, '')}"`;
    }
    return res.sendFile(path.join(config.uploadDir, file.filename), { headers, dotfiles: 'deny' }, (err) => {
      if (err && !res.headersSent) next(err.code === 'ENOENT' ? undefined : err);
    });
  });

  return router;
};

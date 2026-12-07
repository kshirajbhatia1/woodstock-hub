'use strict';

// File uploads: multer writes to /uploads with a random name, then we check
// the file's first bytes really match an allowed type before keeping it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const TYPES = {
  'image/jpeg': { ext: 'jpg', exts: ['.jpg', '.jpeg'], image: true, sig: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', exts: ['.png'], image: true, sig: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', exts: ['.webp'], image: true, sig: (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  'image/gif': { ext: 'gif', exts: ['.gif'], image: true, sig: (b) => ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6)) },
  'application/pdf': { ext: 'pdf', exts: ['.pdf'], image: false, sig: (b) => b.toString('ascii', 0, 5) === '%PDF-' },
  'video/mp4': { ext: 'mp4', exts: ['.mp4', '.m4v'], image: false, sig: (b) => b.toString('ascii', 4, 8) === 'ftyp' },
};

const IMAGE_TYPES = Object.keys(TYPES).filter((t) => TYPES[t].image);
const ALL_TYPES = Object.keys(TYPES);
const FILENAME_RE = /^[a-f0-9-]{36}\.(?:jpg|png|webp|gif|pdf|mp4)$/;

function uploadError(message) {
  const err = new Error(message);
  err.status = 400;
  err.expose = true;
  return err;
}

function detectType(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    return ALL_TYPES.find((mime) => TYPES[mime].sig(buf)) || null;
  } finally {
    fs.closeSync(fd);
  }
}

function removeQuietly(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch {
    // Already gone.
  }
}

function createUploader({ db, uploadDir, maxBytes }) {
  fs.mkdirSync(uploadDir, { recursive: true });
  const insert = db.prepare(
    'INSERT INTO uploads (filename, original_name, mime, size, uploaded_by) VALUES (?, ?, ?, ?, ?)'
  );

  const storage = multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.tmp`),
  });

  function middleware(field, allowedTypes) {
    const upload = multer({
      storage,
      limits: { fileSize: maxBytes, files: 1, fields: 60, fieldSize: 400 * 1024 },
      fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const ok = allowedTypes.some((t) => TYPES[t].exts.includes(ext));
        if (!ok) return cb(uploadError(`That file type isn't allowed. Use: ${describeTypes(allowedTypes)}.`));
        return cb(null, true);
      },
    }).single(field);

    // Problems with the file are put on req.uploadError (rather than thrown) so the
    // route can show the form again with the person's other answers intact.
    return function handleUpload(req, res, next) {
      upload(req, res, (err) => {
        if (err) {
          if (req.file && req.file.path) removeQuietly(req.file.path);
          req.file = null;
          if (err instanceof multer.MulterError) {
            const mb = Math.round(maxBytes / (1024 * 1024));
            req.uploadError =
              err.code === 'LIMIT_FILE_SIZE' ? `That file is too big. The limit is ${mb} MB.` : 'The upload could not be read.';
            return next();
          }
          if (err.expose) {
            req.uploadError = err.message;
            return next();
          }
          return next(err);
        }
        req.body = req.body || {};
        if (!req.file) return next();

        // Check the real contents, not just the name the browser sent.
        const detected = detectType(req.file.path);
        if (!detected || !allowedTypes.includes(detected)) {
          removeQuietly(req.file.path);
          req.file = null;
          req.uploadError = `That file doesn't look like a ${describeTypes(allowedTypes)} file.`;
          return next();
        }
        const finalName = `${path.basename(req.file.path, '.tmp')}.${TYPES[detected].ext}`;
        const finalPath = path.join(uploadDir, finalName);
        fs.renameSync(req.file.path, finalPath);
        const original = path.basename(req.file.originalname || 'upload').replace(/[^\w.\- ]+/g, '_').slice(0, 120);
        insert.run(finalName, original, detected, req.file.size, req.user ? req.user.id : null);
        req.upload = {
          filename: finalName,
          mime: detected,
          size: req.file.size,
          originalName: original,
          isImage: TYPES[detected].image,
        };
        return next();
      });
    };
  }

  return {
    image: (field) => middleware(field, IMAGE_TYPES),
    any: (field) => middleware(field, ALL_TYPES),
  };
}

function describeTypes(types) {
  return [...new Set(types.map((t) => TYPES[t].ext.toUpperCase()))].join(', ');
}

/**
 * Recalculates which uploaded files may be shown to the public.
 * A file is public only if it belongs to a *published* item whose consent
 * box is ticked. Everything else (drafts, pending work, items without consent)
 * stays visible to signed-in team members only.
 */
function syncPublicFiles(db) {
  const { referencedUploads } = require('./sanitize');
  const publicFiles = new Set();

  for (const p of db.prepare("SELECT cover_image, body_html FROM posts WHERE status = 'published' AND consent = 1").all()) {
    if (p.cover_image) publicFiles.add(p.cover_image);
    referencedUploads(p.body_html).forEach((f) => publicFiles.add(f));
  }
  for (const e of db.prepare("SELECT file FROM evidence WHERE status = 'published' AND consent = 1").all()) {
    if (e.file) publicFiles.add(e.file);
  }

  const reset = db.prepare('UPDATE uploads SET is_public = 0 WHERE is_public = 1');
  const mark = db.prepare('UPDATE uploads SET is_public = 1 WHERE filename = ?');
  db.transaction(() => {
    reset.run();
    for (const f of publicFiles) mark.run(f);
  })();
}

module.exports = { createUploader, syncPublicFiles, TYPES, IMAGE_TYPES, FILENAME_RE, describeTypes };

'use strict';

// Image uploads from the rich-text editor. Returns JSON with the image URL.
const express = require('express');

module.exports = function uploadRoutes({ uploader }) {
  const router = express.Router();

  router.post('/image', uploader.image('image'), (req, res) => {
    if (req.uploadError) return res.status(400).json({ error: req.uploadError });
    if (!req.upload) return res.status(400).json({ error: 'Choose an image to upload.' });
    return res.status(201).json({ url: `/uploads/${req.upload.filename}` });
  });

  return router;
};

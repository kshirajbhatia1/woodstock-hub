'use strict';

// Rich-text (HTML) cleaning for blog posts. Only a short list of formatting
// tags survives; scripts, styles, event handlers and outside images are removed.
const sanitizeHtml = require('sanitize-html');

// Images must be files uploaded to this site.
const LOCAL_IMAGE = /^\/uploads\/[a-f0-9-]{36}\.(?:jpg|png|webp|gif)$/;

const BASE = {
  allowedTags: [
    'p', 'br', 'h2', 'h3', 'h4', 'strong', 'em', 'u', 's', 'blockquote',
    'ul', 'ol', 'li', 'a', 'img', 'figure', 'figcaption', 'hr', 'code', 'pre',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'rel'],
    img: ['src', 'alt'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  transformTags: {
    b: 'strong',
    i: 'em',
    h1: 'h2',
    div: 'p',
    a: (tagName, attribs) => ({
      tagName: 'a',
      attribs: { ...attribs, rel: 'noopener noreferrer nofollow' },
    }),
  },
  exclusiveFilter: (frame) =>
    (frame.tag === 'img' && !LOCAL_IMAGE.test(frame.attribs.src || '')) ||
    // Drop empty paragraphs and figures left behind after cleaning.
    ((frame.tag === 'p' || frame.tag === 'figure') && !frame.text.trim() && !frame.mediaChildren.length),
};

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Cleans post HTML before it is saved. If someone typed plain text (no tags),
 * blank lines become paragraphs so it still reads well.
 */
function cleanRichText(input) {
  let html = String(input || '').slice(0, 200000);
  if (!/<[a-z][\s\S]*>/i.test(html)) {
    html = html
      .split(/\n\s*\n/)
      .map((para) => para.trim())
      .filter(Boolean)
      .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br>')}</p>`)
      .join('\n');
  }
  return sanitizeHtml(html, BASE);
}

/**
 * Prepares saved HTML for a public page. Cleans it again (defence in depth),
 * and when consent is not recorded removes every image.
 */
function renderRichText(html, { allowImages = true } = {}) {
  if (allowImages) return sanitizeHtml(html || '', BASE);
  return sanitizeHtml(html || '', {
    ...BASE,
    allowedTags: BASE.allowedTags.filter((t) => t !== 'img' && t !== 'figcaption'),
  });
}

/** True if the HTML contains at least one image. */
function hasImages(html) {
  return /<img\b/i.test(html || '');
}

/** Upload filenames referenced in a block of HTML. */
function referencedUploads(html) {
  const names = new Set();
  const re = /\/uploads\/([a-f0-9-]{36}\.(?:jpg|png|webp|gif|pdf|mp4))/g;
  let m;
  while ((m = re.exec(html || ''))) names.add(m[1]);
  return [...names];
}

/** Plain-text version of HTML, for excerpts and search snippets. */
function toPlainText(html, max = 300) {
  const textOnly = sanitizeHtml(html || '', { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (textOnly.length <= max) return textOnly;
  return `${textOnly.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

module.exports = { cleanRichText, renderRichText, hasImages, referencedUploads, toPlainText, escapeHtml };

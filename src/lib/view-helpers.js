'use strict';

// Functions available inside every EJS template.
const C = require('./constants');
const { ROLE_LABELS } = require('./permissions');
const { renderRichText, toPlainText } = require('./sanitize');

const DATE_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
const SHORT_FMT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata',
});

function parseDate(value) {
  if (!value) return null;
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(value) {
  const d = parseDate(value);
  return d ? DATE_FMT.format(d) : '';
}

function formatShortDate(value) {
  const d = parseDate(value);
  return d ? SHORT_FMT.format(d) : '';
}

function formatDateTime(value) {
  const d = parseDate(value);
  return d ? TIME_FMT.format(d) : '';
}

/** "2026-12-07T…" for <time datetime>. */
function isoDate(value) {
  const d = parseDate(value);
  return d ? d.toISOString().slice(0, 10) : '';
}

/** A student's name only when consent is recorded on the item. */
function studentName(item) {
  if (!item) return C.ANONYMOUS_STUDENT;
  const name = item.author_name !== undefined ? item.author_name : item.student_name;
  return item.consent && name ? name : C.ANONYMOUS_STUDENT;
}

function studentGrade(item) {
  if (!item) return '';
  return (item.author_grade !== undefined ? item.author_grade : item.student_grade) || '';
}

/** The image to show on a public card or page, or null if none / no consent. */
function publicImage(item) {
  if (!item || !item.consent) return null;
  if (item.kind === 'evidence' || item.type) {
    return item.type === 'photo' && item.file ? `/uploads/${item.file}` : null;
  }
  return item.cover_image ? `/uploads/${item.cover_image}` : null;
}

function imageAlt(item) {
  if (!item) return '';
  return (item.kind === 'evidence' || item.type ? item.file_alt : item.cover_alt) || '';
}

function itemUrl(item) {
  const kind = item.kind || (item.type ? 'evidence' : 'post');
  return `${C.KINDS[kind].publicPath}/${encodeURIComponent(item.slug)}`;
}

function adminItemUrl(kind, id, action = 'review') {
  return `${C.KINDS[kind].adminPath}/${id}/${action}`;
}

/** Builds a query string from an object, dropping empty values. */
function query(params) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '' && !(key === 'page' && Number(value) === 1)) {
      qs.set(key, value);
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

/** Page links for a list. */
function pagination(total, page, perPage) {
  const pages = Math.max(1, Math.ceil(total / perPage));
  return { page: Math.min(page, pages), pages, prev: page > 1 ? page - 1 : null, next: page < pages ? page + 1 : null };
}

function fileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Turns a YouTube or Vimeo link into a privacy-friendly embed URL, or null. */
function videoEmbed(url) {
  if (!url) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') id = u.searchParams.get('v');
    else {
      const m = u.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/);
      if (m) id = m[1];
    }
  }
  if (id && /^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const m = u.pathname.match(/(\d{5,12})/);
    if (m) return `https://player.vimeo.com/video/${m[1]}?dnt=1`;
  }
  return null;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function excerptOf(item, max = 180) {
  const source = item.excerpt || item.description || toPlainText(item.body_html || item.reflection || '', max);
  return source.length > max ? `${source.slice(0, max).replace(/\s+\S*$/, '')}…` : source;
}

function viewHelpers() {
  return {
    C,
    ROLE_LABELS,
    formatDate,
    formatShortDate,
    formatDateTime,
    isoDate,
    studentName,
    studentGrade,
    publicImage,
    imageAlt,
    itemUrl,
    adminItemUrl,
    query,
    fileSize,
    videoEmbed,
    hostOf,
    excerptOf,
    renderRichText,
    hubLabel: (hub) => (C.HUBS[hub] ? C.HUBS[hub].label : ''),
    statusLabel: (s) => C.STATUSES[s] || s,
    typeLabel: (t) => (C.EVIDENCE_TYPES[t] ? C.EVIDENCE_TYPES[t].label : ''),
    categoryLabel: (c) => (C.SERVICE_CATEGORIES[c] ? C.SERVICE_CATEGORIES[c].label : ''),
  };
}

module.exports = { viewHelpers, pagination, studentName, publicImage, videoEmbed, formatDate };

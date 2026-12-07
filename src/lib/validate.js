'use strict';

// Small, dependency-free input helpers. Every value from a form goes through
// one of these before it reaches the database.

// Control characters except tab, newline and carriage return.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Trimmed single-line text, capped at `max` characters. */
function text(value, max = 200) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(CONTROL_CHARS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/** Trimmed multi-line text (keeps line breaks), capped at `max` characters. */
function multiline(value, max = 5000) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(CONTROL_CHARS, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/** Returns value if it is in `allowed`, otherwise `fallback`. */
function oneOf(value, allowed, fallback = null) {
  return allowed.includes(value) ? value : fallback;
}

/** HTML checkbox: present means true. */
function checkbox(value) {
  return value === 'on' || value === '1' || value === 'true' || value === true ? 1 : 0;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function email(value) {
  const v = text(value, 254).toLowerCase();
  return EMAIL_RE.test(v) ? v : '';
}

/** An http(s) URL, or '' if the value is not a safe absolute web link. */
function webUrl(value) {
  const v = text(value, 500);
  if (!v) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    return u.toString();
  } catch {
    return '';
  }
}

/** A YYYY-MM-DD date, or ''. */
function isoDate(value) {
  const v = text(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return '';
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? '' : v;
}

/** A positive integer id, or null. */
function id(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Page number from a query string (1-based). */
function page(value) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 && n < 10000 ? n : 1;
}

const MIN_PASSWORD = 10;

/** Returns an error message, or '' when the password is acceptable. */
function passwordProblem(password) {
  const p = String(password || '');
  if (p.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (p.length > 200) return 'That password is too long.';
  if (/^(.)\1+$/.test(p)) return 'Choose a password that is not one repeated character.';
  return '';
}

/** Only allow redirects to local admin paths after login. */
function safeNext(value, fallback = '/admin') {
  const v = String(value || '');
  if (/^\/admin(\/[\w\-/?=&%.]*)?$/.test(v) && !v.startsWith('//')) return v;
  return fallback;
}

module.exports = {
  text,
  multiline,
  oneOf,
  checkbox,
  email,
  webUrl,
  isoDate,
  id,
  page,
  passwordProblem,
  safeNext,
  MIN_PASSWORD,
};

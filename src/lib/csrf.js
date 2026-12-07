'use strict';

// Cross-site request forgery protection (synchronizer token pattern).
// Each logged-in session gets a random token. Every POST must send it back,
// either as a hidden form field (_csrf) or an X-CSRF-Token header. Forms that
// upload files put it in the action URL instead (?_csrf=…), so the check runs
// before any file is written to disk.
const crypto = require('crypto');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Returns this session's token, creating it the first time a form needs one. */
function getToken(req) {
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(32).toString('base64url');
  }
  return req.session.csrfToken;
}

function tokensMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function csrfProtection() {
  return function csrf(req, res, next) {
    // Templates call csrfToken() only when they render a form, so ordinary
    // visitors reading the site never get a cookie.
    res.locals.csrfToken = () => getToken(req);

    if (SAFE_METHODS.has(req.method)) return next();

    const expected = req.session && req.session.csrfToken;
    let sent = req.get('x-csrf-token') || (req.body && req.body._csrf);
    if (!sent && req.is('multipart/form-data')) sent = req.query._csrf;

    if (expected && tokensMatch(String(sent || ''), expected)) return next();

    const err = new Error('Your form expired or came from another site. Go back, refresh the page and try again.');
    err.status = 403;
    err.code = 'EBADCSRFTOKEN';
    return next(err);
  };
}

module.exports = { csrfProtection, getToken };

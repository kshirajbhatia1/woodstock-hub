'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { can } = require('./permissions');

function hashPassword(password, rounds = 12) {
  return bcrypt.hash(String(password), rounds);
}

// When an email isn't found we still compare against a throwaway hash, so a
// failed login takes the same time either way and the form doesn't reveal
// which emails have accounts.
const dummyHashes = new Map();
function dummyHash(rounds) {
  if (!dummyHashes.has(rounds)) {
    dummyHashes.set(rounds, bcrypt.hashSync(crypto.randomBytes(18).toString('hex'), rounds));
  }
  return dummyHashes.get(rounds);
}

async function verifyPassword(password, hash, rounds = 12) {
  if (!hash) {
    await bcrypt.compare(String(password || ''), dummyHash(rounds));
    return false;
  }
  return bcrypt.compare(String(password || ''), hash);
}

/** Loads the signed-in user on every request and drops sessions of deactivated accounts. */
function loadUser(usersModel) {
  return function attachUser(req, res, next) {
    req.user = null;
    const userId = req.session && req.session.userId;
    if (userId) {
      const user = usersModel.findById(userId);
      if (user && user.active) {
        req.user = user;
      } else {
        delete req.session.userId;
      }
    }
    res.locals.currentUser = req.user;
    res.locals.can = can;
    next();
  };
}

function requireLogin(req, res, next) {
  if (req.user) return next();
  if (req.method === 'GET') {
    return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
  }
  const err = new Error('Please sign in first.');
  err.status = 401;
  return next(err);
}

function forbidden(message = 'You do not have permission to do that.') {
  const err = new Error(message);
  err.status = 403;
  return err;
}

/** Route guard: `requirePermission(can.approve)` etc. */
function requirePermission(check, message) {
  return (req, res, next) => (check(req.user) ? next() : next(forbidden(message)));
}

/** Signs a user in, swapping to a fresh session id to prevent session fixation. */
function signIn(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

function signOut(req) {
  return new Promise((resolve) => {
    req.session.destroy(() => resolve());
  });
}

module.exports = {
  hashPassword,
  verifyPassword,
  loadUser,
  requireLogin,
  requirePermission,
  forbidden,
  signIn,
  signOut,
};

'use strict';

const express = require('express');
const { rateLimit } = require('express-rate-limit');
const { hashPassword, verifyPassword, signIn, signOut } = require('../lib/auth');
const v = require('../lib/validate');
const { ROLE_LABELS } = require('../lib/permissions');

module.exports = function authRoutes({ models, config }) {
  const router = express.Router();
  const { users, invites, audit } = models;

  // Slows down password guessing: only failed attempts count.
  const loginLimiter = rateLimit({
    windowMs: config.loginRateLimit.windowMs,
    limit: config.loginRateLimit.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (req, res) => {
      const minutes = Math.ceil(config.loginRateLimit.windowMs / 60000);
      res.status(429).render('login', {
        title: 'Sign in',
        email: v.email(req.body && req.body.email),
        next: v.safeNext(req.body && req.body.next),
        error: `Too many sign-in attempts. Please wait ${minutes} minutes and try again.`,
      });
    },
  });

  router.get('/login', (req, res) => {
    if (req.user) return res.redirect('/admin');
    return res.render('login', {
      title: 'Sign in',
      email: '',
      next: v.safeNext(req.query.next),
      error: null,
    });
  });

  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const email = v.email(req.body.email);
      const password = String(req.body.password || '').slice(0, 200);
      const nextUrl = v.safeNext(req.body.next);
      const user = email ? users.findByEmailWithHash(email) : null;
      const ok = await verifyPassword(password, user && user.password_hash, config.bcryptRounds);

      if (!user || !ok) {
        return res.status(401).render('login', {
          title: 'Sign in',
          email,
          next: nextUrl,
          error: 'That email and password don’t match an account.',
        });
      }
      if (!user.active) {
        return res.status(403).render('login', {
          title: 'Sign in',
          email,
          next: nextUrl,
          error: 'This account has been deactivated. Ask the site owner if you need access again.',
        });
      }

      await signIn(req, user);
      users.touchLogin(user.id);
      audit.log(user, 'signed in');
      return res.redirect(nextUrl);
    } catch (err) {
      return next(err);
    }
  });

  router.post('/logout', async (req, res) => {
    await signOut(req);
    res.clearCookie('wh.sid');
    res.redirect('/');
  });

  // --- Accepting an invite --------------------------------------------------
  const inviteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });

  function renderInvite(res, invite, extra = {}) {
    return res.render('invite', {
      title: 'Join The Woodstock Hub',
      invite,
      roleLabel: invite ? ROLE_LABELS[invite.role] : '',
      values: { name: invite ? invite.name : '' },
      errors: {},
      ...extra,
    });
  }

  router.get('/invite/:token', inviteLimiter, (req, res) => {
    const invite = invites.findValid(req.params.token);
    if (!invite) res.status(404);
    return renderInvite(res, invite);
  });

  router.post('/invite/:token', inviteLimiter, async (req, res, next) => {
    try {
      const invite = invites.findValid(req.params.token);
      if (!invite) return renderInvite(res.status(404), null);

      const name = v.text(req.body.name, 80);
      const password = String(req.body.password || '');
      const errors = {};
      if (!name) errors.name = 'Enter your name.';
      const problem = v.passwordProblem(password);
      if (problem) errors.password = problem;
      else if (password !== String(req.body.password_confirm || '')) errors.password_confirm = 'The two passwords don’t match.';
      if (users.findByEmailWithHash(invite.email)) errors.form = 'An account with this email already exists. Try signing in instead.';

      if (Object.keys(errors).length) {
        return renderInvite(res.status(400), invite, { values: { name }, errors });
      }

      const userId = users.create({
        email: invite.email,
        name,
        passwordHash: await hashPassword(password, config.bcryptRounds),
        role: invite.role,
        invitedBy: invite.created_by,
      });
      invites.markAccepted(invite.id);
      const user = users.findById(userId);
      audit.log(user, 'accepted invite', 'user', userId, ROLE_LABELS[invite.role]);
      await signIn(req, user);
      users.touchLogin(userId);
      req.flash('success', `Welcome to The Woodstock Hub, ${name}.`);
      return res.redirect('/admin');
    } catch (err) {
      return next(err);
    }
  });

  return router;
};

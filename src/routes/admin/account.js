'use strict';

// "My account": profile, Team-page consent and password.
const express = require('express');
const v = require('../../lib/validate');
const { hashPassword, verifyPassword } = require('../../lib/auth');

module.exports = function accountRoutes({ models, config }) {
  const router = express.Router();
  const { users, audit } = models;

  function render(res, extra = {}, status = 200) {
    const me = res.locals.currentUser;
    return res.status(status).render('admin/account', {
      title: 'My account',
      profile: { name: me.name, grade: me.grade || '', bio: me.bio || '', show_on_team: me.show_on_team },
      errors: {},
      ...extra,
    });
  }

  router.get('/', (req, res) => render(res));

  router.post('/profile', (req, res) => {
    const profile = {
      name: v.text(req.body.name, 80),
      grade: v.text(req.body.grade, 20),
      bio: v.multiline(req.body.bio, 400),
      show_on_team: v.checkbox(req.body.show_on_team),
    };
    if (!profile.name) return render(res, { profile, errors: { name: 'Enter your name.' } }, 400);
    users.updateProfile(req.user.id, { ...profile, showOnTeam: profile.show_on_team });
    audit.log(req.user, 'updated profile', 'user', req.user.id);
    req.flash('success', 'Profile saved.');
    return res.redirect('/admin/account');
  });

  router.post('/password', async (req, res, next) => {
    try {
      const current = String(req.body.current_password || '');
      const next1 = String(req.body.new_password || '');
      const errors = {};
      const ok = await verifyPassword(current, users.passwordHash(req.user.id), config.bcryptRounds);
      if (!ok) errors.current_password = 'That isn’t your current password.';
      const problem = v.passwordProblem(next1);
      if (problem) errors.new_password = problem;
      else if (next1 !== String(req.body.new_password_confirm || '')) errors.new_password_confirm = 'The two passwords don’t match.';
      if (Object.keys(errors).length) return render(res, { errors }, 400);

      users.setPasswordHash(req.user.id, await hashPassword(next1, config.bcryptRounds));
      users.removeOtherSessions(req.user.id, req.sessionID);
      audit.log(req.user, 'changed password', 'user', req.user.id);
      req.flash('success', 'Password changed. You have been signed out on other devices.');
      return res.redirect('/admin/account');
    } catch (err) {
      return next(err);
    }
  });

  return router;
};

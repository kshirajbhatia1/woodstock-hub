'use strict';

// User management: invite people, change roles, deactivate and reactivate.
const express = require('express');
const v = require('../../lib/validate');
const { can, ROLE_LABELS } = require('../../lib/permissions');
const { requirePermission, forbidden } = require('../../lib/auth');

module.exports = function userRoutes({ models, config }) {
  const router = express.Router();
  const { users, invites, audit } = models;

  router.use(requirePermission(can.manageUsers, 'Only the owner and admins can manage accounts.'));

  function render(res, extra = {}, status = 200) {
    const me = res.locals.currentUser;
    return res.status(status).render('admin/users', {
      title: 'People',
      users: users.list(),
      openInvites: invites.listOpen(),
      invitableRoles: can.invitableRoles(me),
      values: { email: '', name: '', role: can.invitableRoles(me).slice(-1)[0] || 'contributor' },
      errors: {},
      ...extra,
    });
  }

  router.get('/', (req, res) => render(res));

  router.post('/invite', (req, res) => {
    const values = {
      email: v.email(req.body.email),
      name: v.text(req.body.name, 80),
      role: v.text(req.body.role, 20),
    };
    const errors = {};
    if (!values.email) errors.email = 'Enter a valid email address.';
    if (!values.name) errors.name = 'Enter their name.';
    if (!can.invite(req.user, values.role)) errors.role = 'You can’t invite someone with that role.';
    if (values.email && users.findByEmailWithHash(values.email)) errors.email = 'Someone with this email already has an account.';
    if (Object.keys(errors).length) return render(res, { values, errors }, 400);

    const { token, expires } = invites.create({ ...values, createdBy: req.user.id });
    audit.log(req.user, 'invited', 'user', null, `${values.name} as ${ROLE_LABELS[values.role]}`);
    req.flash('invite', `Invite created for ${values.name} (${ROLE_LABELS[values.role]}). Send them this link. It works once and expires on ${new Date(expires).toDateString()}.`, {
      link: `${config.siteUrl}/invite/${token}`,
    });
    return res.redirect('/admin/users');
  });

  router.post('/invites/:id/revoke', (req, res, next) => {
    const invite = invites.findById(v.id(req.params.id));
    if (!invite) return next();
    if (!can.invite(req.user, invite.role)) return next(forbidden());
    invites.revoke(invite.id);
    audit.log(req.user, 'revoked invite', 'invite', invite.id, invite.email);
    req.flash('success', `Invite for ${invite.name} cancelled.`);
    return res.redirect('/admin/users');
  });

  function loadTarget(req, res, next) {
    req.target = users.findById(v.id(req.params.id));
    return req.target ? next() : next('route');
  }

  router.post('/:id/deactivate', loadTarget, (req, res, next) => {
    if (!can.setActive(req.user, req.target)) return next(forbidden('You can’t deactivate this account.'));
    users.setActive(req.target.id, false);
    audit.log(req.user, 'deactivated', 'user', req.target.id, req.target.name);
    req.flash('success', `${req.target.name} can no longer sign in.`);
    return res.redirect('/admin/users');
  });

  router.post('/:id/reactivate', loadTarget, (req, res, next) => {
    if (!can.setActive(req.user, req.target)) return next(forbidden('You can’t reactivate this account.'));
    users.setActive(req.target.id, true);
    audit.log(req.user, 'reactivated', 'user', req.target.id, req.target.name);
    req.flash('success', `${req.target.name} can sign in again.`);
    return res.redirect('/admin/users');
  });

  router.post('/:id/role', loadTarget, (req, res, next) => {
    const role = v.oneOf(req.body.role, ['sponsor', 'admin', 'contributor'], null);
    if (!role || !can.changeRole(req.user, req.target)) return next(forbidden('Only the owner can change roles.'));
    users.setRole(req.target.id, role);
    audit.log(req.user, 'changed role', 'user', req.target.id, `${req.target.name} → ${ROLE_LABELS[role]}`);
    req.flash('success', `${req.target.name} is now ${ROLE_LABELS[role].toLowerCase()}.`);
    return res.redirect('/admin/users');
  });

  return router;
};

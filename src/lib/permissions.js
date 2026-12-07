'use strict';

// Who can do what. Every admin route checks these rules on the server;
// the templates use the same functions only to hide buttons people can't use.

const ROLES = ['owner', 'sponsor', 'admin', 'contributor'];

const ROLE_LABELS = {
  owner: 'Owner',
  sponsor: 'Department sponsor',
  admin: 'Admin',
  contributor: 'Contributor',
};

const APPROVERS = ['owner', 'sponsor', 'admin'];

const can = {
  /** Approve, publish, send back or unpublish any post or evidence item. */
  approve(user) {
    return Boolean(user) && APPROVERS.includes(user.role);
  },

  /** Edit or delete any item, regardless of who wrote it. */
  editAny(user) {
    return can.approve(user);
  },

  /** Edit a specific item. Contributors may only edit their own, unpublished work. */
  editItem(user, item) {
    if (!user || !item) return false;
    if (can.editAny(user)) return true;
    return item.created_by === user.id && item.status !== 'published';
  },

  /** Delete a specific item. Same rule as editing. */
  deleteItem(user, item) {
    return can.editItem(user, item);
  },

  /** See the admin preview of an item. */
  viewItem(user, item) {
    if (!user || !item) return false;
    return can.editAny(user) || item.created_by === user.id;
  },

  /** Open the user management page. */
  manageUsers(user) {
    return Boolean(user) && (user.role === 'owner' || user.role === 'admin');
  },

  /** Roles this user is allowed to invite. */
  invitableRoles(user) {
    if (!user) return [];
    if (user.role === 'owner') return ['sponsor', 'admin', 'contributor'];
    if (user.role === 'admin') return ['contributor'];
    return [];
  },

  invite(user, role) {
    return can.invitableRoles(user).includes(role);
  },

  /** Deactivate or reactivate another account. */
  setActive(user, target) {
    if (!user || !target || user.id === target.id || target.role === 'owner') return false;
    if (user.role === 'owner') return true;
    return user.role === 'admin' && target.role === 'contributor';
  },

  /** Change another account's role (owner only, and never the owner role itself). */
  changeRole(user, target) {
    return (
      Boolean(user && target) &&
      user.role === 'owner' &&
      user.id !== target.id &&
      target.role !== 'owner'
    );
  },
};

/** Statuses a user may choose when saving an item. */
function allowedStatuses(user) {
  return can.approve(user) ? ['draft', 'pending', 'published'] : ['draft', 'pending'];
}

module.exports = { ROLES, ROLE_LABELS, APPROVERS, can, allowedStatuses };

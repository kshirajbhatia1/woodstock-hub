'use strict';

const crypto = require('crypto');
const { now } = require('../db');

const PUBLIC_FIELDS =
  'id, email, name, role, grade, bio, show_on_team, active, invited_by, created_at, last_login_at';

function createUsersModel(db) {
  const stmts = {
    byId: db.prepare(`SELECT ${PUBLIC_FIELDS} FROM users WHERE id = ?`),
    byEmailWithHash: db.prepare('SELECT * FROM users WHERE email = ?'),
    hashById: db.prepare('SELECT password_hash FROM users WHERE id = ?'),
    insert: db.prepare(
      `INSERT INTO users (email, name, password_hash, role, grade, bio, show_on_team, active, invited_by)
       VALUES (@email, @name, @password_hash, @role, @grade, @bio, @show_on_team, @active, @invited_by)`
    ),
    all: db.prepare(
      `SELECT ${PUBLIC_FIELDS} FROM users
        ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'sponsor' THEN 1 WHEN 'admin' THEN 2 ELSE 3 END, name`
    ),
    team: db.prepare(
      `SELECT id, name, role, grade, bio FROM users
        WHERE active = 1 AND show_on_team = 1 AND role IN ('owner', 'sponsor', 'admin')
        ORDER BY CASE role WHEN 'sponsor' THEN 0 WHEN 'owner' THEN 1 ELSE 2 END, name`
    ),
    setActive: db.prepare('UPDATE users SET active = ? WHERE id = ?'),
    setRole: db.prepare('UPDATE users SET role = ? WHERE id = ?'),
    setPassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
    profile: db.prepare('UPDATE users SET name = ?, grade = ?, bio = ?, show_on_team = ? WHERE id = ?'),
    touchLogin: db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?'),
    countActiveByRoles: db.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE active = 1 AND role IN (SELECT value FROM json_each(?))"
    ),
    removeSessions: db.prepare("DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ?"),
    removeOtherSessions: db.prepare("DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ? AND sid != ?"),
  };

  return {
    findById: (id) => stmts.byId.get(id) || null,
    findByEmailWithHash: (email) => stmts.byEmailWithHash.get(String(email || '').toLowerCase()) || null,
    passwordHash: (id) => (stmts.hashById.get(id) || {}).password_hash || null,
    list: () => stmts.all.all(),
    team: () => stmts.team.all(),

    create({ email, name, passwordHash, role, grade = null, bio = null, showOnTeam = 0, active = 1, invitedBy = null }) {
      const info = stmts.insert.run({
        email: email.toLowerCase(),
        name,
        password_hash: passwordHash,
        role,
        grade,
        bio,
        show_on_team: showOnTeam ? 1 : 0,
        active: active ? 1 : 0,
        invited_by: invitedBy,
      });
      return Number(info.lastInsertRowid);
    },

    setActive(id, active) {
      stmts.setActive.run(active ? 1 : 0, id);
      // Signing a deactivated person out everywhere straight away.
      if (!active) stmts.removeSessions.run(id);
    },
    setRole: (id, role) => stmts.setRole.run(role, id),
    setPasswordHash: (id, hash) => stmts.setPassword.run(hash, id),
    /** Signs the user out on every other device (after a password change). */
    removeOtherSessions: (id, currentSid) => stmts.removeOtherSessions.run(id, currentSid),
    updateProfile: (id, { name, grade, bio, showOnTeam }) =>
      stmts.profile.run(name, grade || null, bio || null, showOnTeam ? 1 : 0, id),
    touchLogin: (id) => stmts.touchLogin.run(now(), id),
    countActive: (roles) => stmts.countActiveByRoles.get(JSON.stringify(roles)).n,
  };
}

function createInvitesModel(db) {
  const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
  const stmts = {
    insert: db.prepare(
      'INSERT INTO invites (email, name, role, token_hash, created_by, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
    ),
    byHash: db.prepare(
      `SELECT * FROM invites
        WHERE token_hash = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`
    ),
    open: db.prepare(
      `SELECT i.*, u.name AS created_by_name FROM invites i LEFT JOIN users u ON u.id = i.created_by
        WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?
        ORDER BY i.id DESC`
    ),
    byId: db.prepare('SELECT * FROM invites WHERE id = ?'),
    accept: db.prepare('UPDATE invites SET accepted_at = ? WHERE id = ?'),
    revoke: db.prepare('UPDATE invites SET revoked_at = ? WHERE id = ?'),
    revokeOpenForEmail: db.prepare(
      'UPDATE invites SET revoked_at = ? WHERE email = ? AND accepted_at IS NULL AND revoked_at IS NULL'
    ),
  };

  return {
    /** Creates an invite and returns the one-time token (only its hash is stored). */
    create({ email, name, role, createdBy, days = 7 }) {
      stmts.revokeOpenForEmail.run(now(), email);
      const token = crypto.randomBytes(32).toString('base64url');
      const expires = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
      const info = stmts.insert.run(email, name, role, hash(token), createdBy, expires);
      return { id: Number(info.lastInsertRowid), token, expires };
    },
    findValid: (token) => (token ? stmts.byHash.get(hash(token), now()) || null : null),
    findById: (id) => stmts.byId.get(id) || null,
    listOpen: () => stmts.open.all(now()),
    markAccepted: (id) => stmts.accept.run(now(), id),
    revoke: (id) => stmts.revoke.run(now(), id),
  };
}

module.exports = { createUsersModel, createInvitesModel };

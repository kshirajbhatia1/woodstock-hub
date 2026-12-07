'use strict';

// A small express-session store that keeps sessions in the same SQLite file,
// so logins survive restarts without running a separate database server.
const session = require('express-session');

class SqliteSessionStore extends session.Store {
  constructor(db, { ttlMs = 8 * 60 * 60 * 1000, pruneEveryMs = 15 * 60 * 1000 } = {}) {
    super();
    this.ttlMs = ttlMs;
    this.stmts = {
      get: db.prepare('SELECT sess, expires FROM sessions WHERE sid = ?'),
      set: db.prepare(
        `INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?)
         ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires`
      ),
      touch: db.prepare('UPDATE sessions SET expires = ? WHERE sid = ?'),
      destroy: db.prepare('DELETE FROM sessions WHERE sid = ?'),
      prune: db.prepare('DELETE FROM sessions WHERE expires < ?'),
    };
    this.timer = setInterval(() => this.prune(), pruneEveryMs);
    this.timer.unref();
  }

  expiryFor(sess) {
    const cookieExpiry = sess && sess.cookie && sess.cookie.expires;
    return cookieExpiry ? new Date(cookieExpiry).getTime() : Date.now() + this.ttlMs;
  }

  get(sid, cb) {
    try {
      const row = this.stmts.get.get(sid);
      if (!row) return cb(null, null);
      if (row.expires < Date.now()) {
        this.stmts.destroy.run(sid);
        return cb(null, null);
      }
      return cb(null, JSON.parse(row.sess));
    } catch (err) {
      return cb(err);
    }
  }

  set(sid, sess, cb = () => {}) {
    try {
      this.stmts.set.run(sid, JSON.stringify(sess), this.expiryFor(sess));
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  touch(sid, sess, cb = () => {}) {
    try {
      this.stmts.touch.run(this.expiryFor(sess), sid);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  destroy(sid, cb = () => {}) {
    try {
      this.stmts.destroy.run(sid);
      cb(null);
    } catch (err) {
      cb(err);
    }
  }

  prune() {
    try {
      this.stmts.prune.run(Date.now());
    } catch {
      // The database may already be closed during shutdown; ignore.
    }
  }

  close() {
    clearInterval(this.timer);
  }
}

module.exports = { SqliteSessionStore };

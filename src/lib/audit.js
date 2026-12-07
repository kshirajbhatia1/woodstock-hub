'use strict';

// A simple activity log: who approved, published, invited or deactivated what.

function createAudit(db) {
  const insert = db.prepare(
    'INSERT INTO audit_log (user_id, action, entity_type, entity_id, detail) VALUES (?, ?, ?, ?, ?)'
  );
  const recentStmt = db.prepare(
    `SELECT a.*, u.name AS user_name
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
      ORDER BY a.id DESC LIMIT ?`
  );

  return {
    log(user, action, entityType = null, entityId = null, detail = null) {
      insert.run(user ? user.id : null, action, entityType, entityId, detail ? String(detail).slice(0, 500) : null);
    },
    recent(limit = 10) {
      return recentStmt.all(limit);
    },
  };
}

module.exports = { createAudit };

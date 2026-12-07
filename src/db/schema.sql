-- The Woodstock Hub database schema (SQLite).
-- Every statement is idempotent so it can run on each start.
-- Timestamps are ISO-8601 UTC strings, e.g. 2026-12-07T10:30:00.000Z.

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'sponsor', 'admin', 'contributor')),
  grade         TEXT,
  bio           TEXT,
  show_on_team  INTEGER NOT NULL DEFAULT 0 CHECK (show_on_team IN (0, 1)),
  active        INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  invited_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS invites (
  id          INTEGER PRIMARY KEY,
  email       TEXT NOT NULL COLLATE NOCASE,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('sponsor', 'admin', 'contributor')),
  token_hash  TEXT NOT NULL UNIQUE,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  expires_at  TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS subjects (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS tags (
  id   INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS posts (
  id               INTEGER PRIMARY KEY,
  title            TEXT NOT NULL,
  slug             TEXT NOT NULL UNIQUE,
  excerpt          TEXT NOT NULL DEFAULT '',
  body_html        TEXT NOT NULL DEFAULT '',
  cover_image      TEXT,
  cover_alt        TEXT,
  hub              TEXT NOT NULL DEFAULT 'general'
                   CHECK (hub IN ('general', 'thought', 'service', 'innovation')),
  service_category TEXT CHECK (service_category IN ('pitch', 'idea', 'product')),
  subject_id       INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  author_name      TEXT NOT NULL,
  author_grade     TEXT,
  consent          INTEGER NOT NULL DEFAULT 0 CHECK (consent IN (0, 1)),
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'published')),
  review_note      TEXT,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at      TEXT,
  submitted_at     TEXT,
  published_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_posts_status ON posts(status, published_at);
CREATE INDEX IF NOT EXISTS idx_posts_hub ON posts(hub);

CREATE TABLE IF NOT EXISTS post_tags (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  tag_id  INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, tag_id)
);

CREATE TABLE IF NOT EXISTS evidence (
  id               INTEGER PRIMARY KEY,
  title            TEXT NOT NULL,
  slug             TEXT NOT NULL UNIQUE,
  description      TEXT NOT NULL DEFAULT '',
  type             TEXT NOT NULL CHECK (type IN ('photo', 'report', 'video', 'reflection')),
  file             TEXT,
  file_alt         TEXT,
  link_url         TEXT,
  reflection       TEXT NOT NULL DEFAULT '',
  hub              TEXT NOT NULL DEFAULT 'general'
                   CHECK (hub IN ('general', 'thought', 'service', 'innovation')),
  service_category TEXT CHECK (service_category IN ('pitch', 'idea', 'product')),
  subject_id       INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
  student_name     TEXT NOT NULL DEFAULT '',
  student_grade    TEXT,
  consent          INTEGER NOT NULL DEFAULT 0 CHECK (consent IN (0, 1)),
  event_date       TEXT,
  status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending', 'published')),
  review_note      TEXT,
  created_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at      TEXT,
  submitted_at     TEXT,
  published_at     TEXT,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_evidence_status ON evidence(status, published_at);
CREATE INDEX IF NOT EXISTS idx_evidence_type ON evidence(type);

CREATE TABLE IF NOT EXISTS evidence_tags (
  evidence_id INTEGER NOT NULL REFERENCES evidence(id) ON DELETE CASCADE,
  tag_id      INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (evidence_id, tag_id)
);

-- Every uploaded file. Files are served to the public only when is_public = 1,
-- which is recalculated whenever content is published, unpublished or edited.
CREATE TABLE IF NOT EXISTS uploads (
  id            INTEGER PRIMARY KEY,
  filename      TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime          TEXT NOT NULL,
  size          INTEGER NOT NULL,
  uploaded_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_public     INTEGER NOT NULL DEFAULT 0 CHECK (is_public IN (0, 1)),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   INTEGER,
  detail      TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);

CREATE TABLE IF NOT EXISTS sessions (
  sid     TEXT PRIMARY KEY,
  sess    TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);

-- Small key/value store for one-off flags (e.g. whether sample content was added).
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

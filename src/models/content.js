'use strict';

// Database access for posts and evidence. Both share the same approval
// workflow (draft → pending → published), tags and subject links.
const { now } = require('../db');
const { uniqueSlug, slugify } = require('../lib/slug');
const { syncPublicFiles } = require('../lib/uploads');
const { text } = require('../lib/validate');
const { KINDS } = require('../lib/constants');

function kindOf(kind) {
  const k = KINDS[kind];
  if (!k) throw new Error(`Unknown content kind: ${kind}`);
  return k;
}

function likePattern(q) {
  return `%${String(q).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** "Hiking, Water ,hiking" → [{name:'Hiking',slug:'hiking'}, {name:'Water',slug:'water'}] */
function parseTags(input) {
  const seen = new Set();
  const tags = [];
  for (const raw of String(input || '').split(',')) {
    const name = text(raw, 30);
    if (!name) continue;
    const slug = slugify(name, 40);
    if (seen.has(slug)) continue;
    seen.add(slug);
    tags.push({ name, slug });
    if (tags.length >= 10) break;
  }
  return tags;
}

const COLUMNS = {
  post: [
    'title', 'excerpt', 'body_html', 'cover_image', 'cover_alt', 'hub', 'service_category',
    'subject_id', 'author_name', 'author_grade', 'consent',
  ],
  evidence: [
    'title', 'description', 'type', 'file', 'file_alt', 'link_url', 'reflection', 'hub',
    'service_category', 'subject_id', 'student_name', 'student_grade', 'consent', 'event_date',
  ],
};

function createContentModel(db) {
  const tagUpsert = db.prepare('INSERT INTO tags (name, slug) VALUES (?, ?) ON CONFLICT(slug) DO NOTHING');
  const tagId = db.prepare('SELECT id FROM tags WHERE slug = ?');
  const orphanTags = db.prepare(
    'DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM post_tags UNION SELECT tag_id FROM evidence_tags)'
  );

  function attachTags(kind, items) {
    const k = kindOf(kind);
    if (!items.length) return items;
    const ids = items.map((i) => i.id);
    const rows = db
      .prepare(
        `SELECT tt.${k.fk} AS item_id, t.name, t.slug FROM ${k.tagTable} tt
           JOIN tags t ON t.id = tt.tag_id
          WHERE tt.${k.fk} IN (SELECT value FROM json_each(?))
          ORDER BY t.name`
      )
      .all(JSON.stringify(ids));
    const byItem = new Map(ids.map((id) => [id, []]));
    for (const r of rows) byItem.get(r.item_id).push({ name: r.name, slug: r.slug });
    for (const item of items) {
      item.tags = byItem.get(item.id) || [];
      item.kind = kind;
    }
    return items;
  }

  function setTags(kind, id, tagInput) {
    const k = kindOf(kind);
    const tags = Array.isArray(tagInput) ? tagInput : parseTags(tagInput);
    db.prepare(`DELETE FROM ${k.tagTable} WHERE ${k.fk} = ?`).run(id);
    const link = db.prepare(`INSERT OR IGNORE INTO ${k.tagTable} (${k.fk}, tag_id) VALUES (?, ?)`);
    for (const t of tags) {
      tagUpsert.run(t.name, t.slug);
      link.run(id, tagId.get(t.slug).id);
    }
    orphanTags.run();
  }

  function baseSelect(kind) {
    const k = kindOf(kind);
    return `SELECT x.*, s.name AS subject_name, s.slug AS subject_slug,
                   cu.name AS created_by_name, au.name AS approved_by_name
              FROM ${k.table} x
              LEFT JOIN subjects s ON s.id = x.subject_id
              LEFT JOIN users cu ON cu.id = x.created_by
              LEFT JOIN users au ON au.id = x.approved_by`;
  }

  function buildFilters(kind, f, where, params) {
    const k = kindOf(kind);
    if (f.status) {
      where.push('x.status = ?');
      params.push(f.status);
    }
    if (f.hub) {
      where.push('x.hub = ?');
      params.push(f.hub);
    }
    if (f.category) {
      where.push('x.service_category = ?');
      params.push(f.category);
    }
    if (f.type && kind === 'evidence') {
      where.push('x.type = ?');
      params.push(f.type);
    }
    if (f.subjectId) {
      where.push('x.subject_id = ?');
      params.push(f.subjectId);
    }
    if (f.createdBy) {
      where.push('x.created_by = ?');
      params.push(f.createdBy);
    }
    if (f.excludeId) {
      where.push('x.id != ?');
      params.push(f.excludeId);
    }
    if (f.tag) {
      where.push(
        `EXISTS (SELECT 1 FROM ${k.tagTable} tt JOIN tags t ON t.id = tt.tag_id
                  WHERE tt.${k.fk} = x.id AND t.slug = ?)`
      );
      params.push(f.tag);
    }
    if (f.q) {
      const like = likePattern(f.q);
      // Names are only searchable on items with consent, so search can't reveal them.
      if (kind === 'post') {
        where.push(
          `(x.title LIKE ? ESCAPE '\\' OR x.excerpt LIKE ? ESCAPE '\\' OR x.body_html LIKE ? ESCAPE '\\'
            OR (x.consent = 1 AND x.author_name LIKE ? ESCAPE '\\'))`
        );
      } else {
        where.push(
          `(x.title LIKE ? ESCAPE '\\' OR x.description LIKE ? ESCAPE '\\' OR x.reflection LIKE ? ESCAPE '\\'
            OR (x.consent = 1 AND x.student_name LIKE ? ESCAPE '\\'))`
        );
      }
      params.push(like, like, like, like);
    }
  }

  /** Paged list. Returns { items, total }. */
  function list(kind, filters = {}, { limit = 12, offset = 0, order = 'published' } = {}) {
    const k = kindOf(kind);
    const where = [];
    const params = [];
    buildFilters(kind, filters, where, params);
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql =
      order === 'updated'
        ? 'ORDER BY x.updated_at DESC, x.id DESC'
        : 'ORDER BY COALESCE(x.published_at, x.updated_at) DESC, x.id DESC';
    const total = db.prepare(`SELECT COUNT(*) AS n FROM ${k.table} x ${whereSql}`).get(...params).n;
    const items = db
      .prepare(`${baseSelect(kind)} ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    return { items: attachTags(kind, items), total };
  }

  function listPublished(kind, filters = {}, paging = {}) {
    return list(kind, { ...filters, status: 'published' }, paging);
  }

  function getById(kind, id) {
    const row = db.prepare(`${baseSelect(kind)} WHERE x.id = ?`).get(id);
    return row ? attachTags(kind, [row])[0] : null;
  }

  function getPublishedBySlug(kind, slug) {
    const row = db.prepare(`${baseSelect(kind)} WHERE x.slug = ? AND x.status = 'published'`).get(String(slug));
    return row ? attachTags(kind, [row])[0] : null;
  }

  /** Timestamps and reviewer fields that change when an item's status changes. */
  function statusFields(oldStatus, newStatus, user, existing = {}) {
    const t = now();
    const fields = { status: newStatus };
    if (newStatus === 'pending' && oldStatus !== 'pending') fields.submitted_at = t;
    if (newStatus === 'published' && oldStatus !== 'published') {
      fields.approved_by = user.id;
      fields.approved_at = t;
      fields.published_at = existing.published_at || t;
      fields.review_note = null;
    }
    return fields;
  }

  /** Creates or updates an item. `data` must already be validated. Returns the id. */
  function save(kind, id, data, user) {
    const k = kindOf(kind);
    return db.transaction(() => {
      const existing = id ? db.prepare(`SELECT * FROM ${k.table} WHERE id = ?`).get(id) : null;
      if (id && !existing) throw new Error('Item not found');

      const fields = {};
      for (const col of COLUMNS[kind]) if (col in data) fields[col] = data[col];
      Object.assign(fields, statusFields(existing ? existing.status : null, data.status, user, existing || {}));

      // Keep the web address stable once something has been public.
      if (!existing || (!existing.published_at && existing.title !== data.title)) {
        fields.slug = uniqueSlug(db, k.table, data.title, existing ? existing.id : null);
      }
      fields.updated_at = now();

      let itemId;
      if (existing) {
        const sets = Object.keys(fields).map((c) => `${c} = @${c}`).join(', ');
        db.prepare(`UPDATE ${k.table} SET ${sets} WHERE id = @id`).run({ ...fields, id });
        itemId = id;
      } else {
        fields.created_by = user.id;
        const cols = Object.keys(fields);
        const info = db
          .prepare(`INSERT INTO ${k.table} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`)
          .run(fields);
        itemId = Number(info.lastInsertRowid);
      }
      if ('tags' in data) setTags(kind, itemId, data.tags);
      syncPublicFiles(db);
      return itemId;
    })();
  }

  function setStatus(kind, id, newStatus, user, note = undefined) {
    const k = kindOf(kind);
    db.transaction(() => {
      const existing = db.prepare(`SELECT * FROM ${k.table} WHERE id = ?`).get(id);
      if (!existing) throw new Error('Item not found');
      const fields = statusFields(existing.status, newStatus, user, existing);
      if (note !== undefined) fields.review_note = note || null;
      fields.updated_at = now();
      const sets = Object.keys(fields).map((c) => `${c} = @${c}`).join(', ');
      db.prepare(`UPDATE ${k.table} SET ${sets} WHERE id = @id`).run({ ...fields, id });
      syncPublicFiles(db);
    })();
  }

  return {
    parseTags,
    list,
    listPublished,
    getById,
    getPublishedBySlug,
    save,
    approve: (kind, id, user) => setStatus(kind, id, 'published', user),
    sendBack: (kind, id, user, note) => setStatus(kind, id, 'draft', user, note),
    unpublish: (kind, id, user) => setStatus(kind, id, 'draft', user),

    remove(kind, id) {
      const k = kindOf(kind);
      db.transaction(() => {
        db.prepare(`DELETE FROM ${k.table} WHERE id = ?`).run(id);
        orphanTags.run();
        syncPublicFiles(db);
      })();
    },

    /** Everything waiting for approval, oldest first. */
    pendingQueue(limit = 100) {
      return db
        .prepare(
          `SELECT * FROM (
             SELECT 'post' AS kind, p.id, p.title, p.hub, p.service_category, NULL AS type, p.consent,
                    p.author_name AS student_name, p.author_grade AS student_grade,
                    p.cover_image AS media, (p.body_html LIKE '%<img%') AS has_inline_images,
                    p.excerpt AS summary, p.review_note, p.submitted_at, p.updated_at, u.name AS created_by_name
               FROM posts p LEFT JOIN users u ON u.id = p.created_by WHERE p.status = 'pending'
             UNION ALL
             SELECT 'evidence', e.id, e.title, e.hub, e.service_category, e.type, e.consent,
                    e.student_name, e.student_grade, e.file, 0, e.description, e.review_note,
                    e.submitted_at, e.updated_at, u.name
               FROM evidence e LEFT JOIN users u ON u.id = e.created_by WHERE e.status = 'pending'
           ) ORDER BY COALESCE(submitted_at, updated_at) ASC LIMIT ?`
        )
        .all(limit);
    },

    /** Recently published items of both kinds, newest first (for the sponsor view). */
    recentlyPublished(limit = 8) {
      return db
        .prepare(
          `SELECT * FROM (
             SELECT 'post' AS kind, p.id, p.title, p.slug, p.hub, p.consent, p.published_at, u.name AS approved_by_name
               FROM posts p LEFT JOIN users u ON u.id = p.approved_by WHERE p.status = 'published'
             UNION ALL
             SELECT 'evidence', e.id, e.title, e.slug, e.hub, e.consent, e.published_at, u.name
               FROM evidence e LEFT JOIN users u ON u.id = e.approved_by WHERE e.status = 'published'
           ) ORDER BY published_at DESC LIMIT ?`
        )
        .all(limit);
    },

    stats() {
      const one = (sql) => db.prepare(sql).get().n;
      return {
        publishedPosts: one("SELECT COUNT(*) AS n FROM posts WHERE status = 'published'"),
        pending:
          one("SELECT COUNT(*) AS n FROM posts WHERE status = 'pending'") +
          one("SELECT COUNT(*) AS n FROM evidence WHERE status = 'pending'"),
        evidence: one("SELECT COUNT(*) AS n FROM evidence WHERE status = 'published'"),
        admins: one("SELECT COUNT(*) AS n FROM users WHERE active = 1 AND role IN ('owner', 'admin')"),
      };
    },

    /** A contributor's own counts by status. */
    myStats(userId) {
      const rows = db
        .prepare(
          `SELECT status, COUNT(*) AS n FROM (
             SELECT status FROM posts WHERE created_by = ?
             UNION ALL SELECT status FROM evidence WHERE created_by = ?
           ) GROUP BY status`
        )
        .all(userId, userId);
      const out = { draft: 0, pending: 0, published: 0 };
      for (const r of rows) out[r.status] = r.n;
      return out;
    },

    /** Published item counts per hub, for the home page cards. */
    hubCounts() {
      const rows = db
        .prepare(
          `SELECT hub, COUNT(*) AS n FROM (
             SELECT hub FROM posts WHERE status = 'published'
             UNION ALL SELECT hub FROM evidence WHERE status = 'published'
           ) GROUP BY hub`
        )
        .all();
      return Object.fromEntries(rows.map((r) => [r.hub, r.n]));
    },

    /** Tags used by published items of a kind, most used first. */
    popularTags(kind, limit = 12) {
      const k = kindOf(kind);
      return db
        .prepare(
          `SELECT t.name, t.slug, COUNT(*) AS n FROM ${k.tagTable} tt
             JOIN tags t ON t.id = tt.tag_id
             JOIN ${k.table} x ON x.id = tt.${k.fk} AND x.status = 'published'
            GROUP BY t.id ORDER BY n DESC, t.name LIMIT ?`
        )
        .all(limit);
    },

    tagBySlug: (slug) => db.prepare('SELECT name, slug FROM tags WHERE slug = ?').get(String(slug)) || null,
  };
}

function createSubjectsModel(db) {
  return {
    list: () => db.prepare('SELECT * FROM subjects ORDER BY name').all(),
    byId: (id) => db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) || null,
    bySlug: (slug) => db.prepare('SELECT * FROM subjects WHERE slug = ?').get(String(slug)) || null,
    /** Subjects that have published Thought Leadership articles. */
    withThoughtArticles: () =>
      db
        .prepare(
          `SELECT s.*, COUNT(p.id) AS n FROM subjects s
             JOIN posts p ON p.subject_id = s.id AND p.status = 'published' AND p.hub = 'thought'
            GROUP BY s.id ORDER BY s.name`
        )
        .all(),
    ensure(names) {
      const insert = db.prepare('INSERT OR IGNORE INTO subjects (name, slug) VALUES (?, ?)');
      db.transaction(() => names.forEach((n) => insert.run(n, slugify(n))))();
    },
  };
}

module.exports = { createContentModel, createSubjectsModel, parseTags };

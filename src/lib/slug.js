'use strict';

/** Turns a title into a URL-friendly slug, e.g. "Hello, Landour!" → "hello-landour". */
function slugify(input, max = 80) {
  const slug = String(input || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return slug || 'item';
}

/**
 * Returns a slug that is not already used in `table`.
 * `ignoreId` lets an item keep its own slug when it is edited.
 */
function uniqueSlug(db, table, title, ignoreId = null) {
  if (!['posts', 'evidence', 'tags', 'subjects'].includes(table)) {
    throw new Error(`uniqueSlug: unknown table ${table}`);
  }
  const base = slugify(title);
  const taken = db.prepare(`SELECT id FROM ${table} WHERE slug = ?`);
  let candidate = base;
  for (let n = 2; ; n += 1) {
    const row = taken.get(candidate);
    if (!row || row.id === ignoreId) return candidate;
    candidate = `${base}-${n}`;
  }
}

module.exports = { slugify, uniqueSlug };

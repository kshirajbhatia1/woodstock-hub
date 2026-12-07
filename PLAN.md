# The Woodstock Hub — Build Plan

A website for the Community Engagement Department at Woodstock School, Mussoorie.
Three hubs (Thought Leadership, Service, Innovation) plus a Blog and an Evidence
library, with an approval workflow so nothing goes live without review.

## Stack

| Layer      | Choice                                                                 |
|------------|------------------------------------------------------------------------|
| Front end  | HTML5 rendered on the server with EJS templates, one CSS file, small vanilla JS files. No front-end framework. |
| Back end   | Node.js 18+, Express 4                                                 |
| Database   | SQLite via `better-sqlite3` (one file: `data/hub.db`)                  |
| Sessions   | `express-session` with a small SQLite-backed store (no extra server)   |
| Passwords  | bcrypt algorithm via `bcryptjs` (pure JS, so no compiler is needed)    |
| Uploads    | `multer` → local disk under `/uploads`, checked by size, extension and file signature |
| Security   | `helmet` (CSP and headers), CSRF tokens, `express-rate-limit` on login, `sanitize-html` for rich text |
| Tests      | Node's built-in test runner + `supertest`                              |

## Folder structure

```
.
├── server.js               Entry point: loads .env, opens DB, starts Express
├── package.json
├── .env.example            Every setting, with safe defaults
├── src/
│   ├── app.js              createApp(): middleware, routes, error pages
│   ├── config.js           Reads and checks environment variables
│   ├── db/
│   │   ├── index.js        Opens SQLite and runs the schema
│   │   ├── schema.sql      Tables (see below)
│   │   └── session-store.js
│   ├── lib/                auth, csrf, permissions, sanitising, validation,
│   │                       uploads, slugs, tags, audit log, view helpers
│   ├── models/             Database queries for users, posts, evidence, etc.
│   └── routes/
│       ├── public.js       Home, blog, evidence, hubs, about
│       ├── auth.js         Login, logout, accept invite
│       ├── files.js        /uploads/* (only serves files that are allowed to be public)
│       └── admin/          dashboard, review queue, posts, evidence, users, account
├── views/                  EJS templates (HTML with small placeholders)
│   ├── partials/           head, header, footer, hero, cards, pagination
│   └── admin/
├── public/
│   ├── css/site.css        Whole theme
│   ├── js/                 site.js (menu, filters), editor.js (rich text), admin.js
│   └── images/             favicon, logo.png goes here when you add it
├── scripts/
│   ├── seed.js             Owner account (from .env) + sample content
│   ├── reset-db.js         Deletes the local DB and re-seeds (dev only)
│   └── lib/sample-art.js   Draws sample landscape PNGs for the demo content
├── uploads/                Uploaded files (git-ignored)
├── data/                   SQLite database (git-ignored)
└── test/                   auth and approval-flow tests
```

## Roles

| Can…                                    | Owner | Sponsor | Admin | Contributor |
|-----------------------------------------|:-----:|:-------:|:-----:|:-----------:|
| Submit posts and evidence               | ✓ | ✓ | ✓ | ✓ (always goes to *pending*) |
| Edit any post or evidence               | ✓ | ✓ | ✓ | own drafts/pending only |
| Approve, publish, send back, unpublish  | ✓ | ✓ | ✓ | ✗ |
| Invite contributors                     | ✓ | ✗ | ✓ | ✗ |
| Invite admins and sponsors, change roles| ✓ | ✗ | ✗ | ✗ |
| Deactivate accounts                     | ✓ (anyone but self) | ✗ | contributors only | ✗ |

The **Sponsor** (department sponsor, a staff member) gets a dedicated review
queue that shows everything awaiting approval, with privacy warnings.

## Database schema (SQLite)

```
users        id, email (unique), name, password_hash, role [owner|sponsor|admin|contributor],
             grade, bio, show_on_team (consent to appear on the Team page),
             active, invited_by → users, created_at, last_login_at

invites      id, email, name, role, token_hash, created_by → users,
             expires_at, accepted_at, revoked_at, created_at

subjects     id, name, slug                      (seeded list of academic subjects)

tags         id, name, slug (unique)
post_tags    post_id → posts, tag_id → tags
evidence_tags evidence_id → evidence, tag_id → tags

posts        id, title, slug (unique), excerpt, body_html (sanitised),
             cover_image, hub [general|thought|service|innovation],
             service_category [pitch|idea|product|NULL], subject_id → subjects,
             author_name, author_grade, consent (0/1),
             status [draft|pending|published], review_note,
             created_by → users, approved_by → users, approved_at,
             published_at, created_at, updated_at

evidence     id, title, slug (unique), description, type [photo|report|video|reflection],
             file (stored upload), link_url, reflection, hub, service_category,
             subject_id, student_name, student_grade, consent (0/1), event_date,
             status, review_note, created_by, approved_by, approved_at,
             published_at, created_at, updated_at

uploads      id, filename (random), original_name, mime, size,
             uploaded_by → users, is_public (0/1), created_at

audit_log    id, user_id, action, entity_type, entity_id, detail, created_at

sessions     sid, sess (JSON), expires
```

### Privacy rules built into the data model
- Only `status = 'published'` rows are ever shown on public pages.
- `consent = 0` hides the student's name ("A Woodstock student") and **all
  photos** (cover, inline images, photo evidence) on public pages.
- Uploaded files are served only if they belong to published, consented
  content (`uploads.is_public`), or to logged-in team members for review.

## Pages

### Public
| URL | Page |
|-----|------|
| `/` | Home: mountain-ridge hero, tagline, three hub cards, latest posts |
| `/blog` | Blog list with filter chips (All / Thought Leadership / Service / Innovation), search, tags, pagination |
| `/blog/:slug` | Single post: author name (if consent), grade, date, hub, subject, tags |
| `/evidence` | Evidence library grid with type filter, search and tags |
| `/evidence/:slug` | Evidence detail: file/link/video, reflection, tags |
| `/thought-leadership` | Articles, filterable by academic subject |
| `/service-hub` | Sections for Pitches, Ideas and Actual Products |
| `/innovation-hub` | Visual grid of projects and prototypes |
| `/about` | The department, the team (consenting admins), how to contribute |
| `/login`, `/invite/:token` | Sign in; accept an invite and set a password |

### Admin (`/admin`, login required)
| URL | Page |
|-----|------|
| `/admin` | Dashboard: stat tiles, "Awaiting approval" table with Approve / Review, recent activity |
| `/admin/review` | Sponsor review queue: everything pending, with consent warnings |
| `/admin/posts`, `/admin/posts/new`, `/admin/posts/:id/edit` | Post list and rich-text editor |
| `/admin/evidence`, `/admin/evidence/new`, `/admin/evidence/:id/edit` | Evidence list and uploader |
| `/admin/:type/:id/review` | Preview any item with Approve / Send back / Unpublish |
| `/admin/users` | Invite admins and contributors, deactivate and reactivate accounts |
| `/admin/account` | Change your password, profile and Team-page consent |

## Build order (one commit each)
1. Plan, package.json and project scaffolding
2. Config, database schema and session store
3. Auth, CSRF, permissions and security middleware
4. Public pages, theme and hero illustration
5. Admin dashboard, review queue and rich-text post editor
6. Evidence uploader and user management
7. Seed script with sample content
8. Tests for auth and the approval flow
9. README with setup and deploy notes

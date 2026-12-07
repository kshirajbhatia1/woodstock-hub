# The Woodstock Hub

**Student leadership, in one place.** A website for the Community Engagement Department at
Woodstock School, Mussoorie. It brings together three hubs, a blog and an evidence library,
and nothing goes live until an admin or the department sponsor approves it.

| Hub | What lives there |
|-----|------------------|
| **Thought Leadership** | Student articles linked to academic subjects |
| **Service Hub** | Pitches, ideas and actual products: curriculum-linked service beyond CAS |
| **Innovation Hub** | Visual, student-led projects and prototypes |

It also has a **Blog** (all posts, filterable by hub) and an **Evidence library** (photos,
reports, videos and reflections).

Built with plain HTML, CSS and vanilla JavaScript on the front end, and Node.js, Express and
SQLite on the server. See [PLAN.md](PLAN.md) for the folder structure, database schema and page list.

---

## Run it locally

You need **Node.js 18.18 or newer** (`node -v` to check).

```bash
cp .env.example .env
```

Open `.env` and set at least:

- `OWNER_EMAIL`: your email (this becomes the Owner account)
- `OWNER_PASSWORD`: at least 10 characters
- `SESSION_SECRET`: a long random string. Generate one with
  `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

Then:

```bash
npm install && npm start
```

Open <http://localhost:3000>. The first start creates the database (`data/hub.db`), the
Owner account and some sample posts and evidence.

> `npm install && npm start` also works without a `.env` file: you get the public site with
> sample content, but no one can sign in until you set the Owner details and run `npm run seed`.

### Sign in

Go to <http://localhost:3000/login> and use the `OWNER_EMAIL` and `OWNER_PASSWORD` from `.env`.

To try the other roles, set `DEMO_USERS=true` and a `DEMO_PASSWORD` in `.env`, then run
`npm run seed`. This creates three demo accounts that share `DEMO_PASSWORD`:

| Email | Role |
|-------|------|
| `sponsor@example.com` | Department sponsor |
| `admin@example.com` | Admin |
| `contributor@example.com` | Contributor |

Demo accounts are never created when `NODE_ENV=production`.

### Useful commands

| Command | What it does |
|---------|--------------|
| `npm start` | Start the site |
| `npm run dev` | Start and restart automatically when files change |
| `npm run seed` | Create the Owner (and demo accounts) and add sample content if it hasn't been added yet. Safe to repeat. |
| `npm run seed -- --reset-owner-password` | Set the Owner's password to `OWNER_PASSWORD` from `.env` (if you forget it) |
| `npm run db:reset -- --yes` | **Delete** the local database and uploads and start fresh (refuses to run in production) |
| `npm run sample-media` | Redraw the sample illustrations saved in `scripts/sample-media/` (only needed if you change the drawings) |
| `npm test` | Run the tests (auth, roles, approval flow, privacy) |

---

## Roles

| | Owner | Sponsor | Admin | Contributor |
|-|:-:|:-:|:-:|:-:|
| Submit posts and evidence | ✓ | ✓ | ✓ | ✓ (always goes to *pending*) |
| Edit anyone's work | ✓ | ✓ | ✓ | own drafts and pending work only |
| Approve, publish, send back, unpublish | ✓ | ✓ | ✓ | ✗ |
| Invite contributors | ✓ | | ✓ | |
| Invite admins and the sponsor, change roles | ✓ | | | |
| Deactivate accounts | anyone except themselves | | contributors | |

The **department sponsor** is a staff role with a dedicated *Sponsor review* queue that shows
everything waiting for approval, with consent warnings.

### How to add an admin

1. Sign in as the Owner and open **People** (`/admin/users`).
2. Under **Invite someone**, enter their name and email and choose **Admin** (or
   **Department sponsor**).
3. Click **Create invite link**. Copy the link that appears and send it to them by email or
   chat. It works once and expires after 7 days.
4. They open the link, choose a password, and they're in.

Admins invite contributors the same way. To remove someone, click **Deactivate**: they are
signed out straight away and can't sign in until reactivated. Their past work stays on the site.

### The approval workflow

```
 draft ──► pending (awaiting approval) ──► published
   ▲              │                            │
   └── sent back with a note ◄─┘   unpublish ──┘
```

- Contributors choose *Save as draft* or *Submit for approval*. If they try to publish, the
  server puts the work in the queue instead.
- Admins and the sponsor see waiting items on the **Dashboard** and in the **Review queue**,
  with **Approve** and **Review** buttons. *Send back* returns the work to draft with a note
  the author sees.
- Only `published` items appear on public pages, in search, in tag lists or in hub counts.

---

## Privacy and security

- **Consent flag on every post and evidence item.** Without it, the public site shows
  "A Woodstock student" instead of the name, and hides every photo, file and video link for
  that item. Names on items without consent aren't searchable either.
- **Private files.** Uploads are served only if they belong to a published item with consent.
  Drafts, pending work and unconsented files return 404 to visitors (signed-in team members
  can still see them for review).
- **Passwords** are hashed with bcrypt (cost 12). Sign-in is rate-limited (10 failed tries per
  15 minutes by default) and doesn't reveal which emails have accounts.
- **Sessions** use HTTP-only, SameSite cookies stored in SQLite. Visitors who only read the
  site never get a cookie. Deactivating an account ends its sessions immediately.
- **CSRF tokens** on every form and upload.
- **XSS protection**: templates escape all output, and post HTML is cleaned with an allowlist
  (no scripts, styles, event handlers or outside images). A strict Content Security Policy
  blocks inline scripts.
- **Uploads** are limited by size (`MAX_UPLOAD_MB`, default 10) and type (JPG, PNG, WEBP, GIF,
  PDF, MP4). The server checks each file's real contents, not just its name, and stores it
  under a random filename.
- An **activity log** records sign-ins, approvals, invites and role changes (shown on the
  dashboard).

---

## Customising

- **Logo**: put the Woodstock School logo at `public/images/logo.png` (a square PNG works
  best). The header and footer pick it up automatically. Until then, a text wordmark is shown.
- **Colours and fonts**: the `:root` block at the top of `public/css/site.css`.
- **About page text**: `views/about.ejs`. Please check the department description with the
  department before launch.
- **Subjects list**: `SUBJECTS` in `src/lib/constants.js` (new ones are added on next start).
- **Home page copy**: `views/home.ejs`.

---

## Deploying

The site is a normal Node.js app. It needs a host that keeps files between restarts, because
the database (`data/hub.db`) and uploads (`uploads/`) live on disk.

### Settings for production

Set these as environment variables on the host (don't upload your `.env`):

```
NODE_ENV=production
SITE_URL=https://hub.example.org      # the real address, used in invite links
SESSION_SECRET=<long random string>   # required; the app won't start without it
OWNER_EMAIL=...
OWNER_PASSWORD=...                    # after the first start you can remove this
SAMPLE_CONTENT=false                  # start with an empty site
TRUST_PROXY=1                         # when behind a proxy/load balancer that handles HTTPS
DB_PATH=/data/hub.db                  # on the persistent disk
UPLOAD_DIR=/data/uploads              # on the persistent disk
```

With `NODE_ENV=production` the app sends secure cookies and HSTS, so serve it over **HTTPS**.

### Free demo on Render (data resets)

`render.yaml` describes a free Render web service in Singapore. In Render, choose
**New → Blueprint**, pick this repository, and apply it. Render generates `SESSION_SECRET` and
`OWNER_PASSWORD` for you: find the password under the service's **Environment** tab and sign in
as `owner@example.com` (change `OWNER_EMAIL` there if you like).

Free services have **no persistent disk** and sleep after 15 idle minutes. The database and
uploads are wiped on every restart, redeploy or sleep; the Owner and the sample content are
recreated on each start. Good for showing the site, not for real submissions.

### Option A: Render, Railway or Fly.io (keeps data)

1. Push this repository to GitHub (the `.gitignore` already keeps out `.env`, the database
   and uploads).
2. Create a new **Web Service** from the repo. Build command: `npm install`. Start command:
   `npm start`.
3. **Add a persistent disk/volume** mounted at `/data`, and set `DB_PATH` and `UPLOAD_DIR`
   as above. Without a disk, everything is wiped on each deploy.
4. Add the environment variables above, deploy, then sign in at `/login`.

### Option B: a school server or VPS

1. Install Node.js 20 LTS or newer, copy the project, run `npm ci --omit=dev`.
2. Create `.env` with the production settings above.
3. Run it with a process manager, e.g. `pm2 start server.js --name woodstock-hub`.
4. Put Nginx (or Caddy) in front with HTTPS and forward to port 3000. Set `TRUST_PROXY=1`.

### Backups

Back up two things regularly: the database file and the uploads folder. For a safe copy of
the database while the site is running:

```bash
sqlite3 data/hub.db ".backup 'backup-$(date +%F).db'"
```

---

## Project structure

```
server.js            starts the app
src/app.js           Express setup: security headers, sessions, CSRF, routes, error pages
src/config.js        reads .env
src/db/              schema.sql, database connection, session store
src/lib/             auth, permissions, CSRF, validation, sanitising, uploads, view helpers
src/models/          database queries (users, invites, posts, evidence, subjects)
src/routes/          public pages, sign-in/invites, file serving, admin area
views/               EJS templates (HTML with small placeholders)
public/              CSS, JavaScript, images (put logo.png here)
scripts/             seed, reset, sample illustration generator
test/                tests (node --test)
```

---

## Still to do

- Sending invite and password-reset emails automatically (links are copied by hand for now)
- A password-reset flow for people who forget their password
- Optional two-person rule (an admin can't approve their own post)
- Image resizing and thumbnails for large photo uploads
- Cleaning up uploaded files that are no longer used by any post
- Editing the subject list and About page text from the admin area
- Real content and the official logo, and a review of the About text with the department

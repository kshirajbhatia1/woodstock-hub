'use strict';

// Test helpers: a fresh app with an in-memory database and one user per role.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');

const { loadConfig } = require('../src/config');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/lib/auth');
const { createUsersModel } = require('../src/models/users');
const { createSubjectsModel } = require('../src/models/content');

const PASSWORD = 'test-password-1234';

async function setup(env = {}) {
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodstock-hub-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    BCRYPT_ROUNDS: '4',
    UPLOAD_DIR: uploadDir,
    LOGIN_RATE_LIMIT_MAX: '50',
    SITE_URL: 'http://hub.test',
    ...env,
  });
  const db = openDb(':memory:');
  createSubjectsModel(db).ensure(['Economics', 'Biology']);

  const users = createUsersModel(db);
  const passwordHash = await hashPassword(PASSWORD, 4);
  const ids = {};
  for (const role of ['owner', 'sponsor', 'admin', 'contributor']) {
    ids[role] = users.create({ email: `${role}@school.test`, name: `${role} person`, passwordHash, role });
  }
  ids.contributor2 = users.create({ email: 'contributor2@school.test', name: 'Second contributor', passwordHash, role: 'contributor' });

  const app = createApp({ db, config });
  return {
    app,
    db,
    config,
    ids,
    cleanup() {
      app.locals.sessionStore.close();
      db.close();
      fs.rmSync(uploadDir, { recursive: true, force: true });
    },
  };
}

function csrfFrom(html) {
  const m = html.match(/name="csrf-token" content="([^"]+)"/) || html.match(/name="_csrf" value="([^"]+)"/);
  return m ? m[1] : null;
}

/** Signs in as `who` (e.g. 'admin' or 'contributor2') and returns a cookie-keeping agent with .csrf set. */
async function signIn(app, who, password = PASSWORD) {
  const agent = request.agent(app);
  const page = await agent.get('/login');
  const res = await agent
    .post('/login')
    .type('form')
    .send({ _csrf: csrfFrom(page.text), email: `${who}@school.test`, password, next: '/admin' });
  const dash = await agent.get('/admin');
  agent.csrf = csrfFrom(dash.text);
  agent.loginResponse = res;
  return agent;
}

/** Submits the post form as `agent`. Returns the response. */
function submitPost(agent, fields, file) {
  let req = agent.post(`/admin/posts?_csrf=${encodeURIComponent(agent.csrf)}`);
  const defaults = {
    title: 'Water and the commons',
    excerpt: 'Who owns a spring?',
    body_html: '<p>Every hill town has a spring that everyone uses and nobody owns. Here is what we found.</p>',
    hub: 'thought',
    author_name: 'Aanya Example',
    author_grade: 'Grade 12',
    tags: 'water, economics',
    status: 'pending',
  };
  for (const [k, v] of Object.entries({ ...defaults, ...fields })) {
    if (v !== undefined && v !== null) req = req.field(k, String(v));
  }
  if (file) req = req.attach(file.field, file.buffer, file.name);
  return req;
}

function lastPost(db) {
  return db.prepare('SELECT * FROM posts ORDER BY id DESC LIMIT 1').get();
}

/** A real (tiny) PNG image. */
function tinyPng() {
  const { landscapePng, SCENES } = require('../scripts/lib/sample-art');
  return landscapePng(SCENES.morning, { width: 16, height: 10, seed: 3 });
}

module.exports = { setup, signIn, submitPost, lastPost, csrfFrom, tinyPng, PASSWORD };

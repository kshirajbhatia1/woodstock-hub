'use strict';

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { setup, signIn, csrfFrom, PASSWORD } = require('./helpers');

describe('authentication', () => {
  let ctx;
  beforeEach(async () => {
    ctx = await setup();
  });
  afterEach(() => ctx.cleanup());

  test('admin pages redirect to sign-in when signed out', async () => {
    const res = await request(ctx.app).get('/admin');
    assert.equal(res.status, 302);
    assert.match(res.headers.location, /^\/login\?next=%2Fadmin/);
  });

  test('public pages do not set a cookie for visitors', async () => {
    const res = await request(ctx.app).get('/');
    assert.equal(res.status, 200);
    assert.equal(res.headers['set-cookie'], undefined);
  });

  test('passwords are stored as bcrypt hashes, never plain text', () => {
    const row = ctx.db.prepare('SELECT password_hash FROM users WHERE email = ?').get('admin@school.test');
    assert.match(row.password_hash, /^\$2[aby]\$/);
    assert.ok(!row.password_hash.includes(PASSWORD));
  });

  test('signs in with the right password', async () => {
    const agent = await signIn(ctx.app, 'admin');
    assert.equal(agent.loginResponse.status, 302);
    assert.equal(agent.loginResponse.headers.location, '/admin');
    const dash = await agent.get('/admin');
    assert.equal(dash.status, 200);
    assert.match(dash.text, /Dashboard/);
  });

  test('rejects a wrong password or unknown email with the same message', async () => {
    const wrong = await signIn(ctx.app, 'admin', 'not-the-password');
    assert.equal(wrong.loginResponse.status, 401);
    const unknown = await signIn(ctx.app, 'nobody');
    assert.equal(unknown.loginResponse.status, 401);
    assert.match(wrong.loginResponse.text, /don’t match an account/);
    assert.match(unknown.loginResponse.text, /don’t match an account/);
    assert.equal((await wrong.get('/admin')).status, 302);
  });

  test('sign-in without a CSRF token is refused', async () => {
    const agent = request.agent(ctx.app);
    await agent.get('/login');
    const res = await agent.post('/login').type('form').send({ email: 'admin@school.test', password: PASSWORD });
    assert.equal(res.status, 403);
  });

  test('admin actions without a CSRF token are refused', async () => {
    const agent = await signIn(ctx.app, 'owner');
    const res = await agent.post('/admin/users/invite').type('form').send({ email: 'x@school.test', name: 'X', role: 'admin' });
    assert.equal(res.status, 403);
    const forged = await agent
      .post('/admin/users/invite')
      .type('form')
      .send({ _csrf: 'forged-token', email: 'x@school.test', name: 'X', role: 'admin' });
    assert.equal(forged.status, 403);
  });

  test('ignores off-site redirect targets after sign-in', async () => {
    const agent = request.agent(ctx.app);
    const page = await agent.get('/login');
    const res = await agent
      .post('/login')
      .type('form')
      .send({ _csrf: csrfFrom(page.text), email: 'admin@school.test', password: PASSWORD, next: '//evil.example/admin' });
    assert.equal(res.headers.location, '/admin');
  });

  test('rate-limits repeated failed sign-ins', async () => {
    ctx.cleanup();
    ctx = await setup({ LOGIN_RATE_LIMIT_MAX: '3' });
    const agent = request.agent(ctx.app);
    const token = csrfFrom((await agent.get('/login')).text);
    const attempt = () =>
      agent.post('/login').type('form').send({ _csrf: token, email: 'admin@school.test', password: 'guess-guess-guess' });
    assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 401);
    assert.equal((await attempt()).status, 401);
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.match(blocked.text, /Too many sign-in attempts/);
  });

  test('sign out ends the session', async () => {
    const agent = await signIn(ctx.app, 'admin');
    const res = await agent.post('/logout').type('form').send({ _csrf: agent.csrf });
    assert.equal(res.status, 302);
    assert.equal((await agent.get('/admin')).status, 302);
  });

  test('a deactivated account is signed out and cannot sign in again', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    assert.equal((await contributor.get('/admin')).status, 200);

    const owner = await signIn(ctx.app, 'owner');
    const res = await owner.post(`/admin/users/${ctx.ids.contributor}/deactivate`).type('form').send({ _csrf: owner.csrf });
    assert.equal(res.status, 302);

    assert.equal((await contributor.get('/admin')).status, 302, 'existing session no longer works');
    const again = await signIn(ctx.app, 'contributor');
    assert.equal(again.loginResponse.status, 403);
  });
});

describe('roles and invites', () => {
  let ctx;
  beforeEach(async () => {
    ctx = await setup();
  });
  afterEach(() => ctx.cleanup());

  async function invite(agent, fields) {
    return agent.post('/admin/users/invite').type('form').send({ _csrf: agent.csrf, ...fields });
  }

  test('the owner can invite an admin, and the invite link works once', async () => {
    const owner = await signIn(ctx.app, 'owner');
    const res = await invite(owner, { email: 'new.admin@school.test', name: 'New Admin', role: 'admin' });
    assert.equal(res.status, 302);
    const page = await owner.get('/admin/users');
    const link = page.text.match(/http:\/\/hub\.test(\/invite\/[\w-]+)/);
    assert.ok(link, 'invite link is shown once to the owner');

    const invitee = request.agent(ctx.app);
    const form = await invitee.get(link[1]);
    assert.equal(form.status, 200);
    const accept = await invitee
      .post(link[1])
      .type('form')
      .send({ _csrf: csrfFrom(form.text), name: 'New Admin', password: 'a-strong-password', password_confirm: 'a-strong-password' });
    assert.equal(accept.status, 302);
    const user = ctx.db.prepare('SELECT role, active FROM users WHERE email = ?').get('new.admin@school.test');
    assert.deepEqual({ ...user }, { role: 'admin', active: 1 });

    assert.equal((await request(ctx.app).get(link[1])).status, 404, 'link cannot be reused');
  });

  test('an admin can invite contributors but not admins', async () => {
    const admin = await signIn(ctx.app, 'admin');
    assert.equal((await invite(admin, { email: 'c@school.test', name: 'C', role: 'contributor' })).status, 302);
    assert.equal((await invite(admin, { email: 'a@school.test', name: 'A', role: 'admin' })).status, 400);
    assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM invites WHERE role = 'admin'").get().n, 0);
  });

  test('an admin can deactivate contributors but not other admins or the owner', async () => {
    const admin = await signIn(ctx.app, 'admin');
    const ok = await admin.post(`/admin/users/${ctx.ids.contributor}/deactivate`).type('form').send({ _csrf: admin.csrf });
    assert.equal(ok.status, 302);
    const no = await admin.post(`/admin/users/${ctx.ids.sponsor}/deactivate`).type('form').send({ _csrf: admin.csrf });
    assert.equal(no.status, 403);
    const owner = await admin.post(`/admin/users/${ctx.ids.owner}/deactivate`).type('form').send({ _csrf: admin.csrf });
    assert.equal(owner.status, 403);
  });

  test('only the owner can change roles', async () => {
    const admin = await signIn(ctx.app, 'admin');
    const denied = await admin.post(`/admin/users/${ctx.ids.contributor}/role`).type('form').send({ _csrf: admin.csrf, role: 'admin' });
    assert.equal(denied.status, 403);

    const owner = await signIn(ctx.app, 'owner');
    const ok = await owner.post(`/admin/users/${ctx.ids.contributor}/role`).type('form').send({ _csrf: owner.csrf, role: 'admin' });
    assert.equal(ok.status, 302);
    assert.equal(ctx.db.prepare('SELECT role FROM users WHERE id = ?').get(ctx.ids.contributor).role, 'admin');
  });

  test('contributors cannot open user management or the review queue', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    assert.equal((await contributor.get('/admin/users')).status, 403);
    assert.equal((await contributor.get('/admin/review')).status, 403);
  });
});

'use strict';

const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { setup, signIn, submitPost, lastPost, tinyPng } = require('./helpers');

describe('approval workflow', () => {
  let ctx;
  beforeEach(async () => {
    ctx = await setup();
  });
  afterEach(() => ctx.cleanup());

  test('a contributor who asks to publish is sent to the approval queue instead', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    const res = await submitPost(contributor, { status: 'published' });
    assert.equal(res.status, 302);
    const post = lastPost(ctx.db);
    assert.equal(post.status, 'pending');
    assert.equal(post.approved_by, null);
  });

  test('pending work is not public', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    await submitPost(contributor, { title: 'Secret pending post' });
    const post = lastPost(ctx.db);
    assert.equal((await request(ctx.app).get(`/blog/${post.slug}`)).status, 404);
    assert.doesNotMatch((await request(ctx.app).get('/blog')).text, /Secret pending post/);
    assert.doesNotMatch((await request(ctx.app).get('/')).text, /Secret pending post/);
  });

  test('contributors cannot approve, even their own work', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    await submitPost(contributor);
    const post = lastPost(ctx.db);
    const res = await contributor.post(`/admin/posts/${post.id}/approve`).type('form').send({ _csrf: contributor.csrf });
    assert.equal(res.status, 403);
    assert.equal(lastPost(ctx.db).status, 'pending');
  });

  test('an admin approves a submission and it goes live', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    await submitPost(contributor, { title: 'Approved article' });
    const post = lastPost(ctx.db);

    const admin = await signIn(ctx.app, 'admin');
    const dash = await admin.get('/admin');
    assert.match(dash.text, /Approved article/, 'shows in Awaiting approval');

    const res = await admin.post(`/admin/posts/${post.id}/approve`).type('form').send({ _csrf: admin.csrf, return_to: '/admin' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.location, '/admin');

    const after = lastPost(ctx.db);
    assert.equal(after.status, 'published');
    assert.equal(after.approved_by, ctx.ids.admin);
    assert.ok(after.published_at);
    assert.equal((await request(ctx.app).get(`/blog/${post.slug}`)).status, 200);
    assert.match((await request(ctx.app).get('/blog')).text, /Approved article/);
  });

  test('the department sponsor can approve evidence', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    const res = await contributor
      .post(`/admin/evidence?_csrf=${encodeURIComponent(contributor.csrf)}`)
      .field('title', 'What I learned')
      .field('type', 'reflection')
      .field('reflection', 'Starting outside worked far better than slides. The students remembered everything.')
      .field('student_name', 'Meera Example')
      .field('hub', 'service')
      .field('status', 'pending');
    assert.equal(res.status, 302);
    const item = ctx.db.prepare('SELECT * FROM evidence ORDER BY id DESC LIMIT 1').get();
    assert.equal(item.status, 'pending');

    const sponsor = await signIn(ctx.app, 'sponsor');
    const queue = await sponsor.get('/admin/review');
    assert.equal(queue.status, 200);
    assert.match(queue.text, /Sponsor review/);
    assert.match(queue.text, /What I learned/);

    await sponsor.post(`/admin/evidence/${item.id}/approve`).type('form').send({ _csrf: sponsor.csrf });
    assert.equal(ctx.db.prepare('SELECT status FROM evidence WHERE id = ?').get(item.id).status, 'published');
    assert.equal((await request(ctx.app).get(`/evidence/${item.slug}`)).status, 200);
  });

  test('sending back returns work to draft with a note for the author', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    await submitPost(contributor);
    const post = lastPost(ctx.db);
    const admin = await signIn(ctx.app, 'admin');
    await admin.post(`/admin/posts/${post.id}/send-back`).type('form').send({ _csrf: admin.csrf, note: 'Add a source for the statistic.' });
    const after = lastPost(ctx.db);
    assert.equal(after.status, 'draft');
    assert.equal(after.review_note, 'Add a source for the statistic.');
    const edit = await contributor.get(`/admin/posts/${post.id}/edit`);
    assert.match(edit.text, /Add a source for the statistic\./);
  });

  test('contributors cannot edit published work or other people’s drafts', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    await submitPost(contributor);
    const post = lastPost(ctx.db);

    const other = await signIn(ctx.app, 'contributor2');
    assert.equal((await other.get(`/admin/posts/${post.id}/edit`)).status, 403);
    assert.equal((await other.get(`/admin/posts/${post.id}/review`)).status, 403);

    const admin = await signIn(ctx.app, 'admin');
    await admin.post(`/admin/posts/${post.id}/approve`).type('form').send({ _csrf: admin.csrf });
    assert.equal((await contributor.get(`/admin/posts/${post.id}/edit`)).status, 403);
    const res = await contributor
      .post(`/admin/posts/${post.id}?_csrf=${encodeURIComponent(contributor.csrf)}`)
      .field('title', 'Sneaky change')
      .field('author_name', 'X')
      .field('status', 'pending');
    assert.equal(res.status, 403);
    assert.notEqual(lastPost(ctx.db).title, 'Sneaky change');
  });

  test('unpublishing takes work off the public site', async () => {
    const admin = await signIn(ctx.app, 'admin');
    await submitPost(admin, { status: 'published' });
    const post = lastPost(ctx.db);
    assert.equal(post.status, 'published');
    assert.equal((await request(ctx.app).get(`/blog/${post.slug}`)).status, 200);
    await admin.post(`/admin/posts/${post.id}/unpublish`).type('form').send({ _csrf: admin.csrf });
    assert.equal((await request(ctx.app).get(`/blog/${post.slug}`)).status, 404);
  });
});

describe('privacy and safety', () => {
  let ctx;
  beforeEach(async () => {
    ctx = await setup();
  });
  afterEach(() => ctx.cleanup());

  test('a student’s name is shown only when consent is recorded', async () => {
    const admin = await signIn(ctx.app, 'admin');
    await submitPost(admin, { title: 'No consent post', author_name: 'Hidden Name', status: 'published' });
    const hidden = lastPost(ctx.db);
    await submitPost(admin, { title: 'Consent post', author_name: 'Shown Name', consent: '1', status: 'published' });
    const shown = lastPost(ctx.db);

    const a = await request(ctx.app).get(`/blog/${hidden.slug}`);
    assert.doesNotMatch(a.text, /Hidden Name/);
    assert.match(a.text, /A Woodstock student/);
    const b = await request(ctx.app).get(`/blog/${shown.slug}`);
    assert.match(b.text, /Shown Name/);
    assert.doesNotMatch((await request(ctx.app).get('/blog?q=Hidden')).text, /No consent post/, 'search cannot reveal names');
  });

  test('scripts and event handlers are removed from post HTML, and titles are escaped', async () => {
    const admin = await signIn(ctx.app, 'admin');
    await submitPost(admin, {
      title: '<script>alert(1)</script> Title',
      body_html: '<p onclick="steal()">Hello <script>alert(2)</script><a href="javascript:alert(3)">x</a><img src="https://evil.example/x.png" onerror="alert(4)"></p><p>More than enough words to pass the length check here.</p>',
      consent: '1',
      status: 'published',
    });
    const post = lastPost(ctx.db);
    assert.doesNotMatch(post.body_html, /script|onclick|onerror|javascript:|evil\.example/i);
    const page = await request(ctx.app).get(`/blog/${post.slug}`);
    assert.doesNotMatch(page.text, /<script>alert/);
    assert.match(page.text, /&lt;script&gt;alert\(1\)&lt;\/script&gt; Title/);
  });

  test('uploads are private until their item is published with consent', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    const up = await contributor
      .post('/admin/uploads/image')
      .set('X-CSRF-Token', contributor.csrf)
      .set('Accept', 'application/json')
      .attach('image', tinyPng(), 'photo.png');
    assert.equal(up.status, 201);
    const url = up.body.url;
    assert.match(url, /^\/uploads\/[a-f0-9-]{36}\.png$/);
    assert.equal((await request(ctx.app).get(url)).status, 404, 'not public yet');
    assert.equal((await contributor.get(url)).status, 200, 'team can see it');

    await submitPost(contributor, {
      body_html: `<p>A photo from the clean-up, with plenty of words for the check.</p><figure><img src="${url}" alt="Students"></figure>`,
      consent: '1',
    });
    const post = lastPost(ctx.db);
    const admin = await signIn(ctx.app, 'admin');
    await admin.post(`/admin/posts/${post.id}/approve`).type('form').send({ _csrf: admin.csrf });
    assert.equal((await request(ctx.app).get(url)).status, 200, 'public after approval with consent');

    await admin.post(`/admin/posts/${post.id}/unpublish`).type('form').send({ _csrf: admin.csrf });
    assert.equal((await request(ctx.app).get(url)).status, 404, 'private again after unpublishing');
  });

  test('photos stay hidden on published posts without consent', async () => {
    const admin = await signIn(ctx.app, 'admin');
    await submitPost(admin, { status: 'published', cover_alt: 'A ridge' }, { field: 'cover', buffer: tinyPng(), name: 'cover.png' });
    const post = lastPost(ctx.db);
    assert.ok(post.cover_image);
    assert.equal((await request(ctx.app).get(`/uploads/${post.cover_image}`)).status, 404);
    const page = await request(ctx.app).get(`/blog/${post.slug}`);
    assert.doesNotMatch(page.text, new RegExp(post.cover_image));
  });

  test('photo evidence needs a real image and a description before it can be submitted', async () => {
    const contributor = await signIn(ctx.app, 'contributor');
    const send = (file, alt) => {
      let req = contributor
        .post(`/admin/evidence?_csrf=${encodeURIComponent(contributor.csrf)}`)
        .field('title', 'Clean-up photo')
        .field('type', 'photo')
        .field('hub', 'service')
        .field('status', 'pending');
      if (alt) req = req.field('file_alt', alt);
      if (file) req = req.attach('file', file.buffer, file.name);
      return req;
    };
    const missing = await send(null, null);
    assert.equal(missing.status, 400);
    assert.match(missing.text, /Upload the photo/);

    const noAlt = await send({ buffer: tinyPng(), name: 'ridge.png' }, null);
    assert.equal(noAlt.status, 400);
    assert.match(noAlt.text, /Describe the photo/);

    const ok = await send({ buffer: tinyPng(), name: 'ridge.png' }, 'Students on the ridge trail');
    assert.equal(ok.status, 302);
    const item = ctx.db.prepare('SELECT * FROM evidence ORDER BY id DESC LIMIT 1').get();
    assert.equal(item.status, 'pending');
    assert.match(item.file, /^[a-f0-9-]{36}\.png$/);
  });

  test('files that are not really images are rejected', async () => {
    const admin = await signIn(ctx.app, 'admin');
    const res = await admin
      .post('/admin/uploads/image')
      .set('X-CSRF-Token', admin.csrf)
      .set('Accept', 'application/json')
      .attach('image', Buffer.from('<script>alert(1)</script>'), 'evil.png');
    assert.equal(res.status, 400);
    const wrongExt = await admin
      .post('/admin/uploads/image')
      .set('X-CSRF-Token', admin.csrf)
      .set('Accept', 'application/json')
      .attach('image', Buffer.from('<svg onload="alert(1)"/>'), 'image.svg');
    assert.equal(wrongExt.status, 400);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM uploads').get().n, 0);
  });
});

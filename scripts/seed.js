'use strict';

// Seeds the database:
//   - the list of academic subjects
//   - the Owner account (from OWNER_EMAIL / OWNER_PASSWORD in .env)
//   - optional demo accounts for each role (DEMO_USERS=true, local only)
//   - sample posts and evidence, once, the first time (SAMPLE_CONTENT=true)
//
// Run with `npm run seed`. It is safe to run more than once.
// `npm run seed -- --reset-owner-password` updates the Owner's password from .env.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { now } = require('../src/db');
const { hashPassword } = require('../src/lib/auth');
const { passwordProblem, email: validEmail } = require('../src/lib/validate');
const { createUsersModel } = require('../src/models/users');
const { createContentModel, createSubjectsModel } = require('../src/models/content');
const { syncPublicFiles } = require('../src/lib/uploads');
const { SUBJECTS } = require('../src/lib/constants');
const { landscapePng, simplePdf, SCENES } = require('./lib/sample-art');

const SAMPLE_AUTHOR_EMAIL = 'sample-content@woodstock-hub.invalid';

function getMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? row.value : null;
}
function setMeta(db, key, value) {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

async function ensureOwner(db, config, log, { resetPassword = false } = {}) {
  const users = createUsersModel(db);
  const { email, password, name } = config.owner;
  if (!email || !password) {
    if (!db.prepare("SELECT 1 FROM users WHERE role = 'owner'").get()) {
      log('ℹ  No Owner account yet. Set OWNER_EMAIL and OWNER_PASSWORD in .env, then run `npm run seed`.');
    }
    return;
  }
  if (!validEmail(email)) return log(`⚠  OWNER_EMAIL "${email}" is not a valid email address. Owner not created.`);
  const problem = passwordProblem(password);
  if (problem) return log(`⚠  OWNER_PASSWORD is too weak (${problem}) Owner not created.`);

  const existing = users.findByEmailWithHash(email);
  if (!existing) {
    users.create({ email, name, passwordHash: await hashPassword(password, config.bcryptRounds), role: 'owner', showOnTeam: 0 });
    log(`✓  Owner account created for ${email}`);
    return;
  }
  if (existing.role !== 'owner') {
    users.setRole(existing.id, 'owner');
    log(`✓  ${email} is now the Owner`);
  }
  if (!existing.active) users.setActive(existing.id, true);
  if (resetPassword) {
    users.setPasswordHash(existing.id, await hashPassword(password, config.bcryptRounds));
    log(`✓  Owner password updated from .env for ${email}`);
  }
}

async function ensureDemoUsers(db, config, log) {
  if (!config.demoUsers) return;
  if (passwordProblem(config.demoPassword)) {
    log('⚠  DEMO_USERS is on but DEMO_PASSWORD is missing or shorter than 10 characters. Demo accounts not created.');
    return;
  }
  const users = createUsersModel(db);
  const demo = [
    { email: 'sponsor@example.com', name: 'Department Sponsor (demo)', role: 'sponsor', grade: 'Staff', bio: 'Reviews and approves Hub content for the Community Engagement Department.' },
    { email: 'admin@example.com', name: 'Hub Admin (demo)', role: 'admin', grade: 'Grade 12', bio: 'Student admin who edits and approves posts and evidence.' },
    { email: 'contributor@example.com', name: 'Student Contributor (demo)', role: 'contributor', grade: 'Grade 10', bio: '' },
  ];
  const hash = await hashPassword(config.demoPassword, config.bcryptRounds);
  for (const d of demo) {
    if (users.findByEmailWithHash(d.email)) continue;
    users.create({ ...d, passwordHash: hash, showOnTeam: d.role !== 'contributor' ? 1 : 0 });
    log(`✓  Demo ${d.role} account: ${d.email}`);
  }
}

/** A sample-content account that can't sign in; it owns the demo posts. */
function sampleAuthor(db) {
  const users = createUsersModel(db);
  const found = users.findByEmailWithHash(SAMPLE_AUTHOR_EMAIL);
  if (found) return users.findById(found.id);
  const id = users.create({
    email: SAMPLE_AUTHOR_EMAIL,
    name: 'Sample content',
    passwordHash: `!disabled-${crypto.randomBytes(16).toString('hex')}`,
    role: 'admin',
    active: 0,
  });
  return users.findById(id);
}

function saveFile(db, config, bytes, ext, mime, originalName, userId) {
  fs.mkdirSync(config.uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(config.uploadDir, filename), bytes);
  db.prepare('INSERT INTO uploads (filename, original_name, mime, size, uploaded_by) VALUES (?, ?, ?, ?, ?)').run(
    filename, originalName, mime, bytes.length, userId
  );
  return filename;
}

function daysAgo(n) {
  return new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
}

function seedSampleContent(db, config, log) {
  const author = sampleAuthor(db);
  const content = createContentModel(db);
  const subjectId = (name) => (db.prepare('SELECT id FROM subjects WHERE name = ?').get(name) || {}).id || null;

  log('…  Drawing sample illustrations (a few seconds)');
  const art = {};
  let seed = 11;
  for (const [key, scene] of Object.entries(SCENES)) {
    art[key] = saveFile(db, config, landscapePng(scene, { seed: (seed += 37) }), 'png', 'image/png', `sample-${key}.png`, author.id);
  }
  const art2 = saveFile(db, config, landscapePng(SCENES.morning, { seed: 501 }), 'png', 'image/png', 'sample-morning-2.png', author.id);
  const art3 = saveFile(db, config, landscapePng(SCENES.monsoon, { seed: 733 }), 'png', 'image/png', 'sample-monsoon-2.png', author.id);

  const refillReport = saveFile(
    db, config,
    simplePdf('Refill Station - Term 1 Usage Report (sample)', [
      '# Summary',
      'The refill station outside the dining hall ran for 12 weeks this term.',
      'Students logged an estimated 2,000 refills, replacing single-use bottles.',
      '',
      '# What we measured',
      '- Weekly refill counts from the tally sheet and the flow meter',
      '- Number of bottles collected on our Saturday ridge clean-ups',
      '- Feedback from 64 students and 9 staff',
      '',
      '# What we learned',
      'Usage doubled once we moved the station next to the hostel stairs.',
      'The filter cartridge needed changing every five weeks, not eight.',
      '',
      '# Next term',
      'Add a second station near the gym and publish a live counter.',
      '',
      'This is sample content created by the seed script.',
    ]),
    'pdf', 'application/pdf', 'refill-station-term-1-report.pdf', author.id
  );
  const transectReport = saveFile(
    db, config,
    simplePdf('Cloud Forest Transect Notes (sample)', [
      '# Method',
      'Three 50 m transects on the north slope, sampled every 10 m.',
      'At each point: canopy cover, moss depth, and species counts.',
      '',
      '# Early observations',
      'Moss depth was greatest where canopy cover was above 70 percent.',
      'Oak seedlings were more common near the stream than on the ridge.',
      '',
      'This is sample content created by the seed script.',
    ]),
    'pdf', 'application/pdf', 'cloud-forest-transect-notes.pdf', author.id
  );

  const P = (o) => o; // readability
  const posts = [
    P({
      title: 'Welcome to The Woodstock Hub',
      hub: 'general', author_name: 'The Hub team', author_grade: null, consent: 1, days: 30,
      cover_image: art.morning, cover_alt: 'Illustration of snow peaks above green ridges and deodar trees at sunrise.',
      excerpt: 'One place for student thought leadership, service and innovation at Woodstock.',
      tags: 'Announcements',
      body: `<p>Welcome to <strong>The Woodstock Hub</strong>, a home for student leadership in the Community Engagement Department.</p>
<p>Students across the school write, build and serve in ways that often stay inside a single class or a single CAS log. The Hub brings that work together in three places:</p>
<ul><li><strong>Thought Leadership</strong>: articles that connect an academic subject to a real question.</li><li><strong>Service Hub</strong>: pitches, ideas and actual products from curriculum-linked service.</li><li><strong>Innovation Hub</strong>: prototypes and projects, shown visually.</li></ul>
<p>Every piece is reviewed before it goes live, and a student’s name or photo appears only with consent.</p>
<blockquote>Student leadership, in one place.</blockquote>`,
    }),
    P({
      title: 'What a mountain stream teaches us about the tragedy of the commons',
      hub: 'thought', subject: 'Economics', author_name: 'Aanya Mehra', author_grade: 'Grade 12', consent: 1, days: 21,
      cover_image: art.monsoon, cover_alt: 'Illustration of misty, forested ridges in the monsoon.',
      excerpt: 'Shared water, private incentives, and what Elinor Ostrom might say about the spring below Landour.',
      tags: 'Water, Economics, Landour',
      body: `<p>Every hill town has a spring that everyone uses and nobody owns. In economics we call this a <em>common-pool resource</em>, and the textbook prediction is gloomy: each user takes a little more than their share, and the resource runs dry.</p>
<h2>The textbook story</h2>
<p>Garrett Hardin’s “tragedy of the commons” says that when costs are shared but benefits are private, overuse is rational. If I skip collecting water today, my neighbour simply takes more.</p>
<h2>What actually happens</h2>
<p>Elinor Ostrom won a Nobel Prize for showing that communities often <strong>do</strong> manage commons well, when they set clear boundaries, make rules locally and can watch what others take. Talking to families who use the spring, I found all three: a rota, an agreed cleaning day, and a lot of neighbours who notice.</p>
<blockquote>The spring isn’t a tragedy. It is a negotiation that never quite ends.</blockquote>
<h2>What this means for us</h2>
<p>Our own campus has commons too: the dining hall, the library, the Wi-Fi. The lesson from the spring is that rules made by the people who use a resource tend to stick.</p>`,
    }),
    P({
      title: 'Reading Ruskin Bond in the hills he writes about',
      hub: 'thought', subject: 'English Literature', author_name: 'Kabir Thapa', author_grade: 'Grade 11', consent: 1, days: 17,
      cover_image: art.winter, cover_alt: 'Illustration of a winter morning with snowy peaks and dark pines.',
      excerpt: 'Place writing feels different when the place is outside your window.',
      tags: 'Literature, Place writing',
      body: `<p>Ruskin Bond has written about Landour and Mussoorie for decades. Reading him here, the details stop being scenery and start being evidence: the light at four o’clock, the sound of rain on a tin roof, the walk to the bazaar.</p>
<h2>Place as a character</h2>
<p>In class we talked about how setting can do the work of a character. In Bond’s stories the hills slow people down; nobody rushes on a path this steep.</p>
<h3>A small experiment</h3>
<p>I tried writing the same paragraph twice: once from memory and once sitting on the Chakkar. The second version had half the adjectives and twice the detail.</p>
<p>Try it yourself. Pick a bench and write for ten minutes. You’ll notice more than you expect.</p>`,
    }),
    P({
      title: 'Why cloud forests matter more than we think',
      hub: 'thought', subject: 'Biology', author_name: 'Tenzin Dolma', author_grade: 'Grade 10', consent: 0, days: 12,
      cover_image: art.forest, cover_alt: 'Illustration of layered forest ridges.',
      excerpt: 'Moss, mist and oak: the quiet ecosystem that stores water for the whole valley.',
      tags: 'Biodiversity, Forests, Water',
      body: `<p>The oak and rhododendron forests on the north slopes catch moisture straight out of the clouds. Moss on a single branch can hold several times its own weight in water, releasing it slowly long after the monsoon ends.</p>
<h2>What we measured</h2>
<p>Our biology class ran three transects on the north slope. Where the canopy was thickest, moss was deepest, and the soil stayed damp weeks into the dry season.</p>
<h2>Why it matters</h2>
<ul><li>Springs downhill depend on this slow release.</li><li>Clearing even small patches dries the soil quickly.</li><li>Oak seedlings need shade to establish.</li></ul>
<p>This post is shared without the author’s name because consent has not been recorded, which shows how the Hub protects student privacy.</p>`,
    }),
    P({
      title: 'Counting the cost of a plastic bottle on the Chakkar',
      hub: 'thought', subject: 'Mathematics', author_name: 'Ishaan Rawat', author_grade: 'Grade 9', consent: 1, days: 9,
      excerpt: 'A back-of-the-envelope model of how many bottles a refill station needs to replace to pay for itself.',
      tags: 'Plastic, Modelling, Sustainability',
      body: `<p>How many plastic bottles does a refill station have to replace before it pays for itself? I built a simple model to find out.</p>
<h2>The model</h2>
<p>Let <em>C</em> be the cost of the station and filters for a year, and <em>p</em> the price of a bottle of water. The break-even number of refills is <strong>C ÷ p</strong>. With our numbers, that came to roughly 700 refills a year.</p>
<h2>The result</h2>
<p>The station logged more than 2,000 refills in one term. Even with generous error bars, it paid for itself within weeks.</p>
<p>Models like this are rough, but they turn a feeling (“this is probably good”) into a number we can argue about.</p>`,
    }),
    P({
      title: 'Pitch: A solar lantern library for families in the valley',
      hub: 'service', category: 'pitch', subject: 'Physics', author_name: 'Meera Joshi', author_grade: 'Grade 11', consent: 1, days: 14,
      cover_image: art.golden, cover_alt: 'Illustration of a golden evening sky over brown hills.',
      excerpt: 'Lend solar lanterns like library books, so students in the valley can study after dark.',
      tags: 'Energy, Education, Solar',
      body: `<p><strong>The problem:</strong> power cuts in the evening make it hard for younger students in the valley to study after dark.</p>
<p><strong>The pitch:</strong> a lantern library. Families borrow a small solar lantern for a month at a time, just like a library book, and bring it back to be checked and charged.</p>
<h2>What we need</h2>
<ul><li>20 lanterns to start (about ₹30,000)</li><li>A partner school to host the library shelf</li><li>Physics students to test and repair lanterns each month</li></ul>
<h2>How we’ll know it works</h2>
<p>We’ll track loans, returns and repairs, and ask families what changed. If the pilot works, the next step is a second shelf.</p>`,
    }),
    P({
      title: 'Idea: Bilingual nature signs on the Landour trails',
      hub: 'service', category: 'idea', subject: 'Hindi', author_name: 'Arjun Negi', author_grade: 'Grade 10', consent: 1, days: 6,
      excerpt: 'Small signs in Hindi and English that name the trees, birds and plants along the walking paths.',
      tags: 'Languages, Nature, Community',
      body: `<p>Most visitors walk past deodar, oak and rhododendron without knowing their names. Most signs on the trail are in English only.</p>
<p>The idea: a set of small, weatherproof signs that name the plants and birds you can see from each spot, in <strong>Hindi and English</strong>, with a short line about why each one matters.</p>
<h2>Open questions</h2>
<ul><li>Who needs to give permission for signs on the trail?</li><li>What material survives a monsoon?</li><li>Could a QR code link to recordings of the bird calls?</li></ul>
<p>Feedback welcome. This is still an idea, not a plan.</p>`,
    }),
    P({
      title: 'Product: The refill station that replaced 2,000 bottles',
      hub: 'service', category: 'product', subject: 'Environmental Science', author_name: 'Sara Thomas and team', author_grade: 'Grade 12', consent: 1, days: 4,
      cover_image: art2, cover_alt: 'Illustration of snow-capped mountains above green hills on a clear day.',
      excerpt: 'From pitch to plumbing: what it took to put a filtered water station outside the dining hall.',
      tags: 'Plastic, Water, Sustainability',
      body: `<p>Last year this was a pitch. This term it was a working refill station outside the dining hall, and the tally sheet says it replaced about <strong>2,000</strong> single-use bottles.</p>
<h2>What it took</h2>
<ol><li>A budget approved by the department</li><li>Advice from the maintenance team on plumbing and filters</li><li>A rota of students to log usage and clean the station</li></ol>
<h2>What we’d do differently</h2>
<p>Put it where people already walk. Usage doubled when we moved it next to the hostel stairs.</p>
<p>The full usage report is in the Evidence library.</p>`,
    }),
    P({
      title: 'Prototype: A micro:bit rain gauge for monsoon data',
      hub: 'innovation', subject: 'Computer Science', author_name: 'Dev Malhotra', author_grade: 'Grade 11', consent: 1, days: 10,
      cover_image: art3, cover_alt: 'Illustration of rain clouds over layered green hills.',
      excerpt: 'A tipping-bucket gauge, a micro:bit and a lot of rain: version two of our weather station.',
      tags: 'Electronics, Weather, Data',
      body: `<p>Our first rain gauge overflowed on the second day of the monsoon. Version two uses a <strong>tipping bucket</strong>: every 0.5 mm of rain tips a small seesaw, which closes a switch, which the micro:bit counts.</p>
<h2>How it works</h2>
<ul><li>3D-printed funnel and bucket</li><li>Reed switch and magnet</li><li>micro:bit logging counts every 10 minutes</li></ul>
<h2>Next steps</h2>
<p>Compare our readings with the official station in Dehradun, and share the data with the geography department.</p>`,
    }),
    P({
      title: 'Building a seed-ball launcher for steep slopes',
      hub: 'innovation', subject: 'Design & Technology', author_name: 'Nina Gurung', author_grade: 'Grade 9', consent: 1, days: 2,
      cover_image: art.dusk, cover_alt: 'Illustration of dusk over dark ridges with a low sun.',
      excerpt: 'How do you replant a slope you can’t safely walk on? We built a launcher.',
      tags: 'Design, Reforestation, Prototype',
      body: `<p>Some landslide scars are too steep to walk on safely. Seed balls (seeds rolled in clay and compost) can be thrown, but not very far or very accurately.</p>
<p>Our design brief: launch a seed ball 30 metres, safely, with a device a Grade 6 student could operate.</p>
<h2>Three prototypes</h2>
<ol><li><strong>Slingshot</strong>: far, but unpredictable.</li><li><strong>Catapult</strong>: accurate, but heavy.</li><li><strong>Spring tube</strong>: our winner, light and repeatable.</li></ol>
<p>Test day footage is in the Evidence library.</p>`,
    }),
    // Waiting for approval (so the dashboard has something to review)
    P({
      title: 'Pitch: A weekend English club with the village primary school',
      hub: 'service', category: 'pitch', subject: 'English Literature', author_name: 'Riya Sen', author_grade: 'Grade 11', consent: 0, status: 'pending', days: 1,
      excerpt: 'Pairing Woodstock readers with primary students for a Saturday story club.',
      tags: 'Education, Reading',
      body: `<p>Many students at the village primary school are learning English as a third language. A relaxed Saturday story club could help, and give Woodstock students a regular, meaningful service commitment.</p>
<h2>The plan</h2>
<ul><li>Pairs of readers, one hour every other Saturday</li><li>Picture books in Hindi and English</li><li>A short reflection after each session</li></ul>
<p>We need a staff supervisor and transport for the first term.</p>`,
    }),
    P({
      title: 'Why our hostel should compost',
      hub: 'thought', subject: 'Environmental Science', author_name: 'Kabir Thapa', author_grade: 'Grade 11', consent: 1, status: 'pending', days: 0,
      excerpt: 'Food waste is our biggest bin by weight. Composting it could feed the school garden.',
      tags: 'Waste, Sustainability',
      body: `<p>We weighed the hostel bins for two weeks. Food scraps were the heaviest category by far.</p>
<p>A simple three-bin compost system behind the hostel could turn that into soil for the school garden within a term. This post makes the case and asks for a pilot.</p>`,
    }),
  ];

  for (const p of posts) {
    const status = p.status || 'published';
    const id = content.save('post', null, {
      title: p.title,
      excerpt: p.excerpt,
      body_html: p.body,
      cover_image: p.cover_image || null,
      cover_alt: p.cover_alt || null,
      hub: p.hub,
      service_category: p.category || null,
      subject_id: p.subject ? subjectId(p.subject) : null,
      author_name: p.author_name,
      author_grade: p.author_grade,
      consent: p.consent,
      tags: p.tags,
      status,
    }, author);
    const when = daysAgo(p.days);
    db.prepare(`UPDATE posts SET created_at = ?, updated_at = ?, ${status === 'published' ? 'published_at = ?, approved_at = ?' : 'submitted_at = ?, published_at = NULL, approved_at = ?'} WHERE id = ?`)
      .run(when, when, when, status === 'published' ? when : null, id);
  }

  const evidence = [
    {
      title: 'Trail clean-up on the Landour ridge', type: 'photo', hub: 'service', category: 'product',
      file: art.forest, file_alt: 'Illustration of forested ridges along the trail that was cleaned.',
      description: 'Saturday clean-up along the ridge trail: 14 students, 3 hours, 22 sacks of rubbish, most of it plastic bottles.',
      reflection: 'The worst stretch was right next to the viewpoint benches. That is where the refill station idea came from.',
      student_name: 'Sara Thomas and team', student_grade: 'Grade 12', consent: 1, event_date: daysAgo(40).slice(0, 10), tags: 'Clean-up, Plastic', days: 25,
    },
    {
      title: 'Rain gauge prototype, version 2', type: 'photo', hub: 'innovation',
      file: art3, file_alt: 'Illustration of monsoon clouds over green hills, where the gauge was tested.',
      description: 'The tipping-bucket gauge on the roof of the science block during its first week of testing.',
      student_name: 'Dev Malhotra', student_grade: 'Grade 11', consent: 1, event_date: daysAgo(12).slice(0, 10), tags: 'Electronics, Weather', days: 9,
    },
    {
      title: 'Refill station: Term 1 usage report', type: 'report', hub: 'service', category: 'product',
      file: refillReport,
      description: 'Weekly refill counts, clean-up data and survey feedback from the first term of the refill station.',
      reflection: 'Writing the report showed us how much we had guessed. Next term we will log usage every day instead of every week.',
      student_name: 'Sara Thomas and team', student_grade: 'Grade 12', consent: 1, tags: 'Plastic, Data, Sustainability', days: 4,
    },
    {
      title: 'Cloud forest transect notes', type: 'report', hub: 'thought', subject: 'Biology',
      file: transectReport,
      description: 'Field notes from three transects on the north slope, used in the cloud forest article.',
      student_name: 'Tenzin Dolma', student_grade: 'Grade 10', consent: 0, tags: 'Biodiversity, Fieldwork', days: 12,
    },
    {
      title: 'Seed-ball launcher test day', type: 'video', hub: 'innovation',
      link_url: 'https://example.com/videos/seed-ball-launcher-test-day',
      description: 'Footage from testing three launcher prototypes on the lower field. (Sample link: replace with a YouTube or Vimeo address.)',
      student_name: 'Nina Gurung', student_grade: 'Grade 9', consent: 1, event_date: daysAgo(5).slice(0, 10), tags: 'Prototype, Design', days: 2,
    },
    {
      title: 'What I learned teaching map-reading', type: 'reflection', hub: 'service', category: 'idea',
      description: 'A reflection after four sessions teaching map-reading to Grade 6 students.',
      reflection: `I planned the first session like a lesson: slides, definitions, a worksheet. It didn’t work. The Grade 6 students wanted to be outside.

So the second session started on the Chakkar with a printed map and one question: where are we? Everything changed. They found the contour lines on the slope in front of them, argued about which spur we were standing on, and remembered all of it a week later.

Next time I will start outside and bring the definitions in only when someone asks for them.`,
      student_name: 'Meera Joshi', student_grade: 'Grade 11', consent: 1, tags: 'Teaching, Geography', days: 7,
    },
    {
      title: 'Listening before building', type: 'reflection', hub: 'innovation',
      description: 'A short reflection on interviewing users before designing a prototype.',
      reflection: `We were sure we knew what the farmers needed: a better water pump. After five interviews, nobody had mentioned pumps. They talked about storage, and about losing water to leaks.

The best design decision we made all term was to throw away our first sketch.`,
      student_name: 'Anonymous contributor', student_grade: 'Grade 12', consent: 0, tags: 'Design thinking', days: 3,
    },
    {
      title: 'Solar lantern workshop', type: 'photo', hub: 'service', category: 'pitch',
      file: art.golden, file_alt: 'Sample illustration standing in for a workshop photo.',
      description: 'Testing donated lanterns before the pilot. The photo is hidden publicly until consent from everyone pictured is recorded.',
      student_name: 'Meera Joshi', student_grade: 'Grade 11', consent: 0, tags: 'Energy, Solar', days: 1,
    },
    {
      title: 'Photos from the valley school visit', type: 'photo', hub: 'service', category: 'pitch', status: 'pending',
      file: art2, file_alt: 'Illustration of the valley seen from the school path.',
      description: 'First visit to discuss the weekend English club.',
      student_name: 'Riya Sen', student_grade: 'Grade 11', consent: 0, tags: 'Education', days: 0,
    },
  ];

  for (const e of evidence) {
    const status = e.status || 'published';
    const id = content.save('evidence', null, {
      title: e.title,
      type: e.type,
      description: e.description || '',
      reflection: e.reflection || '',
      file: e.file || null,
      file_alt: e.file_alt || null,
      link_url: e.link_url || null,
      hub: e.hub,
      service_category: e.category || null,
      subject_id: e.subject ? subjectId(e.subject) : null,
      student_name: e.student_name,
      student_grade: e.student_grade,
      consent: e.consent,
      event_date: e.event_date || null,
      tags: e.tags,
      status,
    }, author);
    const when = daysAgo(e.days);
    db.prepare(`UPDATE evidence SET created_at = ?, updated_at = ?, ${status === 'published' ? 'published_at = ?, approved_at = ?' : 'submitted_at = ?, published_at = NULL, approved_at = ?'} WHERE id = ?`)
      .run(when, when, when, status === 'published' ? when : null, id);
  }

  log(`✓  Added ${posts.length} sample posts and ${evidence.length} evidence items`);
}

/** Everything `npm start` needs on a fresh database. Safe to call on every start. */
async function ensureSeeded(db, config, { log = () => {}, resetOwnerPassword = false } = {}) {
  createSubjectsModel(db).ensure(SUBJECTS);
  await ensureOwner(db, config, log, { resetPassword: resetOwnerPassword });
  await ensureDemoUsers(db, config, log);
  if (config.sampleContent && !getMeta(db, 'sample_content_seeded')) {
    seedSampleContent(db, config, log);
    setMeta(db, 'sample_content_seeded', now());
  }
  syncPublicFiles(db);
}

module.exports = { ensureSeeded, seedSampleContent };

if (require.main === module) {
  require('dotenv').config({ quiet: true });
  const { loadConfig } = require('../src/config');
  const { openDb } = require('../src/db');
  const config = loadConfig();
  const db = openDb(config.dbPath);
  ensureSeeded(db, config, { log: console.log, resetOwnerPassword: process.argv.includes('--reset-owner-password') })
    .then(() => {
      console.log('Seeding finished.');
      db.close();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const { SqliteSessionStore } = require('./db/session-store');
const { createUsersModel, createInvitesModel } = require('./models/users');
const { createContentModel, createSubjectsModel } = require('./models/content');
const { createAudit } = require('./lib/audit');
const { createUploader } = require('./lib/uploads');
const { loadUser } = require('./lib/auth');
const { csrfProtection } = require('./lib/csrf');
const { viewHelpers } = require('./lib/view-helpers');

const SESSION_COOKIE = 'wh.sid';

/**
 * Builds the Express app. Kept separate from server.js so tests can create
 * an app with an in-memory database.
 */
function createApp({ db, config }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.set('view engine', 'ejs');
  app.set('views', path.join(config.root, 'views'));
  if (config.isProd) app.set('view cache', true);

  const models = {
    users: createUsersModel(db),
    invites: createInvitesModel(db),
    content: createContentModel(db),
    subjects: createSubjectsModel(db),
    audit: createAudit(db),
  };
  const uploader = createUploader({ db, uploadDir: config.uploadDir, maxBytes: config.maxUploadBytes });
  const sessionStore = new SqliteSessionStore(db, { ttlMs: config.sessionMaxAgeMs });
  app.locals.sessionStore = sessionStore;

  Object.assign(app.locals, viewHelpers(), {
    siteName: config.siteName,
    siteUrl: config.siteUrl,
    maxUploadBytes: config.maxUploadBytes,
  });

  // --- Security headers -----------------------------------------------------
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: ["'self'", 'data:'],
          mediaSrc: ["'self'"],
          frameSrc: ['https://www.youtube-nocookie.com', 'https://player.vimeo.com'],
          objectSrc: ["'none'"],
          formAction: ["'self'"],
          frameAncestors: ["'self'"],
          baseUri: ["'self'"],
          upgradeInsecureRequests: config.isProd ? [] : null,
        },
      },
      strictTransportSecurity: config.isProd ? { maxAge: 15552000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'same-origin' },
      crossOriginEmbedderPolicy: false,
    })
  );

  // --- Static files ---------------------------------------------------------
  app.use(
    express.static(path.join(config.root, 'public'), {
      maxAge: config.isProd ? '7d' : 0,
      index: false,
    })
  );

  // Logo: shown once public/images/logo.png exists, otherwise a text wordmark.
  const logoPath = path.join(config.root, 'public', 'images', 'logo.png');
  let logoChecked = 0;
  let hasLogo = false;
  app.use((req, res, next) => {
    if (Date.now() - logoChecked > 30000) {
      hasLogo = fs.existsSync(logoPath);
      logoChecked = Date.now();
    }
    res.locals.hasLogo = hasLogo;
    res.locals.currentPath = req.path;
    res.locals.title = null;
    res.locals.flash = [];
    res.locals.currentUser = null;
    res.locals.csrfToken = () => '';
    next();
  });

  // --- Body parsing and sessions -------------------------------------------
  app.use(express.urlencoded({ extended: false, limit: '1mb', parameterLimit: 200 }));
  app.use(express.json({ limit: '100kb' }));
  app.use(
    session({
      name: SESSION_COOKIE,
      store: sessionStore,
      secret: config.sessionSecret,
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        secure: config.isProd ? 'auto' : false,
        maxAge: config.sessionMaxAgeMs,
      },
    })
  );

  app.use(loadUser(models.users));

  // One-time messages shown after a redirect ("Post approved").
  app.use((req, res, next) => {
    res.locals.flash = (req.session && req.session.flash) || [];
    if (req.session && req.session.flash) delete req.session.flash;
    req.flash = (type, msg, extra = {}) => {
      req.session.flash = req.session.flash || [];
      req.session.flash.push({ type, msg, ...extra });
    };
    next();
  });

  app.use(csrfProtection());


  // --- Routes ---------------------------------------------------------------
  const deps = { models, config, uploader, db };
  app.use(require('./routes/files')(deps));
  app.use(require('./routes/auth')(deps));
  app.use('/admin', require('./routes/admin')(deps));
  app.use(require('./routes/public')(deps));

  // --- Errors ---------------------------------------------------------------
  app.use((req, res) => {
    res.status(404).render('error', {
      title: 'Page not found',
      status: 404,
      message: "We couldn't find that page. It may have moved, or it may not be published yet.",
    });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500 && !config.isTest) console.error(err);
    const message =
      status >= 500 ? 'Something went wrong on our side. Please try again in a moment.' : err.message || 'Request failed.';
    if (req.xhr || (req.get('accept') || '').includes('application/json')) {
      return res.status(status).json({ error: message });
    }
    return res.status(status).render('error', {
      title: status === 403 ? 'Not allowed' : status === 404 ? 'Page not found' : 'Something went wrong',
      status,
      message,
    });
  });

  return app;
}

module.exports = { createApp, SESSION_COOKIE };

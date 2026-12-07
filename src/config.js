'use strict';

// Reads settings from environment variables (see .env.example) and checks them.
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function toBool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function resolvePath(value, fallback) {
  const p = value || fallback;
  if (p === ':memory:') return p;
  return path.isAbsolute(p) ? p : path.join(ROOT, p);
}

function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const isProd = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';
  const warnings = [];

  let sessionSecret = env.SESSION_SECRET || '';
  if (sessionSecret.length < 32) {
    if (isProd) {
      throw new Error(
        'SESSION_SECRET must be set to a random string of at least 32 characters in production.'
      );
    }
    sessionSecret = crypto.randomBytes(32).toString('hex');
    if (!isTest) {
      warnings.push(
        'SESSION_SECRET is not set, so a temporary one is used. You will be logged out whenever the server restarts.'
      );
    }
  }

  const port = toInt(env.PORT, 3000);

  return {
    root: ROOT,
    env: nodeEnv,
    isProd,
    isTest,
    port,
    // RENDER_EXTERNAL_URL is set automatically on Render web services.
    siteUrl: (env.SITE_URL || env.RENDER_EXTERNAL_URL || `http://localhost:${port}`).replace(/\/+$/, ''),
    siteName: 'The Woodstock Hub',
    dbPath: resolvePath(env.DB_PATH, './data/hub.db'),
    uploadDir: resolvePath(env.UPLOAD_DIR, './uploads'),
    maxUploadBytes: Math.max(1, toInt(env.MAX_UPLOAD_MB, 10)) * 1024 * 1024,
    sessionSecret,
    sessionMaxAgeMs: Math.max(1, toInt(env.SESSION_MAX_AGE_HOURS, 8)) * 60 * 60 * 1000,
    trustProxy: toInt(env.TRUST_PROXY, 0),
    bcryptRounds: Math.min(14, Math.max(4, toInt(env.BCRYPT_ROUNDS, 12))),
    loginRateLimit: {
      max: Math.max(1, toInt(env.LOGIN_RATE_LIMIT_MAX, 10)),
      windowMs: Math.max(1, toInt(env.LOGIN_RATE_LIMIT_WINDOW_MIN, 15)) * 60 * 1000,
    },
    owner: {
      name: (env.OWNER_NAME || 'Site Owner').trim(),
      email: (env.OWNER_EMAIL || '').trim().toLowerCase(),
      password: env.OWNER_PASSWORD || '',
    },
    sampleContent: toBool(env.SAMPLE_CONTENT, !isProd),
    demoUsers: toBool(env.DEMO_USERS, false) && !isProd,
    demoPassword: env.DEMO_PASSWORD || '',
    warnings,
  };
}

module.exports = { loadConfig, ROOT };

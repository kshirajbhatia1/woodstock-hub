'use strict';

// Deletes the local database and uploaded files, then seeds again.
// For local development only: `npm run db:reset -- --yes`
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('../src/config');

const config = loadConfig();
if (config.isProd) {
  console.error('Refusing to reset the database when NODE_ENV=production.');
  process.exit(1);
}
if (!process.argv.includes('--yes')) {
  console.log(`This permanently deletes ${config.dbPath} and every file in ${config.uploadDir}.`);
  console.log('Run again with --yes to continue:  npm run db:reset -- --yes');
  process.exit(0);
}

for (const suffix of ['', '-wal', '-shm', '-journal']) {
  fs.rmSync(`${config.dbPath}${suffix}`, { force: true });
}
if (fs.existsSync(config.uploadDir)) {
  for (const name of fs.readdirSync(config.uploadDir)) {
    if (name !== '.gitkeep') fs.rmSync(path.join(config.uploadDir, name), { force: true });
  }
}
console.log('Database and uploads removed. Seeding a fresh copy…');
require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'seed.js')], { stdio: 'inherit' });

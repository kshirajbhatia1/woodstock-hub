'use strict';

// Starts The Woodstock Hub: `npm start`
require('dotenv').config({ quiet: true });

const { loadConfig } = require('./src/config');
const { openDb } = require('./src/db');
const { createApp } = require('./src/app');
const { ensureSeeded } = require('./scripts/seed');

async function main() {
  const config = loadConfig();
  config.warnings.forEach((w) => console.warn(`⚠  ${w}`));

  const db = openDb(config.dbPath);
  await ensureSeeded(db, config, { log: console.log });

  const app = createApp({ db, config });
  const server = app.listen(config.port, () => {
    console.log(`\nThe Woodstock Hub is running at ${config.siteUrl}`);
    console.log(`Sign in at ${config.siteUrl}/login\n`);
  });

  const shutdown = () => {
    server.close(() => {
      app.locals.sessionStore.close();
      db.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

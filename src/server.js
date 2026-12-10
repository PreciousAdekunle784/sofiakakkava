'use strict';
const config = require('./config');
const db = require('./db');

config.assertProductionConfig();

const ran = db.migrate(db.get());
if (ran.length) console.log(`[db] applied migrations: ${ran.join(', ')}`); // eslint-disable-line no-console

require('./services/seed').seedDefaults();
require('./services/auth').bootstrapOwner();

const { createApp } = require('./app');
const scheduler = require('./services/scheduler');

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`[server] Sofia Kakkava funnel listening on ${config.baseUrl} (port ${config.port}, ${config.isProd ? 'production' : 'development'})`); // eslint-disable-line no-console
  if (require('./services/auth').userCount() === 0) {
    console.log('[server] No admin users yet. Create one with: npm run create-admin'); // eslint-disable-line no-console
  }
});

if (config.runScheduler) scheduler.start(config.schedulerIntervalMs);

function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down`); // eslint-disable-line no-console
  scheduler.stop();
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

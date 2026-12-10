#!/usr/bin/env node
'use strict';
/**
 * Standalone background worker. Use when the web process runs with RUN_SCHEDULER=false
 * (e.g. several web instances behind a load balancer sharing one database volume).
 *   node scripts/worker.js          → runs continuously
 *   node scripts/worker.js --once   → processes due work once and exits (for cron)
 */
const config = require('../src/config');
const db = require('../src/db');
const scheduler = require('../src/services/scheduler');

db.migrate(db.get());

if (process.argv.includes('--once')) {
  scheduler
    .tick()
    .then((r) => {
      console.log('[worker] tick complete', JSON.stringify(r || {}));
      db.close();
    })
    .catch((e) => {
      console.error('[worker] failed', e);
      process.exitCode = 1;
    });
} else {
  console.log(`[worker] running every ${config.schedulerIntervalMs / 1000}s`);
  scheduler.start(config.schedulerIntervalMs);
  const keepAlive = setInterval(() => {}, 1 << 30); // scheduler timers are unref'd
  const stop = () => {
    clearInterval(keepAlive);
    scheduler.stop();
    db.close();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

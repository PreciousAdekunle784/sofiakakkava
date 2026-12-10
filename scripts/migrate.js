#!/usr/bin/env node
'use strict';
/** Applies pending SQL migrations and seeds default content. Safe to run repeatedly. */
const db = require('../src/db');

const database = db.open();
const ran = db.migrate(database);
database.close();
console.log(ran.length ? `Applied migrations: ${ran.join(', ')}` : 'Database schema is up to date.');
require('../src/services/seed').seedDefaults();
console.log('Default email sequence and content checked.');
db.close();

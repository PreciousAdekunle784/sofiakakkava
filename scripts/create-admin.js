#!/usr/bin/env node
'use strict';
/**
 * Creates an admin user, or resets a password.
 *   npm run create-admin                                   → interactive
 *   npm run create-admin -- --email a@b.com --name "Sofia" --role owner   (password prompted, hidden)
 *   npm run create-admin -- --email a@b.com --reset        → set a new password for an existing user
 * Roles: owner, admin, editor, viewer.
 */
const readline = require('readline');
const db = require('../src/db');
const auth = require('../src/services/auth');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        if (s.includes(question)) rl.output.write(s);
        else rl.output.write('*');
      };
    }
    rl.question(question, (a) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(a.trim());
    });
  });
}

(async () => {
  db.migrate(db.get());
  const reset = process.argv.includes('--reset');
  const email = (arg('email') || (await ask('Email: '))).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('A valid email is required.');
  const existing = db.get().prepare('SELECT * FROM admin_users WHERE email = ?').get(email);
  if (reset) {
    if (!existing) throw new Error('No user with that email.');
  } else if (existing) {
    throw new Error('A user with that email already exists. Use --reset to set a new password.');
  }
  const name = reset ? existing.name : arg('name') || (await ask('Name: ')) || email;
  const role = reset ? existing.role : arg('role') || (auth.userCount() === 0 ? 'owner' : (await ask(`Role (${auth.ROLES.join('/')}): `)) || 'viewer');
  const password = process.env.ADMIN_PASSWORD || (await ask('Password (min 12 chars, letters + numbers/symbols): ', { hidden: true }));
  const problem = auth.validatePassword(password);
  if (problem) throw new Error(problem);
  if (reset) {
    auth.setPassword(existing.id, password);
    db.get().prepare('UPDATE admin_users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(existing.id);
    console.log(`Password updated for ${email}. Existing sessions were signed out.`);
  } else {
    auth.createUser({ email, name, password, role });
    console.log(`Created ${role} account for ${email}. Sign in at /admin/login`);
  }
  db.close();
})().catch((e) => {
  console.error(`Error: ${e.message}`);
  process.exit(1);
});

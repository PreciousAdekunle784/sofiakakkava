#!/usr/bin/env node
'use strict';
/**
 * Browser checks with Playwright (not a dependency — install it globally or run with
 * `npx -p playwright node tests/ui/run-ui-checks.js`).
 * Boots the app on a throwaway database and verifies, on desktop and mobile:
 *  - every public page loads with no console errors and no horizontal overflow
 *  - all internal links resolve
 *  - the lead form submits through the real JavaScript path and lands on the delivery page
 *  - first-party tracking beacons fire
 *  - the 5-step application form can be completed and submitted
 *  - the cookie banner works and no third-party tags load without consent
 */
const assert = require('node:assert/strict');
const { start, VALID_APPLICATION } = require('../helpers');

let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npx -p playwright node tests/ui/run-ui-checks.js');
  process.exit(1);
}

const PAGES = ['/', '/apply', '/apply/application', '/privacy', '/thank-you'];
const VIEWPORTS = [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true }];

(async () => {
  const srv = await start();
  const browser = await chromium.launch();
  const failures = [];
  const check = async (label, fn) => {
    try {
      await fn();
      console.log(`  ✓ ${label}`);
    } catch (e) {
      failures.push(`${label}: ${e.message}`);
      console.log(`  ✗ ${label}\n      ${e.message.split('\n')[0]}`);
    }
  };

  for (const vp of VIEWPORTS) {
    console.log(`\n${vp.name} (${vp.width}px)`);
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.hasTouch });
    const page = await ctx.newPage();
    const errors = [];
    const thirdParty = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => { if (!r.url().startsWith(srv.base) && !r.url().startsWith('data:')) thirdParty.push(r.url()); });

    for (const path of PAGES) {
      await check(`${path} loads cleanly`, async () => {
        errors.length = 0;
        const res = await page.goto(srv.base + path, { waitUntil: 'networkidle' });
        assert.equal(res.status(), 200);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 1, `horizontal overflow of ${overflow}px`);
        assert.deepEqual(errors, [], 'console errors');
        assert.equal(await page.locator('h1').count() >= 1, true, 'has an h1');
      });
    }

    await check('internal links resolve', async () => {
      const hrefs = new Set();
      for (const path of ['/', '/apply']) {
        await page.goto(srv.base + path);
        for (const h of await page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute('href')))) hrefs.add(h.split('#')[0] || '/');
      }
      for (const h of hrefs) {
        const r = await page.request.get(srv.base + h, { maxRedirects: 0 });
        assert.ok(r.status() < 400, `${h} → ${r.status()}`);
      }
    });

    await check('no third-party requests before consent', async () => {
      assert.deepEqual(thirdParty, []);
    });

    await check('lead form submits via JavaScript and reaches the delivery page', async () => {
      await page.goto(srv.base + '/?utm_source=ui-test&utm_campaign=checks');
      const consent = page.locator('[data-consent="reject"]');
      if (await consent.isVisible().catch(() => false)) await consent.click();
      const form = page.locator('form[data-lead-form]').first();
      await form.locator('input[name=first_name]').fill('Ui');
      await form.locator('input[name=email]').fill(`ui-${vp.name}@example.com`);
      await form.locator('input[name=privacy_consent]').check({ force: true });
      const mc = form.locator('input[name=marketing_consent]');
      if (await mc.count()) await mc.check({ force: true });
      await Promise.all([page.waitForURL(/\/thank-you\?t=/, { timeout: 10000 }), form.locator('button[type=submit]').click()]);
      await page.waitForLoadState('networkidle');
      assert.match(await page.locator('h1').innerText(), /next business shift/i);
      const lead = srv.db.prepare('SELECT * FROM leads WHERE email = ?').get(`ui-${vp.name}@example.com`);
      assert.ok(lead, 'lead persisted');
      assert.equal(lead.utm_source, 'ui-test', 'UTM attribution captured');
    });

    await check('tracking beacons recorded', async () => {
      const n = srv.db.prepare(`SELECT COUNT(*) n FROM tracking_events WHERE event_name IN ('landing_view','thankyou_view','lead_form_start')`).get().n;
      assert.ok(n >= 2, `only ${n} events`);
    });

    await check('5-step application form completes and submits', async () => {
      await page.goto(srv.base + '/apply/application');
      const a = { ...VALID_APPLICATION, email: `ui-app-${vp.name}@example.com` };
      for (let step = 0; step < 5; step++) {
        const fs = page.locator(`fieldset[data-step="${step}"]`);
        await fs.waitFor({ state: 'visible' });
        for (const input of await fs.locator('input:not([type=radio]):not([type=checkbox]), textarea').all()) {
          const name = await input.getAttribute('name');
          if (a[name] !== undefined && a[name] !== '') await input.fill(a[name]);
        }
        for (const name of ['years_operating', 'monthly_revenue', 'investment_readiness']) {
          const radio = fs.locator(`input[name="${name}"][value="${a[name]}"]`);
          if (await radio.count()) await radio.check({ force: true });
        }
        if (step < 4) await fs.locator('[data-next]').click();
        else {
          await fs.locator('input[name=application_consent]').check({ force: true });
          await Promise.all([page.waitForURL(/\/apply\/(confirmed|book)\//, { timeout: 10000 }), fs.locator('[data-submit]').click()]);
        }
      }
      assert.ok(srv.db.prepare('SELECT 1 FROM applications WHERE email = ?').get(`ui-app-${vp.name}@example.com`), 'application persisted');
    });

    await check('validation blocks an empty step', async () => {
      await page.goto(srv.base + '/apply/application');
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await page.locator('fieldset[data-step="0"] [data-next]').click();
      assert.ok(await page.locator('fieldset[data-step="0"]').isVisible(), 'still on step 1');
      assert.ok((await page.locator('fieldset[data-step="0"] .field-error').allInnerTexts()).some((t) => t.trim()), 'error messages shown');
    });

    await ctx.close();
  }

  await browser.close();
  await srv.close();
  console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll UI checks passed');
  process.exit(failures.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

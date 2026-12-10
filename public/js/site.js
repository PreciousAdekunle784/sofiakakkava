/* Sofia Kakkava funnel — site behaviour, consent and tracking.
 * Progressive enhancement: every form works without JavaScript.
 */
(function () {
  'use strict';

  var cfgEl = document.getElementById('sk-config');
  var CFG = cfgEl ? JSON.parse(cfgEl.textContent) : {};
  window.SK = window.SK || {};

  // ───────────── Session & attribution (sessionStorage only — no cookies) ─────────────
  function store(k, v) { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch (e) { return null; } return v; }
  var sid = store('sk_sid');
  if (!sid) { sid = (Date.now().toString(36) + Math.random().toString(36).slice(2, 10)); store('sk_sid', sid); }
  var params = new URLSearchParams(location.search);
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(function (k) {
    var v = params.get(k);
    if (v && !store('sk_' + k)) store('sk_' + k, v.slice(0, 100));
  });
  if (!store('sk_ref_url') && document.referrer && document.referrer.indexOf(location.host) === -1) store('sk_ref_url', document.referrer.slice(0, 200));
  document.querySelectorAll('[data-utm]').forEach(function (el) { if (!el.value) el.value = store('sk_' + el.getAttribute('data-utm')) || ''; });
  document.querySelectorAll('[data-referrer]').forEach(function (el) { el.value = store('sk_ref_url') || ''; });
  document.querySelectorAll('[data-sid]').forEach(function (el) { el.value = sid; });

  // ───────────── Consent ─────────────
  var hasVendors = !!(CFG.ga4 || CFG.gtm || CFG.pixel);
  function readConsent() {
    if (!CFG.consentBanner) return { a: 1, m: 1 };
    var m = document.cookie.match(/(?:^|; )sk_consent=([^;]+)/);
    if (!m) return null;
    try { return JSON.parse(decodeURIComponent(m[1])); } catch (e) { return null; }
  }
  function writeConsent(a, m) {
    var v = encodeURIComponent(JSON.stringify({ a: a ? 1 : 0, m: m ? 1 : 0, v: 1, t: Date.now() }));
    document.cookie = 'sk_consent=' + v + '; Max-Age=' + 60 * 60 * 24 * 180 + '; Path=/; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  }
  var consent = readConsent();

  // ───────────── Vendor loading (only after consent) ─────────────
  var loaded = { gtag: false, gtm: false, fbq: false };
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  gtag('consent', 'default', { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 });

  function addScript(src) { var s = document.createElement('script'); s.async = true; s.src = src; s.nonce = (document.querySelector('script[nonce]') || {}).nonce; document.head.appendChild(s); }
  function applyConsent(c) {
    if (!c) return;
    gtag('consent', 'update', { analytics_storage: c.a ? 'granted' : 'denied', ad_storage: c.m ? 'granted' : 'denied', ad_user_data: c.m ? 'granted' : 'denied', ad_personalization: c.m ? 'granted' : 'denied' });
    if ((c.a || c.m) && CFG.gtm && !loaded.gtm) {
      loaded.gtm = true;
      window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      addScript('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(CFG.gtm));
    }
    if (c.a && CFG.ga4 && !loaded.gtag) {
      loaded.gtag = true;
      addScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(CFG.ga4));
      gtag('js', new Date());
      gtag('config', CFG.ga4, { anonymize_ip: true });
    }
    if (c.m && CFG.pixel && !loaded.fbq) {
      loaded.fbq = true;
      /* Meta Pixel base code */
      !function (f, b, e, v, n, t, s) { if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); }; if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s); }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      window.fbq('init', CFG.pixel);
      window.fbq('track', 'PageView');
    }
  }

  // ───────────── Event tracking ─────────────
  // Internal funnel names → GA4 / Meta standard names. Conversions carry an eventId shared with the server (CAPI dedupe).
  var MAP = {
    lead_submit: { ga: 'generate_lead', meta: 'Lead' },
    application_submit: { ga: 'application_submit', meta: 'SubmitApplication' },
    booking_complete: { ga: 'booking_complete', meta: 'Schedule' },
    application_page_view: { ga: 'view_application_page', meta: 'ViewContent' },
    lead_form_start: { ga: 'form_start' },
    application_start: { ga: 'application_start', metaCustom: 'ApplicationStart' },
    lead_magnet_click: { ga: 'file_download' },
    booking_click: { ga: 'booking_click', metaCustom: 'BookingClick' },
    cta_click: { ga: 'cta_click' }
  };
  var INTERNAL = ['landing_view', 'lead_form_start', 'cta_click', 'thankyou_view', 'lead_magnet_click', 'application_page_view', 'application_form_view', 'application_start', 'application_step', 'booking_page_view', 'booking_click', 'confirmation_view'];

  function beacon(name, label) {
    if (INTERNAL.indexOf(name) === -1) return;
    var body = JSON.stringify({ e: name, sid: sid, p: location.pathname, l: label || '', us: store('sk_utm_source') || '', um: store('sk_utm_medium') || '', uc: store('sk_utm_campaign') || '', r: store('sk_ref_url') || '' });
    try {
      if (navigator.sendBeacon) navigator.sendBeacon('/t', new Blob([body], { type: 'text/plain' }));
      else fetch('/t', { method: 'POST', body: body, headers: { 'Content-Type': 'text/plain' }, keepalive: true });
    } catch (e) { /* never block the UI on analytics */ }
  }

  function vendors(name, opts) {
    opts = opts || {};
    var m = MAP[name];
    window.dataLayer.push({ event: 'sk_' + name, sk_label: opts.label || '', sk_event_id: opts.eventId || '' });
    if (!m) return;
    var c = readConsent() || {};
    if (c.a && loaded.gtag && m.ga) gtag('event', m.ga, { event_label: opts.label || undefined, event_id: opts.eventId || undefined, value: opts.value || undefined, currency: opts.value ? 'EUR' : undefined });
    if (c.m && loaded.fbq && window.fbq) {
      var extra = opts.eventId ? { eventID: opts.eventId } : undefined;
      if (m.meta) window.fbq('track', m.meta, opts.value ? { value: opts.value, currency: 'EUR' } : {}, extra);
      else if (m.metaCustom) window.fbq('trackCustom', m.metaCustom, {}, extra);
    }
  }

  function track(name, opts) { opts = opts || {}; beacon(name, opts.label); vendors(name, opts); }
  window.SK.track = track;

  /** Fires a conversion once per browser session, even across refreshes. */
  function conversion(c) {
    var key = 'sk_fired_' + c.eventId;
    if (store(key)) return;
    var cs = readConsent() || {};
    // Nothing consented yet: keep it pending so it can fire if consent is given on this page.
    if (!((cs.a && (loaded.gtag || loaded.gtm)) || (cs.m && (loaded.fbq || loaded.gtm)))) return;
    store(key, '1');
    vendors(c.event, { eventId: c.eventId, value: c.value });
  }
  window.SK.conversion = conversion;

  function initConsentUi() {
    var box = document.getElementById('consent');
    if (!box) { applyConsent(consent); return; }
    var prefs = document.getElementById('consent-prefs');
    var ca = document.getElementById('consent-analytics');
    var cm = document.getElementById('consent-marketing');
    function open() { var c = readConsent() || {}; ca.checked = !!c.a; cm.checked = !!c.m; box.hidden = false; }
    function decide(a, m) { writeConsent(a, m); consent = readConsent(); box.hidden = true; applyConsent(consent); flushConversions(); }
    box.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-consent]');
      if (!btn) return;
      var act = btn.getAttribute('data-consent');
      if (act === 'accept') decide(true, true);
      else if (act === 'reject') decide(false, false);
      else if (act === 'prefs') {
        if (prefs.hidden) { prefs.hidden = false; btn.textContent = 'Save choices'; }
        else decide(ca.checked, cm.checked);
      }
    });
    document.querySelectorAll('[data-consent-open]').forEach(function (b) { b.addEventListener('click', open); });
    if (!consent && hasVendors) box.hidden = false;
    applyConsent(consent);
  }

  function flushConversions() { (CFG.conversions || []).forEach(conversion); }

  // ───────────── UI: reveal on scroll ─────────────
  function initReveal() {
    var els = document.querySelectorAll('[data-reveal]');
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { els.forEach(function (el) { el.classList.add('is-in'); }); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    els.forEach(function (el) { io.observe(el); });
  }

  // ───────────── UI: sticky mobile CTA ─────────────
  function initSticky() {
    var bar = document.querySelector('[data-sticky-cta]');
    if (!bar || !('IntersectionObserver' in window)) return;
    var after = document.querySelector(bar.getAttribute('data-sticky-after'));
    var hide = document.querySelector(bar.getAttribute('data-sticky-hide'));
    var pastStart = false, nearEnd = false;
    function update() { bar.classList.toggle('is-visible', pastStart && !nearEnd); }
    if (after) new IntersectionObserver(function (e) { pastStart = !e[0].isIntersecting && e[0].boundingClientRect.top < 0; update(); }).observe(after);
    if (hide) new IntersectionObserver(function (e) { nearEnd = e[0].isIntersecting; update(); }).observe(hide);
  }

  // ───────────── Lead form: inline validation + async submit ─────────────
  function setError(form, field, msg) {
    var el = form.querySelector('[data-error-for="' + field + '"]');
    if (el) el.textContent = msg || '';
    var input = form.querySelector('[name="' + field + '"]');
    if (input) {
      var wrap = input.closest('.field');
      if (wrap) wrap.classList.toggle('has-error', !!msg);
      if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
  }
  function validateLead(form) {
    var errs = {};
    var fn = form.first_name.value.trim();
    var em = form.email.value.trim();
    if (!fn) errs.first_name = 'Please enter your first name.';
    if (!em) errs.email = 'Please enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) errs.email = 'Please enter a valid email address.';
    if (!form.privacy_consent.checked) errs.privacy_consent = 'Please confirm you agree to the Privacy Policy.';
    ['first_name', 'email', 'privacy_consent', 'website'].forEach(function (f) { setError(form, f, errs[f]); });
    return errs;
  }
  function initLeadForms() {
    var started = false;
    document.querySelectorAll('[data-lead-form]').forEach(function (form) {
      form.addEventListener('focusin', function () { if (!started) { started = true; track('lead_form_start', { label: form.id }); } });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var alertBox = form.querySelector('[data-form-error]');
        alertBox.hidden = true;
        var errs = validateLead(form);
        var keys = Object.keys(errs);
        if (keys.length) { var first = form.querySelector('[name="' + keys[0] + '"]'); if (first) first.focus(); return; }
        var btn = form.querySelector('[type="submit"]');
        btn.disabled = true; btn.classList.add('is-loading');
        fetch(form.action, { method: 'POST', body: new URLSearchParams(new FormData(form)), headers: { Accept: 'application/json' }, credentials: 'same-origin' })
          .then(function (r) { return r.json().then(function (d) { return { status: r.status, data: d }; }); })
          .then(function (res) {
            if (res.data && res.data.ok && res.data.redirect) { window.location.assign(res.data.redirect); return; }
            if (res.data && res.data.errors) Object.keys(res.data.errors).forEach(function (f) { setError(form, f, res.data.errors[f]); });
            alertBox.textContent = (res.data && res.data.message) || 'Please check the highlighted fields.';
            alertBox.hidden = false;
            btn.disabled = false; btn.classList.remove('is-loading');
          })
          .catch(function () {
            // Network/JSON failure: fall back to a normal form post so the lead is never lost.
            form.submit();
          });
      });
    });
  }

  // ───────────── Click tracking ─────────────
  function initClicks() {
    document.addEventListener('click', function (e) {
      var cta = e.target.closest('[data-track-cta]');
      if (cta && cta.tagName === 'A') track('cta_click', { label: cta.getAttribute('data-track-cta') });
      var ev = e.target.closest('[data-track-event]');
      if (ev) track(ev.getAttribute('data-track-event'), { label: ev.getAttribute('data-track-label') || '' });
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initConsentUi();
    initReveal();
    initSticky();
    initLeadForms();
    initClicks();
    if (CFG.page) track(CFG.page);
    flushConversions();
    if (document.querySelector('.cf-turnstile')) addScript('https://challenges.cloudflare.com/turnstile/v0/api.js');
  });
  window.SK.csrf = CFG.csrf;
})();

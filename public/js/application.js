/* Multi-step application form. Without JS the form renders as one long page and still submits. */
(function () {
  'use strict';
  var form = document.querySelector('[data-app-form]');
  if (!form) return;
  var steps = Array.prototype.slice.call(form.querySelectorAll('[data-step]'));
  var bar = document.querySelector('[data-progress]');
  var stepLabels = document.querySelectorAll('[data-progress-step]');
  var current = parseInt(form.getAttribute('data-start-step'), 10) || 0;
  var started = false;
  var DRAFT_KEY = 'sk_app_draft';

  form.classList.add('is-stepped');

  function show(i, focus) {
    current = Math.max(0, Math.min(steps.length - 1, i));
    steps.forEach(function (s, idx) { s.classList.toggle('is-active', idx === current); });
    if (bar) bar.style.width = ((current + 1) / steps.length * 100) + '%';
    stepLabels.forEach(function (li, idx) { li.classList.toggle('is-current', idx === current); li.classList.toggle('is-done', idx < current); });
    if (focus) {
      var legend = steps[current].querySelector('legend');
      var top = form.getBoundingClientRect().top + window.pageYOffset - 24;
      if (window.pageYOffset > top) window.scrollTo({ top: top, behavior: 'smooth' });
      var firstInput = steps[current].querySelector('input:not([type=hidden]), textarea');
      if (firstInput) firstInput.focus({ preventScroll: true }); else if (legend) legend.focus();
    }
    if (window.SK && current > 0) window.SK.track('application_step', { label: 'step_' + (current + 1) });
  }

  function fieldError(name, msg) {
    var el = form.querySelector('[data-error-for="' + name + '"]');
    if (el) el.textContent = msg || '';
    var wrap = form.querySelector('[data-field="' + name + '"]') || (el && el.closest('.field'));
    if (wrap) wrap.classList.toggle('has-error', !!msg);
  }

  var MIN = { primary_offer: 10, growth_constraint: 15, tried_already: 5, target_outcome: 10, why_now: 5 };
  function validateStep(idx) {
    var ok = true, firstBad = null;
    var inputs = steps[idx].querySelectorAll('input, textarea');
    var seen = {};
    inputs.forEach(function (input) {
      var name = input.name;
      if (!name || seen[name] || input.type === 'hidden' || name === 'company_url') return;
      seen[name] = true;
      var msg = '';
      if (input.type === 'radio') {
        if (input.required && !form.querySelector('[name="' + name + '"]:checked')) msg = 'Please choose an option.';
      } else if (input.type === 'checkbox') {
        if (input.required && !input.checked) msg = 'Please confirm to continue.';
      } else {
        var v = input.value.trim();
        if (input.required && !v) msg = 'This question is required.';
        else if (name === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) msg = 'Please enter a valid email address.';
        else if (MIN[name] && v && v.length < MIN[name]) msg = 'Please add a little more detail.';
      }
      fieldError(name, msg);
      if (msg) { ok = false; if (!firstBad) firstBad = input; }
    });
    if (firstBad) firstBad.focus();
    return ok;
  }

  form.addEventListener('click', function (e) {
    if (e.target.closest('[data-next]')) { e.preventDefault(); if (validateStep(current)) { saveDraft(); show(current + 1, true); } }
    if (e.target.closest('[data-prev]')) { e.preventDefault(); show(current - 1, true); }
  });

  form.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && current < steps.length - 1) {
      e.preventDefault();
      if (validateStep(current)) { saveDraft(); show(current + 1, true); }
    }
  });

  form.addEventListener('focusin', function () { if (!started && window.SK) { started = true; window.SK.track('application_start'); } });

  form.addEventListener('submit', function (e) {
    for (var i = 0; i < steps.length; i++) {
      if (!validateStep(i)) { e.preventDefault(); show(i, true); return; }
    }
    var btn = form.querySelector('[data-submit]');
    if (btn) { btn.disabled = true; btn.classList.add('is-loading'); }
    try { sessionStorage.removeItem(DRAFT_KEY); } catch (err) { /* ignore */ }
  });

  // Draft autosave (sessionStorage — cleared when the tab closes or the application is submitted).
  function saveDraft() {
    try {
      var data = {};
      new FormData(form).forEach(function (v, k) { if (k.charAt(0) !== '_' && k !== 'company_url') data[k] = v; });
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(data));
    } catch (err) { /* ignore */ }
  }
  function restoreDraft() {
    if (form.querySelector('[data-error-summary]')) return; // server re-render already holds the answers
    try {
      var data = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null');
      if (!data) return;
      Object.keys(data).forEach(function (k) {
        var els = form.querySelectorAll('[name="' + k + '"]');
        els.forEach(function (el) {
          if (el.type === 'radio' || el.type === 'checkbox') el.checked = el.value === data[k];
          else if (!el.value) el.value = data[k];
        });
      });
    } catch (err) { /* ignore */ }
  }
  form.addEventListener('change', saveDraft);
  restoreDraft();
  show(current, false);
  var summary = form.querySelector('[data-error-summary]');
  if (summary) summary.focus();
})();

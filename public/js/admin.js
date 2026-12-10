/* Sofia Kakkava — admin dashboard behaviour (progressive enhancement only). */
(function () {
  'use strict';

  // Mobile navigation
  var toggle = document.querySelector('[data-nav-toggle]');
  var side = document.getElementById('side');
  if (toggle && side) {
    toggle.addEventListener('click', function () {
      var open = side.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && side.classList.contains('is-open')) {
        side.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
        toggle.focus();
      }
    });
  }

  // Auto-submit filters
  document.querySelectorAll('[data-autosubmit]').forEach(function (el) {
    el.addEventListener('change', function () {
      if (el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
    });
  });

  // Confirmations (on forms, or on the submit button that was used)
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var btn = e.submitter;
    var msg = (btn && btn.getAttribute('data-confirm')) || form.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) {
      e.preventDefault();
      return;
    }
    // Prevent double submits
    if (form.dataset.submitting) {
      e.preventDefault();
      return;
    }
    form.dataset.submitting = '1';
    setTimeout(function () { delete form.dataset.submitting; }, 4000);
  });

  // Repeatable list editors: names are re-indexed as <list>[i][sub]
  function reindex(editor) {
    var name = editor.getAttribute('data-list');
    editor.querySelectorAll('.list-items > .list-item').forEach(function (li, i) {
      li.querySelectorAll('[data-sub]').forEach(function (input) {
        input.name = name + '[' + i + '][' + input.getAttribute('data-sub') + ']';
      });
    });
    var add = editor.querySelector('[data-add]');
    if (add && add.dataset.max) add.disabled = editor.querySelectorAll('.list-items > .list-item').length >= Number(add.dataset.max);
  }
  document.querySelectorAll('[data-list]').forEach(function (editor) {
    var list = editor.querySelector('.list-items');
    var tpl = editor.querySelector('template');
    reindex(editor);
    editor.addEventListener('click', function (e) {
      var t = e.target.closest('button');
      if (!t || !editor.contains(t)) return;
      var item = t.closest('.list-item');
      if (t.hasAttribute('data-add')) {
        list.appendChild(tpl.content.cloneNode(true));
        reindex(editor);
        var last = list.lastElementChild;
        var first = last && last.querySelector('input, textarea');
        if (first) first.focus();
      } else if (t.hasAttribute('data-remove') && item) {
        item.remove();
        reindex(editor);
      } else if (t.hasAttribute('data-move') && item) {
        if (t.getAttribute('data-move') === '-1' && item.previousElementSibling) list.insertBefore(item, item.previousElementSibling);
        if (t.getAttribute('data-move') === '1' && item.nextElementSibling) list.insertBefore(item.nextElementSibling, item);
        reindex(editor);
        t.focus();
      }
    });
  });

  // Copy helpers
  function copy(text, el) {
    var done = function () {
      el.classList.add('is-copied');
      var label = el.textContent;
      if (el.tagName === 'BUTTON' && !el.hasAttribute('data-copy-text')) el.textContent = 'Copied';
      setTimeout(function () {
        el.classList.remove('is-copied');
        if (el.textContent === 'Copied') el.textContent = label;
      }, 1400);
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, function () {});
    else {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (_) { /* ignore */ }
      ta.remove();
    }
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy], [data-copy-text]');
    if (!b) return;
    if (b.hasAttribute('data-copy-text')) return copy(b.getAttribute('data-copy-text'), b);
    var src = document.querySelector(b.getAttribute('data-copy'));
    if (src) copy(src.value || src.textContent, b);
  });

  // Chart tooltips
  var tip = document.getElementById('tip');
  function showTip(el) {
    if (!tip) return;
    var r = el.getBoundingClientRect();
    tip.textContent = el.getAttribute('data-tip');
    tip.hidden = false;
    tip.style.left = r.left + r.width / 2 + 'px';
    tip.style.top = Math.max(30, r.top + (el.querySelector('span') ? r.height - el.querySelector('span').offsetHeight : 0)) + 'px';
  }
  function hideTip() { if (tip) tip.hidden = true; }
  document.querySelectorAll('[data-tip]').forEach(function (el) {
    el.addEventListener('mouseenter', function () { showTip(el); });
    el.addEventListener('focus', function () { showTip(el); });
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('blur', hideTip);
  });
  window.addEventListener('scroll', hideTip, { passive: true });
})();

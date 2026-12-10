/* Calendly inline embed + booking capture.
 * Calendly owns availability (no double bookings), confirmations, rescheduling and cancellation.
 * When the embed reports a scheduled event we record it server-side (verified via the Calendly
 * API when a token is configured) and fire the Schedule conversion with a shared event id.
 */
(function () {
  'use strict';
  var wrap = document.querySelector('[data-booking]');
  if (!wrap) return;
  var token = wrap.getAttribute('data-booking-token');
  var interacted = false;
  var done = false;

  var s = document.createElement('script');
  s.src = 'https://assets.calendly.com/assets/external/widget.js';
  s.async = true;
  document.head.appendChild(s);

  window.addEventListener('message', function (e) {
    if (e.origin !== 'https://calendly.com' || !e.data || typeof e.data.event !== 'string' || e.data.event.indexOf('calendly.') !== 0) return;
    var ev = e.data.event;
    if (ev === 'calendly.date_and_time_selected' && !interacted) {
      interacted = true;
      if (window.SK) window.SK.track('booking_click', { label: 'calendly-time-selected' });
    }
    if (ev === 'calendly.event_scheduled' && !done) {
      done = true;
      var p = e.data.payload || {};
      fetch('/apply/book/' + encodeURIComponent(token) + '/scheduled', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': (window.SK && window.SK.csrf) || '' },
        body: JSON.stringify({ eventUri: p.event && p.event.uri, inviteeUri: p.invitee && p.invitee.uri })
      })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d.eventId && window.SK) window.SK.conversion({ event: 'booking_complete', eventId: d.eventId });
          setTimeout(function () { window.location.assign(d.redirect || '/apply/confirmed/' + encodeURIComponent(token) + '?booked=1'); }, 900);
        })
        .catch(function () { window.location.assign('/apply/confirmed/' + encodeURIComponent(token) + '?booked=1'); });
    }
  });
})();

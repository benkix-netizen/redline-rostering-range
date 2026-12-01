/* Emails and one-tap links. Links are signed so they can't be guessed or
 * edited; tapping one opens a tiny confirmation page, not the whole site. */

function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

function sign_(str) {
  var raw = Utilities.computeHmacSha256Signature(str, prop_('LINK_SECRET'));
  return Utilities.base64EncodeWebSafe(raw).replace(/=+$/, '').slice(0, 22);
}

/** Signed link to the web app. Expires after `days` (default 21). */
function link_(a, params, days) {
  var x = String(Math.floor(Date.now() / 1000) + (days || 21) * 86400);
  var p = Object.assign({ a: a, x: x }, params || {});
  var keys = Object.keys(p).sort();
  var str = keys.map(function (k) { return k + '=' + p[k]; }).join('&');
  return ScriptApp.getService().getUrl() + '?' + keys.map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&') + '&sig=' + sign_(str);
}

function verify_(params) {
  var p = {}; Object.keys(params).forEach(function (k) { if (k !== 'sig' && k !== 't') p[k] = params[k]; });
  var str = Object.keys(p).sort().map(function (k) { return k + '=' + p[k]; }).join('&');
  if (sign_(str) !== params.sig) return 'This link is not valid.';
  if (+p.x < Date.now() / 1000) return 'This link has expired — open your roster page instead.';
  return null;
}

function siteUrl_(hash) { return prop_('SITE_URL', '') + (hash || ''); }
function profileUrl_(p) { return siteUrl_('#/me?t=' + p.token); }

function button_(href, label, colour) {
  return '<a href="' + href + '" style="display:inline-block;margin:6px 8px 6px 0;padding:12px 18px;border-radius:10px;background:' + (colour || '#e10600') +
    ';color:#fff;text-decoration:none;font-weight:700;font-family:Helvetica,Arial,sans-serif">' + esc_(label) + '</a>';
}

function wrap_(inner) {
  return '<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;color:#111;max-width:560px">' +
    '<div style="font-weight:900;letter-spacing:.12em;color:#e10600;margin-bottom:12px">REDLINE ROSTER</div>' + inner +
    '<p style="color:#999;font-size:12px;margin-top:24px">Sent by the REDLINE roster. Reply to this email to reach Buttons.</p></div>';
}

/** Send one email; returns false (and logs) if the person has no address. */
function send_(to, subject, html) {
  if (!to) return false;
  if (prop_('MAIL_MODE', 'live') === 'test') { to = prop_('ADMIN_EMAIL'); subject = '[TEST] ' + subject; }
  var plain = html.replace(/<br\s*\/?>/g, '\n').replace(/<\/p>/g, '\n\n').replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2: $1').replace(/<[^>]+>/g, '');
  MailApp.sendEmail({ to: to, subject: subject, body: plain, htmlBody: wrap_(html), name: 'REDLINE Roster', replyTo: prop_('ADMIN_EMAIL') });
  return true;
}

function sendTo_(personId, subject, html) {
  var p = find_('People', 'id', personId);
  return p ? send_(p.email, subject, html) : false;
}

function mailAdmin_(subject, html) { return send_(prop_('ADMIN_EMAIL'), subject, html); }

function whenWhere_(s) {
  var ev = s.eventId ? find_('Events', 'id', s.eventId) : null;
  var v = find_('Venues', 'code', s.venue);
  return '<p style="font-size:18px;margin:8px 0"><b>' + RL.prettyDate(s.date) + '</b> · ' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end) + '</p>' +
    '<p style="margin:4px 0">' + esc_(ev ? ev.name + ' @ ' + ev.location : (v ? v.name : s.venue)) + ' · ' + esc_(s.position || s.role) + '</p>' +
    (ev && ev.brief ? '<p style="margin:4px 0;color:#555">Brief: ' + esc_(ev.brief) + '</p>' : '') +
    (ev && ev.notes ? '<p style="margin:4px 0;color:#555">' + esc_(ev.notes) + '</p>' : '');
}

function mailBooked_(s, personId) {
  var p = find_('People', 'id', personId); if (!p) return false;
  return send_(p.email, "You're booked: " + s.venue + ' ' + RL.prettyDate(s.date),
    '<p>Hey ' + esc_(p.name) + ", you've been booked:</p>" + whenWhere_(s) +
    button_(link_('confirm', { s: s.id, p: p.id }), '✅ Confirm') + button_(link_('decline', { s: s.id, p: p.id }), "❌ Can't do it", '#444') +
    '<p><a href="' + profileUrl_(p) + '">See all your sets</a></p>');
}

function mailRemoved_(s, personId, reason) {
  return sendTo_(personId, 'Roster change: ' + s.venue + ' ' + RL.prettyDate(s.date),
    "<p>You're no longer on this set:</p>" + whenWhere_(s) + (reason ? '<p style="color:#555">Reason: ' + esc_(reason) + '</p>' : ''));
}

function mailCoverOffer_(s, personId, reqId) {
  var p = find_('People', 'id', personId); if (!p || !p.email) return false;
  return send_(p.email, 'Cover needed: ' + s.venue + ' ' + RL.prettyDate(s.date) + ' ' + RL.prettyTime(s.start),
    '<p>Hey ' + esc_(p.name) + ', a set needs covering:</p>' + whenWhere_(s) +
    button_(link_('take', { r: reqId, p: p.id }, 7), "🙋 I'll take it") + '<p style="color:#555">First to tap gets it.</p>');
}

function mailSwapToAdmin_(r, s) {
  return mailAdmin_('Swap request: ' + personName_(r.fromId) + ' · ' + RL.prettyDate(s.date) + ' ' + s.venue,
    '<p><b>' + esc_(personName_(r.fromId)) + '</b> wants to swap out of:</p>' + whenWhere_(s) +
    (r.toId ? '<p>Proposed replacement: <b>' + esc_(personName_(r.toId)) + '</b></p>' : '<p>No replacement named — approving will send a cover request.</p>') +
    (r.note ? '<p>Note: ' + esc_(r.note) + '</p>' : '') +
    button_(link_('swapok', { r: r.id }), 'Approve') + button_(link_('swapno', { r: r.id }), 'Decline', '#444'));
}

function mailCheckout_(s) {
  var p = find_('People', 'id', s.personId); if (!p) return false;
  return send_(p.email, 'Finished at ' + RL.prettyTime(s.end) + '? ' + s.venue + ' ' + RL.prettyDate(s.date),
    '<p>Quick one, ' + esc_(p.name) + ': did your ' + esc_(s.venue) + ' set finish on time?</p>' + whenWhere_(s) +
    button_(link_('done', { s: s.id, p: p.id }, 5), '✅ Yes, ' + RL.prettyTime(s.end)) + button_(link_('late', { s: s.id, p: p.id }, 5), '⏱ Different time', '#444'));
}

function mailReminder_(s) {
  var p = find_('People', 'id', s.personId); if (!p) return false;
  var unconf = s.status !== 'confirmed';
  return send_(p.email, 'Tomorrow: ' + s.venue + ' ' + RL.prettyTime(s.start),
    '<p>Reminder, ' + esc_(p.name) + ", you're on tomorrow:</p>" + whenWhere_(s) +
    (unconf ? button_(link_('confirm', { s: s.id, p: p.id }), '✅ Confirm') + button_(link_('decline', { s: s.id, p: p.id }), "❌ Can't make it", '#444') : '<p>✅ Already confirmed — see you there.</p>'));
}

function mailPublished_(personId, sets, month) {
  var p = find_('People', 'id', personId); if (!p || !p.email) return false;
  sets = sets.slice().sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; });
  var rows = sets.map(function (s) {
    var ev = s.eventId ? find_('Events', 'id', s.eventId) : null, v = find_('Venues', 'code', s.venue);
    return '<tr><td style="padding:6px 14px 6px 0;white-space:nowrap"><b>' + RL.prettyDate(s.date) + '</b></td><td style="padding:6px 14px 6px 0;white-space:nowrap">' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end) +
      '</td><td style="padding:6px 0">' + esc_(ev ? ev.name + ' @ ' + ev.location : (v ? v.name : s.venue)) + ' · ' + esc_(s.position) + '</td></tr>';
  }).join('');
  return send_(p.email, 'Your ' + monthLabel_(month) + ' sets (' + sets.length + ')',
    '<p>Hey ' + esc_(p.name) + ', the ' + monthLabel_(month) + ' roster is out. You\'re on:</p><table style="border-collapse:collapse;font-size:15px">' + rows + '</table>' +
    '<p>All good? One tap confirms them all.</p>' + button_(link_('confirmall', { p: p.id, m: month }), '✅ Confirm all ' + sets.length) +
    '<p>Can\'t do one of them? Open <a href="' + profileUrl_(p) + '">your roster page</a> and tap “Can\'t make it” or “Ask to swap” on that set.</p>');
}

/* Web app entry points.
 *  doPost: JSON API for the website (body is JSON sent as text/plain).
 *  doGet:  one-tap email links (?a=...&sig=...) and public JSON (?api=...).
 */

function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || '{}'); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }
  try { var out = json_(Object.assign({ ok: true }, route_(body))); if (String(body.action || '').indexOf('admin.') === 0 && body.action !== 'admin.bootstrap' && body.action !== 'admin.hours') { _cache = {}; try { refreshUpcoming_(); } catch (e) {} } return out; }
  catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
}

function doGet(e) {
  var p = e.parameter || {};
  if (p.a) return linkPage_(p);
  if (p.api) { try { return json_(Object.assign({ ok: true }, route_(p))); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); } }
  return HtmlService.createHtmlOutput('<p>REDLINE Roster backend is running. Open the roster site instead.</p>');
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function isAdmin_(b) { return b.key && b.key === prop_('ADMIN_KEY'); }
function me_(b) {
  if (!b.t) throw new Error('Missing link');
  var p = find_('People', 'token', String(b.t));
  if (!p) throw new Error('This link is no longer valid — ask Buttons for a new one.');
  return p;
}

function route_(b) {
  var a = b.action || b.api;
  // ---------------------------------------------------------------- public
  if (a === 'public.roster') return publicRoster_(b);
  if (a === 'join') return join_(b);
  if (a === 'client.get') return client_(b);
  if (a === 'client.request') return clientRequest_(b);
  // ---------------------------------------------------------------- DJs
  if (a.indexOf('me.') === 0) return meRoute_(a, b, me_(b));
  // ---------------------------------------------------------------- admin
  if (!isAdmin_(b)) throw new Error('Not signed in');
  var by = 'admin';
  switch (a) {
    case 'admin.bootstrap': return bootstrap_(b);
    case 'admin.assign': return assign_(b.shiftId, b.personId || '', b.reason, b.note, by, b.notify);
    case 'admin.saveShift': return { shift: saveShift_(b.shift, by) };
    case 'admin.cancelShift': return { shift: cancelShift_(b.shiftId, b.reason, b.note, by) };
    case 'admin.generate': return { added: generate_(b.venue, b.month, by) };
    case 'admin.publish': return publish_(b.month, b.venue, by);
    case 'admin.autofill': return autofill_(b.month, b.venue);
    case 'admin.saveEvent': return { event: saveEvent_(b.event, b.slots, by) };
    case 'admin.cover': return requestCover_(b.shiftId, b.reason, b.note, by);
    case 'admin.swapDecision': return decideSwap_(b.reqId, !!b.approve, by);
    case 'admin.closeRequest': { var rq = find_('Requests', 'id', b.reqId); if (rq && rq.status === 'open') { rq.status = 'handled'; rq.resolvedAt = now_().iso; update_('Requests', rq); } return {}; }
    case 'admin.setEnd': return { shift: checkout_(b.shiftId, b.actualEnd, 'admin', by) };
    case 'admin.savePerson': return savePerson_(b.person, b.access);
    case 'admin.approve': return approve_(b.personId, b.access);
    case 'admin.saveVenue': return saveVenue_(b.venue);
    case 'admin.saveSlots': replaceWhere_('Slots', function (r) { return r.venue === b.venue; }, b.slots || []); return {};
    case 'admin.addNight': return addNight_(b.venue, b.date, b.like, by);
    case 'admin.setAflFriday': { var o = holidayOverrides_(); if (b.date) o['afl' + b.year] = b.date; else delete o['afl' + b.year]; PropertiesService.getScriptProperties().setProperty('HOLIDAY_OVERRIDES', JSON.stringify(o)); return { overrides: o }; }
    case 'admin.closeNight': return b.to ? closeRange_(b.venue, b.date, b.to, b.note, by) : closeNight_(b.venue, b.date, b.note, by);
    case 'admin.reopenNight': return b.to ? reopenRange_(b.venue, b.date, b.to, by) : reopenNight_(b.venue, b.date, by);
    case 'admin.monthEnd': return monthEnd_(b.month);
    case 'admin.markChecked': return markChecked_(b.month, b.venue, !!b.on);
    case 'admin.askDjs': return askDjsToConfirm_(b.month, b.venue);
    case 'admin.createInvoice': return createInvoice_(b.month, b.venue);
    case 'admin.logTracker': return logToTracker_(b.invoiceId, b.payoutTotal);
    case 'admin.saveBilling': { var cur = find_('Billing', 'venue', b.billing.venue); if (cur) { Object.keys(b.billing).forEach(function (k) { cur[k] = b.billing[k]; }); update_('Billing', cur); } else append_('Billing', b.billing); return {}; }
    case 'admin.hours': return { rows: RL.hoursReport(b.month, rows_('Shifts'), RL.indexBy(rows_('People'), 'id'), holidayOverrides_()) };
    case 'admin.sendLineup': return { sent: sendLineup_(b.venue, b.from, b.to) };
    case 'admin.nudge': return { sent: nudgeAvailability_(b.month, true) };
    case 'admin.mailTest': return { sent: mailAdmin_('Roster email test', '<p>If you can read this, roster emails work.</p>') };
  }
  throw new Error('Unknown action ' + a);
}

function deadlineDay_() { return +prop_('AVAIL_DEADLINE_DAY', 25); }
function holidayOverrides_() { try { return JSON.parse(prop_('HOLIDAY_OVERRIDES', '{}')); } catch (e) { return {}; } }

function addNight_(venue, date, like, by) {
  var made = RL.nightFromTemplate(venue, date, like, rows_('Slots'), rows_('Shifts'), function () { return newId_('S'); });
  var n = now_().iso; made.forEach(function (s) { s.updatedAt = n; });
  appendMany_('Shifts', made);
  replaceWhere_('Closures', function (c) { return c.venue === venue && c.date === date; }, []);
  if (made.length) logChange_({ action: 'extra night', reason: 'new booking', note: venue + ' ' + RL.prettyDate(date) + ': ' + made.length + ' draft sets (' + like + ' times)', by: by });
  return { added: made.length };
}

/** On-time / late / missing availability per person, last 6 months + next month. */
function trackedMonths_(n) {
  var from = prop_('AVAIL_TRACK_FROM', '2026-12');
  return RL.recentMonths(n.date, 7).filter(function (m) { return m >= from; });
}
function punctuality_(n) {
  var admin = RL.norm(prop_('ADMIN_EMAIL'));
  var people = rows_('People').filter(function (p) { return RL.norm(p.email) !== admin; });
  return RL.punctuality(people, rows_('Availability'), trackedMonths_(n), deadlineDay_(), n.min, RL.expectedFor(rows_('Access'), rows_('Venues'), deadlineDay_()));
}

function bootstrap_(b) {
  var n = now_();
  var from = b.from || RL.isoFromDayNum(RL.dayNum(n.date) - 35), to = b.to || RL.isoFromDayNum(RL.dayNum(n.date) + 120);
  var inRange = function (r) { return r.date >= from && r.date <= to; };
  var log = rows_('ChangeLog');
  return {
    now: n, from: from, to: to, siteUrl: prop_('SITE_URL', ''), threshold: +prop_('OFFENDER_THRESHOLD', 4), deadlineDay: deadlineDay_(), holidayOverrides: holidayOverrides_(),
    punctuality: punctuality_(n), punctualityMonths: trackedMonths_(n),
    people: rows_('People').map(strip_), access: rows_('Access').map(strip_), venues: rows_('Venues').map(strip_),
    slots: rows_('Slots').map(strip_), closures: rows_('Closures').map(strip_), events: rows_('Events').map(strip_),
    shifts: rows_('Shifts').filter(inRange).map(strip_), avail: rows_('Availability').filter(inRange).map(strip_),
    log: log.slice(Math.max(0, log.length - 1500)).map(strip_), requests: rows_('Requests').filter(function (r) { return r.status === 'open'; }).map(strip_)
  };
}

// ------------------------------------------------------------------ DJ pages

function meRoute_(a, b, p) {
  var n = now_();
  if (a === 'me.get') {
    var today = n.date;
    var mine = rows_('Shifts').filter(function (s) { return s.published && s.personId === p.id && s.date >= RL.isoFromDayNum(RL.dayNum(today) - 1) && s.status !== 'cancelled'; });
    var nights = {}; mine.forEach(function (s) { nights[s.date + '|' + s.venue + '|' + s.eventId] = 1; });
    var team = rows_('Shifts').filter(function (s) { return s.published && nights[s.date + '|' + s.venue + '|' + s.eventId] && s.status !== 'cancelled'; })
      .map(function (s) { return { id: s.id, date: s.date, venue: s.venue, eventId: s.eventId, position: s.position, start: s.start, end: s.end, name: personName_(s.personId) }; });
    var liveVenue = {}; rows_('Venues').forEach(function (v) { if (RL.norm(v.active) !== 'no') liveVenue[v.code] = 1; });
    var myVenues = rows_('Access').filter(function (x) { return x.personId === p.id && RL.norm(x.allowed) !== 'no' && liveVenue[x.venue]; });
    var vset = {}; myVenues.forEach(function (x) { vset[x.venue] = 1; });
    // Availability is asked for this month (remaining nights) and next month.
    var m0 = today.slice(0, 7), d = new Date(Date.UTC(+m0.slice(0, 4), +m0.slice(5, 7), 1)), m1 = d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2);
    var upcomingEvents = rows_('Events').filter(function (e) { return e.date >= today && RL.norm(e.status) !== 'cancelled'; });
    var eventSlots = rows_('Shifts').filter(function (s) { return s.venue === 'EVENTS' && s.date >= today && !s.personId && s.status !== 'cancelled' && !RL.blockReason(p, s, { access: rows_('Access'), eventsById: RL.indexBy(rows_('Events'), 'id') }); });
    return {
      person: { id: p.id, name: p.name, realName: p.realName, email: p.email, phone: p.phone, instagram: p.instagram, genres: p.genres, roles: p.roles, status: p.status },
      shifts: mine.map(strip_), team: team, venues: rows_('Venues').filter(function (v) { return vset[v.code]; }).map(function (v) { return { code: v.code, name: v.name }; }),
      access: myVenues.map(strip_), slots: rows_('Slots').filter(function (s) { return vset[s.venue] && RL.norm(s.active) !== 'no' && myVenues.some(function (x) { return x.venue === s.venue && RL.roleGroup(x.role) === RL.roleGroup(s.role); }); }).map(strip_),
      closures: rows_('Closures').filter(function (c) { return vset[c.venue]; }).map(strip_),
      holidayOverrides: holidayOverrides_(), months: [m0, m1], today: today, deadlines: [m0, m1].map(function (m) { return RL.availDeadline(m, deadlineDay_()).date; }),
      punctuality: (punctuality_(n)[p.id] || {}),
      answers: rows_('Availability').filter(function (x) { return x.personId === p.id && x.date >= today; }).map(strip_),
      events: upcomingEvents.map(function (e) { return { id: e.id, date: e.date, name: e.name, location: e.location, brief: e.brief }; }),
      eventSlots: eventSlots.map(strip_),
      requests: rows_('Requests').filter(function (r) { return r.fromId === p.id && r.status === 'open'; }).map(strip_),
      people: rows_('People').filter(function (x) { return x.status === 'active' && x.id !== p.id; }).map(function (x) { return { id: x.id, name: x.name, roles: x.roles }; })
    };
  }
  if (a === 'me.availability') {
    var rowsOut = (b.answers || []).map(function (x) {
      return { at: n.iso, personId: p.id, date: x.date, venue: x.venue, role: x.role || 'DJ', position: x.position || '', start: x.start || '', answer: RL.norm(x.answer), note: x.note || '' };
    }).filter(function (x) { return ['yes', 'maybe', 'no'].indexOf(x.answer) >= 0 && x.date >= n.date; });
    appendMany_('Availability', rowsOut);
    var receipt = false;
    if (rowsOut.length) { try { receipt = availReceipt_(p, rowsOut); } catch (e) { console.error('availability receipt: ' + e); } }
    return { saved: rowsOut.length, emailed: receipt };
  }
  if (a === 'me.confirm') return confirm_(b.shiftId, p.id);
  if (a === 'me.drop') return { request: dropOut_(p.id, b.shiftId, b.note) };
  if (a === 'me.swap') return { request: requestSwap_(p.id, b.shiftId, b.toId, b.note) };
  if (a === 'me.checkout') return { shift: checkoutMine_(p, b.shiftId, b.end) };
  if (a === 'me.profile') return { person: saveProfile_(p, b.profile || {}, b.files || []) };
  throw new Error('Unknown action ' + a);
}

function checkoutMine_(p, shiftId, end) {
  var s = find_('Shifts', 'id', shiftId);
  if (!s || s.personId !== p.id) throw new Error("That isn't your set");
  return checkout_(shiftId, end, 'confirmed', p.name);
}

// ------------------------------------------------------------------ people

var PROFILE_FIELDS = ['name', 'realName', 'email', 'phone', 'instagram', 'genres'];

function saveProfile_(p, prof, files) {
  PROFILE_FIELDS.forEach(function (k) { if (prof[k] != null && (k !== 'name' || p.status === 'pending')) p[k] = String(prof[k]).slice(0, 200); });
  update_('People', p);
  saveFiles_(p, files);
  return { id: p.id, name: p.name };
}

/** Logos / press shots into ALL DJ ASSETS/<name>. */
function saveFiles_(p, files) {
  if (!files || !files.length) return;
  var rootId = prop_('ASSETS_FOLDER_ID'); if (!rootId) return;
  var folder;
  if (p.assetsFolder) { try { folder = DriveApp.getFolderById(p.assetsFolder); } catch (e) { folder = null; } }
  if (!folder) {
    var root = DriveApp.getFolderById(rootId), it = root.getFoldersByName(p.name);
    folder = it.hasNext() ? it.next() : root.createFolder(p.name);
    p.assetsFolder = folder.getId(); update_('People', p);
  }
  files.slice(0, 6).forEach(function (f) {
    if (!f || !f.data) return;
    var bytes = Utilities.base64Decode(String(f.data).replace(/^data:[^,]+,/, ''));
    if (bytes.length > 15 * 1024 * 1024) return;
    folder.createFile(Utilities.newBlob(bytes, f.type || 'application/octet-stream', String(f.name || 'upload').replace(/[\\/]/g, '_')));
  });
}

function join_(b) {
  var prof = b.profile || {};
  var email = RL.norm(prof.email);
  if (!prof.name || !email || email.indexOf('@') < 1) throw new Error('Add your DJ name and email');
  var cache = CacheService.getScriptCache();
  if (cache.get('join:' + email)) throw new Error('Already received — Buttons will be in touch.');
  cache.put('join:' + email, '1', 600);
  var existing = rows_('People').filter(function (x) { return RL.norm(x.email) === email; })[0];
  if (existing) {
    mailAdmin_('Profile link requested: ' + existing.name, '<p>' + esc_(existing.name) + ' tried to sign up again. Their page: <a href="' + profileUrl_(existing) + '">' + profileUrl_(existing) + '</a></p>');
    throw new Error("You're already on the roster — check your email for your link, or ask Buttons.");
  }
  var p = {
    id: newId_('P'), name: String(prof.name).slice(0, 60), aliases: '', realName: prof.realName || '', email: prof.email, phone: prof.phone || '', instagram: prof.instagram || '',
    roles: (prof.roles || ['DJ']).join(', '), status: 'pending', blocked: '', genres: prof.genres || '',
    notes: 'Wants: ' + (prof.venues || []).join(', ') + (prof.about ? ' · ' + String(prof.about).slice(0, 400) : ''), token: token_(), assetsFolder: '', createdAt: now_().iso
  };
  append_('People', p);
  saveFiles_(p, b.files || []);
  mailAdmin_('New sign-up: ' + p.name, '<p><b>' + esc_(p.name) + '</b> (' + esc_(p.realName) + ') signed up.</p><p>Roles: ' + esc_(p.roles) + '<br>Interested in: ' + esc_((prof.venues || []).join(', ')) +
    '<br>Instagram: ' + esc_(p.instagram) + '<br>Genres: ' + esc_(p.genres) + '</p>' + button_(siteUrl_('#/desk/people'), 'Review in the desk'));
  return { pending: true };
}

function savePerson_(person, access) {
  var p = person.id ? find_('People', 'id', person.id) : null;
  if (!p) { p = Object.assign({ id: newId_('P'), token: token_(), status: 'active', createdAt: now_().iso }, person); append_('People', p); }
  else { Object.keys(person).forEach(function (k) { if (k !== 'id' && k !== 'token') p[k] = person[k]; }); update_('People', p); }
  if (access) replaceWhere_('Access', function (r) { return r.personId === p.id; }, access.map(function (x) { return { personId: p.id, venue: x.venue, role: x.role, allowed: x.allowed || 'yes', note: x.note || '' }; }));
  return { person: strip_(p) };
}

function approve_(personId, access) {
  var p = find_('People', 'id', personId); if (!p) throw new Error('Not found');
  p.status = 'active'; update_('People', p);
  if (access) savePerson_({ id: p.id }, access);
  send_(p.email, "You're on the REDLINE roster", '<p>Welcome, ' + esc_(p.name) + "! You're approved.</p><p>This is your personal page for your sets, availability and profile. Keep the link private:</p>" +
    button_(profileUrl_(p), 'Open my roster page'));
  return { person: strip_(p) };
}

function saveVenue_(v) {
  var cur = find_('Venues', 'code', v.code);
  if (!cur) { v.clientCode = v.clientCode || token_(16); append_('Venues', v); return { venue: v }; }
  Object.keys(v).forEach(function (k) { if (k !== 'code') cur[k] = v[k]; });
  if (!cur.clientCode) cur.clientCode = token_(16);
  update_('Venues', cur); return { venue: strip_(cur) };
}

// ------------------------------------------------------------------ public + clients

function lineup_(filter, from, to) {
  var people = RL.indexBy(rows_('People'), 'id'), events = RL.indexBy(rows_('Events'), 'id');
  return rows_('Shifts').filter(function (s) { return s.published && s.date >= from && s.date <= to && s.status !== 'cancelled' && filter(s); })
    .map(function (s) {
      var e = events[s.eventId];
      return { id: s.id, date: s.date, venue: s.venue, event: e ? e.name : '', location: e ? e.location : '', role: s.role, position: s.position, start: s.start, end: s.end,
        name: s.personId ? (people[s.personId] || {}).name : '', confirmed: s.status === 'confirmed' };
    }).sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : RL.window(a)[0] - RL.window(b)[0]; });
}

function publicRoster_(b) {
  var n = now_();
  var from = b.from || n.date, to = b.to || RL.isoFromDayNum(RL.dayNum(n.date) + 35);
  return { venues: rows_('Venues').filter(function (v) { return v.active !== 'no'; }).map(function (v) { return { code: v.code, name: v.name }; }),
    lineup: lineup_(function (s) { return (!b.venue || s.venue === b.venue) && s.personId && RL.roleGroup(s.role) !== 'STAFF'; }, from, to) };
}

function client_(b) {
  var v = rows_('Venues').filter(function (x) { return x.clientCode && x.clientCode === b.code; })[0];
  if (!v) throw new Error('This link is not valid');
  var n = now_();
  return { venue: { code: v.code, name: v.name }, lineup: lineup_(function (s) { return s.venue === v.code; }, n.date, RL.isoFromDayNum(RL.dayNum(n.date) + 28)) };
}

function clientRequest_(b) {
  var v = rows_('Venues').filter(function (x) { return x.clientCode && x.clientCode === b.code; })[0];
  if (!v) throw new Error('This link is not valid');
  var s = b.shiftId ? find_('Shifts', 'id', b.shiftId) : null;
  logChange_({ shift: s, action: 'client request', reason: 'venue change', note: String(b.message || '').slice(0, 500), by: v.clientName || v.code });
  mailAdmin_('Request from ' + v.name, '<p>' + esc_(v.clientName || v.name) + ' asked:</p><blockquote>' + esc_(b.message) + '</blockquote>' + (s ? whenWhere_(s) : ''));
  return { sent: true };
}

function sendLineup_(venueCode, from, to) {
  var v = find_('Venues', 'code', venueCode); if (!v || !v.clientEmail) return 0;
  var rows = lineup_(function (s) { return s.venue === venueCode; }, from, to);
  var html = '<p>Hi ' + esc_(v.clientName || '') + ", here's the lineup for " + esc_(v.name) + ':</p><table style="border-collapse:collapse">' +
    rows.map(function (r) { return '<tr><td style="padding:4px 12px 4px 0">' + RL.prettyDate(r.date) + '</td><td style="padding:4px 12px 4px 0">' + RL.prettyTime(r.start) + '–' + RL.prettyTime(r.end) + '</td><td style="padding:4px 0"><b>' + esc_(r.name || 'TBC') + '</b></td></tr>'; }).join('') +
    '</table>' + button_(siteUrl_('#/client?c=' + v.clientCode), 'View or request a change');
  return send_(v.clientEmail, v.name + ' lineup ' + RL.prettyDate(from) + ' – ' + RL.prettyDate(to), html) ? 1 : 0;
}

// ------------------------------------------------------------------ one-tap links

function page_(title, msg, extra) {
  return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><div style="font-family:Helvetica,Arial,sans-serif;max-width:420px;margin:40px auto;padding:0 20px;color:#111">' +
    '<div style="font-weight:900;letter-spacing:.12em;color:#e10600">REDLINE ROSTER</div><h2>' + esc_(title) + '</h2><p style="font-size:17px">' + esc_(msg) + '</p>' + (extra || '') + '</div>')
    .setTitle('REDLINE Roster').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function linkPage_(p) {
  var bad = verify_(p);
  if (bad) return page_('Hmm', bad);
  try {
    var s = p.s ? find_('Shifts', 'id', p.s) : null;
    switch (p.a) {
      case 'confirm': { var r = confirm_(p.s, p.p); return page_(r.ok ? 'Locked in ✅' : 'Heads up', r.msg); }
      case 'decline': {
        if (!s || s.personId !== p.p) return page_('Heads up', "This set isn't yours any more.");
        var hrs = RL.noticeHours(s, now_().min);
        if (s.confirmedAt || hrs < 168) { dropOut_(p.p, s.id, 'Tapped "can\'t do it" in email'); return page_('Got it', "Buttons has been told you can't make it and will sort cover."); }
        assign_(s.id, '', 'declined booking', 'Declined from email', personName_(p.p), false);
        mailAdmin_('Declined: ' + personName_(p.p) + ' · ' + RL.prettyDate(s.date) + ' ' + s.venue, '<p>' + esc_(personName_(p.p)) + ' declined ' + esc_(slotLabel_(s)) + '. The slot is open again.</p>' + button_(siteUrl_('#/desk'), 'Open the desk'));
        return page_('No worries', "You're off that set. Thanks for letting us know early.");
      }
      case 'done': checkout_(p.s, s.end, 'confirmed', personName_(p.p)); return page_('Thanks ✅', 'Logged: finished at ' + RL.prettyTime(s.end) + '.');
      case 'late':
        if (p.t) { var m = RL.toMin(p.t); if (m == null) return page_('Hmm', 'That time looks off — try again from the email.'); checkout_(p.s, RL.fmtMin(m), 'confirmed', personName_(p.p)); return page_('Thanks ✅', 'Logged: finished at ' + RL.prettyTime(RL.fmtMin(m)) + '.'); }
        var action = ScriptApp.getService().getUrl();
        var hidden = Object.keys(p).map(function (k) { return '<input type="hidden" name="' + esc_(k) + '" value="' + esc_(p[k]) + '">'; }).join('');
        return page_('What time did you finish?', RL.prettyDate(s.date) + ' · ' + s.venue + ' (scheduled ' + RL.prettyTime(s.end) + ')',
          '<form method="get" action="' + action + '">' + hidden + '<input name="t" type="time" required value="' + esc_(s.end) + '" style="font-size:22px;padding:10px;width:100%;box-sizing:border-box"><button style="margin-top:14px;width:100%;padding:14px;font-size:17px;font-weight:700;background:#e10600;color:#fff;border:0;border-radius:10px">Save</button></form>');
      case 'confirmall': { var c = confirmMonth_(p.p, p.m); return page_('Locked in ✅', c ? 'Confirmed ' + c + ' set' + (c > 1 ? 's' : '') + ' for ' + monthLabel_(p.m) + '. See you there!' : 'Already confirmed — nothing left to do.'); }
      case 'monthok': djMonthReply_(p.p, p.m, p.v, true, ''); return page_('Thanks ✅', 'Logged: your ' + RL.monthName(p.m) + ' sets at ' + p.v + ' are correct.');
      case 'monthfix': {
        if (p.t) { djMonthReply_(p.p, p.m, p.v, false, p.t); return page_('Thanks', 'Buttons has your note and will fix it before invoicing.'); }
        var act = ScriptApp.getService().getUrl();
        var hid = Object.keys(p).map(function (k) { return '<input type="hidden" name="' + esc_(k) + '" value="' + esc_(p[k]) + '">'; }).join('');
        return page_('What’s wrong?', 'Tell Buttons which night and what actually happened (who played, what time you finished).',
          '<form method="get" action="' + act + '">' + hid + '<textarea name="t" required style="width:100%;min-height:120px;font-size:16px;padding:10px;box-sizing:border-box"></textarea><button style="margin-top:14px;width:100%;padding:14px;font-size:17px;font-weight:700;background:#e10600;color:#fff;border:0;border-radius:10px">Send to Buttons</button></form>');
      }
      case 'take': { var t = takeCover_(p.r, p.p); return page_(t.ok ? "You're on 🙌" : 'Too slow!', t.msg); }
      case 'swapok': { var a = decideSwap_(p.r, true, 'admin (email)'); return page_('Done', a.msg); }
      case 'swapno': { var d = decideSwap_(p.r, false, 'admin (email)'); return page_('Done', d.msg); }
      case 'coverall': {
        var req = find_('Requests', 'id', p.r);
        if (!req || req.status !== 'open') return page_('Done', 'Already handled.');
        req.status = 'sent to cover'; req.resolvedAt = now_().iso; update_('Requests', req);
        var res = requestCover_(req.shiftId, 'dropped', req.note, 'admin (email)');
        return page_('Cover request sent', 'Emailed ' + res.emailed + ' people: ' + res.offered.join(', ') + '. The first to tap gets it.');
      }
    }
    return page_('Hmm', 'Unknown link.');
  } catch (err) { return page_('Something went wrong', String(err.message || err)); }
}

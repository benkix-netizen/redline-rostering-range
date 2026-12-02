/* Roster operations. Every change to a shift goes through here so it is
 * always written to the ChangeLog with a reason. */

function personName_(id) { var p = find_('People', 'id', id); return p ? p.name : (id || ''); }

function slotLabel_(s) {
  var ev = s.eventId ? find_('Events', 'id', s.eventId) : null;
  return (ev ? ev.name + ' · ' : '') + (s.position || s.role) + ' ' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end);
}

/**
 * Write one ChangeLog row. fault is 'DJ' for reasons that count against the
 * person who was taken off (dropped, no-show, late...), otherwise ''.
 */
function logChange_(o) {
  var n = now_();
  var isFault = RL.FAULT_REASONS.indexOf(RL.norm(o.reason)) >= 0;
  var row = {
    at: String(n.min), when: n.iso, shiftId: o.shift ? o.shift.id : (o.shiftId || ''),
    date: o.shift ? o.shift.date : '', venue: o.shift ? o.shift.venue : '', slot: o.shift ? slotLabel_(o.shift) : '',
    fromId: o.fromId || '', from: personName_(o.fromId), toId: o.toId || '', to: personName_(o.toId),
    action: o.action, reason: o.reason || '', fault: isFault ? 'DJ' : '',
    faultPersonId: isFault ? (o.faultPersonId || o.fromId || '') : '',
    noticeHours: o.shift ? String(RL.noticeHours(o.shift, n.min)) : '', note: o.note || '', by: o.by || 'admin'
  };
  append_('ChangeLog', row);
  return row;
}

/** Put someone on a slot (or take everyone off with personId ''). */
function assign_(shiftId, personId, reason, note, by, notify) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var s = find_('Shifts', 'id', shiftId);
    if (!s) throw new Error('Slot not found');
    var from = s.personId || '';
    if (from === (personId || '')) return { shift: strip_(s), unchanged: true };
    var draft = !s.published;
    if (from && !reason && !draft) throw new Error('Pick a reason for the change');
    if (personId) {
      var p = find_('People', 'id', personId);
      var block = RL.blockReason(p, s, { access: rows_('Access'), eventsById: RL.indexBy(rows_('Events'), 'id') });
      if (block && !/^override/i.test(note || '')) throw new Error(personName_(personId) + ': ' + block + '. Add "override" to the note to book anyway.');
    }
    s.personId = personId || '';
    s.status = personId ? 'assigned' : 'open';
    s.confirmedAt = ''; s.promptedAt = ''; s.remindedAt = '';
    if (from && personId && RL.norm(reason) !== 'booking fix') s.notes = 'Covering for ' + personName_(from);
    else if (!personId) s.notes = '';
    s.updatedAt = now_().iso;
    if (draft) { if (!personId || RL.norm(reason) === 'booking fix') s.notes = ''; else if (s.notes && /^Covering for/.test(s.notes)) s.notes = ''; }
    update_('Shifts', s);
    // Drafts are yours to shuffle: nobody is emailed and nothing is logged until you publish.
    if (draft) return { shift: strip_(s), draft: true };
    var action = !from ? 'assign' : !personId ? 'remove' : 'replace';
    var log = logChange_({ shift: s, fromId: from, toId: personId, action: action, reason: reason || 'new booking', note: note, by: by });
    if (notify !== false) {
      if (personId) mailBooked_(s, personId);
      if (from) mailRemoved_(s, from, reason);
    }
    return { shift: strip_(s), log: log };
  } finally { lock.releaseLock(); }
}

function saveShift_(o, by) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var s = o.id ? find_('Shifts', 'id', o.id) : null;
    if (!s) {
      s = { id: newId_('S'), date: o.date, venue: o.venue, eventId: o.eventId || '', role: o.role || 'DJ', position: o.position || o.role || 'DJ',
        start: o.start, end: o.end, personId: '', status: 'open', notes: o.notes || '', updatedAt: now_().iso };
      append_('Shifts', s);
      logChange_({ shift: s, action: 'add slot', reason: o.reason || 'new booking', note: o.note, by: by });
      return strip_(s);
    }
    var before = s.start + '–' + s.end + ' ' + s.position;
    ['date', 'start', 'end', 'position', 'role', 'notes'].forEach(function (k) { if (o[k] != null) s[k] = o[k]; });
    s.updatedAt = now_().iso;
    update_('Shifts', s);
    logChange_({ shift: s, fromId: s.personId, toId: s.personId, action: 'edit', reason: o.reason || 'booking fix', note: 'was ' + before + (o.note ? ' · ' + o.note : ''), by: by });
    return strip_(s);
  } finally { lock.releaseLock(); }
}

function cancelShift_(shiftId, reason, note, by) {
  var s = find_('Shifts', 'id', shiftId); if (!s) throw new Error('Slot not found');
  if (!reason && s.published) throw new Error('Pick a reason');
  var who = s.personId;
  s.status = 'cancelled'; s.updatedAt = now_().iso;
  update_('Shifts', s);
  if (!s.published) return strip_(s);
  logChange_({ shift: s, fromId: who, action: 'cancel slot', reason: reason, note: note, by: by });
  if (who) mailRemoved_(s, who, reason);
  return strip_(s);
}

function generate_(venue, month, by) {
  var made = RL.generateMonth(venue, month, rows_('Slots'), rows_('Shifts'), function () { return newId_('S'); }, rows_('Closures'));
  var n = now_().iso;
  made.forEach(function (s) { s.updatedAt = n; });
  appendMany_('Shifts', made);
  if (made.length) logChange_({ action: 'generate month', reason: 'new booking', note: venue + ' ' + month + ': ' + made.length + ' empty slots', by: by });
  return made.length;
}

/** One-off event + its slots. */
function saveEvent_(ev, slots, by) {
  var e = ev.id ? find_('Events', 'id', ev.id) : null;
  if (!e) { e = { id: newId_('E') }; Object.assign(e, ev, { id: e.id, status: ev.status || 'confirmed' }); append_('Events', e); }
  else { Object.assign(e, ev); update_('Events', e); }
  (slots || []).forEach(function (sl) {
    saveShift_({ date: sl.date || e.date, venue: 'EVENTS', eventId: e.id, role: sl.role || 'DJ', position: sl.position || sl.role || 'DJ', start: sl.start, end: sl.end, reason: 'new booking' }, by);
  });
  return strip_(e);
}

// ------------------------------------------------------------------ cover requests

/** Mark a slot as needing cover and email everyone who could take it. */
function requestCover_(shiftId, reason, note, by) {
  var s = find_('Shifts', 'id', shiftId); if (!s) throw new Error('Slot not found');
  if (!s.published) throw new Error('This set is still a draft — publish it first, or just pick someone.');
  var from = s.personId;
  if (from) logChange_({ shift: s, fromId: from, action: 'drop', reason: reason || 'dropped', note: note, by: by });
  s.personId = ''; s.status = 'cover'; s.notes = from ? 'Cover needed for ' + personName_(from) : 'Cover needed'; s.updatedAt = now_().iso;
  update_('Shifts', s);
  var req = append_('Requests', { id: newId_('R'), type: 'cover', shiftId: s.id, fromId: from || '', toId: '', status: 'open', reason: reason || '', createdAt: now_().iso, note: note || '' });
  var cands = RL.rank(s, ctx_()).good.filter(function (c) { return c.personId !== from && c.answer !== 'no'; });
  var sent = 0;
  cands.forEach(function (c) { if (mailCoverOffer_(s, c.personId, req.id)) sent++; });
  if (from) mailRemoved_(s, from, reason || 'dropped');
  return { request: strip_(req), offered: cands.map(function (c) { return c.name; }), emailed: sent };
}

function takeCover_(reqId, personId) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var r = find_('Requests', 'id', reqId);
    if (!r || r.status !== 'open') return { ok: false, msg: 'Thanks — this set has already been covered.' };
    var s = find_('Shifts', 'id', r.shiftId);
    s.personId = personId; s.status = 'confirmed'; s.confirmedAt = now_().iso;
    s.notes = r.fromId ? 'Covering for ' + personName_(r.fromId) : 'Picked up cover'; s.updatedAt = now_().iso;
    update_('Shifts', s);
    r.status = 'filled'; r.toId = personId; r.resolvedAt = now_().iso; update_('Requests', r);
    logChange_({ shift: s, toId: personId, action: 'cover taken', reason: 'cover arranged', note: 'via email', by: personName_(personId) });
    mailAdmin_('Covered: ' + RL.prettyDate(s.date) + ' ' + s.venue + ' ' + slotLabel_(s), personName_(personId) + ' took the cover.');
    return { ok: true, msg: "You're on: " + s.venue + ' ' + RL.prettyDate(s.date) + ', ' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end) + '. Thanks!' };
  } finally { lock.releaseLock(); }
}

// ------------------------------------------------------------------ swaps

function requestSwap_(personId, shiftId, toId, note) {
  var s = find_('Shifts', 'id', shiftId);
  if (!s || s.personId !== personId) throw new Error("That isn't your set");
  var r = append_('Requests', { id: newId_('R'), type: 'swap', shiftId: shiftId, fromId: personId, toId: toId || '', status: 'open', reason: '', createdAt: now_().iso, note: note || '' });
  mailSwapToAdmin_(r, s);
  return strip_(r);
}

function decideSwap_(reqId, approve, by) {
  var r = find_('Requests', 'id', reqId);
  if (!r || r.status !== 'open') return { ok: false, msg: 'Already handled.' };
  var s = find_('Shifts', 'id', r.shiftId);
  r.status = approve ? 'approved' : 'declined'; r.resolvedAt = now_().iso; update_('Requests', r);
  if (approve && r.toId) assign_(s.id, r.toId, 'approved swap', r.note, by);
  else if (approve) requestCover_(s.id, 'approved swap', r.note, by);
  sendTo_(r.fromId, 'Swap ' + (approve ? 'approved' : 'declined') + ': ' + RL.prettyDate(s.date) + ' ' + s.venue,
    '<p>Your swap request for <b>' + esc_(slotLabel_(s)) + '</b> on ' + RL.prettyDate(s.date) + ' was <b>' + (approve ? 'approved' : 'declined') + '</b>.</p>');
  return { ok: true, msg: 'Swap ' + r.status + '.' };
}

/** DJ says they can't make it: logged as a drop (counts against them) and you're asked to send cover. */
function dropOut_(personId, shiftId, note) {
  var s = find_('Shifts', 'id', shiftId);
  if (!s || s.personId !== personId) throw new Error("That isn't your set");
  var r = append_('Requests', { id: newId_('R'), type: 'drop', shiftId: shiftId, fromId: personId, toId: '', status: 'open', reason: 'dropped', createdAt: now_().iso, note: note || '' });
  var hrs = RL.noticeHours(s, now_().min);
  mailAdmin_("Can't make it: " + personName_(personId) + ' · ' + RL.prettyDate(s.date) + ' ' + s.venue,
    '<p><b>' + esc_(personName_(personId)) + "</b> can't make <b>" + esc_(slotLabel_(s)) + '</b> on ' + RL.prettyDate(s.date) + ' (' + hrs + ' hours notice).</p>' +
    (note ? '<p>Their note: ' + esc_(note) + '</p>' : '') +
    button_(link_('coverall', { s: s.id, r: r.id }), 'Send cover request to everyone free') +
    '<p style="color:#888">This will be logged as a drop with ' + hrs + ' hours notice. Or open the desk to pick someone yourself.</p>');
  return strip_(r);
}

// ------------------------------------------------------------------ set times

function checkout_(shiftId, end, source, by) {
  var s = find_('Shifts', 'id', shiftId); if (!s) throw new Error('Slot not found');
  s.actualEnd = end || s.end; s.endSource = source; s.updatedAt = now_().iso;
  update_('Shifts', s);
  // Earlier back-to-back sets by the same person ran to their scheduled end.
  for (var p = prevSetOf_(s), guard = 0; p && guard < 6; p = prevSetOf_(p), guard++) {
    if (!p.actualEnd || p.endSource === 'auto') { p.actualEnd = p.end; p.endSource = source; update_('Shifts', p); }
  }
  if (RL.toMin(s.actualEnd) !== RL.toMin(s.end))
    logChange_({ shift: s, fromId: s.personId, toId: s.personId, action: 'finish time', reason: 'booking fix', note: 'finished ' + s.actualEnd + ' (scheduled ' + s.end + ')', by: by });
  return strip_(s);
}

function confirm_(shiftId, personId) {
  var s = find_('Shifts', 'id', shiftId);
  if (!s || s.personId !== personId) return { ok: false, msg: "This set isn't yours any more — check your page for your current sets." };
  s.status = 'confirmed'; s.confirmedAt = now_().iso; update_('Shifts', s);
  return { ok: true, msg: 'Confirmed: ' + s.venue + ' ' + RL.prettyDate(s.date) + ', ' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end) + '.' };
}

// ------------------------------------------------------------------ draft -> publish

function inScope_(s, month, venue) {
  return String(s.date).slice(0, 7) === month && (!venue || venue === 'all' || s.venue === venue) && s.status !== 'cancelled';
}

/** Publish every draft set in a month (one venue or all): one email per DJ with all their sets. */
function publish_(month, venue, by) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var n = now_(), drafts = rows_('Shifts').filter(function (s) { return !s.published && inScope_(s, month, venue); });
    if (!drafts.length) return { published: 0, emailed: 0, open: 0 };
    var per = {};
    drafts.forEach(function (s) {
      s.published = n.iso; s.updatedAt = n.iso; update_('Shifts', s);
      if (s.personId) (per[s.personId] = per[s.personId] || []).push(s);
    });
    var emailed = 0;
    Object.keys(per).forEach(function (pid) { if (mailPublished_(pid, per[pid], month)) emailed++; });
    var open = drafts.filter(function (s) { return !s.personId; }).length;
    logChange_({ action: 'publish', reason: 'new booking', note: monthLabel_(month) + (venue && venue !== 'all' ? ' ' + venue : '') + ': ' + drafts.length + ' sets published, ' + emailed + ' people emailed' + (open ? ', ' + open + ' still open' : ''), by: by });
    return { published: drafts.length, emailed: emailed, open: open, people: Object.keys(per).map(personName_) };
  } finally { lock.releaseLock(); }
}

/** Fill the open draft sets of a month from availability. Nothing is sent. */
function autofill_(month, venue) {
  var c = ctx_();
  var ids = c.shifts.filter(function (s) { return !s.published && !s.personId && inScope_(s, month, venue); }).map(function (s) { return s.id; });
  var res = RL.autofill(ids, c);
  var n = now_().iso;
  res.picks.forEach(function (pk) { var s = find_('Shifts', 'id', pk.shiftId); s.personId = pk.personId; s.status = 'assigned'; s.updatedAt = n; update_('Shifts', s); });
  return { filled: res.picks.length, left: res.left.length, picks: res.picks, leftIds: res.left };
}

function monthLabel_(m) { return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }

function confirmMonth_(personId, month) {
  var n = now_(), count = 0;
  rows_('Shifts').forEach(function (s) {
    if (s.personId === personId && s.published && String(s.date).slice(0, 7) === month && s.status === 'assigned') { s.status = 'confirmed'; s.confirmedAt = n.iso; update_('Shifts', s); count++; }
  });
  return count;
}

// ------------------------------------------------------------------ closed nights

/** Mark a venue closed on a date. Any sets already on that night are removed (reason: venue cancelled — never counts against anyone). */
function closeNight_(venue, date, note, by) {
  if (!venue || !date) throw new Error('Pick a venue and a date');
  var exists = rows_('Closures').some(function (c) { return c.venue === venue && c.date === date; });
  if (!exists) append_('Closures', { venue: venue, date: date, note: note || 'Closed' });
  var removed = [];
  rows_('Shifts').filter(function (s) { return s.venue === venue && s.date === date && s.status !== 'cancelled'; }).forEach(function (s) {
    var who = s.personId; cancelShift_(s.id, 'venue cancelled', note || 'Venue closed', by); if (who) removed.push(personName_(who));
  });
  if (!exists && !removed.length) logChange_({ action: 'closed night', reason: 'venue cancelled', note: venue + ' ' + RL.prettyDate(date) + (note ? ' · ' + note : ''), by: by });
  return { removedSets: removed };
}

function reopenNight_(venue, date, by) {
  replaceWhere_('Closures', function (c) { return c.venue === venue && c.date === date; }, []);
  logChange_({ action: 'reopened night', reason: 'venue change', note: venue + ' ' + RL.prettyDate(date), by: by });
  return {};
}

/** Close every night from `from` to `to` (inclusive) — e.g. LKF's Christmas break. */
function closeRange_(venue, from, to, note, by) {
  to = to || from;
  if (!venue || !from) throw new Error('Pick a venue and a start date');
  if (to < from) throw new Error('The end date is before the start date');
  if (RL.dayNum(to) - RL.dayNum(from) > 62) throw new Error('That\'s more than two months — set the venue to not running instead');
  var removed = [];
  for (var d = RL.dayNum(from); d <= RL.dayNum(to); d++) removed = removed.concat(closeNight_(venue, RL.isoFromDayNum(d), note, by).removedSets);
  return { removedSets: removed, nights: RL.dayNum(to) - RL.dayNum(from) + 1 };
}

function reopenRange_(venue, from, to, by) {
  to = to || from;
  replaceWhere_('Closures', function (c) { return c.venue === venue && c.date >= from && c.date <= to; }, []);
  logChange_({ action: 'reopened', reason: 'venue change', note: venue + ' ' + RL.prettyDate(from) + (to !== from ? ' – ' + RL.prettyDate(to) : ''), by: by });
  return {};
}

/* Short-command inbox and a compact "Upcoming" view, so roster changes can be
 * made by voice through Claude on a phone without reading whole sheets.
 *
 *  Commands tab: Claude appends one row; processCommands() (every minute)
 *  runs it through the normal rules (reasons, change log, emails) and writes
 *  status + result back to the row.
 *    command  what it does                        columns used
 *    book     put someone on a set                date, venue, slot, person, reason, note
 *    off      take whoever's on a set off         date, venue, slot, reason, note
 *    cover    send a cover request for a set      date, venue, slot, reason, note
 *    confirm  mark a set confirmed                date, venue, slot
 *    finish   record the actual finish time       date, venue, slot, time (e.g. 2:30am)
 *    times    change a set's start–end            date, venue, slot, time (e.g. 22:30-00:30)
 *    close    close a night (or a run)            date, venue, to (optional), note
 *    reopen   reopen a night (or a run)           date, venue, to (optional)
 *  slot = position ("main", "close", "set 2") or start time ("10pm").
 *  date = 2026-12-12, or "sat 12 dec".
 *
 *  Upcoming tab: the next 21 days, one short row per set, refreshed by
 *  every command and every 15 minutes.
 */

function processCommands() {
  // No outer lock: the roster functions take the script lock themselves.
  // Rows are claimed first ("working") so an overlapping run skips them.
  var cache = CacheService.getScriptCache();
  if (cache.get('commands-running')) return;
  cache.put('commands-running', '1', 55);
  try {
    var rows = rows_('Commands').filter(function (r) { return r.command && !r.status; });
    if (!rows.length) return;
    rows.forEach(function (r) { r.status = 'working'; update_('Commands', r); });
    rows.forEach(function (r) {
      try { r.result = runCommand_(r); r.status = 'done'; }
      catch (e) { r.status = 'error'; r.result = String(e.message || e); }
      if (!r.at) r.at = now_().iso;
      update_('Commands', r);
      _cache = {};
    });
    refreshUpcoming_();
  } finally { cache.remove('commands-running'); }
}

function cmdDate_(v) {
  var s = String(v || '').trim().toLowerCase(), n = now_();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  if (s === 'today' || s === 'tonight') return n.date;
  if (s === 'tomorrow') return RL.isoFromDayNum(RL.dayNum(n.date) + 1);
  var m = s.match(/(\d{1,2})\s*([a-z]{3})/);
  if (m && MONTHS_[m[2]]) {
    var y = +n.date.slice(0, 4), iso = y + '-' + ('0' + MONTHS_[m[2]]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
    if (iso < RL.isoFromDayNum(RL.dayNum(n.date) - 60)) iso = (y + 1) + iso.slice(4);
    return iso;
  }
  var days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (var i = 0; i < 7; i++) if (days[i].indexOf(s.slice(0, 3)) === 0 && s.length >= 3) {
    for (var d = 0; d < 7; d++) { var iso2 = RL.isoFromDayNum(RL.dayNum(n.date) + d); if (RL.weekday(iso2).toLowerCase() === days[i]) return iso2; }
  }
  throw new Error('Unclear date "' + v + '"');
}

function cmdVenue_(v) {
  var s = RL.norm(v);
  var hit = rows_('Venues').filter(function (x) { return RL.norm(x.code) === s || RL.norm(x.name).indexOf(s) === 0 || (s.length > 2 && RL.norm(x.name).indexOf(s) >= 0); })[0];
  if (!hit) throw new Error('Unknown venue "' + v + '"');
  return hit.code;
}

function cmdPerson_(v) {
  var s = RL.norm(v).replace(/^dj\s+/, '');
  if (!s) throw new Error('Who?');
  var ppl = rows_('People').filter(function (p) { return p.status !== 'inactive'; });
  var exact = ppl.filter(function (p) { return [p.name].concat(RL.splitList(p.aliases)).some(function (n) { return RL.norm(n).replace(/^dj\s+/, '') === s; }); });
  if (exact.length === 1) return exact[0];
  var starts = ppl.filter(function (p) { return RL.norm(p.name).indexOf(s) === 0; });
  if (starts.length === 1) return starts[0];
  throw new Error(starts.length > 1 ? '"' + v + '" matches ' + starts.map(function (p) { return p.name; }).join(', ') : 'Nobody called "' + v + '"');
}

function cmdShift_(r) {
  var date = cmdDate_(r.date), venue = cmdVenue_(r.venue), slot = RL.norm(r.slot);
  var sets = rows_('Shifts').filter(function (s) { return s.date === date && s.venue === venue && s.status !== 'cancelled'; });
  if (!sets.length) throw new Error('No sets at ' + venue + ' on ' + RL.prettyDate(date));
  if (sets.length === 1 && !slot) return sets[0];
  var t = RL.toMin(slot.replace(/\s+/g, ''));
  var hit = sets.filter(function (s) { return RL.norm(s.position) === slot || (t != null && RL.toMin(s.start) === t); });
  if (hit.length !== 1) throw new Error((hit.length ? 'Which one? ' : 'No "' + r.slot + '" set. ') + 'Sets that night: ' + sets.map(function (s) { return s.position + ' ' + RL.prettyTime(s.start); }).join(', '));
  return hit[0];
}

function runCommand_(r) {
  var c = RL.norm(r.command), by = 'Claude (voice)';
  var label = function (s) { return RL.prettyDate(s.date) + ' ' + s.venue + ' ' + s.position + ' ' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end); };
  if (c === 'close' || c === 'reopen') {
    var d = cmdDate_(r.date), to = r.to ? cmdDate_(r.to) : '', v = cmdVenue_(r.venue);
    if (c === 'reopen') { (to ? reopenRange_(v, d, to, by) : reopenNight_(v, d, by)); return 'Reopened ' + v + ' ' + RL.prettyDate(d) + (to ? ' – ' + RL.prettyDate(to) : ''); }
    var res = to ? closeRange_(v, d, to, r.note, by) : closeNight_(v, d, r.note, by);
    return 'Closed ' + v + ' ' + RL.prettyDate(d) + (to ? ' – ' + RL.prettyDate(to) : '') + (res.removedSets.length ? '. Taken off and emailed: ' + res.removedSets.filter(function (x, i) { return res.removedSets.indexOf(x) === i; }).join(', ') : '');
  }
  var s = cmdShift_(r);
  if (c === 'book') {
    var p = cmdPerson_(r.person), from = s.personId ? personName_(s.personId) : '';
    var out = assign_(s.id, p.id, r.reason || (from ? '' : 'new booking'), r.note, by);
    if (out.unchanged) return p.name + ' is already on ' + label(s);
    return p.name + ' on ' + label(s) + (from ? ' (was ' + from + ', reason ' + r.reason + ')' : '') + (out.draft ? ' — draft, not sent' : ' — emailed');
  }
  if (c === 'off') { var who = personName_(s.personId); assign_(s.id, '', r.reason, r.note, by); return who + ' off ' + label(s) + ' (' + r.reason + '). Set is open.'; }
  if (c === 'cover') { var cv = requestCover_(s.id, r.reason || 'cover arranged', r.note, by); return 'Cover request for ' + label(s) + ' sent to ' + (cv.offered.join(', ') || 'nobody (no one free)'); }
  if (c === 'confirm') { s.status = 'confirmed'; s.confirmedAt = now_().iso; update_('Shifts', s); return 'Confirmed ' + personName_(s.personId) + ' ' + label(s); }
  if (c === 'finish') { var m = RL.toMin(String(r.time).replace(/\s+/g, '')); if (m == null) throw new Error('Unclear time "' + r.time + '"'); checkout_(s.id, RL.fmtMin(m), 'admin', by); return 'Finish time ' + RL.prettyTime(RL.fmtMin(m)) + ' saved for ' + label(s); }
  if (c === 'times') {
    var parts = String(r.time).split(/\s*(?:-|–|to)\s*/); var a = RL.toMin(parts[0].replace(/\s+/g, '')), b = RL.toMin((parts[1] || '').replace(/\s+/g, ''));
    if (a == null || b == null) throw new Error('Give times like 22:30-00:30');
    saveShift_({ id: s.id, start: RL.fmtMin(a), end: RL.fmtMin(b), reason: r.reason || 'booking fix', note: r.note }, by);
    return 'Times changed: ' + RL.prettyDate(s.date) + ' ' + s.venue + ' ' + s.position + ' now ' + RL.prettyTime(RL.fmtMin(a)) + '–' + RL.prettyTime(RL.fmtMin(b));
  }
  throw new Error('Unknown command "' + r.command + '" (book, off, cover, confirm, finish, times, close, reopen)');
}

/** Rewrite the Upcoming tab: next 21 days, one short row per set. */
function refreshUpcoming_() {
  var n = now_(), to = RL.isoFromDayNum(RL.dayNum(n.date) + 21);
  var people = RL.indexBy(rows_('People'), 'id'), events = RL.indexBy(rows_('Events'), 'id'), ho = holidayOverrides_();
  var out = rows_('Shifts').filter(function (s) { return s.date >= n.date && s.date <= to && s.status !== 'cancelled'; })
    .sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; })
    .map(function (s) {
      var info = RL.nightInfo(s.date, ho), e = events[s.eventId];
      return { date: s.date, day: RL.weekday(s.date).slice(0, 3), venue: e ? e.name : s.venue, slot: s.position, start: s.start, end: s.end,
        dj: s.personId ? (people[s.personId] || {}).name : '', status: s.published ? s.status : 'draft', notes: s.notes || '', label: info ? info.label : '' };
    });
  rows_('Closures').filter(function (c) { return c.date >= n.date && c.date <= to; }).forEach(function (c) {
    out.push({ date: c.date, day: RL.weekday(c.date).slice(0, 3), venue: c.venue, slot: 'CLOSED', start: '', end: '', dj: '', status: 'closed', notes: c.note || '', label: '' });
  });
  var key = function (r) { var m = RL.toMin(r.start); return m == null ? 9999 : (m < 420 ? m + 1440 : m); };
  out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : key(a) - key(b); });
  replaceWhere_('Upcoming', function () { return true; }, out);
}

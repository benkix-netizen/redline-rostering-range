/* Timed jobs (installed by setup()).
 *  tick  — every 15 min: "finished at?" emails after each set; auto-fill
 *          unanswered finish times after 36h (flagged for the month-end check).
 *  daily — 10am: tomorrow reminders, your digest, availability nudges,
 *          Monday client lineups, Sunday backup.
 *  onSheetEdit — logs any hand edit to the HQ sheet as "manual edit".
 */

function tick() {
  var n = now_();
  try { refreshUpcoming_(); } catch (e) { /* keep going */ }
  _cache = {};
  var all = rows_('Shifts');
  all.forEach(function (s) {
    if (!s.published || !s.personId || s.status === 'cancelled' || s.status === 'open') return;
    var end = RL.window(s)[1];
    // Back-to-back sets (the Thursday double): only ask once, after the last one.
    if (nextSetOf_(s, all)) return;
    if (!s.promptedAt && n.min >= end && n.min - end < 6 * 60 && !s.actualEnd) {
      if (mailCheckout_(s)) { s.promptedAt = n.iso; update_('Shifts', s); }
    }
    if (!s.actualEnd && n.min - end > 36 * 60 && n.min - end < 40 * 24 * 60) {
      s.actualEnd = s.end; s.endSource = 'auto'; update_('Shifts', s);
    }
  });
}

function daily() {
  var n = now_();
  var tomorrow = RL.isoFromDayNum(RL.dayNum(n.date) + 1);
  var shifts = rows_('Shifts');
  // Reminders for tomorrow.
  shifts.forEach(function (s) {
    if (s.published && s.date === tomorrow && s.personId && s.status !== 'cancelled' && !s.remindedAt) {
      if (mailReminder_(s)) { s.remindedAt = n.iso; update_('Shifts', s); }
    }
  });
  digest_(n, shifts);
  // Availability nudges: a week before the deadline, 3 days before, on the day, then the two days after (marked late).
  var nextMonth = RL.recentMonths(n.date, 2)[1];
  var dl = RL.dayNum(RL.availDeadline(nextMonth, deadlineDay_()).date), today = RL.dayNum(n.date);
  if ([-7, -3, 0, 1, 2].indexOf(today - dl) >= 0) nudgeAvailability_(nextMonth, false, today > dl);
  var wd = RL.weekday(n.date);
  if (wd === 'Monday') rows_('Venues').forEach(function (v) { if (v.clientEmail && v.active !== 'no') sendLineup_(v.code, n.date, RL.isoFromDayNum(RL.dayNum(n.date) + 7)); });
  if (wd === 'Sunday') backup_();
}

function digest_(n, shifts) {
  var soon = RL.dayNum(n.date) + 3, fortnight = RL.dayNum(n.date) + 14;
  var unconf = shifts.filter(function (s) { return s.published && s.personId && s.status === 'assigned' && RL.dayNum(s.date) <= soon && s.date >= n.date; });
  var open = shifts.filter(function (s) { return s.published && (s.status === 'open' || s.status === 'cover') && RL.dayNum(s.date) <= fortnight && s.date >= n.date; });
  var drafts = shifts.filter(function (s) { return !s.published && s.status !== 'cancelled' && RL.dayNum(s.date) <= fortnight && s.date >= n.date; });
  var pending = rows_('People').filter(function (p) { return p.status === 'pending'; });
  var reqs = rows_('Requests').filter(function (r) { return r.status === 'open'; });
  if (!unconf.length && !open.length && !pending.length && !reqs.length && !drafts.length) return;
  var li = function (s) { return '<li>' + RL.prettyDate(s.date) + ' · ' + esc_(s.venue) + ' · ' + esc_(slotLabel_(s)) + (s.personId ? ' — <b>' + esc_(personName_(s.personId)) + '</b>' : '') + '</li>'; };
  mailAdmin_('Roster digest ' + RL.prettyDate(n.date),
    (drafts.length ? '<h3>Not published yet (next 14 days)</h3><p>' + drafts.length + ' draft sets — DJs can\'t see these until you publish.</p>' : '') +
    (open.length ? '<h3>Empty or needing cover (next 14 days)</h3><ul>' + open.map(li).join('') + '</ul>' : '') +
    (unconf.length ? '<h3>Not confirmed yet (next 3 days)</h3><ul>' + unconf.map(li).join('') + '</ul>' : '') +
    (reqs.length ? '<h3>Waiting on you</h3><ul>' + reqs.map(function (r) { return '<li>' + esc_(r.type) + ' — ' + esc_(personName_(r.fromId)) + '</li>'; }).join('') + '</ul>' : '') +
    (pending.length ? '<h3>New sign-ups to approve</h3><ul>' + pending.map(function (p) { return '<li>' + esc_(p.name) + '</li>'; }).join('') + '</ul>' : '') +
    button_(siteUrl_('#/desk'), 'Open the desk'));
}

/** Email everyone on a regular venue who hasn't answered for `month` yet. */
function nudgeAvailability_(month, force, late) {
  var answered = {};
  rows_('Availability').forEach(function (a) { if (String(a.date).slice(0, 7) === month) answered[a.personId] = 1; });
  var regular = {};
  var live = {}; rows_('Venues').forEach(function (v) { if (RL.norm(v.active) !== 'no') live[v.code] = 1; });
  rows_('Access').forEach(function (x) { if (x.venue !== 'EVENTS' && live[x.venue] && RL.norm(x.allowed) !== 'no') regular[x.personId] = 1; });
  var sent = 0, label = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1, 1)).toLocaleString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  rows_('People').forEach(function (p) {
    if (p.status !== 'active' || !regular[p.id] || answered[p.id] || !p.email) return;
    var due = RL.prettyDate(RL.availDeadline(month, deadlineDay_()).date);
    if (send_(p.email, (late ? 'Late: ' : '') + 'Availability for ' + label, '<p>Hey ' + esc_(p.name) + ', ' +
      (late ? 'your ' + label + ' availability was due ' + due + ' and is now late. The roster gets built from the answers I have, so anyone who hasn\'t sent theirs will only be offered sets that are still open after that. Please send it today.' : 'the ' + label + ' roster is being put together. Availability is due <b>' + due + '</b>. Tap below — takes a minute.') + '</p>' +
      button_(profileUrl_(p) + '&tab=avail', 'Give my availability'))) sent++;
  });
  if (force) mailAdmin_('Availability nudges sent', '<p>' + sent + ' people nudged for ' + label + '.</p>');
  return sent;
}

function backup_() {
  var folderId = prop_('BACKUP_FOLDER_ID'); if (!folderId) return;
  var f = DriveApp.getFileById(prop_('HQ_ID'));
  f.makeCopy('Roster HQ backup ' + now_().date, DriveApp.getFolderById(folderId));
}

/** Installable onEdit on the HQ sheet: hand edits are logged, never silent. */
function onSheetEdit(e) {
  try {
    var sh = e.range.getSheet().getName();
    if (sh === 'ChangeLog' || sh === 'Commands' || sh === 'Upcoming') return;
    var n = now_();
    append_('ChangeLog', { at: String(n.min), when: n.iso, shiftId: '', date: '', venue: '', slot: sh + '!' + e.range.getA1Notation(), fromId: '', from: e.oldValue || '', toId: '', to: e.value || '',
      action: 'manual edit', reason: '', fault: '', faultPersonId: '', noticeHours: '', note: 'Edited directly in the sheet — no reason given', by: (e.user && e.user.getEmail()) || 'someone' });
  } catch (err) { /* never block an edit */ }
}

/** The same person's set that starts exactly when this one ends, at the same place. */
function nextSetOf_(s, all) {
  var end = RL.window(s)[1];
  return (all || rows_('Shifts')).filter(function (o) {
    return o.id !== s.id && o.personId === s.personId && o.venue === s.venue && o.eventId === s.eventId && o.status !== 'cancelled' && RL.window(o)[0] === end;
  })[0] || null;
}
function prevSetOf_(s, all) {
  var start = RL.window(s)[0];
  return (all || rows_('Shifts')).filter(function (o) {
    return o.id !== s.id && o.personId === s.personId && o.venue === s.venue && o.eventId === s.eventId && o.status !== 'cancelled' && RL.window(o)[1] === start;
  })[0] || null;
}

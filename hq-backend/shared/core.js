/*
 * REDLINE Roster — shared rules.
 * Plain functions with no dependencies, used by both the Apps Script backend
 * (copied in as Core.gs) and the website (demo mode + instant previews).
 * Times are Melbourne wall-clock. A "local minute" is minutes since
 * 1970-01-01 00:00 local time, so 9pm-1am shifts simply run past midnight.
 */

var RL = (function () {
  var DAY = 1440;

  // Positions that are DJ sets (NEO names its DJ slots).
  var DJ_POSITIONS = ['dj', 'open', 'premain', 'main 1', 'main 2', 'close', 'opener', 'warm up', 'headline'];
  var MEDIA_ROLES = ['media', 'photographer', 'social media', 'videographer', 'content'];

  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }

  /** Role family a slot belongs to: DJ, MC, MEDIA, or the role itself. */
  function roleGroup(role) {
    var r = norm(role);
    if (DJ_POSITIONS.indexOf(r) >= 0) return 'DJ';
    if (r === 'mc' || r === 'host') return 'MC';
    if (MEDIA_ROLES.indexOf(r) >= 0) return 'MEDIA';
    return r.toUpperCase();
  }

  function splitList(s) {
    return String(s || '').split(/[,;|]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }

  /** "21:00" / "9:00 pm" / 0.875 (sheet fraction) -> minutes after midnight, or null. */
  function toMin(t) {
    if (t === '' || t == null) return null;
    if (typeof t === 'number') return Math.round((t % 1) * DAY);
    var s = norm(t).replace(/\s+/g, '');
    if (s === 'close' || s === 'late') return null;
    var m = s.match(/^(\d{1,2})(?::|\.)?(\d{2})?(am|pm)?$/);
    if (!m) return null;
    var h = +m[1], mi = +(m[2] || 0);
    if (m[3] === 'pm' && h < 12) h += 12;
    if (m[3] === 'am' && h === 12) h = 0;
    return h * 60 + mi;
  }

  function fmtMin(m) {
    if (m == null) return '';
    m = ((m % DAY) + DAY) % DAY;
    var h = Math.floor(m / 60), mi = m % 60;
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /** 21:00 -> "9pm", 22:30 -> "10:30pm", 00:00 -> "12am". */
  function prettyTime(hhmm) {
    var m = toMin(hhmm); if (m == null) return hhmm ? String(hhmm) : 'close';
    var h = Math.floor(m / 60), mi = m % 60, ap = h >= 12 ? 'pm' : 'am';
    h = h % 12; if (h === 0) h = 12;
    return h + (mi ? ':' + (mi < 10 ? '0' : '') + mi : '') + ap;
  }

  function dayNum(iso) { // "2026-12-04" -> days since epoch
    var p = String(iso).split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }
  function isoFromDayNum(n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function weekday(iso) { return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(dayNum(iso) * 86400000).getUTCDay()]; }
  function prettyDate(iso) {
    var d = new Date(dayNum(iso) * 86400000);
    return weekday(iso).slice(0, 3) + ' ' + d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  }

  /**
   * [start, end] in local minutes. A set starting before 7am belongs to the
   * night before (LKF's "12am - 2am" on a Friday is really Saturday 00:00),
   * matching how every roster sheet lists it.
   */
  function window_(shift) {
    var base = dayNum(shift.date) * DAY;
    var s = toMin(shift.start), e = toMin(shift.end);
    if (s == null) s = 20 * 60;
    if (s < 7 * 60) s += DAY;
    if (e == null) e = s + 60;            // "close" with no time: assume an hour
    else { if (s >= DAY) e += DAY; if (e <= s) e += DAY; }
    return [base + s, base + e];
  }

  function hours(shift) { var w = window_(shift); return Math.round((w[1] - w[0]) / 60 * 100) / 100; }

  function overlaps(a, b) { var x = window_(a), y = window_(b); return x[0] < y[1] && y[0] < x[1]; }

  function indexBy(list, key) { var o = {}; (list || []).forEach(function (r) { o[r[key]] = r; }); return o; }

  // ---------------------------------------------------------------- who can work

  /** Returns null if allowed, otherwise a short reason. */
  function blockReason(person, shift, ctx) {
    if (!person) return 'unknown person';
    if (norm(person.status) !== 'active') return person.status === 'pending' ? 'awaiting approval' : 'inactive';
    var group = roleGroup(shift.role);
    var roles = splitList(person.roles).map(roleGroup);
    if (roles.indexOf(group) < 0) return 'not a ' + group;
    var ev = shift.eventId && ctx.eventsById ? ctx.eventsById[shift.eventId] : null;
    var where = norm(ev ? ev.location : '') + ' ' + norm(ev ? ev.name : '');
    var blocked = splitList(person.blocked).map(norm);
    for (var i = 0; i < blocked.length; i++) {
      if (blocked[i] && (where.indexOf(blocked[i]) >= 0 || norm(shift.venue) === blocked[i])) return "can't play " + blocked[i];
    }
    if (shift.venue === 'EVENTS') return null; // one-offs: role + blocks decide
    var rows = (ctx.access || []).filter(function (a) { return a.personId === person.id && a.venue === shift.venue && roleGroup(a.role) === group; });
    if (!rows.length) return 'not on ' + shift.venue + ' ' + group + ' list';
    if (rows.some(function (a) { return norm(a.allowed) === 'no'; })) {
      var r = rows.filter(function (a) { return norm(a.allowed) === 'no'; })[0];
      return r.note ? r.note : 'blocked at ' + shift.venue;
    }
    return null;
  }

  /** yes / maybe / no / '' for a person and a shift. */
  function availability(personId, shift, avail) {
    var best = '';
    var s = toMin(shift.start);
    (avail || []).forEach(function (a) {
      if (a.personId !== personId || a.date !== shift.date) return;
      if (a.venue && a.venue !== shift.venue && a.venue !== '*') return;
      var pos = norm(a.position);
      var match = !pos || pos === 'any' || pos === norm(shift.position) || pos === norm(shift.role) ||
        (a.start && toMin(a.start) === s);
      if (!match) return;
      // Latest answer wins (rows are appended in time order).
      best = norm(a.answer);
    });
    return best;
  }

  /** Other bookings that make this one impossible or tight. */
  function conflicts(personId, shift, shifts, venuesByCode, eventsById) {
    var out = [];
    var w = window_(shift);
    (shifts || []).forEach(function (o) {
      if (o.id === shift.id || o.personId !== personId || norm(o.status) === 'cancelled') return;
      var v = window_(o);
      if (v[0] < w[1] && w[0] < v[1]) { out.push({ type: 'clash', shift: o }); return; }
      var gap = v[0] >= w[1] ? v[0] - w[1] : w[0] - v[1];
      if (gap < 0 || gap > 180) return;
      var a1 = areaOf(shift, venuesByCode, eventsById), a2 = areaOf(o, venuesByCode, eventsById);
      if (a1 && a2 && a1 !== a2 && gap < 90) out.push({ type: 'travel', shift: o, gap: gap });
      else if (gap === 0 && o.venue !== shift.venue) out.push({ type: 'tight', shift: o, gap: gap });
    });
    return out;
  }

  function areaOf(shift, venuesByCode, eventsById) {
    if (shift.eventId && eventsById && eventsById[shift.eventId]) return norm(eventsById[shift.eventId].area);
    var v = venuesByCode && venuesByCode[shift.venue];
    return v ? norm(v.area) : '';
  }

  // ---------------------------------------------------------------- reliability

  var FAULT_WEIGHT = { 'no-show': 5, 'dropped': 1, 'late': 1, 'unapproved swap': 2, 'left early': 2 };

  /** Weighted fault score over the last `days` (default 180). */
  function reliability(personId, log, nowLocalMin, days) {
    days = days || 180;
    var since = nowLocalMin - days * DAY;
    var r = { score: 0, noShows: 0, drops: 0, lateDrops: 0, late: 0, other: 0, events: [] };
    (log || []).forEach(function (l) {
      if (l.faultPersonId !== personId || norm(l.fault) !== 'dj') return;
      if (l.at != null && l.at < since) return;
      var reason = norm(l.reason);
      var w = FAULT_WEIGHT[reason] || 1;
      if (reason === 'dropped') {
        var n = +l.noticeHours;
        if (!isNaN(n)) w = n < 24 ? 3 : n < 72 ? 2 : 1;
        r.drops++; if (!isNaN(n) && n < 72) r.lateDrops++;
      } else if (reason === 'no-show') r.noShows++;
      else if (reason === 'late') r.late++;
      else r.other++;
      r.score += w; r.events.push(l);
    });
    return r;
  }

  function noticeHours(shift, nowLocalMin) { return Math.round((window_(shift)[0] - nowLocalMin) / 60); }

  // ---------------------------------------------------------------- suggestions

  /**
   * Rank everyone for a slot. ctx = { people, access, avail, shifts, log,
   * venues, events, nowLocalMin, threshold }.
   */
  function rank(shift, ctx) {
    var venuesByCode = indexBy(ctx.venues, 'code');
    var eventsById = indexBy(ctx.events, 'id');
    var c2 = { access: ctx.access, eventsById: eventsById };
    var month = String(shift.date).slice(0, 7);
    var loads = {};
    (ctx.shifts || []).forEach(function (s) {
      if (s.personId && String(s.date).slice(0, 7) === month && norm(s.status) !== 'cancelled') loads[s.personId] = (loads[s.personId] || 0) + 1;
    });
    var good = [], other = [];
    (ctx.people || []).forEach(function (p) {
      var block = blockReason(p, shift, c2);
      if (block === 'not a ' + roleGroup(shift.role) || block === 'inactive') return; // irrelevant people
      var ans = availability(p.id, shift, ctx.avail);
      var cf = conflicts(p.id, shift, ctx.shifts, venuesByCode, eventsById);
      var rel = reliability(p.id, ctx.log, ctx.nowLocalMin);
      var flags = [];
      if (block) flags.push(block);
      if (cf.some(function (c) { return c.type === 'clash'; })) flags.push('already booked');
      cf.filter(function (c) { return c.type === 'travel'; }).forEach(function (c) { flags.push('travel: ' + c.shift.venue + ' ' + prettyTime(c.shift.start) + '–' + prettyTime(c.shift.end)); });
      if (ans === 'no') flags.push('said no');
      var warn = [];
      if (rel.score >= (ctx.threshold || 4)) warn.push('reliability ' + rel.score + ' (' + rel.drops + ' drops, ' + rel.noShows + ' no-shows)');
      // Late or missing availability for this month: offered only after on-time people.
      var pm = ctx.punctuality && ctx.punctuality[p.id] && ctx.punctuality[p.id].months[month];
      var lateAvail = pm && (pm.status === 'late' || pm.status === 'missing' || pm.status === 'overdue');
      if (ans === '' && !(lateAvail && pm.status !== 'late')) warn.push('no answer');
      if (lateAvail) warn.push(pm.status === 'late' ? 'availability ' + pm.days + 'd late' : 'no availability sent');
      var score = (ans === 'yes' ? 100 : ans === 'maybe' ? 60 : ans === '' ? 25 : 0) - (loads[p.id] || 0) * 6 - rel.score * 5 - (lateAvail ? 80 : 0);
      var row = { personId: p.id, name: p.name, answer: ans || '—', load: loads[p.id] || 0, reliability: rel.score, score: score, flags: flags, warn: warn, current: p.id === shift.personId };
      (flags.length ? other : good).push(row);
    });
    var by = function (a, b) { return b.score - a.score || a.load - b.load || (a.name < b.name ? -1 : 1); };
    return { good: good.sort(by), other: other.sort(by) };
  }

  // ---------------------------------------------------------------- months

  /** Weekly template -> shift rows for a month (skips ones that already exist). */
  function generateMonth(venue, month, slots, existing, makeId, closures) {
    var shut = {};
    (closures || []).forEach(function (c) { if (c.venue === venue || c.venue === '*') shut[c.date] = 1; });
    var y = +month.slice(0, 4), m = +month.slice(5, 7);
    var first = dayNum(month + '-01'), last = dayNum(isoFromDayNum(Math.round(Date.UTC(y, m, 1) / 86400000) - 1));
    var have = {};
    (existing || []).forEach(function (s) { if (norm(s.status) !== 'cancelled') have[s.venue + '|' + s.date + '|' + s.position + '|' + fmtMin(toMin(s.start))] = 1; });
    var out = [];
    for (var d = first; d <= last; d++) {
      var iso = isoFromDayNum(d), wd = weekday(iso);
      if (shut[iso]) continue;
      (slots || []).filter(function (t) { return t.venue === venue && norm(t.weekday) === norm(wd) && norm(t.active) !== 'no'; })
        .sort(function (a, b) { return (+a.order || 0) - (+b.order || 0); })
        .forEach(function (t) {
          var key = venue + '|' + iso + '|' + t.position + '|' + fmtMin(toMin(t.start));
          if (have[key]) return;
          out.push({ id: makeId(), date: iso, venue: venue, eventId: '', role: t.role, position: t.position, start: t.start, end: t.end, personId: '', status: 'open', notes: '' });
        });
    }
    return out;
  }

  // ---------------------------------------------------------------- hours

  /** Scheduled vs actual per shift for a month; actualEnd overrides the finish. */
  function hoursReport(month, shifts, peopleById, overrides) {
    var rows = [];
    (shifts || []).forEach(function (s) {
      if (String(s.date).slice(0, 7) !== month || !s.personId || norm(s.status) === 'cancelled') return;
      var sched = hours(s);
      var actual = s.actualEnd ? hours({ date: s.date, start: s.start, end: s.actualEnd }) : sched;
      rows.push({
        id: s.id, date: s.date, venue: s.venue, eventId: s.eventId, position: s.position, person: (peopleById[s.personId] || {}).name || s.personId,
        start: s.start, end: s.end, actualEnd: s.actualEnd || '', source: s.endSource || (s.actualEnd ? 'manual' : 'scheduled'),
        scheduled: sched, actual: actual, overtime: Math.round((actual - sched) * 100) / 100,
        check: !s.endSource || s.endSource === 'auto' || s.endSource === 'left venue',
        publicHoliday: phFlag(s, overrides)
      });
    });
    return rows.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.venue < b.venue ? -1 : 1); });
  }


  // ---------------------------------------------------------------- availability on time

  /** "2026-11-30 14:00", "30/11/2026, 14:00:00" or "2026-11-30T..." -> local minute, or null. */
  function stampMin(at) {
    var s = String(at || ''), m;
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/))) return dayNum(m[1] + '-' + m[2] + '-' + m[3]) * DAY + (+m[4]) * 60 + (+m[5]);
    if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})/))) return dayNum(m[3] + '-' + pad(+m[2]) + '-' + pad(+m[1])) * DAY + (+m[4]) * 60 + (+m[5]);
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/))) return dayNum(s) * DAY;
    return null;
  }

  /** Deadline for a month's availability: `day` of the month before, end of day. */
  function availDeadline(month, day) {
    var y = +month.slice(0, 4), m = +month.slice(5, 7);
    var prev = new Date(Date.UTC(y, m - 2, 1)), last = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    var iso = prev.getUTCFullYear() + '-' + pad(prev.getUTCMonth() + 1) + '-' + pad(Math.min(day || 25, last));
    return { date: iso, min: dayNum(iso) * DAY + DAY - 1 };
  }

  /**
   * For each month: who sent availability on time, late (with days late) or not at all.
   * expected(personId, month) says whether that person was meant to answer.
   */
  function punctuality(people, avail, months, deadlineDay, nowMin, expected) {
    var first = {};
    (avail || []).forEach(function (a) {
      var t = stampMin(a.at); if (t == null || a.note === 'imported-no-time') return;
      var k = a.personId + '|' + String(a.date).slice(0, 7);
      if (first[k] == null || t < first[k]) first[k] = t;
    });
    var out = {};
    (people || []).forEach(function (p) {
      var row = { personId: p.id, name: p.name, onTime: 0, late: 0, missing: 0, daysLate: 0, months: {} };
      months.forEach(function (mo) {
        if (expected && !expected(p, mo)) return;
        var dl = availDeadline(mo, deadlineDay), t = first[p.id + '|' + mo];
        var monthStart = dayNum(mo + '-01') * DAY;
        if (t == null) {
          if (nowMin > dl.min) { row.months[mo] = { status: nowMin >= monthStart ? 'missing' : 'overdue' }; if (nowMin >= monthStart) row.missing++; }
          else row.months[mo] = { status: 'waiting' };
        } else if (t <= dl.min) { row.months[mo] = { status: 'on time' }; row.onTime++; }
        else { var d = Math.ceil((t - dl.min) / DAY); row.months[mo] = { status: 'late', days: d }; row.late++; row.daysLate += d; }
      });
      out[p.id] = row;
    });
    return out;
  }

  /** Who is meant to send availability: active, on a running regular venue, signed up before the deadline. */
  function expectedFor(access, venues, deadlineDay) {
    var live = {}; (venues || []).forEach(function (v) { if (norm(v.active) !== 'no' && v.code !== 'EVENTS') live[v.code] = 1; });
    var on = {}; (access || []).forEach(function (a) { if (live[a.venue] && norm(a.allowed) !== 'no') on[a.personId] = 1; });
    return function (p, mo) {
      if (norm(p.status) !== 'active' || !on[p.id]) return false;
      var c = String(p.createdAt || '').slice(0, 10);
      return !c || c <= availDeadline(mo, deadlineDay).date;
    };
  }

  /** The last n months up to and including next month, e.g. ['2026-07', ..., '2027-01']. */
  function recentMonths(todayIso, n) {
    var y = +todayIso.slice(0, 4), m = +todayIso.slice(5, 7), out = [];
    for (var i = n - 2; i >= -1; i--) { var d = new Date(Date.UTC(y, m - 1 - i, 1)); out.push(d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1)); }
    return out;
  }

  // ---------------------------------------------------------------- auto-fill

  /**
   * Fill open slots with the best available person, in time order, so each
   * pick counts toward fairness for the next. Only people who said yes or
   * maybe are used; everything else is left open for you. Slots marked
   * keepSameDj (LKF's Thursday Set 2) go to whoever has the slot before, if
   * they're free for it too.
   * Returns { picks: [{ shiftId, personId, name }], left: [shiftId] }.
   */
  function autofill(targetIds, ctx) {
    var shifts = (ctx.shifts || []).map(function (s) { return Object.assign({}, s); });
    var byId = indexBy(shifts, 'id');
    var c2 = Object.assign({}, ctx, { shifts: shifts });
    var tmplFor = function (s) {
      return (ctx.slots || []).filter(function (t) { return t.venue === s.venue && norm(t.weekday) === norm(weekday(s.date)) && norm(t.position) === norm(s.position); })[0];
    };
    var touching = function (s, dir) { // the slot right before (-1) or after (+1) at the same place
      var w = window_(s);
      return shifts.filter(function (o) {
        return o.id !== s.id && o.venue === s.venue && o.date === s.date && o.eventId === s.eventId && norm(o.status) !== 'cancelled' && (dir < 0 ? window_(o)[1] === w[0] : window_(o)[0] === w[1]);
      })[0];
    };
    var targets = targetIds.map(function (id) { return byId[id]; }).filter(Boolean).sort(function (a, b) { return window_(a)[0] - window_(b)[0]; });
    var picks = [], left = [];
    targets.forEach(function (s) {
      var pick = null;
      var t = tmplFor(s), prev = touching(s, -1);
      if (t && norm(t.keepSameDj) === 'yes' && prev && prev.personId) {
        var a = availability(prev.personId, s, ctx.avail);
        var clash = conflicts(prev.personId, s, shifts, indexBy(ctx.venues, 'code'), indexBy(ctx.events, 'id')).some(function (c) { return c.type === 'clash'; });
        if ((a === 'yes' || a === 'maybe') && !clash) pick = prev.personId;
      }
      if (!pick) {
        var next = touching(s, 1), nextT = next ? tmplFor(next) : null;
        var good = rank(s, c2).good.filter(function (c) { return c.answer === 'yes' || c.answer === 'maybe'; });
        // Prefer a different DJ to the one either side, unless they're the only one free.
        var nb = [prev, touching(s, 1)].filter(Boolean).map(function (o) { return o.personId; });
        good.forEach(function (c) { if (nb.indexOf(c.personId) >= 0) c.score -= 40; });
        good.sort(function (a, b) { return b.score - a.score || a.load - b.load; });
        if (next && !next.personId && nextT && norm(nextT.keepSameDj) === 'yes') {
          good.forEach(function (c) { if (availability(c.personId, next, ctx.avail) === 'yes') c.score += 20; });
          good.sort(function (a, b) { return b.score - a.score || a.load - b.load; });
        }
        if (good.length) pick = good[0].personId;
      }
      if (pick) {
        s.personId = pick; s.status = 'assigned';
        var p = (ctx.people || []).filter(function (x) { return x.id === pick; })[0];
        picks.push({ shiftId: s.id, personId: pick, name: p ? p.name : pick });
      } else left.push(s.id);
    });
    return { picks: picks, left: left };
  }

  /** 'yes' if the set's night is a public holiday, 'from midnight' if it runs into one, else ''. */
  function phFlag(s, overrides) {
    var n = nightInfo(s.date, overrides);
    if (n && n.kind === 'holiday') return 'yes';
    var w = window_(s), nextDay = (dayNum(s.date) + 1) * DAY;
    if (n && n.kind === 'eve' && w[1] > nextDay) return 'from midnight';
    return '';
  }

  /** Sets for an extra night (e.g. a long-weekend Sunday), copied from another weekday's template. */
  function nightFromTemplate(venue, date, likeWeekday, slots, existing, makeId) {
    var have = {}; (existing || []).forEach(function (s) { if (s.venue === venue && s.date === date && norm(s.status) !== 'cancelled') have[s.position + '|' + s.start] = 1; });
    return (slots || []).filter(function (t) { return t.venue === venue && norm(t.weekday) === norm(likeWeekday) && norm(t.active) !== 'no'; })
      .sort(function (a, b) { return (+a.order || 0) - (+b.order || 0); })
      .filter(function (t) { return !have[t.position + '|' + t.start]; })
      .map(function (t) { return { id: makeId(), date: date, venue: venue, eventId: '', role: t.role, position: t.position, start: t.start, end: t.end, personId: '', status: 'open', notes: '' }; });
  }

  // ---------------------------------------------------------------- Victorian public holidays

  function easterSunday(y) { // Anonymous Gregorian algorithm
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
      h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return y + '-' + pad(mo) + '-' + pad(da);
  }
  function nthWeekday(y, m, wd, n) { // n-th weekday (0=Sun) of month m (1-12); n=-1 for last
    if (n > 0) { var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return y + '-' + pad(m) + '-' + pad(1 + ((wd - first + 7) % 7) + (n - 1) * 7); }
    var lastD = new Date(Date.UTC(y, m, 0)), back = (lastD.getUTCDay() - wd + 7) % 7;
    return y + '-' + pad(m) + '-' + pad(lastD.getUTCDate() - back);
  }
  var _hol = {};
  /**
   * Victorian public holidays for a year, following the Public Holidays Act
   * (checked against business.vic.gov.au for 2027). The AFL Grand Final
   * Friday isn't fixed until the AFL draw is out: it's taken as the last
   * Friday of September and marked expected unless `overrides` gives it.
   */
  function vicHolidays(y, overrides) {
    var key = y + JSON.stringify(overrides || {});
    if (_hol[key]) return _hol[key];
    var list = [], has = {};
    var add = function (d, name, extra) { list.push(Object.assign({ date: d, name: name }, extra || {})); has[d] = 1; };
    var wd = function (iso) { return new Date(dayNum(iso) * 86400000).getUTCDay(); };
    var plus = function (iso, n) { return isoFromDayNum(dayNum(iso) + n); };
    var nextFree = function (iso) { var d = plus(iso, 1); while (wd(d) === 0 || wd(d) === 6 || has[d]) d = plus(d, 1); return d; };
    var ny = y + '-01-01'; add(ny, "New Year's Day"); if (wd(ny) === 0 || wd(ny) === 6) add(nextFree(ny), "New Year's Day holiday");
    var au = y + '-01-26'; if (wd(au) === 0 || wd(au) === 6) add(nextFree(au), 'Australia Day holiday'); else add(au, 'Australia Day');
    add(nthWeekday(y, 3, 1, 2), 'Labour Day');
    var es = easterSunday(y);
    add(plus(es, -2), 'Good Friday'); add(plus(es, -1), 'Easter Saturday'); add(es, 'Easter Sunday'); add(plus(es, 1), 'Easter Monday');
    add(y + '-04-25', 'Anzac Day');
    add(nthWeekday(y, 6, 1, 2), "King's Birthday");
    var gf = overrides && overrides['afl' + y];
    if (gf) add(gf, 'AFL Grand Final Friday'); else add(nthWeekday(y, 9, 5, -1), 'AFL Grand Final Friday', { expected: true });
    add(nthWeekday(y, 11, 2, 1), 'Melbourne Cup Day');
    var xm = y + '-12-25', bx = y + '-12-26';
    add(xm, 'Christmas Day'); add(bx, 'Boxing Day');
    if (wd(xm) === 0 || wd(xm) === 6) add(nextFree(xm), 'Christmas Day holiday');
    if (wd(bx) === 0 || wd(bx) === 6) add(nextFree(bx), 'Boxing Day holiday');
    list.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    _hol[key] = list;
    return list;
  }

  /**
   * What kind of night a date is: a public holiday, the night before one
   * (a big going-out night, e.g. a long-weekend Sunday) or New Year's Eve.
   * Returns null for ordinary nights.
   */
  function nightInfo(iso, overrides) {
    var y = +iso.slice(0, 4);
    var all = vicHolidays(y, overrides).concat(vicHolidays(y + 1, overrides).slice(0, 2));
    var on = all.filter(function (h) { return h.date === iso; })[0];
    var tmr = isoFromDayNum(dayNum(iso) + 1);
    var next = all.filter(function (h) { return h.date === tmr; })[0];
    var wd = weekday(iso);
    if (next && !on) {
      var lbl = iso.slice(5) === '12-31' ? "New Year's Eve" : iso.slice(5) === '12-24' ? 'Christmas Eve' :
        wd === 'Sunday' ? 'Long weekend Sunday · ' + next.name + ' tomorrow' :
        wd === 'Thursday' ? 'Long weekend Thursday · ' + next.name + ' tomorrow' : 'Night before ' + next.name;
      return { kind: 'eve', label: lbl + (next.expected ? ' (expected)' : ''), holiday: next, longWeekend: wd === 'Sunday' || wd === 'Thursday' };
    }
    if (on) return { kind: 'holiday', label: 'Public holiday: ' + on.name + (on.expected ? ' (expected — confirm when the AFL draw is out)' : '') + (next ? ' · ' + next.name + ' tomorrow' : ''), holiday: on };
    return null;
  }

  // ---------------------------------------------------------------- invoicing

  function money(n) { return '$' + (Math.round(n * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  /** "Fri-6/11/26" like the invoice templates. */
  function invDate(iso) { var d = new Date(dayNum(iso) * 86400000); return weekday(iso).slice(0, 3) + '-' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + String(d.getUTCFullYear()).slice(2); }
  function monthName(m) { return ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m.slice(5, 7) - 1]; }

  /** Billable hours for a set: actual finish if known, rounded to the quarter hour, 1-hour minimum. */
  function billHours(s, minHours) {
    var h = s.actualEnd ? hours({ date: s.date, start: s.start, end: s.actualEnd }) : hours(s);
    h = Math.round(h * 4) / 4;
    return Math.max(h, +minHours || 1);
  }

  /**
   * Invoice lines for one venue and month, laid out like Benki's templates.
   *  bills 'all'  (Discovery): one "DJ set" line per set, any DJ; subcontractor payouts for other DJs.
   *  bills 'me'   (LKF / Yum Sing): per week, the nightly extra (Thursday Equipment + Management)
   *               then a line per regular night with only Benki's own hours (zero lines kept).
   * Public holiday nights use phRate. monthlyFee "label|amount" adds an Additional services line.
   */
  function invoiceLines(month, b, shifts, slots, closures, peopleById, overrides) {
    var rate = +b.rate || 100, ph = +b.phRate || rate, minH = +b.minHours || 1;
    var sets = (shifts || []).filter(function (s) { return s.venue === b.venue && String(s.date).slice(0, 7) === month && norm(s.status) !== 'cancelled' && s.personId; })
      .sort(function (a, c) { return window_(a)[0] - window_(c)[0]; });
    var priceFor = function (iso) { var n = nightInfo(iso, overrides); return n && n.kind === 'holiday' ? ph : rate; };
    var lines = [], payouts = {}, first = true;
    var sec = function () { var t = first ? 'Technical services' : ''; first = false; return t; };
    if (norm(b.bills) === 'me') {
      var mine = {}; sets.forEach(function (s) { if (s.personId === b.personId) mine[s.date] = (mine[s.date] || 0) + billHours(s, minH); });
      var shut = {}; (closures || []).forEach(function (c) { if (c.venue === b.venue) shut[c.date] = 1; });
      var days = {}; (slots || []).forEach(function (t) { if (t.venue === b.venue && norm(t.active) !== 'no') days[norm(t.weekday)] = 1; });
      var extra = String(b.nightlyExtra || '').split('|'); // "Thursday|Equipment + Management|125"
      var y = +month.slice(0, 4), m = +month.slice(5, 7), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      var week = [];
      var flush = function () { if (week.length) { if (lines.length) lines.push(null); lines = lines.concat(week); week = []; } };
      for (var d = 1; d <= last; d++) {
        var iso = month + '-' + pad(d), wd = norm(weekday(iso));
        if (wd === 'monday') flush();
        if (!days[wd] || shut[iso]) continue;
        if (extra.length === 3 && norm(extra[0]) === wd) week.push({ section: '', date: iso, item: extra[1], qty: 1, price: +extra[2] });
        var h = mine[iso] || 0;
        if (h || norm(b.zeroLines) !== 'no') week.push({ section: '', date: iso, item: b.item || 'Consult', qty: h, price: priceFor(iso) });
      }
      flush();
      // Own sets on nights that aren't regular (e.g. a long-weekend Sunday) still get billed.
      Object.keys(mine).forEach(function (iso) { if (!days[norm(weekday(iso))]) lines.push({ section: '', date: iso, item: b.item || 'Consult', qty: mine[iso], price: priceFor(iso) }); });
    } else {
      sets.forEach(function (s) {
        var h = billHours(s, minH);
        lines.push({ section: '', date: s.date, item: b.item || 'DJ set', qty: h, price: priceFor(s.date), who: (peopleById[s.personId] || {}).name });
        if (s.personId !== b.personId) {
          var p = payouts[s.personId] = payouts[s.personId] || { personId: s.personId, name: (peopleById[s.personId] || {}).name || s.personId, hours: 0, sets: 0 };
          p.hours += h; p.sets++;
        }
      });
    }
    var fee = String(b.monthlyFee || '').split('|');
    if (fee.length === 2 && +fee[1]) {
      var feeDate = sets.length ? sets[0].date : month + '-01';
      lines.push(null);
      lines.push({ section: 'Additional services', date: feeDate, item: monthName(month) + ' ' + fee[0], qty: 1, price: +fee[1] });
    }
    lines.forEach(function (l) { if (l && !l.section && l === lines.filter(Boolean)[0]) l.section = 'Technical services'; });
    var total = lines.reduce(function (t, l) { return t + (l ? l.qty * l.price : 0); }, 0);
    var pr = +b.payoutRate || 0;
    var pays = Object.keys(payouts).map(function (k) { var p = payouts[k]; p.amount = p.hours * pr; p.superEstimate = Math.round(p.amount * 0.12 * 100) / 100; return p; });
    return { venue: b.venue, month: month, lines: lines, total: total, payouts: pays, payoutTotal: pays.reduce(function (t, p) { return t + p.amount; }, 0) };
  }

  /** Things to check before invoicing a venue's month. */
  function monthIssues(month, venue, shifts, peopleById, todayIso) {
    var out = [];
    (shifts || []).forEach(function (s) {
      if (s.venue !== venue || String(s.date).slice(0, 7) !== month || norm(s.status) === 'cancelled') return;
      var who = (peopleById[s.personId] || {}).name || '';
      var label = prettyDate(s.date) + ' ' + prettyTime(s.start) + '–' + prettyTime(s.end) + (who ? ' · ' + who : '');
      if (!s.personId) { if (s.date < todayIso) out.push({ id: s.id, kind: 'empty', text: label + ': nobody on this set — was it played?' }); return; }
      if (s.date >= todayIso) { out.push({ id: s.id, kind: 'future', text: label + ': hasn’t happened yet' }); return; }
      if (!s.actualEnd) out.push({ id: s.id, kind: 'no finish', text: label + ': no finish time — scheduled time will be used' });
      else if (s.endSource === 'auto') out.push({ id: s.id, kind: 'auto', text: label + ': nobody answered “finished at?” — scheduled time used' });
      if (norm(s.status) !== 'confirmed') out.push({ id: s.id, kind: 'unconfirmed', text: label + ': never confirmed — check they actually played' });
    });
    return out;
  }

  return {
    norm: norm, roleGroup: roleGroup, splitList: splitList, toMin: toMin, fmtMin: fmtMin, prettyTime: prettyTime,
    dayNum: dayNum, isoFromDayNum: isoFromDayNum, weekday: weekday, prettyDate: prettyDate,
    window: window_, hours: hours, overlaps: overlaps, indexBy: indexBy,
    blockReason: blockReason, availability: availability, conflicts: conflicts,
    reliability: reliability, noticeHours: noticeHours, stampMin: stampMin, availDeadline: availDeadline, punctuality: punctuality, expectedFor: expectedFor, recentMonths: recentMonths, vicHolidays: vicHolidays, nightInfo: nightInfo, phFlag: phFlag, nightFromTemplate: nightFromTemplate, invoiceLines: invoiceLines, monthIssues: monthIssues, billHours: billHours, money: money, invDate: invDate, monthName: monthName, easterSunday: easterSunday, rank: rank, autofill: autofill, generateMonth: generateMonth, hoursReport: hoursReport,
    FAULT_REASONS: ['dropped', 'no-show', 'late', 'unapproved swap', 'left early'],
    NO_FAULT_REASONS: ['venue change', 'venue cancelled', 'my call', 'approved swap', 'booking fix', 'cover arranged', 'new booking']
  };
})();

if (typeof module !== 'undefined') module.exports = RL;

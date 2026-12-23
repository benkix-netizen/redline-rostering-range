/* Demo backend: the same actions as the Apps Script API, run in the browser
 * on a copy of real December data (emails replaced). Nothing is saved and no
 * emails are sent. Used whenever config.js has no API address. */
var Demo = (function () {
  var D = JSON.parse(JSON.stringify(window.DEMO_DATA));
  var NOW = { date: '2026-12-01', time: '15:00', iso: '2026-12-01 15:00' };
  NOW.min = RL.dayNum(NOW.date) * 1440 + 15 * 60;
  var seq = 1000;
  var id = function (p) { return p + (++seq); };
  var by = function (k, v, list) { return list.filter(function (r) { return r[k] === v; })[0]; };
  var name = function (pid) { var p = by('id', pid, D.people); return p ? p.name : ''; };
  var sent = [];
  var HO = {};

  function log(o) {
    var isFault = RL.FAULT_REASONS.indexOf(RL.norm(o.reason)) >= 0;
    var s = o.shift;
    var row = { at: String(NOW.min), when: NOW.iso, shiftId: s ? s.id : '', date: s ? s.date : '', venue: s ? s.venue : '', slot: s ? (s.position + ' ' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end)) : '',
      fromId: o.fromId || '', from: name(o.fromId), toId: o.toId || '', to: name(o.toId), action: o.action, reason: o.reason || '', fault: isFault ? 'DJ' : '',
      faultPersonId: isFault ? (o.fromId || '') : '', noticeHours: s ? String(RL.noticeHours(s, NOW.min)) : '', note: o.note || '', by: o.by || 'admin' };
    D.log.push(row); return row;
  }
  function mail(to, what) { sent.push(to + ': ' + what); }
  function ctx() { return { people: D.people, access: D.access, venues: D.venues, events: D.events, shifts: D.shifts, avail: D.avail, log: D.log.map(function (l) { var c = Object.assign({}, l); c.at = +l.at; return c; }), nowLocalMin: NOW.min, threshold: 4,
      punctuality: RL.punctuality(D.people, D.avail, ['2026-12', '2027-01'], 25, NOW.min, RL.expectedFor(D.access, D.venues, 25)) }; }

  function assign(shiftId, pid, reason, note, notify) {
    var s = by('id', shiftId, D.shifts); if (!s) throw new Error('Slot not found');
    var from = s.personId || '';
    if (from === (pid || '')) return { shift: s, unchanged: true };
    var draft = !s.published;
    if (from && !reason && !draft) throw new Error('Pick a reason for the change');
    if (pid) {
      var block = RL.blockReason(by('id', pid, D.people), s, { access: D.access, eventsById: RL.indexBy(D.events, 'id') });
      if (block && !/^override/i.test(note || '')) throw new Error(name(pid) + ': ' + block + '. Add "override" to the note to book anyway.');
    }
    s.personId = pid || ''; s.status = pid ? 'assigned' : 'open'; s.confirmedAt = '';
    if (draft) return { shift: s, draft: true };
    if (from && pid && reason !== 'booking fix') s.notes = 'Covering for ' + name(from); else if (!pid) s.notes = '';
    var l = log({ shift: s, fromId: from, toId: pid, action: !from ? 'assign' : !pid ? 'remove' : 'replace', reason: reason || 'new booking', note: note });
    if (notify !== false) { if (pid) mail(name(pid), 'booking'); if (from) mail(name(from), 'removed'); }
    return { shift: s, log: l };
  }

  var A = {
    'admin.bootstrap': function () {
      var months = RL.recentMonths(NOW.date, 7).filter(function (m) { return m >= '2026-12'; });
      return { now: NOW, siteUrl: location.href.split('#')[0], threshold: 4, deadlineDay: 25, holidayOverrides: HO, punctualityMonths: months,
        punctuality: RL.punctuality(D.people.filter(function (p) { return p.id !== 'P001'; }), D.avail, months, 25, NOW.min, RL.expectedFor(D.access, D.venues, 25)), people: D.people, access: D.access, venues: D.venues, slots: D.slots, closures: D.closures,
        events: D.events, shifts: D.shifts, avail: D.avail, log: D.log, requests: D.requests.filter(function (r) { return r.status === 'open'; }) };
    },
    'admin.assign': function (b) { return assign(b.shiftId, b.personId, b.reason, b.note, b.notify); },
    'admin.saveShift': function (b) {
      var o = b.shift, s = o.id ? by('id', o.id, D.shifts) : null;
      if (!s) { s = Object.assign({ id: id('S'), personId: '', status: 'open', eventId: '', notes: '' }, o); D.shifts.push(s); log({ shift: s, action: 'add slot', reason: 'new booking' }); return { shift: s }; }
      var before = s.start + '–' + s.end; Object.assign(s, o); log({ shift: s, fromId: s.personId, toId: s.personId, action: 'edit', reason: o.reason || 'booking fix', note: 'was ' + before });
      return { shift: s };
    },
    'admin.cancelShift': function (b) { var s = by('id', b.shiftId, D.shifts); if (!b.reason && s.published) throw new Error('Pick a reason'); s.status = 'cancelled'; log({ shift: s, fromId: s.personId, action: 'cancel slot', reason: b.reason, note: b.note }); return { shift: s }; },
    'admin.generate': function (b) {
      var made = RL.generateMonth(b.venue, b.month, D.slots, D.shifts, function () { return id('S'); }, D.closures);
      D.shifts = D.shifts.concat(made); if (made.length) log({ action: 'generate month', reason: 'new booking', note: b.venue + ' ' + b.month + ': ' + made.length + ' empty slots' });
      return { added: made.length };
    },
    'admin.saveEvent': function (b) {
      var e = Object.assign({ id: id('E'), status: 'confirmed' }, b.event); D.events.push(e);
      (b.slots || []).forEach(function (sl) { var s = { id: id('S'), date: sl.date || e.date, venue: 'EVENTS', eventId: e.id, role: sl.role || 'DJ', position: sl.position || 'DJ', start: sl.start, end: sl.end, personId: '', status: 'open', notes: '' }; D.shifts.push(s); log({ shift: s, action: 'add slot', reason: 'new booking' }); });
      return { event: e };
    },
    'admin.publish': function (b) {
      var drafts = D.shifts.filter(function (s) { return !s.published && s.date.slice(0, 7) === b.month && (!b.venue || b.venue === 'all' || s.venue === b.venue) && s.status !== 'cancelled'; });
      var per = {}; drafts.forEach(function (s) { s.published = NOW.iso; if (s.personId) per[s.personId] = 1; });
      Object.keys(per).forEach(function (pid) { mail(name(pid), 'month sets'); });
      var open = drafts.filter(function (s) { return !s.personId; }).length;
      if (drafts.length) log({ action: 'publish', reason: 'new booking', note: b.month + ': ' + drafts.length + ' sets published, ' + Object.keys(per).length + ' people emailed' + (open ? ', ' + open + ' still open' : '') });
      return { published: drafts.length, emailed: Object.keys(per).length, open: open, people: Object.keys(per).map(name) };
    },
    'admin.autofill': function (b) {
      var ids = D.shifts.filter(function (s) { return !s.published && !s.personId && s.status !== 'cancelled' && s.date.slice(0, 7) === b.month && (!b.venue || b.venue === 'all' || s.venue === b.venue); }).map(function (s) { return s.id; });
      var c = ctx(); c.slots = D.slots;
      var res = RL.autofill(ids, c);
      res.picks.forEach(function (pk) { var s = by('id', pk.shiftId, D.shifts); s.personId = pk.personId; s.status = 'assigned'; });
      return { filled: res.picks.length, left: res.left.length, picks: res.picks, leftIds: res.left };
    },
    'admin.addNight': function (b) {
      var made = RL.nightFromTemplate(b.venue, b.date, b.like, D.slots, D.shifts, function () { return id('S'); });
      D.shifts = D.shifts.concat(made); D.closures = D.closures.filter(function (c) { return !(c.venue === b.venue && c.date === b.date); });
      return { added: made.length };
    },
    'admin.setAflFriday': function (b) { HO['afl' + b.year] = b.date; return { overrides: HO }; },
    'admin.monthEnd': function (b) {
      var P = RL.indexBy(D.people, 'id');
      return { month: b.month, venues: D.billing.map(function (bl) {
        return { venue: bl.venue, client: bl.client, preview: RL.invoiceLines(b.month, bl, D.shifts, D.slots, D.closures, P, HO),
          issues: RL.monthIssues(b.month, bl.venue, D.shifts, P, NOW.date),
          checked: D.monthChecks.some(function (c) { return c.month === b.month && c.venue === bl.venue && !c.personId; }),
          djConfirms: D.monthChecks.filter(function (c) { return c.month === b.month && c.venue === bl.venue && c.personId; }),
          invoice: D.invoices.filter(function (i) { return i.month === b.month && i.venue === bl.venue; })[0] || null };
      }) };
    },
    'admin.markChecked': function (b) { D.monthChecks = D.monthChecks.filter(function (c) { return !(c.month === b.month && c.venue === b.venue && !c.personId); }); if (b.on) D.monthChecks.push({ month: b.month, venue: b.venue, personId: '', status: 'checked' }); return {}; },
    'admin.askDjs': function (b) {
      var ids = {}; D.shifts.forEach(function (s) { if (s.venue === b.venue && s.date.slice(0, 7) === b.month && s.personId && s.personId !== 'P001') ids[s.personId] = 1; });
      Object.keys(ids).forEach(function (pid, i) { D.monthChecks.push({ month: b.month, venue: b.venue, personId: pid, status: i === 0 ? 'confirmed' : 'waiting', note: '' }); });
      return { sent: Object.keys(ids).length };
    },
    'admin.createInvoice': function (b) {
      if (!D.monthChecks.some(function (c) { return c.month === b.month && c.venue === b.venue && !c.personId; })) throw new Error('Tick “Checked” for ' + b.venue + ' first.');
      var bl = D.billing.filter(function (x) { return x.venue === b.venue; })[0];
      var pv = RL.invoiceLines(b.month, bl, D.shifts, D.slots, D.closures, RL.indexBy(D.people, 'id'), HO);
      var num = 'B0' + (264 + D.invoices.length);
      var inv = { id: id('I'), month: b.month, venue: b.venue, number: num, date: NOW.date, total: String(pv.total), payoutTotal: String(pv.payoutTotal), trackerLogged: '' };
      D.invoices.push(inv);
      return { invoice: inv, sheetUrl: '', pdfUrl: '' };
    },
    'admin.logTracker': function (b) { var inv = by('id', b.invoiceId, D.invoices); inv.trackerLogged = NOW.iso; inv.payoutTotal = String(b.payoutTotal != null ? b.payoutTotal : inv.payoutTotal); return { rows: +inv.payoutTotal ? 2 : 1 }; },
    'admin.closeNight': function (b) {
      if (b.to && b.to !== b.date) {
        if (b.to < b.date) throw new Error('The end date is before the start date');
        var all = [];
        for (var d = RL.dayNum(b.date); d <= RL.dayNum(b.to); d++) all = all.concat(A['admin.closeNight']({ venue: b.venue, date: RL.isoFromDayNum(d), note: b.note }).removedSets);
        return { removedSets: all, nights: RL.dayNum(b.to) - RL.dayNum(b.date) + 1 };
      }
      if (!b.venue || !b.date) throw new Error('Pick a venue and a date');
      if (!D.closures.some(function (c) { return c.venue === b.venue && c.date === b.date; })) D.closures.push({ venue: b.venue, date: b.date, note: b.note || 'Closed' });
      var removed = [];
      D.shifts.filter(function (s) { return s.venue === b.venue && s.date === b.date && s.status !== 'cancelled'; }).forEach(function (s) {
        if (s.personId) { removed.push(name(s.personId)); if (s.published) mail(name(s.personId), 'removed'); }
        s.status = 'cancelled'; if (s.published) log({ shift: s, fromId: s.personId, action: 'cancel slot', reason: 'venue cancelled', note: b.note || 'Venue closed' });
      });
      return { removedSets: removed };
    },
    'admin.reopenNight': function (b) { var to = b.to || b.date; D.closures = D.closures.filter(function (c) { return !(c.venue === b.venue && c.date >= b.date && c.date <= to); }); return {}; },
    'admin.cover': function (b) {
      var s = by('id', b.shiftId, D.shifts), from = s.personId;
      if (!s.published) throw new Error('This set is still a draft — publish it first, or just pick someone.');
      if (from) log({ shift: s, fromId: from, action: 'drop', reason: b.reason || 'dropped', note: b.note });
      s.personId = ''; s.status = 'cover'; s.notes = from ? 'Cover needed for ' + name(from) : 'Cover needed';
      var c = RL.rank(s, ctx()).good.filter(function (x) { return x.personId !== from && x.answer !== 'no'; });
      c.forEach(function (x) { mail(x.name, 'cover offer'); });
      D.requests.forEach(function (r) { if (r.shiftId === s.id && r.status === 'open') r.status = 'sent to cover'; });
      return { offered: c.map(function (x) { return x.name; }), emailed: c.length };
    },
    'admin.swapDecision': function (b) { var r = by('id', b.reqId, D.requests); r.status = b.approve ? 'approved' : 'declined'; if (b.approve && r.toId) assign(r.shiftId, r.toId, 'approved swap', r.note); return { msg: 'Swap ' + r.status }; },
    'admin.closeRequest': function (b) { var r = by('id', b.reqId, D.requests); if (r) r.status = 'handled'; return {}; },
    'admin.setEnd': function (b) { var s = by('id', b.shiftId, D.shifts); s.actualEnd = b.actualEnd; s.endSource = 'admin'; if (RL.toMin(b.actualEnd) !== RL.toMin(s.end)) log({ shift: s, fromId: s.personId, toId: s.personId, action: 'finish time', reason: 'booking fix', note: 'finished ' + b.actualEnd }); return { shift: s }; },
    'admin.savePerson': function (b) {
      var p = b.person.id ? by('id', b.person.id, D.people) : null;
      if (!p) { p = Object.assign({ id: id('P'), token: 'demo-' + seq, status: 'active' }, b.person); D.people.push(p); } else Object.assign(p, b.person);
      if (b.access) { D.access = D.access.filter(function (a) { return a.personId !== p.id; }).concat(b.access.map(function (a) { return Object.assign({ personId: p.id, allowed: 'yes', note: '' }, a); })); }
      return { person: p };
    },
    'admin.approve': function (b) { var p = by('id', b.personId, D.people); p.status = 'active'; if (b.access) A['admin.savePerson']({ person: { id: p.id }, access: b.access }); mail(p.name, 'welcome'); return { person: p }; },
    'admin.saveVenue': function (b) { var v = by('code', b.venue.code, D.venues); Object.assign(v, b.venue); if (!v.clientCode) v.clientCode = 'demo-' + v.code.toLowerCase(); return { venue: v }; },
    'admin.hours': function (b) { return { rows: RL.hoursReport(b.month, D.shifts, RL.indexBy(D.people, 'id'), HO) }; },
    'admin.sendLineup': function () { return { sent: 0 }; },
    'admin.nudge': function () { return { sent: 0 }; },
    'admin.mailTest': function () { return { sent: false }; },

    'me.get': function (b, p) {
      var mine = D.shifts.filter(function (s) { return s.published && s.personId === p.id && s.date >= '2026-11-30' && s.status !== 'cancelled'; });
      var nights = {}; mine.forEach(function (s) { nights[s.date + '|' + s.venue + '|' + s.eventId] = 1; });
      var team = D.shifts.filter(function (s) { return s.published && nights[s.date + '|' + s.venue + '|' + s.eventId]; }).map(function (s) { return Object.assign({}, s, { name: name(s.personId) }); });
      var acc = D.access.filter(function (a) { return a.personId === p.id && a.allowed !== 'no' && D.venues.some(function (v) { return v.code === a.venue && v.active !== 'no'; }); });
      var vs = {}; acc.forEach(function (a) { vs[a.venue] = 1; });
      return { person: p, shifts: mine, team: team, venues: D.venues.filter(function (v) { return vs[v.code]; }), access: acc,
        slots: D.slots.filter(function (s) { return vs[s.venue] && s.active !== 'no' && acc.some(function (a) { return a.venue === s.venue && RL.roleGroup(a.role) === RL.roleGroup(s.role); }); }),
        closures: D.closures, months: ['2026-12', '2027-01'], today: NOW.date, holidayOverrides: HO, deadlines: ['2026-11-25', '2026-12-25'],
        punctuality: RL.punctuality([p], D.avail, ['2026-12', '2027-01'], 25, NOW.min, RL.expectedFor(D.access, D.venues, 25))[p.id],
        answers: D.avail.filter(function (a) { return a.personId === p.id; }), events: D.events,
        eventSlots: D.shifts.filter(function (s) { return s.venue === 'EVENTS' && !s.personId && s.status !== 'cancelled'; }),
        requests: D.requests.filter(function (r) { return r.fromId === p.id && r.status === 'open'; }),
        people: D.people.filter(function (x) { return x.status === 'active' && x.id !== p.id; }).map(function (x) { return { id: x.id, name: x.name, roles: x.roles }; }) };
    },
    'me.availability': function (b, p) {
      var rows = (b.answers || []).filter(function (x) { return ['yes', 'maybe', 'no'].indexOf(x.answer) >= 0; })
        .map(function (x) { return Object.assign({ at: NOW.iso, personId: p.id, role: 'DJ', note: '' }, x); });
      D.avail = D.avail.concat(rows); return { saved: rows.length, emailed: rows.length > 0 };
    },
    'me.confirm': function (b, p) { var s = by('id', b.shiftId, D.shifts); s.status = 'confirmed'; s.confirmedAt = NOW.iso; return { msg: 'Confirmed' }; },
    'me.drop': function (b, p) { var r = { id: id('R'), type: 'drop', shiftId: b.shiftId, fromId: p.id, toId: '', status: 'open', reason: 'dropped', createdAt: NOW.iso, note: b.note || '' }; D.requests.push(r); return { request: r }; },
    'me.swap': function (b, p) { var r = { id: id('R'), type: 'swap', shiftId: b.shiftId, fromId: p.id, toId: b.toId || '', status: 'open', reason: '', createdAt: NOW.iso, note: b.note || '' }; D.requests.push(r); return { request: r }; },
    'me.checkout': function (b, p) { var s = by('id', b.shiftId, D.shifts); s.actualEnd = b.end; s.endSource = 'confirmed'; return { shift: s }; },
    'me.profile': function (b, p) { ['realName', 'email', 'phone', 'instagram', 'genres'].forEach(function (k) { if (b.profile[k] != null) p[k] = b.profile[k]; }); return { person: p }; },

    'join': function (b) {
      var pr = b.profile || {}; if (!pr.name || !pr.email) throw new Error('Add your DJ name and email');
      D.people.push({ id: id('P'), name: pr.name, realName: pr.realName || '', email: pr.email, instagram: pr.instagram || '', roles: (pr.roles || ['DJ']).join(', '), status: 'pending', genres: pr.genres || '', notes: 'Wants: ' + (pr.venues || []).join(', '), token: 'demo-' + seq });
      return { pending: true };
    },
    'public.roster': function (b) {
      return { venues: D.venues.map(function (v) { return { code: v.code, name: v.name }; }),
        lineup: D.shifts.filter(function (s) { return s.published && s.personId && s.status !== 'cancelled' && s.date >= NOW.date && (!b.venue || s.venue === b.venue); })
          .map(function (s) { var e = by('id', s.eventId, D.events); return Object.assign({}, s, { name: name(s.personId), event: e ? e.name : '', location: e ? e.location : '' }); }) };
    },
    'client.get': function (b) {
      var v = D.venues.filter(function (x) { return x.clientCode === b.code; })[0]; if (!v) throw new Error('This link is not valid');
      return { venue: v, lineup: D.shifts.filter(function (s) { return s.published && s.venue === v.code && s.date >= NOW.date && s.status !== 'cancelled'; }).map(function (s) { return Object.assign({}, s, { name: name(s.personId), confirmed: s.status === 'confirmed' }); }) };
    },
    'client.request': function () { return { sent: true }; }
  };

  function handle(action, body) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          var fn = A[action]; if (!fn) throw new Error('Not in the demo: ' + action);
          var p = null;
          if (action.indexOf('me.') === 0) { p = by('token', body.t, D.people); if (!p) throw new Error('This link is no longer valid'); }
          if (action.indexOf('admin.') === 0 && !body.key) throw new Error('Not signed in');
          resolve(JSON.parse(JSON.stringify(Object.assign({ ok: true }, fn(body, p)))));
        } catch (e) { reject(e); }
      }, 120);
    });
  }
  return { handle: handle, sent: sent };
})();

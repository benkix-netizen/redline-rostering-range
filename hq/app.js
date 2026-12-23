/* REDLINE Roster — website. Routes:
 *   #/            public lineup         #/join         DJ sign-up
 *   #/me?t=...    a DJ's own page       #/client?c=... venue manager view
 *   #/desk?k=...  Buttons' booking desk (#/desk/events, /people, /log, /hours, /setup)
 */
(function () {
  'use strict';
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var app = $('#app');
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var store = {
    get: function (k) { try { return localStorage.getItem('rl.' + k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('rl.' + k, v); } catch (e) { /* private mode */ } }
  };
  var DEMO = !window.RL_API;

  function api(action, body) {
    body = Object.assign({ action: action }, body || {});
    if (DEMO) return Demo.handle(action, body);
    return fetch(window.RL_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'Something went wrong'); return j; });
  }

  function toast(msg, err) {
    var t = document.createElement('div'); t.className = 'toast' + (err ? ' err' : ''); t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, err ? 5200 : 2600);
  }
  function fail(e) { toast(e.message || String(e), true); }

  function parseHash() {
    var h = location.hash.replace(/^#/, '') || '/';
    var q = {}, i = h.indexOf('?');
    if (i >= 0) { h.slice(i + 1).split('&').forEach(function (kv) { var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); }); h = h.slice(0, i); }
    return { path: h.split('/').filter(Boolean), q: q };
  }

  function shell(sub, tabs, body) {
    app.innerHTML = '<header class="top"><div class="top-in"><div class="brand"><b>REDLINE</b><span>' + esc(sub) + '</span>' +
      (DEMO ? '<span class="demo">Preview with December data — nothing is saved or emailed</span>' : '') + '</div>' +
      (tabs ? '<nav class="tabs" aria-label="Sections">' + tabs + '</nav>' : '') + '</div></header><main id="main">' + (body || '') + '</main>' +
      (DEMO ? '<nav class="demo-nav" aria-label="Preview pages"><span>Preview as</span><a href="#/desk">You (desk)</a><a href="#/me?t=demo-mu">A DJ (Mu)</a><a href="#/join">New DJ sign-up</a><a href="#/client?c=demo-lkf">Venue client</a><a href="#/">Public</a></nav>' : '');
    return $('#main');
  }

  // ---------------------------------------------------------------- sheet (modal)
  function openSheet(html, onMount) {
    closeSheet();
    var scrim = document.createElement('div'); scrim.className = 'scrim'; scrim.onclick = closeSheet;
    var sh = document.createElement('div'); sh.className = 'sheet'; sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true');
    sh.innerHTML = html + '<div class="row" style="margin-top:16px"><button class="btn ghost" data-close>Close</button></div>';
    document.body.append(scrim, sh);
    sh.querySelector('[data-close]').onclick = closeSheet;
    document.addEventListener('keydown', escClose);
    var f = sh.querySelector('button, input, select'); if (f) f.focus();
    if (onMount) onMount(sh);
    return sh;
  }
  function escClose(e) { if (e.key === 'Escape') closeSheet(); }
  function closeSheet() { document.querySelectorAll('.scrim,.sheet').forEach(function (n) { n.remove(); }); document.removeEventListener('keydown', escClose); }

  var HO = function () { return (D && D.holidayOverrides) || (ME && ME.holidayOverrides) || {}; };
  function holPill(iso) {
    var n = RL.nightInfo(iso, HO()); if (!n) return '';
    return '<span class="hol' + (n.kind === 'holiday' ? ' ph' : '') + '">' + esc(n.label) + '</span>';
  }
  var dayLabel = function (iso) { var p = RL.prettyDate(iso).split(' '); return { wd: RL.weekday(iso), d: p[1] + ' ' + p[2] }; };
  var timeRange = function (s) { return RL.prettyTime(s.start) + '–' + RL.prettyTime(s.end); };
  var monthName = function (m) { return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleString('en-AU', { month: 'long', year: 'numeric', timeZone: 'UTC' }); };
  var addMonths = function (m, n) { var d = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); };
  var mondayOf = function (iso) { var n = RL.dayNum(iso), wd = new Date(n * 864e5).getUTCDay(); return RL.isoFromDayNum(n - ((wd + 6) % 7)); };
  function copy(text) {
    var shown = function () { openSheet('<h2>Copy this link</h2><input class="in" readonly value="' + esc(text) + '" onfocus="this.select()">'); };
    try { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast('Link copied'); }, shown); } catch (e) { shown(); }
  }
  function siteBase() { return location.href.split('#')[0]; }

  // ================================================================ DESK
  var D = null, deskKey = null, deskWeek = null, deskVenue = 'all';

  function desk(route) {
    if (route.q.k) { store.set('key', route.q.k); history.replaceState(null, '', '#/desk' + (route.path[1] ? '/' + route.path[1] : '')); }
    deskKey = store.get('key') || (DEMO ? 'demo' : '');
    if (!deskKey) {
      var m = shell('Booking desk', '', '<div class="card stack" style="max-width:460px"><h2>Sign in</h2><p class="muted">Open the desk link from your setup email, or paste your desk key.</p><input class="in" id="k" placeholder="Desk key" autocomplete="off"><button class="btn go" id="go">Open the desk</button></div>');
      $('#go', m).onclick = function () { store.set('key', $('#k').value.trim()); route_(); };
      return;
    }
    var tab = route.path[1] || 'roster';
    var tabs = [['roster', 'Roster'], ['events', 'Events'], ['people', 'People'], ['log', 'Changes'], ['month', 'Month end'], ['hours', 'Hours'], ['setup', 'Setup']]
      .map(function (t) { return '<a href="#/desk/' + (t[0] === 'roster' ? '' : t[0]) + '"' + (t[0] === tab ? ' aria-current="page"' : '') + '>' + t[1] + '</a>'; }).join('');
    var main = shell('Booking desk', tabs, '<p class="muted">Loading the roster…</p>');
    var go = function () {
      ({ roster: deskRoster, events: deskEvents, people: deskPeople, log: deskLog, month: deskMonth, hours: deskHours, setup: deskSetup }[tab] || deskRoster)(main);
    };
    if (D) return go();
    api('admin.bootstrap', { key: deskKey }).then(function (r) { D = r; go(); }).catch(function (e) {
      main.innerHTML = '<div class="banner">' + esc(e.message) + '</div><button class="btn" id="out">Use a different key</button>';
      $('#out').onclick = function () { store.set('key', ''); route_(); };
    });
  }
  function reload() { return api('admin.bootstrap', { key: deskKey }).then(function (r) { D = r; route_(); }); }
  function adm(action, body) { return api(action, Object.assign({ key: deskKey }, body)); }

  function rctx() { return { people: D.people, access: D.access, avail: D.avail, shifts: D.shifts, log: D.log.map(function (l) { var c = Object.assign({}, l); c.at = +l.at; return c; }), venues: D.venues, events: D.events, nowLocalMin: D.now.min, threshold: D.threshold, punctuality: D.punctuality }; }
  var pname = function (id) { var p = D.people.filter(function (x) { return x.id === id; })[0]; return p ? p.name : ''; };
  var venueName = function (code) { var v = D.venues.filter(function (x) { return x.code === code; })[0]; return v ? v.name : code; };

  // ---------------------------------------------------------------- roster tab
  function deskRoster(main) {
    deskWeek = deskWeek || mondayOf(D.now.date);
    var days = []; for (var i = 0; i < 7; i++) days.push(RL.isoFromDayNum(RL.dayNum(deskWeek) + i));
    var venues = D.venues.filter(function (v) { return v.active !== 'no'; });
    var vchips = '<button class="chip" data-v="all" aria-pressed="' + (deskVenue === 'all') + '">All</button>' +
      venues.map(function (v) { return '<button class="chip" data-v="' + esc(v.code) + '" aria-pressed="' + (deskVenue === v.code) + '">' + esc(v.code === 'EVENTS' ? 'Events' : v.code) + '</button>'; }).join('');
    var reqs = (D.requests || []).map(function (r) {
      var s = D.shifts.filter(function (x) { return x.id === r.shiftId; })[0]; if (!s) return '';
      var what = r.type === 'drop' ? "can't make it" : r.type === 'swap' ? 'wants to swap out' + (r.toId ? ' (suggests ' + esc(pname(r.toId)) + ')' : '') : r.type;
      return '<div class="banner row spread"><div><b>' + esc(pname(r.fromId)) + '</b> ' + what + ': ' + esc(RL.prettyDate(s.date)) + ' · ' + esc(s.venue) + ' ' + esc(timeRange(s)) + (r.note ? '<br><span class="muted small">“' + esc(r.note) + '”</span>' : '') + '</div>' +
        '<div class="row">' + (r.type === 'swap' ? '<button class="btn sm ok" data-swap="' + r.id + '" data-ok="1">Approve</button><button class="btn sm" data-swap="' + r.id + '">Decline</button>' : '') +
        '<button class="btn sm go" data-open="' + s.id + '" data-req="' + r.id + '">Sort it</button></div></div>';
    }).join('');
    var month = deskWeek.slice(0, 7);
    var body = reqs + '<div class="week-bar"><h2>' + esc(RL.prettyDate(days[0])) + ' – ' + esc(RL.prettyDate(days[6])) + '</h2>' +
      '<button class="btn sm" data-wk="-7" aria-label="Previous week">‹ Prev</button><button class="btn sm" data-wk="0">This week</button><button class="btn sm" data-wk="7" aria-label="Next week">Next ›</button></div>' +
      draftBanner(days) + longWeekendBanner() +
      '<div class="row spread" style="margin-bottom:6px"><div class="chips">' + vchips + '</div><div class="row"><button class="btn sm" id="closeN">Mark a night closed</button><button class="btn sm" id="gen">Create a month from the template</button><button class="btn sm" id="auto">Auto-fill a draft month</button></div></div>';
    var any = false;
    days.forEach(function (iso) {
      var lanes = [];
      venues.forEach(function (v) {
        if (deskVenue !== 'all' && deskVenue !== v.code) return;
        var sets = D.shifts.filter(function (s) { return s.date === iso && s.venue === v.code; });
        var closed = D.closures.filter(function (c) { return c.venue === v.code && c.date === iso; })[0];
        if (v.code === 'EVENTS') {
          var evs = {}; sets.forEach(function (s) { (evs[s.eventId] = evs[s.eventId] || []).push(s); });
          Object.keys(evs).forEach(function (eid) { var e = D.events.filter(function (x) { return x.id === eid; })[0] || {}; lanes.push(lane(e.name || 'Event', e.location || '', evs[eid])); });
          return;
        }
        if (closed && !sets.filter(function (x) { return x.status !== 'cancelled'; }).length) { lanes.push('<div class="lane"><div class="lane-name">' + esc(v.name) + '<button class="btn sm ghost" data-reopen="' + esc(v.code + '|' + iso) + '">Reopen</button></div><div class="closed">Closed' + (closed.note && !/^closed$/i.test(closed.note) ? ' · ' + esc(closed.note) : '') + '</div></div>'); return; }
        if (sets.length) lanes.push(lane(v.name, v.area, sets));
      });
      if (!lanes.length) return;
      any = true;
      var dl = dayLabel(iso);
      body += '<section class="night" aria-label="' + esc(RL.prettyDate(iso)) + '"><div class="night-head"><span class="d">' + esc(dl.d) + '</span><span class="wd">' + esc(dl.wd) + '</span>' + holPill(iso) + '</div><div class="lanes">' + lanes.join('') + '</div></section>';
    });
    if (!any) body += '<div class="empty">Nothing rostered this week. Use “Fill from the weekly template” to create the empty sets, or add an event.</div>';
    main.innerHTML = body;

    main.querySelectorAll('[data-wk]').forEach(function (b) { b.onclick = function () { var n = +b.dataset.wk; deskWeek = n ? RL.isoFromDayNum(RL.dayNum(deskWeek) + n) : mondayOf(D.now.date); deskRoster(main); }; });
    main.querySelectorAll('[data-v]').forEach(function (b) { b.onclick = function () { deskVenue = b.dataset.v; deskRoster(main); }; });
    main.querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { slotSheet(b.dataset.open, b.dataset.req); }; });
    main.querySelectorAll('[data-swap]').forEach(function (b) { b.onclick = function () { adm('admin.swapDecision', { reqId: b.dataset.swap, approve: !!b.dataset.ok }).then(function (r) { toast(r.msg || 'Done'); return reload(); }).catch(fail); }; });
    $('#gen', main).onclick = generateSheet;
    $('#auto', main).onclick = function () { autofillSheet(); };
    $('#closeN', main).onclick = function () { closeSheetFor(); };
    main.querySelectorAll('[data-addnight]').forEach(function (b) { b.onclick = function () { var x = b.dataset.addnight.split('|'); adm('admin.addNight', { venue: x[0], date: x[1], like: x[2] }).then(function (r) { toast(r.added + ' draft sets added for ' + RL.prettyDate(x[1])); deskWeek = mondayOf(x[1]); return reload(); }).catch(fail); }; });
    main.querySelectorAll('[data-dismiss]').forEach(function (b) { b.onclick = function () { var cur = store.get('dismissedNights') || ''; store.set('dismissedNights', cur + ',' + b.dataset.dismiss); deskRoster(main); }; });
    main.querySelectorAll('[data-reopen]').forEach(function (b) { b.onclick = function () { var x = b.dataset.reopen.split('|'); adm('admin.reopenNight', { venue: x[0], date: x[1] }).then(function () { toast('Reopened — create the month from the template again to add its sets back'); return reload(); }).catch(fail); }; });
    main.querySelectorAll('[data-pub]').forEach(function (b) { b.onclick = function () { publishSheet(b.dataset.pub); }; });
    main.querySelectorAll('[data-autofill]').forEach(function (b) { b.onclick = function () { autofillSheet(b.dataset.autofill); }; });
  }

  /** Big nights coming up (next 90 days) where a venue has nothing booked and isn't marked closed. */
  function bigNights() {
    var out = [], venues = D.venues.filter(function (v) { return v.code !== 'EVENTS' && v.active !== 'no'; });
    var dismissed = (store.get('dismissedNights') || '').split(',');
    for (var d = RL.dayNum(D.now.date); d <= RL.dayNum(D.now.date) + 90; d++) {
      var iso = RL.isoFromDayNum(d), n = RL.nightInfo(iso, HO());
      if (!n || n.kind !== 'eve') continue;
      venues.forEach(function (v) {
        if (dismissed.indexOf(v.code + '|' + iso) >= 0) return;
        if (D.shifts.some(function (s) { return s.venue === v.code && s.date === iso && s.status !== 'cancelled'; })) return;
        if (D.closures.some(function (c) { return c.venue === v.code && c.date === iso; })) return;
        var tmplDays = {}; D.slots.forEach(function (t) { if (t.venue === v.code && t.active !== 'no') tmplDays[t.weekday] = 1; });
        if (tmplDays[RL.weekday(iso)]) return; // a regular night — it'll be created with the month
        out.push({ venue: v, iso: iso, info: n, like: tmplDays.Saturday ? 'Saturday' : Object.keys(tmplDays)[0] });
      });
    }
    return out;
  }
  function longWeekendBanner() {
    var b = bigNights(); if (!b.length) return '';
    return '<details class="card" style="margin-bottom:14px"><summary class="row spread"><b>' + b.length + ' big night' + (b.length > 1 ? 's' : '') + ' coming up that ' + (b.length > 1 ? 'aren’t' : 'isn’t') + ' on the roster</b><span class="small muted">Next: ' + esc(RL.prettyDate(b[0].iso)) + ' · ' + esc(b[0].info.label) + ' ▾</span></summary><p class="small muted" style="margin-top:8px">Public holiday eves and long weekends on nights a venue doesn’t usually open. Add the sets (copied from that venue’s usual Saturday times, as a draft) or dismiss.</p><ul class="list">' +
      b.slice(0, 8).map(function (x) {
        var k = x.venue.code + '|' + x.iso;
        return '<li class="row spread"><span><b>' + esc(RL.prettyDate(x.iso)) + '</b> · ' + esc(x.venue.name) + ' <span class="hol">' + esc(x.info.label) + '</span></span><span class="row"><button class="btn sm" data-addnight="' + esc(k + '|' + x.like) + '">Add ' + esc(x.like) + ' sets</button><button class="btn sm ghost" data-dismiss="' + esc(k) + '">Not opening</button></span></li>';
      }).join('') + '</ul></details>';
  }

  /** Months with unpublished sets, in or after the week being viewed. */
  function draftMonths() {
    var m = {};
    D.shifts.forEach(function (s) { if (!s.published && s.status !== 'cancelled') { var k = s.date.slice(0, 7); m[k] = m[k] || { total: 0, open: 0 }; m[k].total++; if (!s.personId) m[k].open++; } });
    return m;
  }
  function draftBanner() {
    var m = draftMonths();
    return Object.keys(m).sort().map(function (k) {
      return '<div class="banner row spread" style="border-left-color:var(--amber);background:rgba(255,181,71,.1)"><div><b>' + esc(monthName(k)) + ' is a draft</b> — ' + m[k].total + ' sets, ' + m[k].open + ' still open. DJs can’t see it and nobody is emailed until you publish.</div>' +
        '<div class="row">' + (m[k].open ? '<button class="btn sm" data-autofill="' + k + '">Auto-fill</button>' : '') + '<button class="btn sm go" data-pub="' + k + '">Publish ' + esc(monthName(k).split(' ')[0]) + '</button></div></div>';
    }).join('');
  }

  function closeSheetFor(venue, date) {
    var venues = D.venues.filter(function (v) { return v.code !== 'EVENTS' && v.active !== 'no'; });
    var upcoming = closureRuns(D.closures.filter(function (c) { return c.date >= D.now.date; }));
    openSheet('<h2>Mark a night closed</h2><p class="muted">Public holidays, private functions, refurbs. Closed nights are skipped when you create a month, and DJs aren’t asked for availability for them. If sets are already on that night they’re removed; DJs on a published set are emailed, and it never counts against them.</p>' +
      '<div class="grid3" style="margin-top:12px"><label class="f">Venue<select id="cv">' + venues.map(function (v) { return '<option value="' + esc(v.code) + '"' + (v.code === venue ? ' selected' : '') + '>' + esc(v.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">From<input id="cd" type="date" value="' + esc(date || '') + '"></label><label class="f">To (for a run of nights)<input id="ct" type="date"></label></div>' +
      '<label class="f" style="margin-top:10px">Why (optional)<input id="cn" placeholder="e.g. Christmas break"></label>' +
      '<div id="cwarn"></div><button class="btn go" id="cgo" style="margin-top:12px">Mark closed</button>' +
      holidayShortcuts(venues) +
      (upcoming.length ? '<h3 style="margin-top:20px">Coming up</h3><ul class="list">' + upcoming.map(function (c) { return '<li class="row spread"><span>' + esc(RL.prettyDate(c.from)) + (c.to !== c.from ? ' – ' + esc(RL.prettyDate(c.to)) + ' <span class="muted">(' + c.n + ' nights)</span>' : '') + ' · ' + esc(venueNameOf(c.venue)) + (c.note && !/^closed$/i.test(c.note) ? ' <span class="muted">· ' + esc(c.note) + '</span>' : '') + '</span><button class="btn sm" data-ro="' + esc(c.venue + '|' + c.from + '|' + c.to) + '">Reopen</button></li>'; }).join('') + '</ul>' : ''), function (sh) {
      var warn = function () {
        var v = $('#cv', sh).value, d = $('#cd', sh).value, t = $('#ct', sh).value || d;
        if (t < d) { $('#cwarn', sh).innerHTML = '<div class="banner" style="margin-top:12px">The “To” date is before the “From” date.</div>'; return; }
        var nights = d ? RL.dayNum(t) - RL.dayNum(d) + 1 : 0;
        $('#cgo', sh).textContent = nights > 1 ? 'Close ' + nights + ' nights' : 'Mark closed';
        var on = D.shifts.filter(function (x) { return x.venue === v && x.date >= d && x.date <= t && x.status !== 'cancelled'; });
        var named = on.filter(function (x) { return x.personId; }).map(function (x) { return pname(x.personId) + (x.published ? '' : ' (draft)'); });
        var uniq = named.filter(function (n, i) { return named.indexOf(n) === i; });
        $('#cwarn', sh).innerHTML = on.length ? '<div class="banner" style="margin-top:12px">' + on.length + ' set' + (on.length > 1 ? 's are' : ' is') + ' already booked ' + (nights > 1 ? 'in those dates' : 'that night') + (uniq.length ? ': ' + esc(uniq.join(', ')) + '. They’ll be taken off and told.' : '. They’ll be removed.') + '</div>' : '';
      };
      $('#cv', sh).onchange = warn; $('#cd', sh).oninput = warn; $('#ct', sh).oninput = warn; warn();
      $('#cgo', sh).onclick = function () {
        var to = $('#ct', sh).value;
        adm('admin.closeNight', { venue: $('#cv', sh).value, date: $('#cd', sh).value, to: to && to !== $('#cd', sh).value ? to : '', note: $('#cn', sh).value.trim() }).then(function (r) {
          var who = r.removedSets.filter(function (n, i) { return r.removedSets.indexOf(n) === i; });
          closeSheet(); toast((r.nights > 1 ? r.nights + ' nights closed' : 'Marked closed') + (who.length ? ' — ' + who.join(', ') + ' taken off' : '')); return reload();
        }).catch(fail);
      };
      sh.querySelectorAll('[data-qc]').forEach(function (b) { b.onclick = function () { var x = b.dataset.qc.split('|'); adm('admin.closeNight', { venue: x[0], date: x[1], note: x[2] }).then(function (r) { closeSheet(); toast(x[0] + ' closed ' + RL.prettyDate(x[1]) + (r.removedSets.length ? ' — ' + r.removedSets.join(', ') + ' taken off' : '')); return reload(); }).catch(fail); }; });
      sh.querySelectorAll('[data-ro]').forEach(function (b) { b.onclick = function () { var x = b.dataset.ro.split('|'); adm('admin.reopenNight', { venue: x[0], date: x[1], to: x[2] !== x[1] ? x[2] : '' }).then(function () { closeSheet(); toast('Reopened — create the month from the template again to add its sets back'); return reload(); }).catch(fail); }; });
    });
  }
  function holidayShortcuts(venues) {
    var y = +D.now.date.slice(0, 4), list = RL.vicHolidays(y, HO()).concat(RL.vicHolidays(y + 1, HO()))
      .filter(function (h) { return h.date >= D.now.date && RL.dayNum(h.date) <= RL.dayNum(D.now.date) + 180; });
    var tmpl = {}; D.slots.forEach(function (t) { if (t.active !== 'no') tmpl[t.venue + '|' + t.weekday] = 1; });
    var rows = list.map(function (h) {
      var open = venues.filter(function (v) { return tmpl[v.code + '|' + RL.weekday(h.date)] && !D.closures.some(function (c) { return c.venue === v.code && c.date === h.date; }); });
      if (!open.length) return '';
      return '<li class="row spread"><span>' + esc(RL.prettyDate(h.date)) + ' · ' + esc(h.name) + (h.expected ? ' <span class="small muted">(expected)</span>' : '') + '</span><span class="row">' +
        open.map(function (v) { return '<button class="btn sm" data-qc="' + esc(v.code + '|' + h.date + '|' + h.name) + '">Close ' + esc(v.code) + '</button>'; }).join('') + '</span></li>';
    }).join('');
    return rows ? '<h3 style="margin-top:20px">Public holidays on your regular nights</h3><p class="small muted">Next 6 months, Victoria. Close any your venues won’t open.</p><ul class="list">' + rows + '</ul>' : '';
  }
  /** Consecutive closed dates per venue → runs like "Thu 24 Dec – Wed 6 Jan". */
  function closureRuns(list) {
    var runs = [];
    list.slice().sort(function (a, b) { return a.venue < b.venue ? -1 : a.venue > b.venue ? 1 : a.date < b.date ? -1 : 1; }).forEach(function (c) {
      var last = runs[runs.length - 1];
      if (last && last.venue === c.venue && RL.dayNum(c.date) === RL.dayNum(last.to) + 1) { last.to = c.date; last.n++; }
      else runs.push({ venue: c.venue, from: c.date, to: c.date, n: 1, note: c.note });
    });
    return runs.sort(function (a, b) { return a.from < b.from ? -1 : 1; });
  }
  function venueNameOf(code) { var v = D.venues.filter(function (x) { return x.code === code; })[0]; return v ? v.name : code; }

  function autofillSheet(month) {
    var dm = draftMonths(), months = Object.keys(dm).sort();
    if (!months.length) return toast('No draft months — create one from the template first', true);
    month = month || months[0];
    var venues = D.venues.filter(function (v) { return v.active !== 'no'; });
    openSheet('<h2>Auto-fill a draft</h2>' + (DEMO ? '<p class="small warn">Preview: the January answers here are made up so you can see it work.</p>' : '') + '<p class="muted">Fills the open draft sets in time order using the same rules as the picker: people who said yes (then maybe), an even spread of sets, reliability, on-time availability first, no clashes or tight travel. LKF’s Thursday double stays with one DJ. Sets nobody is free for stay open for you. Nothing is sent.</p>' +
      '<div class="grid2" style="margin-top:12px"><label class="f">Month<select id="am">' + months.map(function (m) { return '<option value="' + m + '"' + (m === month ? ' selected' : '') + '>' + esc(monthName(m)) + ' (' + dm[m].open + ' open)</option>'; }).join('') + '</select></label>' +
      '<label class="f">Venue<select id="av"><option value="all">All venues</option>' + venues.map(function (v) { return '<option value="' + esc(v.code) + '">' + esc(v.name) + '</option>'; }).join('') + '</select></label></div>' +
      '<button class="btn go" id="ago" style="margin-top:14px">Auto-fill</button><div id="ares"></div>', function (sh) {
      $('#ago', sh).onclick = function () {
        var m = $('#am', sh).value;
        adm('admin.autofill', { month: m, venue: $('#av', sh).value }).then(function (r) {
          var counts = {}; r.picks.forEach(function (p) { counts[p.name] = (counts[p.name] || 0) + 1; });
          $('#ares', sh).innerHTML = '<div class="card" style="margin-top:14px"><p><b>Filled ' + r.filled + ' set' + (r.filled === 1 ? '' : 's') + '</b>' + (r.left ? ', ' + r.left + ' left open (nobody free said yes or maybe)' : '') + '.</p>' +
            (r.filled ? '<p class="small muted">' + Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).map(function (n) { return esc(n) + ' ' + counts[n]; }).join(' · ') + '</p>' : '') +
            '<p class="small muted">Still a draft. Check it over on the roster, change anything by tapping a set, then publish.</p></div>';
          return api('admin.bootstrap', { key: deskKey }).then(function (b) { D = b; deskWeek = mondayOf(m + '-01'); });
        }).then(function () { $('#ago', sh).textContent = 'Close and review'; $('#ago', sh).onclick = function () { closeSheet(); route_(); }; }).catch(fail);
      };
    });
  }

  function publishSheet(month) {
    var sets = D.shifts.filter(function (s) { return !s.published && s.status !== 'cancelled' && s.date.slice(0, 7) === month; });
    var per = {}; sets.forEach(function (s) { if (s.personId) per[s.personId] = (per[s.personId] || 0) + 1; });
    var open = sets.filter(function (s) { return !s.personId; }).length;
    var noEmail = Object.keys(per).filter(function (id) { var p = D.people.filter(function (x) { return x.id === id; })[0]; return p && !p.email; }).map(pname);
    openSheet('<h2>Publish ' + esc(monthName(month)) + '</h2><p>' + sets.length + ' sets go live. Each DJ gets <b>one email</b> listing all their sets with a single “Confirm all” button.</p>' +
      '<ul class="list card" style="margin-top:10px">' + Object.keys(per).sort(function (a, b) { return pname(a) < pname(b) ? -1 : 1; }).map(function (id) { return '<li class="row spread"><span>' + esc(pname(id)) + '</span><span class="muted">' + per[id] + ' set' + (per[id] > 1 ? 's' : '') + '</span></li>'; }).join('') + '</ul>' +
      (open ? '<div class="banner" style="margin-top:12px">' + open + ' set' + (open > 1 ? 's are' : ' is') + ' still open. They’ll be published as open — you can fill them afterwards or send cover requests.</div>' : '') +
      (noEmail.length ? '<p class="warn small">No email on file, so they won’t be told: ' + esc(noEmail.join(', ')) + '.</p>' : '') +
      '<p class="small muted">After publishing, changes to these sets need a reason and email the people affected, like now.</p>' +
      '<button class="btn go" id="pgo" style="margin-top:12px">Publish and email ' + Object.keys(per).length + ' people</button>', function (sh) {
      $('#pgo', sh).onclick = function () {
        adm('admin.publish', { month: month, venue: 'all' }).then(function (r) { closeSheet(); toast(monthName(month) + ' published — ' + r.emailed + ' people emailed'); return reload(); }).catch(fail);
      };
    });
  }

  function lane(title, sub, sets) {
    sets = sets.slice().sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; });
    var ctx = rctx(), vby = RL.indexBy(D.venues, 'code'), eby = RL.indexBy(D.events, 'id');
    return '<div class="lane"><div class="lane-name">' + esc(title) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div><div class="strip">' +
      sets.map(function (s) {
        var h = Math.max(1, Math.min(3, RL.hours(s) / 1.5));
        var who = s.personId ? pname(s.personId) : s.status === 'cover' ? 'Needs cover' : 'Open';
        var flags = [];
        if (s.personId) {
          var cf = RL.conflicts(s.personId, s, ctx.shifts, vby, eby);
          if (cf.some(function (c) { return c.type === 'clash'; })) flags.push('<span class="bad">double booked</span>');
          if (cf.some(function (c) { return c.type === 'travel'; })) flags.push('<span class="warn">tight travel</span>');
          var rel = RL.reliability(s.personId, ctx.log, ctx.nowLocalMin);
          if (rel.score >= D.threshold) flags.push('<span class="warn">reliability ' + rel.score + '</span>');
        }
        var st = s.status === 'confirmed' ? '<span class="good">✓ confirmed</span>' : s.status === 'assigned' ? 'not confirmed' : s.status === 'cover' ? '' : s.status === 'cancelled' ? 'cancelled' : '';
        if (s.actualEnd) st += (st ? '<br>' : '') + 'finished ' + esc(RL.prettyTime(s.actualEnd));
        if (!s.published) st = '<span class="pill amber">draft</span>' + (s.personId ? '' : '');
        return '<button class="set ' + esc(s.status) + (s.published ? '' : ' draft') + '" style="--h:' + h.toFixed(2) + '" data-open="' + s.id + '"><span class="t">' + esc(RL.prettyTime(s.start)) + '<br>' + esc(RL.prettyTime(s.end)) + '</span>' +
          '<span class="who">' + esc(who) + '<span class="pos">' + esc(s.position) + (s.notes ? ' · ' + esc(s.notes) : '') + '</span></span><span class="st">' + st + (flags.length ? '<br>' + flags.join('<br>') : '') + '</span></button>';
      }).join('') + '</div></div>';
  }

  function reasonChips(name) {
    return '<p class="small muted" style="margin-top:12px">Why is ' + esc(name) + ' coming off? Red reasons count against them.</p><div class="chips" id="reasons">' +
      RL.FAULT_REASONS.map(function (r) { return '<button class="chip fault" data-r="' + r + '">' + r + '</button>'; }).join('') +
      RL.NO_FAULT_REASONS.filter(function (r) { return r !== 'new booking'; }).map(function (r) { return '<button class="chip" data-r="' + r + '">' + r + '</button>'; }).join('') + '</div>';
  }

  function slotSheet(id, reqId) {
    var s = D.shifts.filter(function (x) { return x.id === id; })[0]; if (!s) return;
    var e = D.events.filter(function (x) { return x.id === s.eventId; })[0];
    var r = RL.rank(s, rctx());
    var cur = s.personId ? pname(s.personId) : '';
    var req = reqId ? (D.requests || []).filter(function (x) { return x.id === reqId; })[0] : null;
    var cand = function (c) {
      return '<button class="cand" data-p="' + c.personId + '" aria-pressed="false"><span><span class="n">' + esc(c.name) + (c.current ? ' (on now)' : '') + '</span><br><span class="meta">' +
        esc(c.load) + (c.load === 1 ? ' set' : ' sets') + ' this month' + (c.reliability ? ' · reliability ' + c.reliability : '') + (c.flags.length ? ' · <span class="bad">' + esc(c.flags.join(', ')) + '</span>' : '') + (c.warn.length ? ' · <span class="warn">' + esc(c.warn.join(', ')) + '</span>' : '') +
        '</span></span><span class="ans-' + esc(c.answer) + '">' + esc(c.answer === '—' ? '' : c.answer) + '</span></button>';
    };
    var html = '<h2>' + esc(RL.prettyDate(s.date)) + ' · ' + esc(e ? e.name : venueName(s.venue)) + '</h2><p class="muted">' + esc(s.position) + ' · ' + esc(timeRange(s)) + (cur ? ' · now <b>' + esc(cur) + '</b> (' + esc(s.status) + ')' : '') + '</p>' +
      (req ? '<div class="banner">' + esc(pname(req.fromId)) + ' ' + (req.type === 'drop' ? "can't make it" : 'asked to swap') + (req.note ? ': “' + esc(req.note) + '”' : '') + '. Pick a replacement below (reason “dropped” is preselected), or send a cover request to everyone free.</div>' : '') +
      '<h3 style="margin-top:14px">Who should play?</h3><p class="small muted">Ranked by availability, then fewest sets this month, then reliability. Anyone who sent this month’s availability late (or not at all) goes below everyone who was on time.</p>' +
      (r.good.length ? r.good.map(cand).join('') : '<p class="muted">Nobody free and allowed here — check the list below or send a cover request.</p>') +
      (r.other.length ? '<details style="margin-top:10px"><summary class="muted small">Show ' + r.other.length + ' more (blocked, booked or said no)</summary>' + r.other.map(cand).join('') + '</details>' : '') +
      '<div id="why"></div><label class="f" style="margin-top:12px">Note (optional)<input id="note" placeholder="e.g. sick, venue asked, split set"></label>' +
      (s.published ? '<label class="row small" style="margin-top:10px"><input type="checkbox" id="notify" checked> Email the people affected</label>' : '<p class="small warn" style="margin-top:10px">Draft — change freely. Nobody is emailed and nothing is logged until you publish.</p>') +
      '<div class="row" style="margin-top:14px"><button class="btn go" id="save" disabled>Save change</button>' +
      (s.personId ? '<button class="btn" id="off">Take ' + esc(cur) + ' off</button>' : '') +
      (s.published && (s.personId || s.status === 'open' || s.status === 'cover') ? '<button class="btn" id="cover">Send cover request</button>' : '') + '</div>' +
      '<details style="margin-top:18px"><summary class="muted">Times, finish time, remove slot</summary><div class="stack" style="margin-top:10px">' +
      '<div class="grid3"><label class="f">Start<input id="st" type="time" value="' + esc(s.start) + '"></label><label class="f">End<input id="en" type="time" value="' + esc(s.end) + '"></label><label class="f">Position<input id="po" value="' + esc(s.position) + '"></label></div>' +
      '<button class="btn sm" id="edit">Save times</button>' +
      '<div class="row"><label class="f">Actual finish<input id="ae" type="time" value="' + esc(s.actualEnd || s.end) + '"></label><button class="btn sm" id="setEnd" style="align-self:flex-end">Save finish time</button></div>' +
      '<button class="btn sm" id="cancel">Remove this slot</button></div></details>';

    openSheet(html, function (sh) {
      var pick = null, reason = req ? 'dropped' : null;
      var needReason = function () { return !!s.personId && !!s.published; };
      var refresh = function () {
        $('#save', sh).disabled = !pick || (needReason() && !reason);
        $('#why', sh).innerHTML = needReason() && pick ? reasonChips(cur) : '';
        sh.querySelectorAll('#reasons [data-r]').forEach(function (b) {
          b.setAttribute('aria-pressed', String(b.dataset.r === reason));
          b.onclick = function () { reason = b.dataset.r; refresh(); };
        });
      };
      sh.querySelectorAll('.cand').forEach(function (b) {
        b.onclick = function () { sh.querySelectorAll('.cand').forEach(function (x) { x.setAttribute('aria-pressed', 'false'); }); b.setAttribute('aria-pressed', 'true'); pick = b.dataset.p; refresh(); };
      });
      refresh();
      var after = function (msg) { return function (res) { closeSheet(); toast(msg(res)); if (req) adm('admin.closeRequest', { reqId: req.id }).catch(function () {}); return reload(); }; };
      $('#save', sh).onclick = function () {
        adm('admin.assign', { shiftId: s.id, personId: pick, reason: reason, note: $('#note', sh).value, notify: $('#notify', sh) ? $('#notify', sh).checked : false })
          .then(after(function () { return pname(pick) + ' is on' + (s.published ? '' : ' (draft)'); })).catch(fail);
      };
      if ($('#off', sh)) $('#off', sh).onclick = function () {
        if (!s.published) { adm('admin.assign', { shiftId: s.id, personId: '' }).then(after(function () { return 'Slot is open (draft)'; })).catch(fail); return; }
        $('#why', sh).innerHTML = reasonChips(cur) + '<button class="btn go" id="offgo" style="margin-top:10px">Take ' + esc(cur) + ' off</button>'; bindOff();
      };
      function bindOff() {
        sh.querySelectorAll('#reasons [data-r]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.r === reason)); b.onclick = function () { reason = b.dataset.r; sh.querySelectorAll('#reasons [data-r]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); }; });
        $('#offgo', sh).onclick = function () {
          if (!reason) return toast('Pick a reason first', true);
          adm('admin.assign', { shiftId: s.id, personId: '', reason: reason, note: $('#note', sh).value, notify: $('#notify', sh) ? $('#notify', sh).checked : false }).then(after(function () { return 'Slot is open'; })).catch(fail);
        };
      }
      if ($('#cover', sh)) $('#cover', sh).onclick = function () {
        if (s.personId && !reason) { $('#why', sh).innerHTML = reasonChips(cur) + '<button class="btn go" id="covergo" style="margin-top:10px">Send cover request</button>'; bindCover(); return; }
        sendCover();
      };
      function bindCover() {
        sh.querySelectorAll('#reasons [data-r]').forEach(function (b) { b.onclick = function () { reason = b.dataset.r; sh.querySelectorAll('#reasons [data-r]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); }; });
        $('#covergo', sh).onclick = function () { if (!reason) return toast('Pick a reason first', true); sendCover(); };
      }
      function sendCover() {
        adm('admin.cover', { shiftId: s.id, reason: reason || 'cover arranged', note: $('#note', sh).value })
          .then(after(function (r) { return r.emailed ? 'Cover request emailed to ' + r.offered.join(', ') : 'Nobody free to offer it to'; })).catch(fail);
      }
      $('#edit', sh).onclick = function () { adm('admin.saveShift', { shift: { id: s.id, start: $('#st', sh).value, end: $('#en', sh).value, position: $('#po', sh).value, reason: 'booking fix' } }).then(after(function () { return 'Times saved'; })).catch(fail); };
      $('#setEnd', sh).onclick = function () { adm('admin.setEnd', { shiftId: s.id, actualEnd: $('#ae', sh).value }).then(after(function () { return 'Finish time saved'; })).catch(fail); };
      $('#cancel', sh).onclick = function () {
        var box = document.createElement('div'); box.className = 'stack';
        if (!s.published) { adm('admin.cancelShift', { shiftId: s.id }).then(after(function () { return 'Slot removed'; })).catch(fail); return; }
        box.innerHTML = '<p class="small muted">Why is this slot being removed?</p><div class="chips">' + ['venue cancelled', 'venue change', 'my call', 'booking fix'].map(function (r) { return '<button class="chip" data-cr="' + r + '">' + r + '</button>'; }).join('') + '</div>';
        this.replaceWith(box);
        box.querySelectorAll('[data-cr]').forEach(function (b) { b.onclick = function () {
          adm('admin.cancelShift', { shiftId: s.id, reason: b.dataset.cr, note: $('#note', sh).value }).then(after(function () { return 'Slot removed'; })).catch(fail);
        }; });
      };
    });
  }

  function generateSheet() {
    var m0 = D.now.date.slice(0, 7);
    var months = [m0, addMonths(m0, 1), addMonths(m0, 2)];
    var venues = D.venues.filter(function (v) { return v.code !== 'EVENTS' && v.active !== 'no'; });
    openSheet('<h2>Create a month from the template</h2><p class="muted">Creates the empty sets for every regular night as a draft. Sets that already exist and closed nights are skipped. Then auto-fill it, check it over and publish.</p>' +
      '<div class="grid2" style="margin-top:12px"><label class="f">Venue<select id="gv">' + venues.map(function (v) { return '<option value="' + esc(v.code) + '">' + esc(v.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="f">Month<select id="gm">' + months.map(function (m, i) { return '<option value="' + m + '"' + (i === 1 ? ' selected' : '') + '>' + monthName(m) + '</option>'; }).join('') + '</select></label></div>' +
      '<button class="btn go" id="ggo" style="margin-top:14px">Create the empty sets</button>', function (sh) {
      $('#ggo', sh).onclick = function () { var m = $('#gm', sh).value; adm('admin.generate', { venue: $('#gv', sh).value, month: m }).then(function (r) { closeSheet(); toast(r.added + ' draft sets created'); deskWeek = mondayOf(m + '-01'); return reload(); }).catch(fail); };
    });
  }

  // ---------------------------------------------------------------- events tab
  function deskEvents(main) {
    var up = D.events.filter(function (e) { return e.date >= D.now.date; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    main.innerHTML = '<div class="row spread"><h2>Special events</h2><button class="btn go" id="new">Add an event</button></div><p class="muted">Public holidays, uni end-of-exam parties, private bookings. Their sets show on the roster under Events, and the same rules apply: who is allowed, clashes, travel time.</p>' +
      (up.length ? up.map(function (e) {
        var sets = D.shifts.filter(function (s) { return s.eventId === e.id && s.status !== 'cancelled'; }).sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; });
        return '<div class="card" style="margin-top:12px"><div class="row spread"><div><h3>' + esc(e.name) + '</h3><p class="muted small">' + esc(RL.prettyDate(e.date)) + ' · ' + esc(e.location) + (e.brief ? ' · ' + esc(e.brief) : '') + '</p></div></div>' +
          '<ul class="list">' + sets.map(function (s) { return '<li class="row spread"><span>' + esc(timeRange(s)) + ' · ' + esc(s.position) + '</span><button class="btn sm' + (s.personId ? '' : ' go') + '" data-open="' + s.id + '">' + esc(s.personId ? pname(s.personId) : 'Pick someone') + '</button></li>'; }).join('') + '</ul></div>';
      }).join('') : '<div class="empty" style="margin-top:14px">No upcoming events. Add one to roster DJs, MCs or media for a one-off night.</div>');
    $('#new', main).onclick = eventSheet;
    main.querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { slotSheet(b.dataset.open); }; });
  }

  function eventSheet() {
    var row = function () { return '<div class="grid3 slotrow" style="margin-top:8px"><label class="f">Role<select class="r"><option>DJ</option><option>MC</option><option>Photographer</option><option>Videographer</option><option>Social Media</option></select></label><label class="f">Starts<input class="s" type="time" value="21:00"></label><label class="f">Ends<input class="e" type="time" value="23:00"></label></div>'; };
    openSheet('<h2>Add an event</h2><div class="stack" style="margin-top:12px"><div class="grid2"><label class="f">Name<input id="en" placeholder="e.g. MCCC x RAA EOX Party"></label><label class="f">Date<input id="ed" type="date"></label></div>' +
      '<div class="grid2"><label class="f">Venue / location<input id="el" placeholder="e.g. Royal Melbourne Hotel"></label><label class="f">Area (for travel checks)<select id="ea"><option>CBD</option><option>Burwood</option><option value="">Somewhere else</option></select></label></div>' +
      '<div class="grid2"><label class="f">Crowd<input id="ec" placeholder="e.g. Uni crowd"></label><label class="f">Brief for the DJs<input id="eb" placeholder="e.g. Open format, builds to hard"></label></div>' +
      '<label class="f">Notes (load-in, dress, gear)<textarea id="eo"></textarea></label><h3>Sets</h3><div id="rows">' + row() + row() + '</div><button class="btn sm" id="add">Add a set</button>' +
      '<button class="btn go" id="save">Save event</button></div>', function (sh) {
      $('#add', sh).onclick = function () { $('#rows', sh).insertAdjacentHTML('beforeend', row()); };
      $('#save', sh).onclick = function () {
        var ev = { name: $('#en', sh).value.trim(), date: $('#ed', sh).value, location: $('#el', sh).value.trim(), area: $('#ea', sh).value, crowd: $('#ec', sh).value, brief: $('#eb', sh).value, notes: $('#eo', sh).value };
        if (!ev.name || !ev.date) return toast('Add a name and a date', true);
        var slots = Array.prototype.map.call(sh.querySelectorAll('.slotrow'), function (r) { var role = $('.r', r).value; return { role: role, position: role === 'DJ' ? 'DJ' : role, start: $('.s', r).value, end: $('.e', r).value }; });
        adm('admin.saveEvent', { event: ev, slots: slots }).then(function () { closeSheet(); toast('Event saved — now pick who plays'); return reload(); }).catch(fail);
      };
    });
  }

  // ---------------------------------------------------------------- people tab
  var ROLES = ['DJ', 'MC', 'Media'];
  function deskPeople(main) {
    var ctx = rctx();
    var pend = D.people.filter(function (p) { return p.status === 'pending'; });
    var rest = D.people.filter(function (p) { return p.status !== 'pending'; }).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1; });
    var item = function (p) {
      var acc = D.access.filter(function (a) { return a.personId === p.id && a.allowed !== 'no'; }).map(function (a) { return a.venue + ' ' + a.role; });
      var rel = RL.reliability(p.id, ctx.log, ctx.nowLocalMin);
      return '<li class="row spread"><div><b>' + esc(p.name) + '</b> ' + (p.status !== 'active' ? '<span class="pill ' + (p.status === 'pending' ? 'amber' : '') + '">' + esc(p.status) + '</span> ' : '') +
        (rel.score ? '<span class="pill ' + (rel.score >= D.threshold ? 'red' : '') + '">reliability ' + rel.score + '</span> ' : '') +
        ((D.punctuality || {})[p.id] && (D.punctuality[p.id].late + D.punctuality[p.id].missing) ? '<span class="pill amber">availability late ' + D.punctuality[p.id].late + ', never ' + D.punctuality[p.id].missing + '</span>' : '') +
        '<br><span class="small muted">' + esc(p.roles) + (acc.length ? ' · ' + esc(acc.join(', ')) : '') + (p.email ? '' : ' · <span class="warn">no email</span>') + (p.blocked ? ' · not at ' + esc(p.blocked) : '') + '</span></div>' +
        '<div class="row"><button class="btn sm" data-link="' + p.id + '">Copy their link</button><button class="btn sm' + (p.status === 'pending' ? ' go' : '') + '" data-edit="' + p.id + '">' + (p.status === 'pending' ? 'Review' : 'Edit') + '</button></div></li>';
    };
    main.innerHTML = '<div class="row spread"><h2>People</h2><div class="row"><button class="btn" id="join">Copy sign-up link</button><button class="btn go" id="add">Add someone</button></div></div>' +
      '<p class="muted">Everyone gets one profile across every venue. Venue and role access decides where they can be booked and which availability questions they get.</p>' +
      (pend.length ? '<h3 style="margin-top:16px">Waiting for approval</h3><ul class="list card">' + pend.map(item).join('') + '</ul>' : '') +
      '<input class="in" id="q" placeholder="Search names" style="margin-top:16px"><ul class="list card" id="all" style="margin-top:10px">' + rest.map(item).join('') + '</ul>';
    $('#q', main).oninput = function () { var q = this.value.toLowerCase(); main.querySelectorAll('#all > li').forEach(function (li) { li.hidden = li.textContent.toLowerCase().indexOf(q) < 0; }); };
    $('#join', main).onclick = function () { copy(siteBase() + '#/join'); };
    $('#add', main).onclick = function () { personSheet(null); };
    main.querySelectorAll('[data-edit]').forEach(function (b) { b.onclick = function () { personSheet(b.dataset.edit); }; });
    main.querySelectorAll('[data-link]').forEach(function (b) { b.onclick = function () { var p = D.people.filter(function (x) { return x.id === b.dataset.link; })[0]; copy(siteBase() + '#/me?t=' + p.token); }; });
  }

  function personSheet(id) {
    var p = id ? D.people.filter(function (x) { return x.id === id; })[0] : { name: '', roles: 'DJ', status: 'active' };
    var venues = D.venues.filter(function (v) { return v.code !== 'EVENTS' && v.active !== 'no'; });
    var has = function (v, r, allowed) { return D.access.some(function (a) { return a.personId === p.id && a.venue === v && RL.roleGroup(a.role) === RL.roleGroup(r) && (allowed ? a.allowed !== 'no' : a.allowed === 'no'); }); };
    var grid = '<table><tr><th></th>' + ROLES.map(function (r) { return '<th>' + r + '</th>'; }).join('') + '</tr>' + venues.map(function (v) {
      return '<tr><td>' + esc(v.name) + '</td>' + ROLES.map(function (r) { return '<td><input type="checkbox" data-acc="' + esc(v.code) + '|' + r + '"' + (has(v.code, r, true) ? ' checked' : '') + ' aria-label="' + esc(v.code + ' ' + r) + '"></td>'; }).join('') + '</tr>';
    }).join('') + '</table>';
    var f = function (k, label, ph) { return '<label class="f">' + label + '<input data-k="' + k + '" value="' + esc(p[k] || '') + '" placeholder="' + esc(ph || '') + '"></label>'; };
    openSheet('<h2>' + esc(p.name || 'Add someone') + '</h2>' + (p.status === 'pending' && p.notes ? '<p class="muted">' + esc(p.notes) + '</p>' : '') +
      '<div class="stack" style="margin-top:12px"><div class="grid2">' + f('name', 'DJ / stage name') + f('realName', 'Real name') + '</div><div class="grid2">' + f('email', 'Email') + f('phone', 'Phone') + '</div>' +
      '<div class="grid2">' + f('instagram', 'Instagram') + f('aliases', 'Also known as', 'e.g. Nam Jamz') + '</div><div class="grid2">' + f('roles', 'Roles', 'DJ, MC or Media') + f('genres', 'Genres') + '</div>' +
      f('blocked', "Can't play at", 'e.g. Spiegel Haus') + '<label class="f">Notes<textarea data-k="notes">' + esc(p.notes || '') + '</textarea></label>' +
      '<h3>Where they can be booked</h3><p class="small muted">Special events are open to anyone with the right role, minus the “can\'t play at” list.</p><div class="scroll-x">' + grid + '</div>' +
      '<label class="f">Status<select data-k="status">' + ['active', 'pending', 'inactive'].map(function (s) { return '<option' + (p.status === s ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></label>' +
      '<div class="row">' + (p.status === 'pending' ? '<button class="btn go" id="approve">Approve and send their link</button>' : '') + '<button class="btn ' + (p.status === 'pending' ? '' : 'go') + '" id="save">Save</button></div></div>', function (sh) {
      var collect = function () {
        var person = { id: p.id }; sh.querySelectorAll('[data-k]').forEach(function (i) { person[i.dataset.k] = i.value.trim(); });
        var access = Array.prototype.filter.call(sh.querySelectorAll('[data-acc]'), function (c) { return c.checked; }).map(function (c) { var x = c.dataset.acc.split('|'); return { venue: x[0], role: x[1], allowed: 'yes' }; });
        D.access.filter(function (a) { return a.personId === p.id && a.allowed === 'no'; }).forEach(function (a) { access.push(a); }); // keep explicit blocks
        return { person: person, access: access };
      };
      $('#save', sh).onclick = function () { var c = collect(); if (!c.person.name) return toast('Add a name', true); adm('admin.savePerson', c).then(function () { closeSheet(); toast('Saved'); return reload(); }).catch(fail); };
      if ($('#approve', sh)) $('#approve', sh).onclick = function () {
        var c = collect(); adm('admin.savePerson', c).then(function () { return adm('admin.approve', { personId: p.id, access: c.access }); }).then(function () { closeSheet(); toast(p.name + ' approved — their link has been emailed'); return reload(); }).catch(fail);
      };
    });
  }

  // ---------------------------------------------------------------- changes tab
  function deskLog(main) {
    var ctx = rctx();
    var scores = D.people.map(function (p) { return Object.assign({ name: p.name }, RL.reliability(p.id, ctx.log, ctx.nowLocalMin)); })
      .filter(function (r) { return r.score > 0; }).sort(function (a, b) { return b.score - a.score; });
    var log = D.log.slice().reverse();
    main.innerHTML = '<h2>Reliability</h2><p class="muted">Last 6 months. Drops weigh more the later they come (under 24 hours notice counts 3, under 3 days 2), and a no-show counts 5. Anyone at ' + D.threshold + ' or more gets a warning in the picker.</p>' +
      (scores.length ? '<div class="scroll-x card"><table><tr><th>Who</th><th>Score</th><th>Drops</th><th>Late drops</th><th>No-shows</th><th>Late</th></tr>' + scores.map(function (r) {
        return '<tr><td><b>' + esc(r.name) + '</b></td><td class="' + (r.score >= D.threshold ? 'bad' : '') + '">' + r.score + '</td><td>' + r.drops + '</td><td>' + r.lateDrops + '</td><td>' + r.noShows + '</td><td>' + r.late + '</td></tr>';
      }).join('') + '</table></div>' : '<div class="empty">No drops or no-shows on record.</div>') +
      punctualityHtml() +
      '<div class="row spread" style="margin-top:24px"><h2>Every change</h2><input class="in" id="q" placeholder="Filter by name, venue or reason" style="max-width:320px"></div>' +
      '<div class="scroll-x card" style="margin-top:10px"><table id="lg"><tr><th>When</th><th>Set</th><th>Change</th><th>Reason</th><th>Notice</th><th>Note</th></tr>' + log.map(function (l) {
        var change = l.action === 'replace' ? esc(l.from) + ' → ' + esc(l.to) : l.action === 'assign' ? esc(l.to) + ' booked' : l.action === 'remove' ? esc(l.from) + ' taken off' : esc(l.action) + (l.to || l.from ? ' · ' + esc(l.to || l.from) : '');
        return '<tr><td class="small">' + esc(l.when) + '</td><td class="small">' + esc(l.date ? RL.prettyDate(l.date) + ' ' + l.venue : '') + '<br><span class="muted">' + esc(l.slot) + '</span></td><td>' + change + '</td>' +
          '<td><span class="pill ' + (l.fault === 'DJ' ? 'red' : l.action === 'manual edit' ? 'amber' : '') + '">' + esc(l.reason || (l.action === 'manual edit' ? 'no reason' : '')) + '</span></td><td class="small">' + esc(l.noticeHours ? l.noticeHours + 'h' : '') + '</td><td class="small muted">' + esc(l.note) + '</td></tr>';
      }).join('') + '</table></div>';
    $('#q', main).oninput = function () { var q = this.value.toLowerCase(); main.querySelectorAll('#lg tr + tr').forEach(function (tr) { tr.hidden = tr.textContent.toLowerCase().indexOf(q) < 0; }); };
  }

  var STATUS_CELL = { 'on time': ['good', '✓'], late: ['warn', ''], missing: ['bad', 'none'], overdue: ['bad', 'overdue'], waiting: ['muted', '…'] };
  function punctualityHtml() {
    var P = D.punctuality || {}, months = D.punctualityMonths || [];
    var rows = Object.keys(P).map(function (k) { return P[k]; }).filter(function (r) { return Object.keys(r.months).length; })
      .sort(function (a, b) { return (b.missing * 2 + b.late) - (a.missing * 2 + a.late) || b.daysLate - a.daysLate || (a.name < b.name ? -1 : 1); });
    var mlabel = function (m) { return new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1)).toLocaleString('en-AU', { month: 'short', timeZone: 'UTC' }); };
    return '<h2 style="margin-top:28px">Availability on time</h2><p class="muted">Due on the ' + (D.deadlineDay || 25) + 'th of the month before. Late means it came in after that; none means it never came. Reminders go out a week before, 3 days before, on the day, and twice after (marked late).</p>' + (DEMO ? '<p class="small warn">Preview: only Lance’s and Mu’s December answers are loaded here, so others show as never sent.</p>' : '') +
      (rows.length ? '<div class="scroll-x card"><table><tr><th>Who</th><th>On time</th><th>Late</th><th>Never sent</th>' + months.map(function (m) { return '<th>' + mlabel(m) + '</th>'; }).join('') + '</tr>' + rows.map(function (r) {
        return '<tr><td><b>' + esc(r.name) + '</b></td><td>' + r.onTime + '</td><td class="' + (r.late ? 'warn' : '') + '">' + r.late + (r.late ? ' <span class="small muted">(' + r.daysLate + ' days)</span>' : '') + '</td><td class="' + (r.missing ? 'bad' : '') + '">' + r.missing + '</td>' +
          months.map(function (m) { var x = r.months[m]; if (!x) return '<td></td>'; var c = STATUS_CELL[x.status] || ['', '']; return '<td class="' + c[0] + '" title="' + esc(x.status) + '">' + (x.status === 'late' ? x.days + 'd late' : c[1]) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</table></div>' : '<div class="empty">Nothing to show yet.</div>');
  }

  // ---------------------------------------------------------------- month end (check → invoice → tracker)
  var meMonth = null;
  function deskMonth(main) {
    if (!meMonth && DEMO) meMonth = D.now.date.slice(0, 7);
    if (!meMonth) { var d = new Date(Date.UTC(+D.now.date.slice(0, 4), +D.now.date.slice(5, 7) - 2, 1)); meMonth = d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); }
    main.innerHTML = '<p class="muted">Loading…</p>';
    adm('admin.monthEnd', { month: meMonth }).then(function (r) {
      var html = '<div class="week-bar"><h2>Month end · ' + esc(monthName(meMonth)) + '</h2><button class="btn sm" data-m="-1">‹ Prev</button><button class="btn sm" data-m="1">Next ›</button></div>' +
        '<p class="muted">For each venue: check the sets, then create the invoice. Creating makes the invoice sheet from last month’s, a one-page A4 PDF (no gridlines) and a Gmail draft in your Redline inbox — nothing is sent. Tracker rows are only written when you tap “Log to tracker”.</p>';
      r.venues.forEach(function (v) {
        var pv = v.preview, inv = v.invoice;
        var issues = v.issues.filter(function (i) { return i.kind !== 'future'; }), future = v.issues.length - issues.length;
        var dj = v.djConfirms || [];
        html += '<section class="card stack" style="margin-top:16px"><div class="row spread"><h2>' + esc(venueName(v.venue)) + '</h2><span class="muted">' + esc(v.client) + '</span></div>' +
          '<h3>1 · Check</h3>' +
          (future ? '<p class="warn small">' + future + ' set' + (future > 1 ? 's haven’t' : ' hasn’t') + ' happened yet — invoice after the month ends.</p>' : '') +
          (issues.length ? '<ul class="list">' + issues.map(function (i) { return '<li class="row spread"><span class="small">' + esc(i.text) + '</span><button class="btn sm" data-open="' + esc(i.id) + '">Fix</button></li>'; }).join('') + '</ul>' : '<p class="good small">No problems found.</p>') +
          '<div class="row"><button class="btn sm" data-ask="' + esc(v.venue) + '">Ask DJs to confirm their sets</button>' +
          (dj.length ? '<span class="small muted">' + dj.map(function (c) { return esc(pname(c.personId)) + ' ' + (c.status === 'confirmed' ? '<span class="good">✓</span>' : c.status === 'flagged' ? '<span class="bad">flagged: ' + esc(c.note) + '</span>' : '<span class="muted">waiting</span>'); }).join(' · ') + '</span>' : '') + '</div>' +
          '<label class="row" style="margin-top:4px"><input type="checkbox" data-check="' + esc(v.venue) + '"' + (v.checked ? ' checked' : '') + (inv ? ' disabled' : '') + '> <b>I’ve checked ' + esc(v.venue) + '’s sets and times</b></label>' +
          '<h3>2 · Invoice</h3>' +
          '<div class="scroll-x"><table><tr><th></th><th>Date</th><th>Item</th><th>Qty/hrs</th><th>Price</th><th>Total</th></tr>' + pv.lines.map(function (l) {
            if (!l) return '<tr><td colspan="6" style="padding:3px"></td></tr>';
            return '<tr><td class="small muted">' + esc(l.section) + '</td><td>' + esc(RL.invDate(l.date)) + '</td><td>' + esc(l.item) + (l.who ? ' <span class="small muted">· ' + esc(l.who) + '</span>' : '') + '</td><td>' + l.qty + '</td><td class="' + (l.price > 125 ? 'warn' : '') + '">' + l.price + '</td><td>' + (l.qty * l.price) + '</td></tr>';
          }).join('') + '<tr><td colspan="5" style="text-align:right"><b>GRAND TOTAL</b></td><td><b>' + esc(RL.money(pv.total)) + '</b></td></tr></table></div>' +
          (pv.payouts.length ? '<p class="small"><b>DJ payouts</b> (what each should invoice you): ' + pv.payouts.map(function (p) { return esc(p.name) + ' ' + p.hours + ' h = ' + esc(RL.money(p.amount)); }).join(' · ') +
            '. <span class="warn">Super estimate (12%): ' + esc(RL.money(pv.payouts.reduce(function (t, p) { return t + p.superEstimate; }, 0))) + '</span> — see note below.</p>' : '') +
          (inv ? '<div class="banner" style="border-left-color:var(--green);background:rgba(61,220,151,.1)"><b>' + esc(inv.number) + ' created</b> · ' + esc(RL.money(+inv.total)) + '. The Gmail draft is in your Redline inbox — check it and hit send.' +
              (inv.sheetId ? ' <a href="https://docs.google.com/spreadsheets/d/' + esc(inv.sheetId) + '/edit" target="_blank" rel="noopener">Open sheet</a>' : '') + '</div>' +
              '<h3>3 · Tracker</h3>' + (inv.trackerLogged ? '<p class="good small">Logged to the tracker ' + esc(inv.trackerLogged) + '.</p>' :
              '<div class="row">' + (pv.payouts.length ? '<label class="f">DJ payout total (match their invoices)<input class="in" style="max-width:160px" data-pay="' + esc(inv.id) + '" value="' + esc(inv.payoutTotal) + '"></label>' : '') +
              '<button class="btn go" style="align-self:flex-end" data-log="' + esc(inv.id) + '">Log to tracker</button></div><p class="small muted">Adds the income row' + (pv.payouts.length ? ' and the linked DJ payout row' : '') + ' to your 2026 tracker, dated today, in its own formats.</p>')
            : '<button class="btn go" data-create="' + esc(v.venue) + '"' + (v.checked ? '' : ' disabled') + '>Create invoice + Gmail draft</button>' + (v.checked ? '' : ' <span class="small muted">Tick “checked” first.</span>')) +
          '</section>';
      });
      html += '<details class="card" style="margin-top:20px"><summary><b>About super on DJ payouts</b></summary><p class="small" style="margin-top:8px">The ATO treats DJs paid to perform as employees for super, even with an ABN and their own invoices. When you engage Clinton or Mu yourself and pay them, you’re likely the one who owes 12% super into their fund, within 7 business days of paying them (Payday Super, from 1 July 2026). The estimate above is 12% of their payout. This isn’t advice — confirm the arrangement with your accountant.</p></details>';
      main.innerHTML = html;
      main.querySelectorAll('[data-m]').forEach(function (b) { b.onclick = function () { meMonth = addMonths(meMonth, +b.dataset.m); deskMonth(main); }; });
      main.querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { slotSheet(b.dataset.open); }; });
      main.querySelectorAll('[data-check]').forEach(function (c) { c.onchange = function () { adm('admin.markChecked', { month: meMonth, venue: c.dataset.check, on: c.checked }).then(function () { deskMonth(main); }).catch(fail); }; });
      main.querySelectorAll('[data-ask]').forEach(function (b) { b.onclick = function () { adm('admin.askDjs', { month: meMonth, venue: b.dataset.ask }).then(function (r) { toast(r.sent + ' DJ' + (r.sent === 1 ? '' : 's') + ' emailed their sets to confirm'); deskMonth(main); }).catch(fail); }; });
      main.querySelectorAll('[data-create]').forEach(function (b) { b.onclick = function () { b.disabled = true; b.textContent = 'Creating…'; adm('admin.createInvoice', { month: meMonth, venue: b.dataset.create }).then(function (r) { toast(r.invoice.number + ' created — Gmail draft ready'); deskMonth(main); }).catch(function (e) { b.disabled = false; b.textContent = 'Create invoice + Gmail draft'; fail(e); }); }; });
      main.querySelectorAll('[data-log]').forEach(function (b) { b.onclick = function () { var i = main.querySelector('[data-pay="' + b.dataset.log + '"]'); adm('admin.logTracker', { invoiceId: b.dataset.log, payoutTotal: i ? i.value.replace(/[$,]/g, '') : '' }).then(function (r) { toast(r.rows + ' tracker row' + (r.rows > 1 ? 's' : '') + ' added'); deskMonth(main); }).catch(fail); }; });
    }).catch(fail);
  }

  // ---------------------------------------------------------------- hours tab
  var hoursMonth = null;
  function deskHours(main) {
    hoursMonth = hoursMonth || D.now.date.slice(0, 7);
    main.innerHTML = '<p class="muted">Loading…</p>';
    adm('admin.hours', { month: hoursMonth }).then(function (r) {
      var rows = r.rows, flagged = rows.filter(function (x) { return x.check && x.date < D.now.date; });
      var byV = {}; rows.forEach(function (x) { var k = x.venue; byV[k] = byV[k] || { sched: 0, actual: 0 }; byV[k].sched += x.scheduled; byV[k].actual += x.actual; });
      main.innerHTML = '<div class="week-bar"><h2>Hours · ' + esc(monthName(hoursMonth)) + '</h2><button class="btn sm" data-m="-1">‹ Prev</button><button class="btn sm" data-m="1">Next ›</button><button class="btn sm" id="csv">Download CSV</button></div>' +
        '<p class="muted">Public holiday shows “yes” when the night itself is a holiday and “from midnight” when a set runs into one (e.g. New Year’s Eve), for holiday rates. Finish times come from the “finished at?” email after each set. Rows marked “check” had no answer (the scheduled time was used) — those are the only ones to look at.</p>' +
        '<div class="row" style="margin:10px 0 14px">' + Object.keys(byV).map(function (k) { return '<div class="card"><b>' + esc(venueName(k)) + '</b><br><span class="num">' + byV[k].actual.toFixed(2) + ' h</span> <span class="muted small">(' + byV[k].sched.toFixed(2) + ' scheduled)</span></div>'; }).join('') + '</div>' +
        (flagged.length ? '<div class="banner">' + flagged.length + ' finish time' + (flagged.length > 1 ? 's' : '') + ' to check.</div>' : '') +
        '<div class="scroll-x card"><table><tr><th>Date</th><th>Venue</th><th>Who</th><th>Set</th><th>Finished</th><th>Hours</th><th>Over</th><th>Public holiday</th><th></th></tr>' + rows.map(function (x) {
          return '<tr><td>' + esc(RL.prettyDate(x.date)) + '</td><td>' + esc(x.venue) + '</td><td>' + esc(x.person) + '</td><td>' + esc(RL.prettyTime(x.start) + '–' + RL.prettyTime(x.end)) + '</td>' +
            '<td>' + esc(x.actualEnd ? RL.prettyTime(x.actualEnd) : '') + ' <span class="small muted">' + esc(x.source) + '</span></td><td>' + x.actual.toFixed(2) + '</td><td class="' + (x.overtime > 0 ? 'warn' : '') + '">' + (x.overtime ? x.overtime.toFixed(2) : '') + '</td><td class="' + (x.publicHoliday ? 'bad' : '') + '">' + esc(x.publicHoliday) + '</td>' +
            '<td>' + (x.check && x.date < D.now.date ? '<button class="btn sm" data-open="' + x.id + '">check</button>' : '') + '</td></tr>';
        }).join('') + '</table></div>';
      main.querySelectorAll('[data-m]').forEach(function (b) { b.onclick = function () { hoursMonth = addMonths(hoursMonth, +b.dataset.m); deskHours(main); }; });
      main.querySelectorAll('[data-open]').forEach(function (b) { b.onclick = function () { slotSheet(b.dataset.open); }; });
      $('#csv', main).onclick = function () {
        var lines = [['Date', 'Venue', 'Who', 'Position', 'Start', 'Scheduled end', 'Actual end', 'Source', 'Scheduled h', 'Actual h', 'Overtime h', 'Public holiday']].concat(rows.map(function (x) { return [x.date, x.venue, x.person, x.position, x.start, x.end, x.actualEnd, x.source, x.scheduled, x.actual, x.overtime, x.publicHoliday]; }));
        var blob = new Blob([lines.map(function (l) { return l.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(','); }).join('\n')], { type: 'text/csv' });
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'hours-' + hoursMonth + '.csv'; a.click();
      };
    }).catch(fail);
  }

  // ---------------------------------------------------------------- setup tab
  function deskSetup(main) {
    var venues = D.venues.filter(function (v) { return v.code !== 'EVENTS'; });
    main.innerHTML = '<h2>Venues and clients</h2>' + (D.venues.some(function (v) { return v.active === 'no'; }) ? '<p class="small muted">Not running: ' + D.venues.filter(function (v) { return v.active === 'no'; }).map(function (v) { return esc(v.name); }).join(', ') + '. Their people, slots and history are kept; set the venue back to active to reuse them.</p>' : '') + '<p class="muted">The client gets a weekly lineup email on Mondays and a private link where they can see the lineup and ask for changes.</p>' +
      venues.map(function (v) {
        return '<div class="card stack" style="margin-top:12px" data-venue="' + esc(v.code) + '"><h3>' + esc(v.name) + '</h3><div class="grid3"><label class="f">Area (travel checks)<input data-k="area" value="' + esc(v.area) + '"></label><label class="f">Client name<input data-k="clientName" value="' + esc(v.clientName) + '"></label><label class="f">Client email<input data-k="clientEmail" value="' + esc(v.clientEmail) + '"></label></div>' +
          '<div class="row"><button class="btn sm go" data-save>Save</button>' + (v.clientCode ? '<button class="btn sm" data-copy="' + esc(v.clientCode) + '">Copy client link</button>' : '') + '<button class="btn sm" data-lineup>Email next week’s lineup now</button></div></div>';
      }).join('') +
      aflBox() +
      '<h2 style="margin-top:28px">Messages</h2><div class="row" style="margin-top:8px"><button class="btn" id="nudge">Nudge everyone missing next month’s availability</button><button class="btn" id="test">Send me a test email</button></div>' +
      '<h2 style="margin-top:28px">Sign out</h2><p class="muted">Removes the desk key from this browser.</p><button class="btn" id="out">Sign out of the desk</button>';
    main.querySelectorAll('[data-venue]').forEach(function (card) {
      var code = card.dataset.venue;
      $('[data-save]', card).onclick = function () { var v = { code: code }; card.querySelectorAll('[data-k]').forEach(function (i) { v[i.dataset.k] = i.value.trim(); }); adm('admin.saveVenue', { venue: v }).then(function () { toast('Saved'); return reload(); }).catch(fail); };
      var c = $('[data-copy]', card); if (c) c.onclick = function () { copy(siteBase() + '#/client?c=' + c.dataset.copy); };
      $('[data-lineup]', card).onclick = function () { var f = D.now.date; adm('admin.sendLineup', { venue: code, from: f, to: RL.isoFromDayNum(RL.dayNum(f) + 7) }).then(function (r) { toast(r.sent ? 'Lineup emailed' : 'Add a client email first'); }).catch(fail); };
    });
    main.querySelectorAll('[data-afl]').forEach(function (i) { i.onchange = function () { adm('admin.setAflFriday', { year: i.dataset.afl, date: i.value }).then(function () { toast('Saved'); return reload(); }).catch(fail); }; });
    $('#nudge', main).onclick = function () { adm('admin.nudge', { month: addMonths(D.now.date.slice(0, 7), 1) }).then(function (r) { toast(r.sent + ' people nudged'); }).catch(fail); };
    $('#test', main).onclick = function () { adm('admin.mailTest', {}).then(function (r) { toast(r.sent ? 'Test email sent' : 'Preview mode: no emails'); }).catch(fail); };
    $('#out', main).onclick = function () { store.set('key', ''); D = null; location.hash = '#/'; };
  }

  function aflBox() {
    var y = +D.now.date.slice(0, 4), yrs = [y, y + 1];
    return '<h2 style="margin-top:28px">Public holidays</h2><p class="muted">Victorian public holidays are worked out automatically. The AFL Grand Final Friday isn’t set until the AFL draw is out, so it’s assumed to be the last Friday of September — set the real date here once it’s announced.</p>' +
      yrs.map(function (yr) {
        var h = RL.vicHolidays(yr, HO()).filter(function (x) { return /AFL/.test(x.name); })[0];
        return '<div class="row" style="margin-top:8px"><span style="min-width:200px">AFL Grand Final Friday ' + yr + '</span><input type="date" class="in" style="width:auto;margin:0" data-afl="' + yr + '" value="' + esc(h.date) + '"><span class="small ' + (h.expected ? 'warn' : 'good') + '">' + (h.expected ? 'expected' : 'confirmed') + '</span></div>';
      }).join('');
  }

  // ================================================================ DJ PAGE
  var ME = null;
  function me(route) {
    var t = route.q.t || store.get('me');
    if (route.q.t) store.set('me', route.q.t);
    var tab = route.q.tab || 'sets';
    if (!t) { shell('My roster', '', '<div class="empty">Open your personal link from your roster email to see your sets.</div>'); return; }
    var tabs = [['sets', 'My sets'], ['avail', 'Availability'], ['profile', 'Profile']].map(function (x) { return '<a href="#/me?t=' + encodeURIComponent(t) + '&tab=' + x[0] + '"' + (x[0] === tab ? ' aria-current="page"' : '') + '>' + x[1] + '</a>'; }).join('');
    var main = shell('My roster', tabs, '<p class="muted">Loading your sets…</p>');
    api('me.get', { t: t }).then(function (r) {
      ME = r; ME.t = t;
      ({ sets: meSets, avail: meAvail, profile: meProfile }[tab] || meSets)(main);
    }).catch(function (e) { main.innerHTML = '<div class="banner">' + esc(e.message) + '</div>'; });
  }
  function meApi(action, body) { return api(action, Object.assign({ t: ME.t }, body)); }

  function meSets(main) {
    var p = ME.person, today = ME.today;
    var up = ME.shifts.filter(function (s) { return s.date >= today; }).sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; });
    var past = ME.shifts.filter(function (s) { return s.date < today && !s.actualEnd; });
    var pend = {}; (ME.requests || []).forEach(function (r) { pend[r.shiftId] = r.type; });
    var vname = function (code) { var v = (ME.venues || []).filter(function (x) { return x.code === code; })[0]; return v ? v.name : code; };
    var card = function (s) {
      var e = (ME.events || []).filter(function (x) { return x.id === s.eventId; })[0];
      var team = ME.team.filter(function (x) { return x.date === s.date && x.venue === s.venue && x.eventId === s.eventId && x.id !== s.id && x.name !== ME.person.name; }).sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; });
      return '<div class="card" style="margin-top:12px"><div class="row spread"><div><div class="cond" style="font-size:26px;font-weight:800;line-height:1">' + esc(RL.prettyDate(s.date)) + '</div>' +
        '<p><b>' + esc(timeRange(s)) + '</b> · ' + esc(e ? e.name + ' @ ' + e.location : vname(s.venue)) + ' · ' + esc(s.position) + '</p>' + (e && e.brief ? '<p class="muted small">Brief: ' + esc(e.brief) + '</p>' : '') + '</div>' +
        (s.status === 'confirmed' ? '<span class="pill green">confirmed</span>' : '<span class="pill amber">please confirm</span>') + '</div>' +
        (team.length ? '<p class="small muted">Also on: ' + team.map(function (x) { return esc((x.name || 'open') + ' ' + RL.prettyTime(x.start)); }).join(', ') + '</p>' : '') +
        (pend[s.id] ? '<p class="warn small">Your ' + (pend[s.id] === 'drop' ? "can't-make-it" : 'swap') + ' request is with Buttons.</p>' :
          '<div class="row" style="margin-top:8px">' + (s.status !== 'confirmed' ? '<button class="btn ok sm" data-c="' + s.id + '">Confirm</button>' : '') +
          '<button class="btn sm" data-sw="' + s.id + '">Ask to swap</button><button class="btn sm" data-dr="' + s.id + '">Can\'t make it</button></div>') + '</div>';
    };
    var openEvents = (ME.eventSlots || []).length ? '<h2 style="margin-top:28px">Special events coming up</h2><p class="muted">Free for any of these? Say so in Availability.</p>' +
      (ME.events || []).filter(function (e) { return ME.eventSlots.some(function (s) { return s.eventId === e.id; }); }).map(function (e) { return '<p>' + esc(RL.prettyDate(e.date)) + ' · <b>' + esc(e.name) + '</b> · ' + esc(e.location) + '</p>'; }).join('') : '';
    main.innerHTML = '<div class="hero-me"><div class="big">Hey ' + esc(p.name) + '</div><p class="muted">' + (up.length ? 'You have ' + up.length + ' set' + (up.length > 1 ? 's' : '') + ' coming up.' : 'No sets booked right now.') + '</p></div>' +
      past.map(function (s) {
        return '<div class="banner"><b>How did ' + esc(RL.prettyDate(s.date)) + ' go?</b> Did your ' + esc(s.venue) + ' set finish at ' + esc(RL.prettyTime(s.end)) + '?<div class="row" style="margin-top:8px"><button class="btn ok sm" data-done="' + s.id + '">Yes, ' + esc(RL.prettyTime(s.end)) + '</button><input type="time" class="in" style="width:auto;margin:0" id="t-' + s.id + '" value="' + esc(s.end) + '"><button class="btn sm" data-late="' + s.id + '">Save that time</button></div></div>';
      }).join('') +
      (up.length ? up.map(card).join('') : '<div class="empty">Nothing booked yet. Keep your availability up to date and you’ll be in the mix.</div>') + openEvents;
    var done = function (msg) { return function () { toast(msg); me(parseHash()); }; };
    main.querySelectorAll('[data-c]').forEach(function (b) { b.onclick = function () { meApi('me.confirm', { shiftId: b.dataset.c }).then(done('Confirmed — see you there')).catch(fail); }; });
    main.querySelectorAll('[data-done]').forEach(function (b) { b.onclick = function () { var s = ME.shifts.filter(function (x) { return x.id === b.dataset.done; })[0]; meApi('me.checkout', { shiftId: s.id, end: s.end }).then(done('Thanks, logged')).catch(fail); }; });
    main.querySelectorAll('[data-late]').forEach(function (b) { b.onclick = function () { meApi('me.checkout', { shiftId: b.dataset.late, end: $('#t-' + b.dataset.late).value }).then(done('Thanks, logged')).catch(fail); }; });
    main.querySelectorAll('[data-dr]').forEach(function (b) {
      b.onclick = function () {
        openSheet("<h2>Can't make it?</h2><p>Buttons will be told straight away and will find cover. Dropping a set is recorded, and the closer to the night it is, the more it counts.</p><label class=\"f\" style=\"margin-top:10px\">What's happened? (optional)<textarea id=\"n\"></textarea></label><button class=\"btn go\" id=\"go\" style=\"margin-top:12px\">Tell Buttons I can't make it</button>", function (sh) {
          $('#go', sh).onclick = function () { meApi('me.drop', { shiftId: b.dataset.dr, note: $('#n', sh).value }).then(function () { closeSheet(); done('Buttons has been told')(); }).catch(fail); };
        });
      };
    });
    main.querySelectorAll('[data-sw]').forEach(function (b) {
      b.onclick = function () {
        openSheet('<h2>Ask to swap</h2><p class="muted">Sorted a swap with someone already? Pick them and Buttons just needs to approve it. An approved swap doesn’t count against you.</p><label class="f" style="margin-top:10px">Swapping with<select id="to"><option value="">Nobody yet — please find cover</option>' +
          ME.people.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>'; }).join('') + '</select></label><label class="f">Note<textarea id="n"></textarea></label><button class="btn go" id="go" style="margin-top:12px">Send swap request</button>', function (sh) {
          $('#go', sh).onclick = function () { meApi('me.swap', { shiftId: b.dataset.sw, toId: $('#to', sh).value, note: $('#n', sh).value }).then(function () { closeSheet(); done('Swap request sent to Buttons')(); }).catch(fail); };
        });
      };
    });
  }

  var availMonth = null;
  function meAvail(main) {
    availMonth = availMonth && ME.months.indexOf(availMonth) >= 0 ? availMonth : ME.months[ME.months.length - 1];
    var y = +availMonth.slice(0, 4), m = +availMonth.slice(5, 7);
    var first = RL.dayNum(availMonth + '-01'), last = Math.round(Date.UTC(y, m, 1) / 864e5) - 1;
    var answers = {};
    ME.answers.forEach(function (a) { answers[a.date + '|' + a.venue + '|' + a.position] = a.answer; });
    var vname = function (code) { var v = ME.venues.filter(function (x) { return x.code === code; })[0]; return v ? v.name : code; };
    var nights = [];
    for (var d = Math.max(first, RL.dayNum(ME.today)); d <= last; d++) {
      var iso = RL.isoFromDayNum(d), wd = RL.weekday(iso);
      var sl = ME.slots.filter(function (s) { return s.weekday === wd && !ME.closures.some(function (c) { return c.venue === s.venue && c.date === iso; }); });
      var ev = (ME.eventSlots || []).filter(function (s) { return s.date === iso; });
      if (sl.length || ev.length) nights.push({ iso: iso, slots: sl, ev: ev });
    }
    var seg = function (key, val) {
      return '<span class="seg" role="group" data-key="' + esc(key) + '">' + [['yes', 'y', 'Yes'], ['maybe', 'm', 'Maybe'], ['no', 'n', 'No']].map(function (o) {
        return '<button type="button" class="' + o[1] + '" data-a="' + o[0] + '" aria-pressed="' + (val === o[0]) + '">' + o[2] + '</button>';
      }).join('') + '</span>';
    };
    main.innerHTML = '<div class="week-bar"><h2>Availability</h2><div class="chips">' + ME.months.map(function (mm) { return '<button class="chip" data-mo="' + mm + '" aria-pressed="' + (mm === availMonth) + '">' + esc(monthName(mm)) + '</button>'; }).join('') + '</div></div>' +
      dueLine() +
      '<p class="muted">Tap Yes, Maybe or No for each set. A maybe is fine — it just ranks below a yes. You can change answers any time; the latest one counts.</p>' +
      '<div class="row" style="margin:8px 0 4px"><button class="btn sm" id="ally">Yes to everything unanswered</button></div>' +
      (nights.length ? nights.map(function (n) {
        var dl = dayLabel(n.iso);
        return '<section class="night"><div class="night-head"><span class="d">' + esc(dl.d) + '</span><span class="wd">' + esc(dl.wd) + '</span>' + holPill(n.iso) + '</div>' +
          groupVenues(n.slots, n.iso).map(function (g) {
            return '<div class="lane" style="margin-top:8px"><div class="lane-name">' + esc(vname(g.venue)) + '</div>' + g.slots.map(function (s) { var k = n.iso + '|' + s.venue + '|' + s.position; return '<div class="row spread" style="padding:7px 0;border-top:1px solid var(--line)"><span><b class="num">' + esc(RL.prettyTime(s.start)) + '–' + esc(RL.prettyTime(s.end)) + '</b> <span class="muted">' + esc(s.position) + '</span></span>' + seg(k + '|' + s.start + '|' + s.role, answers[k]) + '</div>'; }).join('') + '</div>';
          }).join('') +
          n.ev.map(function (s) { var e = ME.events.filter(function (x) { return x.id === s.eventId; })[0] || {}; var k = n.iso + '|EVENTS|' + s.position; return '<div class="row spread" style="padding:6px 0"><span><b>' + esc(timeRange(s)) + '</b> <span class="muted">' + esc(e.name || 'Event') + ' · ' + esc(s.position) + '</span></span>' + seg(k + '|' + s.start + '|' + s.role, answers[k]) + '</div>'; }).join('') + '</section>';
      }).join('') : '<div class="empty">No nights to answer for in ' + esc(monthName(availMonth)) + '.</div>') +
      '<div style="position:sticky;bottom:12px;margin-top:20px"><button class="btn go" id="save" style="width:100%;justify-content:center;padding:14px">Save availability</button></div>';
    function dueLine() {
      var i = ME.months.indexOf(availMonth), due = ME.deadlines ? ME.deadlines[i] : '';
      if (!due) return '';
      var st = ME.punctuality && ME.punctuality.months ? ME.punctuality.months[availMonth] : null;
      if (st && st.status === 'on time') return '<p class="good" style="margin:8px 0">Sent on time — thanks. You can still change answers.</p>';
      if (st && st.status === 'late') return '<p class="warn" style="margin:8px 0">Sent ' + st.days + ' day' + (st.days > 1 ? 's' : '') + ' after the deadline (' + esc(RL.prettyDate(due)) + ').</p>';
      if (due < ME.today) return '<div class="banner" style="margin:8px 0">This was due ' + esc(RL.prettyDate(due)) + '. It’s late — please send it now so the roster can be finished.</div>';
      return '<p style="margin:8px 0"><b>Due by ' + esc(RL.prettyDate(due)) + '.</b> <span class="muted">Late availability is tracked.</span></p>';
    }
    var changed = {};
    main.querySelectorAll('.seg').forEach(function (g) {
      g.querySelectorAll('button').forEach(function (b) { b.onclick = function () { g.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); }); changed[g.dataset.key] = b.dataset.a; }; });
    });
    main.querySelectorAll('[data-mo]').forEach(function (b) { b.onclick = function () { availMonth = b.dataset.mo; meAvail(main); }; });
    $('#ally', main).onclick = function () { main.querySelectorAll('.seg').forEach(function (g) { if (!g.querySelector('[aria-pressed="true"]')) g.querySelector('[data-a="yes"]').click(); }); };
    $('#save', main).onclick = function () {
      var list = Object.keys(changed).map(function (k) { var x = k.split('|'); return { date: x[0], venue: x[1], position: x[2], start: x[3], role: x[4], answer: changed[k] }; });
      if (!list.length) return toast('Nothing changed yet');
      meApi('me.availability', { answers: list }).then(function (r) { toast('Saved ' + r.saved + ' answers' + (r.emailed ? ' — we’ve emailed you a copy' : ' — thanks!')); me(parseHash()); }).catch(fail);
    };
  }

  function groupVenues(slots, iso) {
    var g = {}, order = [];
    slots.slice().sort(function (a, b) { return RL.window({ date: iso, start: a.start, end: a.end })[0] - RL.window({ date: iso, start: b.start, end: b.end })[0]; })
      .forEach(function (s) { if (!g[s.venue]) { g[s.venue] = []; order.push(s.venue); } g[s.venue].push(s); });
    return order.map(function (v) { return { venue: v, slots: g[v] }; });
  }

  function readFiles(input) {
    return Promise.all(Array.prototype.slice.call(input.files || [], 0, 6).map(function (f) {
      return new Promise(function (res, rej) {
        if (f.size > 12 * 1024 * 1024) return rej(new Error(f.name + ' is over 12MB'));
        var r = new FileReader(); r.onload = function () { res({ name: f.name, type: f.type, data: r.result }); }; r.onerror = rej; r.readAsDataURL(f);
      });
    }));
  }

  function meProfile(main) {
    var p = ME.person;
    var f = function (k, label, type) { return '<label class="f">' + label + '<input data-k="' + k + '" type="' + (type || 'text') + '" value="' + esc(p[k] || '') + '"></label>'; };
    main.innerHTML = '<h2>Your profile</h2><p class="muted">Used for bookings, promo and getting in touch. Only Buttons sees your contact details.</p><div class="stack" style="margin-top:12px;max-width:640px">' +
      '<div class="grid2">' + f('realName', 'Real name') + f('email', 'Email', 'email') + '</div><div class="grid2">' + f('phone', 'Phone', 'tel') + f('instagram', 'Instagram') + '</div>' + f('genres', 'Genres you play') +
      '<label class="f">Logo or press shots (for promo graphics)<input type="file" id="files" accept="image/*,.pdf,.ai,.eps,.svg" multiple></label><button class="btn go" id="save">Save profile</button></div>';
    $('#save', main).onclick = function () {
      var prof = {}; main.querySelectorAll('[data-k]').forEach(function (i) { prof[i.dataset.k] = i.value.trim(); });
      readFiles($('#files', main)).then(function (files) { return meApi('me.profile', { profile: prof, files: files }); }).then(function () { toast('Profile saved'); }).catch(fail);
    };
  }

  // ================================================================ SIGN-UP
  function join() {
    var main = shell('Join the roster', '', '<p class="muted">Loading…</p>');
    api('public.roster', {}).then(function (r) {
      var venues = r.venues.filter(function (v) { return v.code !== 'EVENTS'; });
      main.innerHTML = '<div style="max-width:640px"><h1>Join the REDLINE roster</h1><p class="muted" style="margin-top:8px">Fill this in once. Buttons will check it and, once you’re approved, email your personal link for sets and availability.</p>' +
        '<form class="stack" id="f" style="margin-top:18px"><div class="grid2"><label class="f">DJ / stage name<input name="name" required></label><label class="f">Real name<input name="realName"></label></div>' +
        '<div class="grid2"><label class="f">Email<input name="email" type="email" required></label><label class="f">Phone<input name="phone" type="tel"></label></div>' +
        '<div class="grid2"><label class="f">Instagram<input name="instagram" placeholder="@"></label><label class="f">Genres you play<input name="genres"></label></div>' +
        '<fieldset style="border:0;padding:0;margin:0"><legend class="small muted">What do you do?</legend><div class="chips" style="margin-top:6px">' + ROLES.map(function (x) { return '<button type="button" class="chip" data-role="' + x + '" aria-pressed="' + (x === 'DJ') + '">' + x + '</button>'; }).join('') + '</div></fieldset>' +
        '<fieldset style="border:0;padding:0;margin:0"><legend class="small muted">Where would you like to play?</legend><div class="chips" style="margin-top:6px">' + venues.map(function (v) { return '<button type="button" class="chip" data-ven="' + esc(v.name) + '" aria-pressed="false">' + esc(v.name) + '</button>'; }).join('') + '<button type="button" class="chip" data-ven="Special events" aria-pressed="false">Special events</button></div></fieldset>' +
        '<label class="f">A bit about you (experience, where you’ve played, mix link)<textarea name="about"></textarea></label>' +
        '<label class="f">Logo or press shots<input type="file" id="files" accept="image/*,.pdf,.svg" multiple></label>' +
        '<button class="btn go" type="submit">Send to Buttons</button></form></div>';
      main.querySelectorAll('.chip').forEach(function (c) { c.onclick = function () { c.setAttribute('aria-pressed', String(c.getAttribute('aria-pressed') !== 'true')); }; });
      $('#f', main).onsubmit = function (ev) {
        ev.preventDefault();
        var fd = new FormData(ev.target), prof = {}; fd.forEach(function (v, k) { prof[k] = String(v).trim(); });
        prof.roles = Array.prototype.map.call(main.querySelectorAll('[data-role][aria-pressed="true"]'), function (c) { return c.dataset.role; });
        prof.venues = Array.prototype.map.call(main.querySelectorAll('[data-ven][aria-pressed="true"]'), function (c) { return c.dataset.ven; });
        var btn = ev.target.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Sending…';
        readFiles($('#files', main)).then(function (files) { return api('join', { profile: prof, files: files }); })
          .then(function () { main.innerHTML = '<div class="hero-me"><div class="big">Thanks, ' + esc(prof.name) + '</div><p>Buttons has your details. Once you’re approved you’ll get an email with your personal roster link.</p></div>'; })
          .catch(function (e) { btn.disabled = false; btn.textContent = 'Send to Buttons'; fail(e); });
      };
    }).catch(fail);
  }

  // ================================================================ CLIENT + PUBLIC
  function lineupHtml(rows, showVenue) {
    var by = {}; rows.forEach(function (r) { (by[r.date] = by[r.date] || []).push(r); });
    var dates = Object.keys(by).sort();
    if (!dates.length) return '<div class="empty">Nothing on the roster yet.</div>';
    return dates.map(function (d) {
      var dl = dayLabel(d);
      return '<section class="night"><div class="night-head"><span class="d">' + esc(dl.d) + '</span><span class="wd">' + esc(dl.wd) + '</span>' + holPill(d) + '</div><div class="strip">' +
        by[d].sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; }).map(function (r) {
          return '<div class="set ' + (r.name ? (r.confirmed ? 'confirmed' : 'assigned') : 'open') + '" style="cursor:default"><span class="t">' + esc(RL.prettyTime(r.start)) + '<br>' + esc(RL.prettyTime(r.end)) + '</span><span class="who">' + esc(r.name || 'TBC') +
            '<span class="pos">' + esc(r.event ? r.event + ' @ ' + r.location : (showVenue ? r.venue + ' · ' : '') + r.position) + '</span></span><span class="st">' + (r.confirmed ? '<span class="good">✓</span>' : '') + '</span></div>';
        }).join('') + '</div></section>';
    }).join('');
  }

  function client(route) {
    var main = shell('Venue lineup', '', '<p class="muted">Loading…</p>');
    api('client.get', { code: route.q.c }).then(function (r) {
      main.innerHTML = '<h1>' + esc(r.venue.name) + '</h1><p class="muted">The next four weeks. ✓ means the DJ has confirmed.</p>' + lineupHtml(r.lineup) +
        '<div class="card stack" style="margin-top:28px;max-width:640px"><h2>Ask for a change</h2><p class="muted">Want a particular DJ, a different time, or a night cancelled? Tell Buttons here and it’s logged with the roster.</p><textarea class="in" id="msg"></textarea><button class="btn go" id="send">Send to Buttons</button></div>';
      $('#send', main).onclick = function () { var m = $('#msg', main).value.trim(); if (!m) return; api('client.request', { code: route.q.c, message: m }).then(function () { $('#msg', main).value = ''; toast('Sent to Buttons'); }).catch(fail); };
    }).catch(function (e) { main.innerHTML = '<div class="banner">' + esc(e.message) + '</div>'; });
  }

  var pubVenue = '';
  function publicView() {
    var main = shell('Lineups', '', '<p class="muted">Loading…</p>');
    api('public.roster', { venue: pubVenue }).then(function (r) {
      main.innerHTML = '<h1>Who’s playing</h1><div class="chips" style="margin:14px 0 4px"><button class="chip" data-v="" aria-pressed="' + (!pubVenue) + '">Everywhere</button>' +
        r.venues.map(function (v) { return '<button class="chip" data-v="' + esc(v.code) + '" aria-pressed="' + (pubVenue === v.code) + '">' + esc(v.code === 'EVENTS' ? 'Events' : v.name) + '</button>'; }).join('') + '</div>' +
        lineupHtml(r.lineup, !pubVenue) + '<p class="small muted" style="margin-top:28px">DJ? <a href="#/join">Join the roster</a></p>';
      main.querySelectorAll('[data-v]').forEach(function (b) { b.onclick = function () { pubVenue = b.dataset.v; publicView(); }; });
    }).catch(fail);
  }

  // ================================================================ router
  function route_() {
    closeSheet();
    var r = parseHash();
    if (r.path[0] === 'desk') return desk(r);
    if (r.path[0] === 'me') return me(r);
    if (r.path[0] === 'join') return join();
    if (r.path[0] === 'client') return client(r);
    return publicView();
  }
  window.addEventListener('hashchange', route_);
  route_();
})();

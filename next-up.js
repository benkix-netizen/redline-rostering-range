// "Next up" strip on the landing page: the next few gigs across the live
// venues (LKF, Discovery, Special Events), with an optional "show me" name
// filter remembered in this browser. Read-only: it only displays what the
// owner has put in the sheets. Parsing mirrors this-week.html.
(function () {
  "use strict";

  var TZ = "Australia/Melbourne";
  var MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
  var MONTH_ABBR = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  var STORE_KEY = "rrr-who";
  var LIST_DAYS = 14;   // how far ahead the list looks
  var LIST_MAX = 6;     // rows shown

  var VENUES = [
    { key: "lkf", name: "LKF Bar", sheetId: "18k60OYTIlCBkWXOLs4rSb-NsxnWrjwNsQlfjnWpqZwA",
      tabName: function (m, y) { return "Roster - " + MONTHS[m] + " " + y; } },
    { key: "discovery", name: "Discovery", sheetId: "1hgmPI32q6VIGeazKSpR6A_wzwP8l4sQqLMIlfZ2snng",
      tabName: function (m, y) { return MONTH_ABBR[m].toUpperCase() + " " + String(y).slice(-2); } }
  ];
  var EVENTS_SHEET_ID = "1HTuwQ4KZ2-UnH6HvytPC4DIfl8nKWJjIwXJxL97fQaU";

  function parseCsv(text) {
    var rows = [], row = [], field = "", q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else { q = false; } }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); field = ""; rows.push(row); row = [];
      } else field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return x !== ""; }); });
  }

  function fetchCsv(sheetId, name) {
    var url = "https://docs.google.com/spreadsheets/d/" + sheetId + "/gviz/tq?tqx=out:csv&sheet=" +
      encodeURIComponent(name) + "&headers=1&_=" + Date.now();
    return fetch(url, { cache: "no-store" })
      .then(function (res) { return res.ok ? res.text() : ""; })
      .then(function (t) {
        var rows = parseCsv(t || "");
        if (rows.length && /<html/i.test(rows[0][0] || "")) return [];
        return rows;
      })
      .catch(function () { return null; }); // null = network failure
  }

  function iso(y, m, d) {
    return y + "-" + String(m + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }
  function todayIso(offsetDays) {
    var d = new Date();
    d.setDate(d.getDate() + (offsetDays || 0));
    return d.toLocaleDateString("en-CA", { timeZone: TZ });
  }
  function clock(str) {
    str = String(str || "").trim();
    var m = /^(\d{1,2}):(\d{2})/.exec(str);
    if (m) return { h: +m[1], m: +m[2] };
    m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(str);
    if (m) return { h: (+m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0), m: m[2] ? +m[2] : 0 };
    return null;
  }
  function label12(c) {
    if (!c) return "";
    var h = c.h % 12 || 12;
    return h + (c.m ? ":" + String(c.m).padStart(2, "0") : "") + (c.h < 12 ? "am" : "pm");
  }
  // Nightclub hours: anything before 6am sorts after the evening sets.
  function sortMinutes(c) { return c ? ((c.h < 6 ? c.h + 24 : c.h) * 60 + c.m) : 9999; }

  function normalizeDate(raw) {
    var s = String(raw || "").trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
    if (m) {
      var y = m[3].length === 2 ? (+m[3] < 70 ? "20" : "19") + m[3] : m[3];
      return y + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
    }
    var dt = new Date(s);
    return isNaN(dt) ? s : iso(dt.getFullYear(), dt.getMonth(), dt.getDate());
  }

  function venueMonth(venue, monthIdx, year) {
    return fetchCsv(venue.sheetId, venue.tabName(monthIdx, year)).then(function (rows) {
      if (rows === null) return null;
      var title = (rows[0] && rows[0][0] || "").trim().toUpperCase();
      if (title !== (MONTHS[monthIdx] + " " + year).toUpperCase()) return [];
      var out = [];
      for (var i = 2; i < rows.length; i++) {
        var r = rows[i], a = (r[0] || "").trim();
        if (!a || a.indexOf(",") === -1) continue;
        var dm = /^(\d{1,2})\s+([A-Za-z]+)$/.exec(a.split(",")[1].trim());
        if (!dm) continue;
        var mi = MONTHS.indexOf(dm[2]);
        if (mi === -1) continue;
        var y = mi < monthIdx ? year + 1 : year;
        var s = clock(r[1]), e = clock(r[2]);
        if (!s || !e || !/^\d/.test(String(r[1]).trim())) continue;
        if (/^closed\b/i.test(String(r[5] || "").trim())) continue; // venue shut that night
        out.push({
          date: iso(y, mi, +dm[1]), start: s, time: label12(s) + "–" + label12(e),
          venue: venue.key, venueName: venue.name, who: (r[4] || "").trim(), role: ""
        });
      }
      return out;
    });
  }

  function eventsSlots() {
    return fetchCsv(EVENTS_SHEET_ID, "Events").then(function (rows) {
      if (rows === null) return null;
      if (rows.length < 2) return [];
      var idx = {};
      rows[0].forEach(function (h, i) { idx[String(h).trim()] = i; });
      return rows.slice(1).map(function (r) {
        var get = function (k) { return idx[k] === undefined ? "" : (r[idx[k]] || "").trim(); };
        var s = clock(get("Start")), e = clock(get("End"));
        return {
          date: normalizeDate(get("Date")), start: s,
          time: s ? label12(s) + (e ? "–" + label12(e) : "") : "",
          venue: "events", venueName: "Special Events",
          who: get("Assigned"), role: get("Role") + (get("Room") ? " · " + get("Room") : ""),
          event: get("Label"), status: get("Status")
        };
      }).filter(function (x) { return x.date && x.event && !/cancel/i.test(x.status); });
    });
  }

  // Active names on the Events sheet's Crew tab (regulars, not one-off guests).
  function eventsCrew() {
    return fetchCsv(EVENTS_SHEET_ID, "Crew").then(function (rows) {
      var names = {};
      if (!rows || rows.length < 2) return names;
      var head = rows[0].map(function (h) { return String(h).trim(); });
      var ni = head.indexOf("Name"), ai = head.indexOf("Active");
      rows.slice(1).forEach(function (r) {
        var name = (r[ni] || "").trim();
        var active = ai < 0 ? "" : (r[ai] || "").trim().toUpperCase();
        if (name && active !== "FALSE") names[name] = true;
      });
      return names;
    });
  }

  function loadAll() {
    var now = new Date(), jobs = [];
    [0, 1].forEach(function (off) {
      var d = new Date(now.getFullYear(), now.getMonth() + off, 1);
      VENUES.forEach(function (v) { jobs.push(venueMonth(v, d.getMonth(), d.getFullYear())); });
    });
    jobs.push(eventsSlots());
    return Promise.all([Promise.all(jobs), eventsCrew()]).then(function (out) {
      var parts = out[0];
      var failed = parts.every(function (p) { return p === null; });
      var all = [];
      parts.forEach(function (p) { if (p) all = all.concat(p); });
      return { failed: failed, slots: all, eventsCrew: out[1] };
    });
  }

  // ---- render ----
  var body = document.getElementById("next-body");
  var greet = document.getElementById("greeting");
  var picker = document.getElementById("who-picker");
  if (!body || !picker) return;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function dayLabel(dateIso) {
    if (dateIso === todayIso(0)) return "Tonight";
    if (dateIso === todayIso(1)) return "Tomorrow";
    var p = dateIso.split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" });
  }
  function storeGet() { try { return localStorage.getItem(STORE_KEY) || ""; } catch (e) { return ""; } }
  function storeSet(v) { try { v ? localStorage.setItem(STORE_KEY, v) : localStorage.removeItem(STORE_KEY); } catch (e) {} }

  var upcoming = [];

  function render() {
    var who = picker.value;
    var list = who ? upcoming.filter(function (s) { return s.who === who; }) : upcoming;
    var weekEnd = todayIso(7);
    var weekCount = list.filter(function (s) { return s.date < weekEnd; }).length;

    if (who) {
      var first = who.split(/\s+/)[0];
      greet.textContent = weekCount === 0
        ? "Hey " + first + " 👋 nothing on this week. Enjoy the night off 😎"
        : "Hey " + first + " 👋 you've got " + weekCount + (weekCount === 1 ? " set" : " sets") + " this week 🔥";
    } else {
      greet.textContent = "";
    }

    var shown = list.slice(0, LIST_MAX);
    if (!shown.length) {
      body.innerHTML = '<p class="next-note">' + (who
        ? "No gigs for you in the next two weeks."
        : "Nothing rostered in the next two weeks yet. Check back soon 👀") + "</p>";
      return;
    }
    body.innerHTML = '<ul class="gig-list">' + shown.map(function (s) {
      var detail = s.venue === "events" ? esc(s.event) + (s.role ? " · " + esc(s.role) : "") : "";
      var main;
      if (who) {
        // Your own gigs: the venue is the headline, your name is implied.
        main = '<span class="gig-venue ' + s.venue + '">' + esc(s.venueName) + "</span>" +
          (detail ? "<small>" + detail + "</small>" : "");
      } else {
        main = (s.who ? esc(s.who) : '<span class="tbc">TBC</span>') +
          (detail ? "<small>" + detail + "</small>" : "");
      }
      return '<li class="gig' + (who ? " mine" : "") + '">' +
        '<span class="gig-when">' + esc(dayLabel(s.date)) + "<small>" + esc(s.time) + "</small></span>" +
        '<span class="gig-what">' + main + "</span>" +
        (who ? "" : '<span class="gig-venue ' + s.venue + '">' + esc(s.venueName) + "</span>") +
        "</li>";
    }).join("") + "</ul>";
  }

  loadAll().then(function (res) {
    if (res.failed) {
      body.innerHTML = '<p class="next-note">Couldn\'t reach the roster sheets right now. Try the full week view below.</p>';
      return;
    }
    var from = todayIso(0), to = todayIso(LIST_DAYS);
    upcoming = res.slots
      .filter(function (s) { return s.date >= from && s.date < to; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : sortMinutes(a.start) - sortMinutes(b.start); });

    var names = {};
    res.slots.forEach(function (s) {
      // Special-event guests aren't regulars: only list them if they're on the Events Crew tab.
      if (s.who && (s.venue !== "events" || res.eventsCrew[s.who])) names[s.who] = true;
    });
    Object.keys(names).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (n) {
      var o = document.createElement("option");
      o.value = n; o.textContent = n;
      picker.appendChild(o);
    });
    var saved = storeGet();
    if (saved && names[saved]) picker.value = saved;
    picker.disabled = false;
    picker.addEventListener("change", function () { storeSet(picker.value); render(); });
    render();
  });
})();

/* Sheet access. Everything is stored as plain text (the tabs are formatted
 * "Plain text"), read with getDisplayValues so times stay "21:00". */

var TZ = 'Australia/Melbourne';
var _cache = {};

function prop_(k, d) {
  var v = PropertiesService.getScriptProperties().getProperty(k);
  return v == null || v === '' ? d : v;
}
function hq_() { return SpreadsheetApp.openById(prop_('HQ_ID')); }

function sheet_(name) {
  var sh = hq_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab ' + name + ' — run setup()');
  return sh;
}

function rows_(name) {
  if (_cache[name]) return _cache[name];
  var sh = sheet_(name);
  var vals = sh.getDataRange().getDisplayValues();
  var head = vals[0] || SCHEMA[name];
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    var r = vals[i];
    if (!r.join('')) continue;
    var o = { _row: i + 1 };
    for (var j = 0; j < head.length; j++) o[head[j]] = r[j];
    out.push(o);
  }
  _cache[name] = out;
  return out;
}

function toRow_(name, obj) {
  return SCHEMA[name].map(function (h) { var v = obj[h]; return v == null ? '' : String(v); });
}

function append_(name, obj) {
  var sh = sheet_(name);
  var r = sh.getLastRow() + 1;
  var row = toRow_(name, obj);
  sh.getRange(r, 1, 1, row.length).setNumberFormat('@').setValues([row]);
  obj._row = r;
  if (_cache[name]) _cache[name].push(obj);
  return obj;
}

function appendMany_(name, objs) {
  if (!objs.length) return;
  var sh = sheet_(name);
  var r = sh.getLastRow() + 1;
  var vals = objs.map(function (o) { return toRow_(name, o); });
  sh.getRange(r, 1, vals.length, vals[0].length).setNumberFormat('@').setValues(vals);
  delete _cache[name];
}

function update_(name, obj) {
  if (!obj._row) throw new Error('update_ without row');
  var row = toRow_(name, obj);
  sheet_(name).getRange(obj._row, 1, 1, row.length).setNumberFormat('@').setValues([row]);
}

/** Replace every row matching `match` with `objs` (used for small tabs: Access, Slots). */
function replaceWhere_(name, match, objs) {
  var keep = rows_(name).filter(function (r) { return !match(r); });
  var all = keep.concat(objs);
  var sh = sheet_(name);
  var head = SCHEMA[name];
  var last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, head.length).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, head.length).setNumberFormat('@').setValues(all.map(function (o) { return toRow_(name, o); }));
  delete _cache[name];
}

function find_(name, key, val) {
  var rs = rows_(name);
  for (var i = 0; i < rs.length; i++) if (rs[i][key] === val) return rs[i];
  return null;
}

function newId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 8); }
function token_(n) { return Utilities.getUuid().replace(/-/g, '').slice(0, n || 24); }

/** Local Melbourne time: { iso: '2026-12-01 15:04', date, time, min }. */
function now_() {
  var s = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  var d = s.slice(0, 10), t = s.slice(11);
  return { iso: s, date: d, time: t, min: RL.dayNum(d) * 1440 + RL.toMin(t) };
}

/** Everything the rules need, in one object. */
function ctx_() {
  var log = rows_('ChangeLog').map(function (l) { var o = Object.assign({}, l); o.at = +l.at || null; return o; });
  return {
    people: rows_('People'), access: rows_('Access'), venues: rows_('Venues'), slots: rows_('Slots'),
    closures: rows_('Closures'), events: rows_('Events'), shifts: rows_('Shifts'), avail: rows_('Availability'),
    log: log, requests: rows_('Requests'), nowLocalMin: now_().min, threshold: +prop_('OFFENDER_THRESHOLD', 4), punctuality: punctuality_(now_())
  };
}

function strip_(o) { var c = {}; for (var k in o) if (k !== '_row') c[k] = o[k]; return c; }

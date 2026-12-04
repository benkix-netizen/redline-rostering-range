/* One-time setup. Run setup() once from the Apps Script editor (signed in
 * as benki@redlineartistry.com), then deploy as a web app. */

var DEFAULTS = {
  HQ_ID: '1ICA6iGJaQENOP3pZMgh88X1RmHJQD9Vf3az5fRbj1zw',
  ADMIN_EMAIL: 'benki@redlineartistry.com',
  SITE_URL: 'https://benkix-netizen.github.io/redline-rostering-range/hq/',
  OFFENDER_THRESHOLD: '4',
  AVAIL_DEADLINE_DAY: '25',
  AVAIL_TRACK_FROM: '2026-12',
  INVOICE_FOLDER_ID: '1Z0X5G9Y5cGGZ5ps5PjVBsrjm4u6XrNpY',  // shared invoices folder
  TRACKER_ID: '1mqcUfxb4JWZhon2fBlOezaWFdIqS8afghQGJeGjC8sc',         // [2026] Benki Income & Expense Tracker
  HOLIDAY_OVERRIDES: '{}',      // e.g. {"afl2027":"2027-09-24"} once the AFL confirms Grand Final Friday  // first month late availability is tracked (earlier months weren't in this system)   // availability for a month is due on this day of the month before
  MAIL_MODE: 'test',           // 'test' sends every email to you only; switch to 'live' when happy
  LEGACY_LKF: '18k60OYTIlCBkWXOLs4rSb-NsxnWrjwNsQlfjnWpqZwA',
  LEGACY_NEO: '1hw_Pa2fzNC18LoXNs2BPZA1caFtNi2-gxE7wYj9AhXs',
  LEGACY_DISC: '1hgmPI32q6VIGeazKSpR6A_wzwP8l4sQqLMIlfZ2snng'
};

function setup() {
  var props = PropertiesService.getScriptProperties();
  Object.keys(DEFAULTS).forEach(function (k) { if (!props.getProperty(k)) props.setProperty(k, DEFAULTS[k]); });
  if (!props.getProperty('ADMIN_KEY')) props.setProperty('ADMIN_KEY', token_(32));
  if (!props.getProperty('LINK_SECRET')) props.setProperty('LINK_SECRET', token_(32));

  var ss = hq_();
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var head = SCHEMA[name];
    var cur = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getDisplayValues()[0];
    if (cur.join('') === '') sh.getRange(1, 1, 1, head.length).setValues([head]);
    else head.forEach(function (h, i) { if (cur[i] !== h) throw new Error(name + ' column ' + (i + 1) + ' should be "' + h + '" but is "' + cur[i] + '"'); });
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground('#111111').setFontColor('#ffffff');
    sh.getRange(1, 1, sh.getMaxRows(), head.length).setNumberFormat('@');
    // Warn anyone editing by hand; the site is the way in.
    var prot = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET)[0] || sh.protect();
    prot.setDescription('Change the roster through the REDLINE Roster site so every change has a reason.').setWarningOnly(true);
  });

  // Folders for DJ assets and weekly backups (in the account running this).
  if (!props.getProperty('ASSETS_FOLDER_ID')) {
    var it = DriveApp.getFoldersByName('ALL DJ ASSETS');
    props.setProperty('ASSETS_FOLDER_ID', (it.hasNext() ? it.next() : DriveApp.createFolder('ALL DJ ASSETS')).getId());
  }
  if (!props.getProperty('BACKUP_FOLDER_ID')) {
    var bt = DriveApp.getFoldersByName('Roster HQ backups');
    props.setProperty('BACKUP_FOLDER_ID', (bt.hasNext() ? bt.next() : DriveApp.createFolder('Roster HQ backups')).getId());
  }

  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('tick').timeBased().everyMinutes(15).create();
  ScriptApp.newTrigger('daily').timeBased().atHour(10).everyDays(1).inTimezone(TZ).create();
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('processCommands').timeBased().everyMinutes(1).create();
  refreshUpcoming_();

  Logger.log('Setup done.');
  Logger.log('Your desk link (keep it private): ' + props.getProperty('SITE_URL') + '#/desk?k=' + props.getProperty('ADMIN_KEY'));
  Logger.log('Emails are in TEST mode (all go to you). When ready: set script property MAIL_MODE to live.');
}

/** Print the desk link again. */
function showDeskLink() {
  Logger.log(prop_('SITE_URL') + '#/desk?k=' + prop_('ADMIN_KEY'));
}

/** Once deployed, tell the site where the backend lives (prints the line to paste into config.js). */
function showApiUrl() { Logger.log("window.RL_API = '" + ScriptApp.getService().getUrl() + "';"); }

// ------------------------------------------------------------------ importing availability

function nameMap_() {
  var m = {};
  rows_('People').forEach(function (p) {
    [p.name].concat(RL.splitList(p.aliases)).forEach(function (n) { m[RL.norm(n).replace(/^dj\s+/, '')] = p.id; });
  });
  return m;
}

var MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** "17 Dec" + "December 2026" / "2026-12-17" / "17/12/2026" / Date -> ISO. */
function parseDate_(v, monthHint) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[0];
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  if ((m = s.match(/^(\d{1,2})\s+([A-Za-z]{3})/))) {
    var mon = MONTHS_[m[2].toLowerCase()], yr = +(String(monthHint || '').match(/\d{4}/) || [new Date().getFullYear()])[0];
    var hintMon = MONTHS_[String(monthHint || '').slice(0, 3).toLowerCase()];
    if (hintMon === 12 && mon === 1) yr++;              // "1 Jan" on the December form
    return yr + '-' + ('0' + mon).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  return '';
}

/** Copy one month of availability from the three old venue sheets into HQ (skips ones already copied). */
function importAvailability(month) {
  month = month || Utilities.formatDate(new Date(), TZ, 'yyyy-MM');
  var names = nameMap_(), out = [], unknown = {};
  var have = {}; rows_('Availability').forEach(function (a) { have[[a.personId, a.date, a.venue, a.position].join('|')] = 1; });
  var slots = rows_('Slots');
  function push(name, date, venue, position, start, answer, at) {
    var id = names[RL.norm(name).replace(/^dj\s+/, '')];
    if (!id) { unknown[name] = 1; return; }
    if (!date || date.slice(0, 7) !== month) return;
    var k = [id, date, venue, position].join('|'); if (have[k]) return; have[k] = 1;
    out.push({ at: at || 'imported', personId: id, date: date, venue: venue, role: venue === 'NEO' && position === 'MC' ? 'MC' : 'DJ', position: position, start: start, answer: RL.norm(answer), note: 'imported' });
  }
  function slotFor(venue, date, label) {
    var wd = RL.weekday(date), t = String(label).split(/[–-]/)[0];
    var m = RL.toMin(t.trim());
    var sl = slots.filter(function (s) { return s.venue === venue && s.weekday === wd && RL.toMin(s.start) === m; })[0];
    return sl ? [sl.position, sl.start] : [label, ''];
  }
  // LKF + Discovery: Submitted at | DJ name | Month | Date | Day | Set time | Availability
  [['LKF', 'LEGACY_LKF'], ['DISC', 'LEGACY_DISC']].forEach(function (pair) {
    var id = prop_(pair[1]); if (!id) return;
    var sh = SpreadsheetApp.openById(id).getSheetByName('Availability'); if (!sh) return;
    var vals = sh.getDataRange().getDisplayValues(), head = vals[0].map(RL.norm);
    var c = function (re) { for (var i = 0; i < head.length; i++) if (re.test(head[i])) return i; return -1; };
    var iName = c(/name/), iMonth = c(/^month/), iDate = c(/^date/), iSet = c(/set|slot|time/), iAns = c(/avail/), iAt = c(/submit|time ?stamp/);
    vals.slice(1).forEach(function (r) {
      var date = parseDate_(r[iDate], iMonth >= 0 ? r[iMonth] : month);
      var sl = slotFor(pair[0], date, r[iSet]);
      push(r[iName], date, pair[0], sl[0], sl[1], r[iAns], iAt >= 0 ? r[iAt] : '');
    });
  });
  // NEO: Timestamp | Name | Email | Date | Role(position) | Availability
  var neo = prop_('LEGACY_NEO');
  if (neo) {
    var nsh = SpreadsheetApp.openById(neo).getSheetByName('Availability');
    if (nsh) nsh.getDataRange().getDisplayValues().slice(1).forEach(function (r) {
      var date = parseDate_(r[3]);
      var pos = String(r[4]).trim(); if (RL.norm(pos) === 'media') pos = '';
      var sl = slots.filter(function (s) { return s.venue === 'NEO' && RL.norm(s.position) === RL.norm(pos); })[0];
      push(r[1], date, 'NEO', pos, sl ? sl.start : '', r[5], r[0]);
    });
  }
  appendMany_('Availability', out);
  Logger.log('Imported ' + out.length + ' answers for ' + month + '. Unknown names: ' + Object.keys(unknown).join(', '));
  return out.length;
}

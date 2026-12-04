/* Month-end: check the month, preview invoices, then (on your tap) create
 * the invoice sheet from last month's, a one-page A4 PDF without gridlines,
 * and a Gmail draft in the Redline inbox. Nothing is ever sent, and tracker
 * rows are only written when you tap "Log to tracker".
 *
 * Template rules (from Benki's invoices): A9 invoice date, A11 invoice no,
 * lines from row 14 down to the row above GRAND TOTAL (A section, B date
 * text, C item, E qty, F price, G =F*E), GRAND TOTAL =SUM(G14:Gn).
 * Rows are never deleted; unused line rows are cleared. If there are more
 * lines than rows, rows are inserted above GRAND TOTAL.
 */

var INVOICE_FOLDER_DEFAULT = '1Z0X5G9Y5cGGZ5ps5PjVBsrjm4u6XrNpY';
var TRACKER_DEFAULT = '1mqcUfxb4JWZhon2fBlOezaWFdIqS8afghQGJeGjC8sc';

function billingFor_(venue) {
  var b = rows_('Billing').filter(function (x) { return x.venue === venue && RL.norm(x.active) !== 'no'; })[0];
  if (!b) throw new Error('No billing set up for ' + venue);
  return b;
}

/** Preview + checks for every billed venue in a month. */
function monthEnd_(month) {
  var n = now_(), people = RL.indexBy(rows_('People'), 'id');
  var checks = rows_('MonthChecks').filter(function (c) { return c.month === month; });
  var invs = rows_('Invoices').filter(function (i) { return i.month === month; });
  return {
    month: month,
    venues: rows_('Billing').filter(function (b) { return RL.norm(b.active) !== 'no'; }).map(function (b) {
      var pv = RL.invoiceLines(month, b, rows_('Shifts'), rows_('Slots'), rows_('Closures'), people, holidayOverrides_());
      return {
        venue: b.venue, client: b.client, preview: pv,
        issues: RL.monthIssues(month, b.venue, rows_('Shifts'), people, n.date),
        checked: checks.filter(function (c) { return c.venue === b.venue && !c.personId && c.status === 'checked'; }).length > 0,
        djConfirms: checks.filter(function (c) { return c.venue === b.venue && c.personId; }).map(strip_),
        invoice: invs.filter(function (i) { return i.venue === b.venue; }).map(strip_)[0] || null
      };
    })
  };
}

function markChecked_(month, venue, on) {
  replaceWhere_('MonthChecks', function (c) { return c.month === month && c.venue === venue && !c.personId; },
    on ? [{ month: month, venue: venue, personId: '', status: 'checked', at: now_().iso, note: '' }] : []);
  return {};
}

/** Email each DJ who played that month their list of sets to confirm (or flag) in one tap. */
function askDjsToConfirm_(month, venue) {
  var sets = rows_('Shifts').filter(function (s) { return s.venue === venue && String(s.date).slice(0, 7) === month && s.personId && s.status !== 'cancelled' && s.published; });
  var per = {}; sets.forEach(function (s) { (per[s.personId] = per[s.personId] || []).push(s); });
  var sent = 0, admin = RL.norm(prop_('ADMIN_EMAIL')), me = (rows_('Billing').filter(function (b) { return b.venue === venue; })[0] || {}).personId;
  Object.keys(per).forEach(function (pid) {
    var p = find_('People', 'id', pid); if (!p || !p.email || pid === me || RL.norm(p.email) === admin) return;
    var list = per[pid].sort(function (a, b) { return RL.window(a)[0] - RL.window(b)[0]; }).map(function (s) {
      return '<tr><td style="padding:4px 14px 4px 0">' + RL.prettyDate(s.date) + '</td><td style="padding:4px 0">' + RL.prettyTime(s.start) + '–' + RL.prettyTime(s.actualEnd || s.end) + (s.actualEnd && s.actualEnd !== s.end ? ' (finished ' + RL.prettyTime(s.actualEnd) + ')' : '') + '</td></tr>';
    }).join('');
    var mo = RL.monthName(month);
    if (send_(p.email, 'Check your ' + mo + ' sets at ' + venue, '<p>Hey ' + esc_(p.name) + ", before invoicing, here's what the roster says you played at " + esc_(venue) + ' in ' + mo + ':</p><table>' + list + '</table>' +
      button_(link_('monthok', { p: pid, m: month, v: venue }), '✅ All correct') + button_(link_('monthfix', { p: pid, m: month, v: venue }), '✏️ Something’s wrong', '#444'))) sent++;
  });
  return { sent: sent };
}

function djMonthReply_(pid, month, venue, ok, note) {
  replaceWhere_('MonthChecks', function (c) { return c.month === month && c.venue === venue && c.personId === pid; },
    [{ month: month, venue: venue, personId: pid, status: ok ? 'confirmed' : 'flagged', at: now_().iso, note: note || '' }]);
  if (!ok) mailAdmin_(personName_(pid) + ' flagged their ' + RL.monthName(month) + ' sets at ' + venue, '<p>' + esc_(personName_(pid)) + ' says something’s wrong with their ' + RL.monthName(month) + ' sets at ' + esc_(venue) + ':</p><blockquote>' + esc_(note) + '</blockquote>' + button_(siteUrl_('#/desk/month'), 'Open month end'));
}

/** Next invoice number across all clients: highest B#### in the invoices folder + 1. */
function nextInvoiceNumber_() {
  var it = DriveApp.getFolderById(prop_('INVOICE_FOLDER_ID', INVOICE_FOLDER_DEFAULT)).getFiles(), max = 0;
  while (it.hasNext()) { var m = it.next().getName().match(/^B0*(\d+)/); if (m) max = Math.max(max, +m[1]); }
  rows_('Invoices').forEach(function (i) { var m = String(i.number).match(/(\d+)/); if (m) max = Math.max(max, +m[1]); });
  return 'B' + ('0000' + (max + 1)).slice(-4);
}

function fill_(t, vars) { return String(t || '').replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ''; }); }

/** Create the invoice sheet, A4 PDF and Gmail draft for one venue's month. */
function createInvoice_(month, venue) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (rows_('Invoices').some(function (i) { return i.month === month && i.venue === venue; })) throw new Error('Already invoiced ' + venue + ' for ' + RL.monthName(month) + '. Delete its row in the Invoices tab to redo it.');
    if (!rows_('MonthChecks').some(function (c) { return c.month === month && c.venue === venue && !c.personId && c.status === 'checked'; })) throw new Error('Tick “Checked” for ' + venue + ' first.');
    var b = billingFor_(venue);
    var pv = RL.invoiceLines(month, b, rows_('Shifts'), rows_('Slots'), rows_('Closures'), RL.indexBy(rows_('People'), 'id'), holidayOverrides_());
    if (!pv.total) throw new Error('Nothing to invoice for ' + venue + ' in ' + RL.monthName(month));
    var number = nextInvoiceNumber_(), n = now_();
    var title = number + ' - ' + (b.titleName || b.client) + ' (' + RL.monthName(month) + ' ' + month.slice(0, 4) + ')';
    var folder = DriveApp.getFolderById(prop_('INVOICE_FOLDER_ID', INVOICE_FOLDER_DEFAULT));
    var copy = DriveApp.getFileById(b.templateId).makeCopy(title, folder);
    var ss = SpreadsheetApp.openById(copy.getId()), sh = ss.getSheets()[0];

    // Find GRAND TOTAL, keep every row, insert more only if needed.
    var colE = sh.getRange(1, 5, sh.getMaxRows(), 1).getDisplayValues(), totalRow = 0;
    for (var i = 13; i < colE.length; i++) if (/GRAND TOTAL/i.test(colE[i][0])) { totalRow = i + 1; break; }
    if (!totalRow) throw new Error('Couldn’t find GRAND TOTAL in the template');
    var first = 14, avail = totalRow - first;
    if (pv.lines.length > avail) { sh.insertRowsBefore(totalRow, pv.lines.length - avail); totalRow += pv.lines.length - avail; avail = pv.lines.length; }
    var vals = [], forms = [];
    for (var r = 0; r < avail; r++) {
      var l = pv.lines[r];
      vals.push(l ? [l.section || '', RL.invDate(l.date), l.item, '', l.qty, l.price] : ['', '', '', '', '', '']);
      forms.push([l ? '=F' + (first + r) + '*E' + (first + r) : '']);
    }
    sh.getRange(first, 1, avail, 6).setValues(vals);
    sh.getRange(first, 7, avail, 1).setFormulas(forms);
    sh.getRange(totalRow, 7).setFormula('=sum(G' + first + ':G' + (totalRow - 1) + ')');
    sh.getRange(9, 1).setValue(new Date(n.date + 'T12:00:00'));
    sh.getRange(11, 1).setValue(number);
    SpreadsheetApp.flush();

    // One A4 page, fitted, no gridlines.
    var url = 'https://docs.google.com/spreadsheets/d/' + copy.getId() + '/export?format=pdf&size=A4&portrait=true&scale=4&gridlines=false&printtitle=false&sheetnames=false&pagenum=UNDEFINED&fzr=false&top_margin=0.4&bottom_margin=0.4&left_margin=0.4&right_margin=0.4&gid=' + sh.getSheetId();
    var pdf = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } }).getBlob().setName(title + '.pdf');
    var pdfFile = folder.createFile(pdf);

    var vars = { no: number, month: RL.monthName(month), year: month.slice(0, 4), venue: (find_('Venues', 'code', venue) || {}).name || venue, total: RL.money(pv.total) };
    var body = fill_(b.greeting, vars) + '\n\n' + fill_(b.body, vars) + '\n\n' + fill_(b.signoff || 'Thank you,\nBenjamin Lew', vars);
    var draft = GmailApp.createDraft(b.emailTo, fill_(b.subject || 'DJ invoice {month}', vars), body, {
      cc: b.emailCc || undefined, bcc: b.emailBcc || undefined, attachments: [pdfFile.getBlob()], name: 'Benjamin Lew'
    });

    var rec = { id: newId_('I'), month: month, venue: venue, number: number, date: n.date, total: String(pv.total), sheetId: copy.getId(), pdfId: pdfFile.getId(),
      draftId: draft.getId(), createdAt: n.iso, trackerLogged: '', payoutTotal: String(pv.payoutTotal), notes: '' };
    append_('Invoices', rec);
    b.templateId = copy.getId(); update_('Billing', b); // next month copies this one
    logChange_({ action: 'invoice', reason: 'booking fix', note: title + ' — ' + RL.money(pv.total) + ' — Gmail draft ready (not sent)', by: 'admin' });
    return { invoice: strip_(rec), sheetUrl: ss.getUrl(), pdfUrl: pdfFile.getUrl() };
  } finally { lock.releaseLock(); }
}

/** Your go-ahead to write the tracker rows (income + linked DJ payout), in the tracker's own formats. */
function logToTracker_(invoiceId, payoutTotal) {
  var inv = find_('Invoices', 'id', invoiceId); if (!inv) throw new Error('Invoice not found');
  if (inv.trackerLogged) throw new Error('Already logged on ' + inv.trackerLogged);
  var b = billingFor_(inv.venue);
  var d = new Date(RL.dayNum(inv.date) * 86400000);
  var dmy = d.getUTCDate() + '/' + (d.getUTCMonth() + 1) + '/' + String(d.getUTCFullYear()).slice(2);
  var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCFullYear();
  var ym = String(d.getUTCFullYear()) + ('0' + (d.getUTCMonth() + 1)).slice(-2);
  var ref = String(+String(inv.number).replace(/\D/g, ''));
  var log = SpreadsheetApp.openById(prop_('TRACKER_ID', TRACKER_DEFAULT)).getSheetByName('Log');
  var rowsOut = [[dmy, 'Income', 'Client Income', b.trackerParty, 'DJ/Event services', RL.money(+inv.total), ref, '', dmy, mon, ym]];
  var pay = payoutTotal != null && payoutTotal !== '' ? +payoutTotal : +inv.payoutTotal;
  if (pay) rowsOut.push([dmy, 'Expense', 'Sub-Contractors', b.trackerParty, 'DJ payout - ' + b.trackerParty, RL.money(pay), ref, 'Linked cost against invoice ' + ref + ' (' + b.trackerParty + ')', dmy, mon, ym]);
  var start = log.getLastRow() + 1;
  log.getRange(start, 1, rowsOut.length, 11).setValues(rowsOut);
  inv.trackerLogged = now_().iso; inv.payoutTotal = String(pay); update_('Invoices', inv);
  return { rows: rowsOut.length };
}

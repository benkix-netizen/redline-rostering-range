/* Minimal in-memory stand-ins for the Apps Script services the backend uses,
 * so the whole backend can be exercised locally against the seed data. */
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');

function makeEnv(seed, opts) {
  opts = opts || {};
  const SCHEMA = require('../shared/schema.js');
  const sheets = {};
  Object.keys(SCHEMA).forEach(n => { sheets[n] = [SCHEMA[n].slice()]; });
  const put = (n, rows) => rows.forEach(r => sheets[n].push(SCHEMA[n].map(h => r[h] == null ? '' : String(r[h]))));
  put('People', seed.people); put('Access', seed.access); put('Venues', seed.venues); put('Slots', seed.slots);
  put('Closures', seed.closures); put('Billing', seed.billing || []); put('Shifts', seed.shifts); put('Availability', seed.avail || []);
  const mails = [], props = Object.assign({ HQ_ID: 'HQ', ADMIN_KEY: 'adminkey', LINK_SECRET: 'secret', ADMIN_EMAIL: 'benki@redlineartistry.com', SITE_URL: 'https://site/hq/', MAIL_MODE: 'live', ASSETS_FOLDER_ID: 'ASSETS' }, opts.props || {});
  let clock = opts.now || new Date('2026-12-01T04:00:00Z');
  const files = [], drafts = [], fetched = [];
  const copies = {}; let copyN = 0;
  function fakeSheet(rowsN) { // an invoice template: GRAND TOTAL in E at row rowsN
    const cells = {};
    const sheet = {
      getMaxRows: () => 60, getSheetId: () => 0,
      getRange(r, c, nr, nc) { nr = nr || 1; nc = nc || 1; return {
        getDisplayValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(cells[(r + i) + ',' + (c + j)] || ''); out.push(row); } return out; },
        setValues(v) { v.forEach((row, i) => row.forEach((x, j) => { cells[(r + i) + ',' + (c + j)] = String(x); })); return this; },
        setFormulas(v) { v.forEach((row, i) => row.forEach((x, j) => { cells[(r + i) + ',' + (c + j)] = x; })); return this; },
        setFormula(f) { cells[r + ',' + c] = f; return this; }, setValue(x) { cells[r + ',' + c] = x instanceof Date ? x.toISOString().slice(0, 10) : String(x); return this; } }; },
      insertRowsBefore(row, n) { const moved = {}; Object.keys(cells).forEach(k => { const [rr, cc] = k.split(',').map(Number); moved[(rr >= row ? rr + n : rr) + ',' + cc] = cells[k]; }); Object.keys(cells).forEach(k => delete cells[k]); Object.assign(cells, moved); },
      cells
    };
    cells[rowsN + ',5'] = 'GRAND TOTAL';
    return sheet;
  }

  function range(name, r, c, nr, nc) {
    return {
      setNumberFormat() { return this; },
      setValues(v) { for (let i = 0; i < nr; i++) { while (sheets[name].length < r + i) sheets[name].push(Array(SCHEMA[name].length).fill('')); sheets[name][r - 1 + i] = v[i].map(String); } return this; },
      clearContent() { for (let i = 0; i < nr; i++) if (sheets[name][r - 1 + i]) sheets[name][r - 1 + i] = Array(SCHEMA[name].length).fill(''); return this; },
      getDisplayValues() { return sheets[name].slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); }
    };
  }
  const trackerRows = [['Date']];
  const tracker = { getSheetByName: () => ({ getLastRow: () => trackerRows.length, getRange: (r, c, nr, nc) => ({ setValues: v => v.forEach(x => trackerRows.push(x)) }) }) };
  const ss = {
    getSheetByName(n) {
      if (!sheets[n]) return null;
      return {
        getDataRange() { return { getDisplayValues: () => sheets[n].map(r => r.slice()) }; },
        getLastRow() { let i = sheets[n].length; while (i > 1 && !sheets[n][i - 1].join('')) i--; return i; },
        getRange(r, c, nr, nc) { return range(n, r, c, nr || 1, nc || 1); }
      };
    }
  };
  const ctx = {
    console,
    SpreadsheetApp: { openById: id => copies[id] ? { getSheets: () => [copies[id]], getUrl: () => 'https://sheet/' + id } : (id === 'TRACKER' ? tracker : ss), flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] == null ? null : props[k], setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: {
      formatDate(d, tz, fmt) {
        const s = new Date(d.getTime() + 11 * 3600e3).toISOString(); // Melbourne summer time
        return fmt === 'yyyy-MM-dd HH:mm' ? s.slice(0, 10) + ' ' + s.slice(11, 16) : fmt === 'yyyy-MM' ? s.slice(0, 7) : s.slice(0, 10);
      },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (s, k) => Array.from(crypto.createHmac('sha256', k).update(s).digest()),
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64Decode: s => Array.from(Buffer.from(s, 'base64')),
      newBlob: (b, t, n) => ({ b, t, n })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => { const m = {}; return { get: k => m[k] || null, put: (k, v) => { m[k] = v; }, remove: k => { delete m[k]; } }; } },
    MailApp: { sendEmail: o => mails.push(o) },
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script/exec' }), getOAuthToken: () => 'tok' },
    UrlFetchApp: { fetch: (u) => { fetched.push(u); return { getBlob: () => ({ setName(n) { this.n = n; return this; }, n: '' }) }; } },
    GmailApp: { createDraft: (to, subj, body, o) => { drafts.push({ to, subj, body, o }); return { getId: () => 'D' + drafts.length }; } },
    DriveApp: {
      getFileById: id => ({ makeCopy: (title) => { const nid = 'COPY' + (++copyN); copies[nid] = fakeSheet(opts.templateRows || 43); copies[nid].title = title; return { getId: () => nid }; } }),
      getFolderById: id => ({ getFiles: () => { const names = (opts.folderFiles || []).slice(); return { hasNext: () => names.length > 0, next: () => ({ getName: () => names.shift() }) }; }, getId: () => id, getFoldersByName: () => ({ hasNext: () => false }), createFolder: n => ({ getId: () => 'F-' + n, createFile: b => { files.push(b); return { getId: () => 'PDF' + files.length, getUrl: () => 'https://pdf', getBlob: () => b }; } }), createFile: b => { files.push(b); return { getId: () => 'PDF' + files.length, getUrl: () => 'https://pdf', getBlob: () => b }; } })
    },
    HtmlService: { createHtmlOutput: h => ({ html: h, setTitle() { return this; }, addMetaTag() { return this; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.getTime()); } static now() { return clock.getTime(); } }
  };
  vm.createContext(ctx);
  ['Core', 'Schema', 'Data', 'Roster', 'Mail', 'Api', 'Jobs', 'Setup', 'Voice', 'Invoice'].forEach(f =>
    vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/' + f + '.gs', 'utf8'), ctx, { filename: f + '.gs' }));
  return {
    ctx, sheets, mails, files, props, drafts, fetched, copies, trackerRows,
    setNow(d) { clock = d; },
    reset() { vm.runInContext('_cache = {}', ctx); },
    post(body) { vm.runInContext('_cache = {}', ctx); return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text); },
    get(params) { vm.runInContext('_cache = {}', ctx); return ctx.doGet({ parameter: params }); },
    run(code) { vm.runInContext('_cache = {}', ctx); return vm.runInContext(code, ctx); }
  };
}
module.exports = makeEnv;

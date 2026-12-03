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
  put('Closures', seed.closures); put('Shifts', seed.shifts); put('Availability', seed.avail || []);
  const mails = [], props = Object.assign({ HQ_ID: 'HQ', ADMIN_KEY: 'adminkey', LINK_SECRET: 'secret', ADMIN_EMAIL: 'benki@redlineartistry.com', SITE_URL: 'https://site/hq/', MAIL_MODE: 'live', ASSETS_FOLDER_ID: 'ASSETS' }, opts.props || {});
  let clock = opts.now || new Date('2026-12-01T04:00:00Z');
  const files = [];

  function range(name, r, c, nr, nc) {
    return {
      setNumberFormat() { return this; },
      setValues(v) { for (let i = 0; i < nr; i++) { while (sheets[name].length < r + i) sheets[name].push(Array(SCHEMA[name].length).fill('')); sheets[name][r - 1 + i] = v[i].map(String); } return this; },
      clearContent() { for (let i = 0; i < nr; i++) if (sheets[name][r - 1 + i]) sheets[name][r - 1 + i] = Array(SCHEMA[name].length).fill(''); return this; },
      getDisplayValues() { return sheets[name].slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); }
    };
  }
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
    SpreadsheetApp: { openById: () => ss },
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
    ScriptApp: { getService: () => ({ getUrl: () => 'https://script/exec' }) },
    DriveApp: {
      getFolderById: id => ({ getId: () => id, getFoldersByName: () => ({ hasNext: () => false }), createFolder: n => ({ getId: () => 'F-' + n, createFile: b => files.push(b) }), createFile: b => files.push(b) })
    },
    HtmlService: { createHtmlOutput: h => ({ html: h, setTitle() { return this; }, addMetaTag() { return this; } }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.getTime()); } static now() { return clock.getTime(); } }
  };
  vm.createContext(ctx);
  ['Core', 'Schema', 'Data', 'Roster', 'Mail', 'Api', 'Jobs', 'Setup', 'Voice'].forEach(f =>
    vm.runInContext(fs.readFileSync(__dirname + '/../apps-script/' + f + '.gs', 'utf8'), ctx, { filename: f + '.gs' }));
  return {
    ctx, sheets, mails, files, props,
    setNow(d) { clock = d; },
    reset() { vm.runInContext('_cache = {}', ctx); },
    post(body) { vm.runInContext('_cache = {}', ctx); return JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text); },
    get(params) { vm.runInContext('_cache = {}', ctx); return ctx.doGet({ parameter: params }); },
    run(code) { vm.runInContext('_cache = {}', ctx); return vm.runInContext(code, ctx); }
  };
}
module.exports = makeEnv;

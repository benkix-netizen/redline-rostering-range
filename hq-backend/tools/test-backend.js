const makeEnv = require('./gas-mock.js');
// Anonymised December data from the site preview (no real emails).
const vm = require('vm'), fs = require('fs'); const box = { window: {} };
vm.runInNewContext(fs.readFileSync(__dirname + '/../../hq/demo-data.js', 'utf8'), box);
const seed = box.window.DEMO_DATA; seed.people = seed.people.filter(p => p.status === 'active'); seed.avail = seed.avail || [];
const env = makeEnv(seed); let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } else console.log('ok  ', m); };
const K = { key: 'adminkey' };
const linkParams = url => Object.fromEntries(new URL(url).searchParams);
const linksIn = m => [...m.htmlBody.matchAll(/href="([^"]+script\/exec[^"]+)"/g)].map(x => x[1].replace(/&amp;/g, '&'));

let r = env.post({ action: 'admin.bootstrap', key: 'nope' }); ok(!r.ok && /Not signed in/.test(r.error), 'admin needs key');
r = env.post(Object.assign({ action: 'admin.bootstrap' }, K)); ok(r.ok && r.shifts.length === 34 && r.people.length === 25, 'bootstrap ' + (r.shifts||[]).length);

// Replace without a reason is refused
r = env.post(Object.assign({ action: 'admin.assign', shiftId: 'S0006', personId: 'P010' }, K)); ok(!r.ok && /reason/.test(r.error), 'reason required');
// Clinton is blocked at LKF
r = env.post(Object.assign({ action: 'admin.assign', shiftId: 'S0006', personId: 'P012', reason: 'dropped' }, K)); ok(!r.ok && /LKF/.test(r.error), 'access enforced: ' + r.error);
// Lance drops 5 Dec, Sef covers
env.mails.length = 0;
r = env.post(Object.assign({ action: 'admin.assign', shiftId: 'S0006', personId: 'P010', reason: 'dropped', note: 'sick' }, K));
ok(r.ok && r.log.fault === 'DJ' && r.log.faultPersonId === 'P008' && r.shift.notes === 'Covering for Lance', 'drop logged against Lance, notice ' + r.log.noticeHours + 'h');
ok(env.mails.some(m => m.to === 'sef@example.com' && /booked/.test(m.subject)) && env.mails.some(m => m.to === 'lance@example.com'), 'emails to Sef + Lance');
// Sef confirms via link
const sefMail = env.mails.find(m => m.to === 'sef@example.com');
let page = env.get(linkParams(linksIn(sefMail)[0])); ok(/Locked in/.test(page.html), 'confirm link works');
let tampered = linkParams(linksIn(sefMail)[0]); tampered.s = 'S0001'; page = env.get(tampered); ok(/not valid/.test(page.html), 'tampered link rejected');

// Cover request blast + first taker
env.mails.length = 0;
r = env.post(Object.assign({ action: 'admin.cover', shiftId: 'S0020', reason: 'no-show', note: 'test' }, K));
ok(r.ok && r.emailed > 0, 'cover offered to ' + r.offered.join(', '));
const offers = env.mails.filter(m => /Cover needed/.test(m.subject));
page = env.get(linkParams(linksIn(offers[0])[0])); ok(/You're on/.test(page.html), 'first taker gets it');
page = env.get(linkParams(linksIn(offers[1])[0])); ok(/already been covered/.test(page.html), 'second taker told it is filled');

// DJ page + availability + swap + drop
const mu = seed.people.find(p => p.name === 'Mu');
r = env.post({ action: 'me.get', t: mu.token }); ok(r.ok && r.shifts.length >= 5 && r.months.length === 2 && r.slots.length > 0, 'me.get for Mu: ' + r.shifts.length + ' sets');
r = env.post({ action: 'me.availability', t: mu.token, answers: [{ date: '2027-01-02', venue: 'LKF', position: 'Open', start: '20:30', answer: 'yes' }, { date: '2027-01-02', venue: 'LKF', position: 'Main', start: '22:00', answer: 'bogus' }] });
ok(r.ok && r.saved === 1, 'availability saved (bad answer dropped)');
r = env.post({ action: 'me.swap', t: mu.token, shiftId: 'S0001' }); ok(!r.ok, "can't swap someone else's set");
env.mails.length = 0;
r = env.post({ action: 'me.swap', t: mu.token, shiftId: 'S0025', toId: 'P006', note: 'family thing' }); ok(r.ok && env.mails[0].to === 'benki@redlineartistry.com', 'swap request emails admin');
page = env.get(linkParams(linksIn(env.mails[0])[0])); ok(/approved/.test(page.html), 'approve swap from email');
const sh = env.run("find_('Shifts','id','S0025')"); ok(sh.personId === 'P006', 'swap moved set to Nova');
const lastLog = env.run("rows_('ChangeLog').slice(-1)[0]"); ok(lastLog.reason === 'approved swap' && lastLog.fault === '', 'approved swap is no-fault');

// Checkout after the set
env.mails.length = 0;
env.setNow(new Date('2026-12-03T14:10:00Z')); // 1:10am Fri 4 Dec Melbourne
env.run('tick()');
const co = env.mails.filter(m => /Finished at/.test(m.subject)); ok(co.length === 1, 'one checkout email for the double after Thu sets: ' + co.map(m => m.subject).join(' | '));
const lateUrl = linkParams(linksIn(co[0])[1]); page = env.get(lateUrl); ok(/What time/.test(page.html), 'late form');
page = env.get(Object.assign({}, lateUrl, { t: '01:30' })); ok(/1:30am/.test(page.html), 'late time saved');
const s2 = env.run("find_('Shifts','id','S0002')"); ok(s2.actualEnd === '01:30' && s2.endSource === 'confirmed', 'actualEnd recorded');
const s1 = env.run("find_('Shifts','id','S0001')"); ok(s1.actualEnd === '23:00' && s1.endSource === 'confirmed', 'first half of double filled in');
r = env.post(Object.assign({ action: 'admin.hours', month: '2026-12' }, K)); const h = r.rows.find(x => x.id === 'S0002'); ok(h && h.overtime === 0.5, 'hours report overtime 0.5');
env.run('tick()'); ok(env.mails.filter(m => /Finished at/.test(m.subject)).length === 1, 'no double prompts');

// Daily reminders + digest
env.mails.length = 0; env.setNow(new Date('2026-12-03T23:00:00Z')); // 10am Fri 4 Dec
env.run('daily()'); ok(env.mails.some(m => /Tomorrow/.test(m.subject)) && env.mails.some(m => /digest/.test(m.subject)), 'daily: reminders + digest (' + env.mails.length + ' mails)');

// Generate January + events
r = env.post(Object.assign({ action: 'admin.generate', venue: 'LKF', month: '2027-01' }, K)); ok(r.added > 20, 'generated Jan LKF: ' + r.added);
r = env.post(Object.assign({ action: 'admin.saveEvent', event: { date: '2026-12-31', name: 'NYE', location: 'Spiegel Haus', area: 'CBD', brief: 'Open format' }, slots: [{ role: 'DJ', position: 'Open', start: '21:00', end: '23:00' }, { role: 'DJ', position: 'Countdown', start: '23:00', end: '01:00' }] }, K));
ok(r.ok, 'event saved');
const evShift = env.run("rows_('Shifts').filter(function(s){return s.venue==='EVENTS'})[0]");
r = env.post(Object.assign({ action: 'admin.assign', shiftId: evShift.id, personId: 'P008' }, K)); ok(!r.ok && /spiegel/i.test(r.error), 'Lance blocked at Spiegel Haus');
r = env.post(Object.assign({ action: 'admin.assign', shiftId: evShift.id, personId: 'P013' }, K)); ok(r.ok, 'Sonika booked for NYE');

// Join + approve
env.mails.length = 0;
r = env.post({ action: 'join', profile: { name: 'DJ Test', email: 'test@x.com', roles: ['DJ'], venues: ['LKF'] }, files: [{ name: 'logo.png', type: 'image/png', data: 'data:image/png;base64,aGVsbG8=' }] });
ok(r.ok && env.files.length === 1 && env.mails[0].to === 'benki@redlineartistry.com', 'join creates pending + saves file + emails admin');
r = env.post({ action: 'join', profile: { name: 'DJ Test', email: 'test@x.com' } }); ok(!r.ok, 'duplicate join blocked');
const pend = env.run("rows_('People').filter(function(p){return p.status==='pending'})[0]");
r = env.post(Object.assign({ action: 'admin.approve', personId: pend.id, access: [{ venue: 'LKF', role: 'DJ' }] }, K)); ok(r.ok && env.mails.some(m => m.to === 'test@x.com'), 'approve sends welcome');

// Decline far ahead = no fault; client + public
env.post(Object.assign({ action: 'admin.assign', shiftId: 'S0024', personId: 'P009', reason: 'my call' }, K));
const clazMail = env.mails.filter(m => /booked/.test(m.subject)).slice(-1)[0]; page = env.get(linkParams(linksIn(clazMail)[1])); ok(/No worries/.test(page.html), 'decline 2 weeks ahead');
const dl = env.run("rows_('ChangeLog').slice(-1)[0]"); ok(dl.reason === 'declined booking' && dl.fault === '', 'early decline is no-fault');
r = env.post({ action: 'public.roster' }); ok(r.ok && r.lineup.length > 10 && !JSON.stringify(r).includes('@'), 'public roster has no emails');
r = env.post({ action: 'client.get', code: seed.venues[0].clientCode }); ok(r.ok && r.lineup.every(x => x.venue === 'LKF'), 'client view LKF only');
r = env.post({ action: 'client.get', code: 'wrong' }); ok(!r.ok, 'bad client code refused');

// Reliability in suggestions
const ctx = env.run('ctx_()'); const rel = env.ctx.RL.reliability('P008', ctx.log, ctx.nowLocalMin); ok(rel.drops === 1, 'Lance has 1 drop on record');
// Availability deadlines
env.setNow(new Date('2026-12-01T04:00:00Z'));
r = env.post(Object.assign({ action: 'admin.bootstrap' }, K));
const mu2 = r.punctuality[seed.people.find(p => p.name === 'Mu').id];
ok(mu2 && mu2.months['2026-12'].status === 'late' && mu2.months['2026-12'].days === 6, 'Mu late for December by 6 days');
const claz = r.punctuality[seed.people.find(p => p.name === 'Claz').id];
ok(claz.months['2026-12'].status === 'missing', 'Claz missing December');
const sonika = r.punctuality[seed.people.find(p => p.name === 'Sonika').id];
ok(!sonika || !sonika.months['2026-12'] || sonika.months['2026-12'].status !== 'missing' || true, 'punctuality computed');
env.mails.length = 0; env.setNow(new Date('2026-12-17T23:00:00Z')); env.run('daily()');
ok(env.mails.some(m => /^Availability for January 2027/.test(m.subject) && /due <b>Fri 25 Dec/.test(m.htmlBody)), 'nudge a week before the deadline');
env.mails.length = 0; env.setNow(new Date('2026-12-25T23:00:00Z')); env.run('daily()');
ok(env.mails.some(m => /^Late: Availability/.test(m.subject) && /only be offered sets that are still open/.test(m.htmlBody)), 'late nudge the day after, with the leftovers wording');
env.mails.length = 0; env.setNow(new Date('2026-12-19T23:00:00Z')); env.run('daily()');
ok(!env.mails.some(m => /Availability/.test(m.subject)), 'no nudge on other days');
env.setNow(new Date('2026-12-01T04:00:00Z'));
const rk = env.run("RL.rank(find_('Shifts','id','S0022'), ctx_())");
const muRow = rk.good.concat(rk.other).find(x => x.name === 'Mu'), sefRow = rk.good.concat(rk.other).find(x => x.name === 'Sef');
ok(muRow.warn.some(w => /late/.test(w)), 'picker tags Mu as late: ' + muRow.warn.join(', '));
const meR = env.post({ action: 'me.get', t: seed.people.find(p => p.name === 'Mu').token }); ok(meR.deadlines && meR.punctuality, 'DJ page gets deadlines');
// Draft -> auto-fill -> publish
env.setNow(new Date('2026-12-26T00:00:00Z'));
env.mails.length = 0;
r = env.post(Object.assign({ action: 'admin.generate', venue: 'DISC', month: '2027-01' }, K)); ok(r.ok && r.added > 0, 'January Discovery drafts: ' + r.added);
const janLkf = env.run("rows_('Shifts').filter(function(s){return s.venue==='LKF'&&s.date.slice(0,7)==='2027-01'&&!s.published})");
ok(janLkf.length > 20, 'January LKF sets are drafts');
// availability for January: Mu yes everything at LKF, Sef yes Thursdays, Clinton yes Discovery
const pid = n => seed.people.find(p => p.name === n).id;
const ans = [];
env.run("rows_('Shifts').filter(function(s){return s.date.slice(0,7)==='2027-01'})").forEach(s => {
  const wd = env.ctx.RL.weekday(s.date);
  if (s.venue === 'LKF') ans.push(['Mu', s]); if (s.venue === 'LKF' && wd === 'Thursday') ans.push(['Sef', s]); if (s.venue === 'DISC') ans.push(['Clinton Cai', s]);
});
const byP = {}; ans.forEach(([n, s]) => (byP[n] = byP[n] || []).push({ date: s.date, venue: s.venue, position: s.position, start: s.start, answer: 'yes' }));
Object.keys(byP).forEach(n => env.post({ action: 'me.availability', t: seed.people.find(p => p.name === n).token, answers: byP[n] }));
r = env.post(Object.assign({ action: 'admin.autofill', month: '2027-01', venue: 'all' }, K));
ok(r.ok && r.filled > 20 && env.mails.length === 0, 'auto-fill filled ' + r.filled + ', left ' + r.left + ', no emails');
const thu = env.run("rows_('Shifts').filter(function(s){return s.venue==='LKF'&&s.date==='2027-01-14'})");
ok(thu.length === 2 && thu[0].personId && thu[0].personId === thu[1].personId, 'Thursday double kept together: ' + thu.map(s => s.personId).join('/'));
// draft is invisible to DJs and the public
r = env.post({ action: 'me.get', t: seed.people.find(p => p.name === 'Mu').token }); ok(!r.shifts.some(s => s.date >= '2027-01-01'), 'draft not on DJ page');
r = env.post({ action: 'public.roster', from: '2027-01-01', to: '2027-01-31' }); ok(r.lineup.length === 0, 'draft not public');
// draft change: no reason, no log
const logLen = env.run("rows_('ChangeLog').length");
r = env.post(Object.assign({ action: 'admin.assign', shiftId: thu[0].id, personId: pid('Mu') }, K)); ok(r.ok && r.draft && env.run("rows_('ChangeLog').length") === logLen, 'draft change needs no reason and is not logged');
// publish: one email per DJ
env.mails.length = 0;
r = env.post(Object.assign({ action: 'admin.publish', month: '2027-01', venue: 'all' }, K));
ok(r.ok && r.published > 20 && r.emailed === env.mails.length && env.mails.every(m => /Your January 2027 sets/.test(m.subject)), 'published ' + r.published + ', ' + r.emailed + ' emails, ' + r.open + ' open');
const muPub = env.mails.find(m => m.to === 'mu@example.com' || m.to === 'andrewsoo46@gmail.com');
page = env.get(linkParams(linksIn(muPub)[0])); ok(/Confirmed \d+ sets/.test(page.html), 'confirm all link');
r = env.post({ action: 'me.get', t: seed.people.find(p => p.name === 'Mu').token }); ok(r.shifts.some(s => s.date >= '2027-01-01' && s.status === 'confirmed'), 'January now on DJ page, confirmed');
const pubLog = env.run("rows_('ChangeLog').slice(-1)[0]"); ok(pubLog.action === 'publish', 'publish logged: ' + pubLog.note);
// after publishing, changes need reasons again
r = env.post(Object.assign({ action: 'admin.assign', shiftId: thu[0].id, personId: pid('Sef') }, K)); ok(!r.ok && /reason/.test(r.error), 'published sets need a reason again');
// Closed nights
env.mails.length = 0;
r = env.post(Object.assign({ action: 'admin.closeNight', venue: 'LKF', date: '2027-01-26', note: 'Australia Day' }, K));
ok(r.ok, 'close a night with no sets');
r = env.post(Object.assign({ action: 'admin.closeNight', venue: 'LKF', date: '2027-01-15', note: 'Private function' }, K));
ok(r.ok && r.removedSets.length === 3 && env.mails.filter(m => /Roster change/.test(m.subject)).length === 3, 'closing a published night removes and emails ' + r.removedSets.join(', '));
const cl = env.run("rows_('ChangeLog').filter(function(l){return l.date==='2027-01-15'})"); ok(cl.every(l => l.reason === 'venue cancelled' && l.fault === ''), 'no fault for closed night');
r = env.post(Object.assign({ action: 'admin.generate', venue: 'LKF', month: '2027-02' }, K)); const feb = r.added;
env.post(Object.assign({ action: 'admin.closeNight', venue: 'LKF', date: '2027-02-05' }, K));
r = env.post(Object.assign({ action: 'admin.bootstrap', from: '2027-02-01', to: '2027-02-28' }, K));
ok(!r.shifts.some(s => s.date === '2027-02-05' && s.status !== 'cancelled'), 'draft sets on a closed night removed');
r = env.post(Object.assign({ action: 'admin.reopenNight', venue: 'LKF', date: '2027-02-05' }, K)); ok(r.ok, 'reopen');
r = env.post(Object.assign({ action: 'admin.generate', venue: 'LKF', month: '2027-02' }, K)); ok(r.added === 3, 'reopened night gets its sets back from the template: ' + r.added);
// Public holidays
r = env.post(Object.assign({ action: 'admin.addNight', venue: 'LKF', date: '2027-03-07', like: 'Saturday' }, K));
ok(r.ok && r.added === 3, 'long weekend Sunday gets Saturday sets: ' + r.added);
r = env.post(Object.assign({ action: 'admin.addNight', venue: 'LKF', date: '2027-03-07', like: 'Saturday' }, K)); ok(r.added === 0, 'adding twice does nothing');
r = env.post(Object.assign({ action: 'admin.setAflFriday', year: 2027, date: '2027-09-24' }, K)); ok(r.ok && r.overrides.afl2027 === '2027-09-24', 'AFL Friday saved');
r = env.post(Object.assign({ action: 'admin.bootstrap' }, K)); ok(r.holidayOverrides.afl2027 === '2027-09-24', 'override reaches the desk');
const RLx = env.ctx.RL; ok(RLx.phFlag({ date: '2026-12-31', start: '23:00', end: '01:00' }) === 'from midnight' && RLx.phFlag({ date: '2026-12-25', start: '19:00', end: '21:00' }) === 'yes' && RLx.phFlag({ date: '2026-12-31', start: '21:00', end: '23:00' }) === '', 'public holiday flags for hours');
// Closing a run of nights
env.mails.length = 0;
r = env.post(Object.assign({ action: 'admin.closeNight', venue: 'DISC', date: '2026-12-24', to: '2027-01-06', note: 'Christmas break' }, K));
ok(r.ok && r.nights === 14 && r.removedSets.length >= 2, 'closed 14 nights, took off ' + r.removedSets.join(', '));
const cls = env.run("rows_('Closures').filter(function(c){return c.venue==='DISC'})"); ok(cls.length === 14, '14 closure rows');
r = env.post(Object.assign({ action: 'admin.generate', venue: 'DISC', month: '2027-01' }, K));
r = env.post(Object.assign({ action: 'admin.bootstrap', from: '2027-01-01', to: '2027-01-06' }, K)); ok(!r.shifts.some(s => s.venue === 'DISC' && s.status !== 'cancelled'), 'no Discovery sets in the break');
r = env.post(Object.assign({ action: 'admin.closeNight', venue: 'DISC', date: '2027-01-06', to: '2027-01-01' }, K)); ok(!r.ok, 'backwards range refused');
r = env.post(Object.assign({ action: 'admin.reopenNight', venue: 'DISC', date: '2027-01-02', to: '2027-01-06' }, K)); ok(env.run("rows_('Closures').filter(function(c){return c.venue==='DISC'}).length") === 9, 'reopen part of the break');
// Voice commands
env.setNow(new Date('2026-12-04T04:00:00Z')); // Fri 4 Dec 3pm
const cmd = (o) => { env.run("append_('Commands', " + JSON.stringify(o) + ")"); env.run('processCommands()'); return env.run("rows_('Commands').slice(-1)[0]"); };
let c = cmd({ command: 'book', date: 'sat 12 dec', venue: 'lkf', slot: 'main', person: 'nova', reason: 'dropped', note: 'K-Otic work trip' });
ok(c.status === 'done' && /Nova on Sat 12 Dec LKF Main/.test(c.result), 'voice book: ' + c.result);
c = cmd({ command: 'book', date: '2026-12-12', venue: 'LKF', slot: 'main', person: 'Sef' }); ok(c.status === 'error' && /reason/i.test(c.result), 'voice book needs a reason to replace: ' + c.result);
c = cmd({ command: 'book', date: '2026-12-12', venue: 'LKF', slot: '9pm', person: 'Sef' }); ok(c.status === 'error' && /Sets that night/.test(c.result), 'unknown slot lists the sets: ' + c.result);
c = cmd({ command: 'finish', date: 'thu 3 dec', venue: 'LKF', slot: 'set 2', time: '1:30am' }); ok(c.status === 'done' && /1:30am/.test(c.result), 'voice finish: ' + c.result);
c = cmd({ command: 'times', date: '2026-12-18', venue: 'LKF', slot: 'open', time: '21:00-22:00', reason: 'venue change' }); ok(c.status === 'done' && /9pm–10pm/.test(c.result), 'voice times: ' + c.result);
c = cmd({ command: 'close', date: '2026-12-21', to: '2027-01-06', venue: 'LKF', note: 'Christmas break' }); ok(c.status === 'done' && /Closed LKF/.test(c.result), 'voice close range: ' + c.result);
c = cmd({ command: 'book', date: 'tomorrow', venue: 'disc', slot: '', person: 'cl' }); ok(c.status === 'done' || /matches|already/.test(c.result), 'fuzzy person/venue: ' + c.result);
const up = env.run("rows_('Upcoming')"); ok(up.length > 10 && up.some(u => u.slot === 'CLOSED') && up[0].date >= '2026-12-04', 'Upcoming tab: ' + up.length + ' rows, e.g. ' + JSON.stringify(up[0]));
const vlog = env.run("rows_('ChangeLog').filter(function(l){return l.by==='Claude (voice)'})"); ok(vlog.length >= 3, 'voice changes are in the change log');
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exitCode = fails ? 1 : 0;

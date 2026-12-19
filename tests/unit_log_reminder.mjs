// v8.12: the log-reminder edge function, run in Node with a pretend database and email service.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
let bad = 0; const ok = (n, v, info = '') => { if (!v) bad++; console.log((v ? 'PASS ' : 'FAIL ') + n, v ? '' : JSON.stringify(info)); };
let T, mails, mailOk = true, handler;
const client = { from(t) { let op = 'select', rows = [], f = [], ign = false;
  const api = { select() { return api; }, eq(k, v) { f.push((r) => r[k] === v); return api; }, in(k, v) { f.push((r) => v.includes(r[k])); return api; },
    delete() { op = 'delete'; return api; }, upsert(r, o) { op = 'upsert'; rows = [r]; ign = o; return api; },
    then(res, rej) { const L = (T[t] = T[t] || []), hit = (r) => f.every((x) => x(r)); let data = null;
      if (op === 'select') data = L.filter(hit); else if (op === 'delete') T[t] = L.filter((r) => !hit(r));
      else { const keys = ign.onConflict.split(','); data = rows.filter((r) => !L.some((x) => keys.every((k) => x[k] === r[k]))); L.push(...data); }
      return Promise.resolve({ data, error: null }).then(res, rej); } };
  return api; } };
globalThis.__mkClient = () => client;
globalThis.Deno = { env: { get: (k) => ({ RESEND_API_KEY: 'test', SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x' }[k]) }, serve: (h) => { handler = h; } };
globalThis.fetch = async (u, o) => { if (mailOk) mails.push(JSON.parse(o.body)); return { ok: mailOk }; };
const src = fs.readFileSync(new URL('../supabase/functions/log-reminder/index.ts', import.meta.url), 'utf8').replace(/^import .*jsr:.*$/m, 'const createClient: any = (globalThis as any).__mkClient;');
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wdlr-')), 'fn.ts'); fs.writeFileSync(tmp, src); await import(pathToFileURL(tmp).href);
const call = async (body = { mode: 'cron' }) => { mails = []; const r = await handler(new Request('http://x', { method: 'POST', body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
const ago = (n) => new Date(Date.now() + 10 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
const P = { ben: ['Ben Walker', 'ben@x.com', 'u-ben'], tess: ['Tess Pilot', 'tess@x.com', 'u-tess'], mike: ['Mike Rubio', 'mike@x.com', 'u-mike'], obs: ['Olivia Obs', 'obs@x.com', 'u-obs'], nologin: ['Nolan None', 'nolan@x.com', null], left: ['Left Person', 'left@x.com', 'u-left'] };
const setup = (days, crew, { flights = [], plan = {}, status = 'approved', endDays } = {}) => { mailOk = true;
  T = { jobs: [{ id: 'j1', title: 'Big <Show>', op_id: 'OP-1', status, start_date: ago(days), end_date: endDays == null ? ago(days) : ago(endDays), plan }],
    job_crew: crew.map(([k, role]) => ({ job_id: 'j1', person_id: k, job_role: role, people: { full_name: P[k][0], email: P[k][1], user_id: P[k][2], active: k !== 'left' } })),
    job_flights: flights.map(([k, kind]) => ({ job_id: 'j1', person_id: k, kind: kind || null })), profiles: [{ id: 'u-mike', email: 'mike@x.com', full_name: 'Mike Rubio', role: 'crp', active: true }], notification_prefs: [], log_reminders: [], job_events: [] }; };
const to = () => mails.map((m) => m.to[0]).sort().join();
let r;
setup(6, [['ben', 'pilot']]); await call(); ok('day 6: nothing yet', to() === '');
setup(7, [['ben', 'pilot'], ['tess', 'rpic'], ['obs', 'observer']]); r = await call(); ok('day 7: the RPIC and pilot are emailed, not the observer', to() === 'ben@x.com,tess@x.com' && r.sent === 2, mails);
const h = mails[0].html;
ok('link opens this job for the pilot', h.includes('https://planner.wakingdreamfpv.com/#crew-job=j1'));
ok('asks for height segments on every flight, a summary, and issues or learnings', /Height segments for every flight/.test(h) && /Operation summary/.test(h) && /Issues or learnings/.test(h));
ok('not OONP: no distance from people asked', !/distance from people/i.test(h));
ok('job name is made safe, replies go to the CRP', h.includes('Big &lt;Show&gt;') && !h.includes('<Show>') && mails[0].reply_to === 'mike@x.com');
ok('noted in the job history', T.job_events.length === 2 && T.job_events.every((e) => e.kind === 'email'), T.job_events);
await call(); ok('next day: not emailed twice', to() === '');
setup(7, [['ben', 'pilot']], { plan: { oonpMode: true } }); await call(); ok('OONP (advanced planner): asks for the minimum distance', /minimum distance from people/i.test(mails[0].html) && /OONP/.test(mails[0].html));
setup(7, [['ben', 'pilot']], { plan: { jsa: { operationTypes: ['VLOS', 'OONP'] } } }); await call(); ok('OONP (operation type): asks for it too', /minimum distance from people/i.test(mails[0].html));
setup(8, [['ben', 'pilot'], ['tess', 'pilot']], { flights: [['ben']] }); await call(); ok('a pilot who sent flights isn\'t reminded, the other one is', to() === 'tess@x.com', mails);
setup(8, [['ben', 'pilot']], { flights: [['ben', 'log_complete']] }); await call(); ok('a finished log counts', to() === '');
setup(8, [['ben', 'rpic']], { flights: [['ben', 'rpic_signature']] }); await call(); ok('signing as RPIC doesn\'t count as logging', to() === 'ben@x.com');
setup(8, [['ben', 'rpic']], { plan: { log: { rpaLogs: { A: { flights: [{ duration: '4' }] } } } } }); await call(); ok('only pilot, flights already in the record: no reminder', to() === '');
setup(8, [['ben', 'rpic'], ['tess', 'pilot']], { plan: { log: { rpaLogs: { A: { flights: [{ duration: '4', crewBy: 'Ben Walker' }] } } } } }); await call(); ok('two pilots: only the one whose flights are missing', to() === 'tess@x.com', mails);
setup(8, [['ben', 'rpic']], { plan: { log: { rpaLogs: { A: { flights: [{ duration: '' }] } } } } }); await call(); ok('an empty flight row isn\'t a log', to() === 'ben@x.com');
setup(8, [['mike', 'rpic']]); await call(); ok('the CRP as pilot gets a link that works for the CRP', to() === 'mike@x.com' && mails[0].html.includes('#crew-log=j1'));
setup(8, [['mike', 'rpic'], ['ben', 'pilot']], { plan: { log: { rpaLogs: { A: { flights: [{ duration: '4' }] } } } } }); await call(); ok('the CRP\'s own flights in the record count for the CRP', to() === 'ben@x.com', mails);
setup(14, [['ben', 'pilot']]); await call(); ok('old jobs (14+ days) are left alone', to() === '');
setup(9, [['ben', 'pilot']], { endDays: 3 }); await call(); ok('several-day job: counted from the last day', to() === '');
for (const st of ['draft', 'completed', 'cancelled']) { setup(8, [['ben', 'pilot']], { status: st }); await call(); ok(st + ' job: no email', to() === ''); }
setup(8, [['nologin', 'pilot'], ['left', 'pilot']]); await call(); await call(); ok('no login: not emailed, noted once in the history; a past crew member is left out', to() === '' && T.job_events.length === 1 && /Nolan None/.test(T.job_events[0].text), T.job_events);
setup(8, [['ben', 'pilot']]); T.notification_prefs = [{ user_id: 'u-ben', events: { log_reminder: false } }]; await call(); ok('turned off in Email notifications: not emailed', to() === '');
setup(8, [['ben', 'pilot']]); mailOk = false; r = await call(); ok('email service down: reported, and not marked as sent', r.ok === false && r.failed === 1 && T.log_reminders.length === 0 && T.job_events.length === 0, [r, T.log_reminders]);
mailOk = true; await call(); ok('...and sent on the next run', to() === 'ben@x.com');
setup(8, [['ben', 'pilot']]); r = await call({ mode: 'other' }); ok('other calls are refused', r.status === 400 && to() === '');
setup(8, [['ben', 'pilot']]); r = await call(); ok('the open daily call gives counts only, no names', !/ben|walker|big/i.test(JSON.stringify(r)), r);
if (process.env.SAVE_MAIL) { setup(7, [['ben', 'pilot']], { plan: { oonpMode: true } }); T.jobs[0].title = 'Stadium Show'; await call(); fs.writeFileSync(process.env.SAVE_MAIL, mails[0].html); }
console.log(bad ? `FAIL ${bad}` : 'ALL PASS'); process.exit(bad ? 1 : 0);

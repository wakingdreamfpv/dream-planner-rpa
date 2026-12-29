// v8.25: crewHistory.js: jobs flown / crewed from completed records, sign-offs held and missing, open training requests
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const o = await build({ entryPoints: [fileURLToPath(new URL('../src/crew/crewHistory.js', import.meta.url))], bundle: true, format: 'esm', write: false });
const { crewJobs, crewTotals, signoffs, requestOpen } = await import('data:text/javascript;base64,' + Buffer.from(o.outputFiles[0].text).toString('base64'));
let pass = 0, fail = 0; const check = (n, ok, i = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n, ok ? '' : i); };
const recs = [
  { title: 'A', overview: { uid: 'a', operationDate: '2026-11-01', rpic: 'Mike R' }, log: { crewRP: 'Mike R', crewObserver: 'Sam S, Jo B', rpaLogs: { Pavo: { flights: [{ duration: '10' }, { duration: '5', crewBy: 'Ben C' }] } } } },
  { title: 'B', overview: { uid: 'b', operationDate: '2026-12-01', rpic: 'ben c' }, log: { crewSecondRP: 'Sam S', rpaLogs: { Mavic: { flights: [{ telemetry: { durationSec: 90 } }, { duration: '' }] } } } }];
const mike = crewJobs(recs, 'Mike R'), ben = crewJobs(recs, 'Ben C'), sam = crewJobs(recs, 'Sam S');
check('primary pilot gets the flights nobody else logged', mike.length === 1 && mike[0].flights === 1 && mike[0].sec === 600, JSON.stringify(mike));
check('crewBy flights go to that pilot; RPIC when no Primary RP', ben.length === 2 && ben[0].uid === 'b' && ben[0].sec === 90 && ben[1].sec === 300, JSON.stringify(ben));
check('spotter and second pilot time is crew time, not flown', JSON.stringify(crewTotals(sam)) === JSON.stringify({ flown: 0, flights: 0, crew: 990, crewJobs: 2 }), JSON.stringify(crewTotals(sam)));
check('another spelling counts', crewJobs(recs, 'Samuel S', { 'sam s': 'Samuel S' }).length === 2);
const s = signoffs({ role: 'pilot', today: '2026-12-29', fleetTypes: ['Pavo'], rows: [{ competency: 'evlos', check_date: '2026-05-07', next_due: '2027-05-07' }, { competency: 'night', check_date: '2025-01-01', next_due: '2026-01-01' }] });
check('held / missing / expired', s.have.map(x => x.id).join() === 'evlos' && s.need.map(x => x.id + ':' + x.status).join() === 'induction:missing,oonp:missing,night:expired,evlos_observer:missing,type:Pavo:missing', JSON.stringify(s));
const rq = { items: ['oonp', 'night'], created_at: '2026-12-20T02:00:00Z' };
check('a request stays open until checked on or after that day', requestOpen(rq, [{ competency: 'oonp', check_date: '2026-12-21' }, { competency: 'night', check_date: '2026-01-01' }]).join() === 'night' && requestOpen({ ...rq, cancelled_at: 'x' }, []).length === 0);
console.log(`${pass} / ${pass + fail}  fails=${fail}`); process.exit(fail ? 1 : 0);

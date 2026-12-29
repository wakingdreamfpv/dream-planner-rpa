// v8.25: what one crew member has done, worked out from the CRP's completed records, and what they are and aren't signed
// off for. Plain functions (no React), so they can be tested on their own.
import { COMP_LABEL } from '../compliance/currency.js';

const norm = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const split = (s) => String(s || '').split(/[,;/&\n]|\band\b/).map((x) => x.replace(/\(.*?\)/g, '').trim()).filter((x) => x.length > 1);
export const ROLE_ON = { pilot: 'Pilot', second: 'Second pilot', spotter: 'Spotter' };

// one row per completed job they were on: their role, the flights and the time in the air.
// Flights a crew member logged themselves carry crewBy; the rest belong to the job's primary pilot.
export function crewJobs(records, name, aliases = {}) {
  const me = norm(name), isMe = (n) => { const k = norm(n); return !!k && (k === me || norm(aliases[k]) === me); };
  const has = (s) => split(s).some(isMe);
  const out = [];
  (records || []).forEach((rec) => {
    const ov = rec.overview || {}, lg = rec.log || {};
    const primary = has(lg.crewRP || ov.rpic), second = has(lg.crewSecondRP), spotter = has(lg.crewObserver);
    let mine = 0, mineSec = 0, all = 0, allSec = 0; const types = {};
    Object.entries(lg.rpaLogs || {}).forEach(([rpa, rl]) => ((rl && rl.flights) || []).forEach((f) => {
      const sec = f.telemetry && f.telemetry.durationSec > 0 ? f.telemetry.durationSec : (parseInt(f.duration, 10) || 0) * 60;
      if (!(sec > 0)) return;
      all++; allSec += sec;
      if (f.crewBy ? isMe(f.crewBy) : primary) { mine++; mineSec += sec; types[rpa] = (types[rpa] || 0) + 1; }
    }));
    const role = mine ? 'pilot' : primary ? 'pilot' : second ? 'second' : spotter ? 'spotter' : null;
    if (!role) return;
    out.push({ uid: ov.uid || rec.id || '', title: rec.title || ov.operationName || ov.identifier || 'Job', op: ov.identifier || '', date: String(ov.operationDate || rec.completedAt || '').slice(0, 10),
      role, flights: role === 'pilot' ? mine : all, sec: role === 'pilot' ? mineSec : allSec, types: Object.keys(types) });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
export function crewTotals(jobs) {
  const t = { flown: 0, flights: 0, crew: 0, crewJobs: 0 };
  jobs.forEach((j) => { if (j.role === 'pilot') { t.flown += j.sec; t.flights += j.flights; } else { t.crew += j.sec; t.crewJobs++; } });
  return t;
}

// everything they could be signed off for, with where each stands. rows = crew_currency rows (or plain certifications).
// Returns { have: [...], need: [...] }; `need` is what a training link can be sent for.
export function signoffs({ role, rows = [], fleetTypes = [], today = new Date().toLocaleDateString('en-CA') }) {
  const latest = {};
  rows.forEach((r) => { const cur = latest[r.competency]; if (!cur || String(r.check_date || '') > String(cur.check_date || '')) latest[r.competency] = r; });
  const stat = (r) => { if (!r) return 'missing'; if (r.status) return r.status; const d = r.due || r.next_due; return d && d < today ? 'expired' : 'current'; };
  const ids = [...(role === 'crp' ? [] : ['induction']), 'evlos', 'oonp', 'night', 'evlos_observer', ...fleetTypes.map((t) => 'type:' + t)];
  Object.keys(latest).forEach((c) => { if (!ids.includes(c)) ids.push(c); });
  const all = ids.map((id) => { const r = latest[id]; return { id, label: id.startsWith('type:') ? id.slice(5) : COMP_LABEL[id] || id, type: id.startsWith('type:'), status: stat(r), checked: r && r.check_date, due: r && (r.due || r.next_due), by: r && r.assessor }; });
  return { have: all.filter((x) => x.status === 'current' || x.status === 'due_soon'), need: all.filter((x) => x.status === 'missing' || x.status === 'expired') };
}

// what a training request still needs: items without a check made on or after the day it was asked for
export function requestOpen(req, certs) {
  if (!req || req.cancelled_at) return [];
  const day = new Date(req.created_at).toLocaleDateString('en-CA');
  return (req.items || []).filter((i) => !(certs || []).some((c) => c.competency === i && String(c.check_date || '') >= day));
}

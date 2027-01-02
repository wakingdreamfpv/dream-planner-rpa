// v8.28: where each batch of imported flight logs is up to: added here → uploading → uploaded (or why not).
// Pure functions; the card and the events are in LogUploadStatus.jsx.
//
// row: { uid, title, n, starts: [telemetry start ms], at, st, from, try, doneAt, error }
//   st 'open'    in the job that's open, not saved by the planner yet
//      'wait'    saved on this device, the upload hasn't started
//      'sending' on its way · 'done' the account confirmed it · 'error' it was refused or never answered
//      'local'   this copy has no account: it stays on this device
//      'crew'    in a crew member's company job: goes when they press Log completed flight
export const planStarts = (plan) => { const s = new Set();
  Object.values((((plan || {}).log || {}).rpaLogs) || {}).forEach((rl) => (((rl || {}).flights) || []).forEach((f) => { if (f && f.telemetry && f.telemetry.startMs) s.add(f.telemetry.startMs); }));
  return s; };
// is this copy of the job one that has the imported flights? (an earlier save can still be on its way)
export const carries = (row, uid, plan) => {
  if (row.uid && row.uid !== uid) return false;
  const saved = Date.parse((plan || {}).savedAt || 0) || 0;
  if (!(row.starts || []).length) return !!row.uid && saved >= row.at; // flights already there were updated
  const have = planStarts(plan);
  if (row.starts.some((x) => have.has(x))) return true;
  return !!row.uid && saved > row.at + 5000; // re-timed or taken out since: the newer copy is the job
};
export const addRows = (rows, more) => {
  const left = rows.filter((r) => r.st !== 'done' && r.st !== 'local');
  more.forEach((m) => { const i = left.findIndex((r) => r.uid === m.uid);
    if (i >= 0) left[i] = { ...m, n: left[i].n + m.n, starts: m.starts.length ? m.starts : left[i].starts }; else left.push(m); });
  return left;
};
export const onSending = (rows, d, now) => rows.map((r) => (r.st !== 'done' && r.st !== 'local' && r.st !== 'crew' && carries(r, d.uid, d.plan)) ? { ...r, uid: d.uid, st: 'sending', from: r.st === 'sending' ? r.from : now, try: d.try || 1, error: '' } : r);
export const onSynced = (rows, d, now) => rows.map((r) => {
  if (r.st === 'done' || r.st === 'local' || r.st === 'crew' || (r.uid && r.uid !== d.uid)) return r;
  if (d.conflict) return r.st === 'sending' ? { ...r, st: 'wait', at: Math.min(r.at, now), from: now } : r; // merged with the other device's copy, then sent again
  if (!carries(r, d.uid, d.plan)) return r;
  return d.ok ? { ...r, st: 'done', doneAt: now, error: '' } : { ...r, st: 'error', error: d.error || '' };
});
export const summary = (views) => {
  if (!views.length) return 'none';
  for (const k of ['error', 'review', 'offline', 'save', 'sending', 'wait', 'crew']) if (views.some((v) => v === k)) return k;
  return views.every((v) => v === 'local') ? 'local' : 'done';
};

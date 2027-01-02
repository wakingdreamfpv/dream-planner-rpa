// Chunk 2b — cloud jobs. Runs inside the account panel (it has the signed-in client) and talks to the planner with
// window events, so the planner stays usable offline and in the single-file build.
//
// CRP:   'wd-job-saved'      → upsert the job + who is on it (job_crew)
//        'wd-cloud-publish'  → company / fleet / batteries / records snapshots + each person's logged hours
//        publishes window.wdCrewFlights (flights crew logged in the cloud) and window.wdAccessRequests
//        'wd-decide-access'  → grant / decline / revoke a request
// Crew:  publishes window.wdCrew = { company, jobs, hours, grants, shared, personId }
//        'wd-open-cloud-job' → fetches the job and sends 'wd-load-cloud-job' back to the planner
//        'wd-push-flights'   → saves the crew member's flights to the job ('wd-push-result' answers)
//        'wd-request-access' → asks the CRP for an area
import { useEffect, useRef } from 'react';
import { markSent, isOwnSave, putBase } from './liveSync.js';

const emit = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));
const publish = (key, value, ev) => { window[key] = value; window.dispatchEvent(new Event(ev)); };
const low = (s) => String(s || '').trim().toLowerCase();

// v8.9: the revision of a job this device's copy is based on
const revOf = (uid) => { try { const r = (JSON.parse(localStorage.getItem('wd_job_rev') || '{}') || {})[uid]; return r == null ? null : r; } catch (e) { return null; } };
const setRev = (uid, rev) => { try { const m = JSON.parse(localStorage.getItem('wd_job_rev') || '{}') || {}; m[uid] = rev; localStorage.setItem('wd_job_rev', JSON.stringify(m)); } catch (e) {} };

// strip the bulky parts of a plan before it goes to the cloud. v7.65: the flight chart readings (about 13 KB a flight) now go
// too, so the height / speed charts show on every device; site attachments and heat strokes still stay on the device
export const slimPlan = (plan) => {
  try {
    const p = JSON.parse(JSON.stringify(plan || {}));
    delete p.siteAttachments; delete p.heatStrokes;
    return p;
  } catch (e) { return {}; }
};

export function useCloudJobs(sb, me) {
  const peopleRef = useRef([]);
  const lastPub = useRef('');
  const isCrp = !!(me && me.active && me.role === 'crp');
  const isCrew = !!(me && me.active && me.role && me.role !== 'crp');

  // ── CRP ──────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isCrp) { publish('wdPlanRequests', null, 'wd-plan-requests'); publish('wdCrewFlights', null, 'wd-crew-flights'); publish('wdAccessRequests', null, 'wd-access-requests'); return; }
    let dead = false;
    const loadPeople = async () => { const { data } = await sb.from('people').select('*'); // v8.2: includes merged_into when it's there
      peopleRef.current = data || []; return peopleRef.current; };
    const findPerson = (name0, email) => {
      const ppl = peopleRef.current, al = window.wdCrewAliases || {}, name = al[low(name0).replace(/\s+/g, ' ')] || name0; // v8.2: merged duplicates
      return (email && ppl.find(p => low(p.email) === low(email))) || (name && ppl.find(p => low(p.full_name) === low(name))) || null;
    };
    const refreshInbox = async () => {
      try {
        const [{ data: fl }, { data: rq }] = await Promise.all([
          sb.from('job_flights').select('id,job_id,rpa,flight,created_at,person_id').order('created_at', { ascending: false }).limit(300),
          sb.from('access_grants').select('id,person_id,area,status,note,requested_at').order('requested_at', { ascending: false }),
        ]);
        if (dead) return;
        const ppl = peopleRef.current.length ? peopleRef.current : await loadPeople();
        const { data: jobs } = await sb.from('jobs').select('id,plan_uid,op_id,title,status,start_date,updated_at');
        publish('wdCloudJobs', jobs || [], 'wd-cloud-jobs');
        const jById = {}; (jobs || []).forEach(j => { jById[j.id] = j; });
        const name = (pid) => ((ppl.find(p => p.id === pid) || {}).full_name) || 'Crew member';
        publish('wdCrewFlights', (fl || []).map(f => ({ ...f, who: name(f.person_id), job: jById[f.job_id] || null })), 'wd-crew-flights');
        publish('wdAccessRequests', (rq || []).map(r => ({ ...r, who: name(r.person_id) })), 'wd-access-requests');
        // v8.21: plans pilots emailed to the CRP to sign (their own plans aren't jobs in the account yet)
        try { const { data: pr, error: pe } = await sb.from('sign_requests').select('id,plan_uid,role,name,fingerprint,title,created_by,created_by_name,created_at,signed_at,signature,revoked').eq('role', 'crp')
            .gte('created_at', new Date(Date.now() - 30 * 864e5).toISOString()).order('created_at', { ascending: false }).limit(200);
          if (!pe && !dead) publish('wdPlanRequests', (pr || []).filter(r => r.created_by !== me.id), 'wd-plan-requests'); } catch (e) {}
        // Chunk 4: observer sign-offs waiting for the CRP to countersign
        try { const { data: ob } = await sb.from('signoff_records').select('id,status,answers,person_signature,person_signed_at,job_id,people:person_id (full_name, phone, email)').eq('type', 'evlos_observer').eq('status', 'awaiting_crp').order('person_signed_at', { ascending: false });
          publish('wdObsWaiting', (ob || []).map(r => ({ ...r, job: jById[r.job_id] || null })), 'wd-obs-waiting'); } catch (e) {}
        // v7.18: open comments and suggested edits on every job
        try { const { data: cm } = await sb.from('plan_comments').select('id,job_id,section,kind,status,author_name,parent_id,created_at').eq('status', 'open').order('created_at', { ascending: false }).limit(300);
          publish('wdOpenComments', cm || [], 'wd-open-comments'); } catch (e) {}
      } catch (e) { /* offline: try again later */ }
    };
    // the job + who is on it, in the cloud; returns the job id
    // v8.9: one save of a job at a time. Before, a second save could leave before the first one's reply was back, still naming
    // the old revision, and the planner then treated its own first save as another device's.
    const lanes = {}, newest = {}, ownNext = {}; // ownNext: "this device's save on top of revision a became revision b"
    const inLane = (uid, fn) => { const run = (lanes[uid] || Promise.resolve()).then(fn, fn); lanes[uid] = run.catch(() => {}); return run; };
    const syncJob = async (d) => {
        await loadPeople();
        const row = { plan_uid: d.uid, op_id: d.opId || null, title: d.title || '', status: d.status || 'draft', start_date: d.startDate || null, end_date: d.endDate || d.startDate || null,
          plan: slimPlan(d.plan), updated_by: me.id, updated_at: new Date().toISOString() };
        // v8.4: saved on top of the revision this device last had; another device's newer save comes back as a conflict to merge
        let job = null, rev = null, base = d.baseRev === undefined ? revOf(d.uid) : d.baseRev, dev = null;
        while (ownNext[d.uid + ':' + base] != null) base = ownNext[d.uid + ':' + base]; // this device's own saves since this copy was queued
        try { dev = localStorage.getItem('wd_device_id'); } catch (x) {}
        markSent(d.uid, row.plan);
        for (let go = 0; go < 4 && !job; go++) {
          const { data: r, error: re } = await Promise.race([sb.rpc('save_job', { p_row: row, p_base_rev: base, p_device: dev }),
            new Promise(res => setTimeout(() => res({ data: null, error: { message: 'No reply from the account' } }), 45000))]); // a save that never answers doesn't hold up the next one
          if (re) {
            if (/PGRST202|42883/.test(String(re.code || '')) || /could not find the function|does not exist/i.test(String(re.message || ''))) break; // older database: save as before
            throw re; // no reply or refused: never save over the top without the revision check
          }
          if (r && r.conflict) {
            // v8.9: the "other" version is this tab's own earlier save (its reply was slow or lost): this copy already has it
            if (r.plan && go < 3 && isOwnSave(d.uid, r.plan)) { base = r.rev; continue; }
            const err = new Error('conflict'); err.conflict = r; throw err;
          }
          if (r && r.ok && r.id) { job = { id: r.id }; rev = r.rev; ownNext[d.uid + ':' + base] = rev === base ? undefined : rev; setRev(d.uid, rev); putBase(d.uid, row.plan); }
          break;
        }
        if (!job) {
          const { data: j2, error } = await sb.from('jobs').upsert(row, { onConflict: 'plan_uid' }).select('id').single();
          if (error || !j2) throw error || new Error('no job'); job = j2;
        }
        // who is on the job: the planner sends names (and emails when it knows them)
        const want = new Map();
        (d.crew || []).forEach(c => { const p = findPerson(c.name, c.email); if (!p) return; const cur = want.get(p.id); const rank = { rpic: 3, pilot: 2, observer: 1 };
          if (!cur || rank[c.role] > rank[cur]) want.set(p.id, c.role); });
        const { data: have } = await sb.from('job_crew').select('person_id,job_role').eq('job_id', job.id);
        const gone = (have || []).filter(h => !want.has(h.person_id));
        for (const g of gone) await sb.from('job_crew').delete().eq('job_id', job.id).eq('person_id', g.person_id);
        if (want.size) await sb.from('job_crew').upsert([...want].map(([person_id, job_role]) => ({ job_id: job.id, person_id, job_role })), { onConflict: 'job_id,person_id' });
        const unmatched = (d.crew || []).filter(c => !findPerson(c.name, c.email)).map(c => c.name);
        return { jobId: job.id, crew: want.size, unmatched, rev };
    };
    const onSaved = (e) => {
      const d = { ...(e.detail || {}) }; if (!d.uid) return;
      d.baseRev = revOf(d.uid); const n = newest[d.uid] = (newest[d.uid] || 0) + 1;
      inLane(d.uid, async () => {
        for (let go = 0; ; go++) {
          if (dead || newest[d.uid] !== n) return; // a newer save of this job is waiting: it has everything this one has
          emit('wd-job-sending', { uid: d.uid, plan: d.plan, try: go + 1 }); // v8.28: the upload card
          try { const r = await syncJob(d); emit('wd-job-synced', { uid: d.uid, sig: d.sig, ok: true, plan: d.plan, ...r }); return; }
          catch (err) {
            if (err && err.conflict) { newest[d.uid]++; // anything queued was made before the merge
              emit('wd-job-conflict', { uid: d.uid, ...err.conflict }); emit('wd-job-synced', { uid: d.uid, ok: false, conflict: true }); return; }
            if (go < 2 && navigator.onLine !== false) { await new Promise(r => setTimeout(r, 2000)); continue; }
            emit('wd-job-synced', { uid: d.uid, ok: false, plan: d.plan, error: String((err && err.message) || err) }); return;
          }
        }
      });
    };
    // v7.16: ask the RPIC to log in and sign: save the job to the cloud now, then email them
    const onAskSign = async (e) => {
      const d = { ...(e.detail || {}) }; if (d.uid) d.baseRev = revOf(d.uid);
      try {
        if (!d.uid) throw new Error('Save the job first');
        const r = await inLane(d.uid, () => syncJob(d));
        emit('wd-job-synced', { uid: d.uid, ok: true, plan: d.plan, ...r });
        const { data, error } = await sb.functions.invoke('notify', { body: { event: 'rpic_sign_request', job_id: r.jobId, name: d.name || '' } });
        if (data && data.reason) { emit('wd-rpic-request-result', { ok: false, reason: data.reason, name: data.name || d.name, email: data.email }); return; }
        if (error || (data && data.error)) throw new Error((data && data.error) || error.message);
        emit('wd-rpic-request-result', { ok: true, sent: (data && data.sent) || 0, name: data && data.name, email: data && data.email, message: data && data.message });
        if (data && data.sent) emit('wd-job-event', { uid: d.uid, job_id: r.jobId, kind: 'email', text: `Emailed ${(data && data.name) || d.name || 'the RPIC'}${data && data.email ? ' (' + data.email + ')' : ''} to log in and sign as RPIC` });
        refreshInbox();
      } catch (err) { emit('wd-rpic-request-result', { ok: false, error: String((err && err.message) || err) }); }
    };
    window.addEventListener('wd-request-rpic-sign', onAskSign);
    let pubTimer = null;
    const onPublish = (e) => {
      const d = e.detail || {}; clearTimeout(pubTimer);
      pubTimer = setTimeout(async () => {
        const sig = JSON.stringify(d); if (sig === lastPub.current) return; lastPub.current = sig;
        try {
          const now = new Date().toISOString();
          await sb.from('shared_data').upsert(['company', 'fleet', 'batteries', 'records', 'compliance'].filter(k => d[k] !== undefined).map(area => ({ area, data: d[area], updated_at: now })), { onConflict: 'area' });
          await loadPeople();
          const rows = [];
          (d.hours || []).forEach(h => { const p = findPerson(h.name, h.email); if (p) rows.push({ person_id: p.id, rpa_type: h.rpa || 'All', flights: h.flights || 0, seconds: Math.round(h.seconds || 0), last_flown: h.last ? new Date(h.last).toISOString() : null, updated_at: now }); });
          if (rows.length) await sb.from('pilot_hours').upsert(rows, { onConflict: 'person_id,rpa_type' });
          // v7.11: each completed flight counts toward currency (stored once per flight; the database ignores repeats)
          const fc = (d.flightCounts || []).map(r => { const p = findPerson(r.name, r.email); return p ? { person_id: p.id, competency: r.competency, flight_date: r.flight_date, flight_ref: r.flight_ref } : null; }).filter(Boolean);
          if (fc.length) { const { data: added } = await sb.rpc('record_flight_counts', { p_rows: fc }); if (added) window.dispatchEvent(new Event('wd-currency-refresh')); }
        } catch (err) { lastPub.current = ''; }
      }, 2500);
    };
    // v7.5.6: open a job from the cloud on a device that doesn't have it saved
    const onFetch = async (e) => {
      const d = e.detail || {};
      try {
        const q = sb.from('jobs').select('*');
        const { data, error } = await (d.id ? q.eq('id', d.id) : q.eq('plan_uid', d.uid)).single();
        if (error || !data) throw error || new Error('Job not found in the cloud');
        emit('wd-cloud-job-fetched', { req: d.req, job: { id: data.id, uid: data.plan_uid, opId: data.op_id, title: data.title, status: data.status, rev: data.rev }, plan: data.plan });
      } catch (err) { emit('wd-cloud-job-fetched', { req: d.req, error: String((err && err.message) || err) }); }
    };
    window.addEventListener('wd-fetch-cloud-job', onFetch);
    // jobs follow the account: download several jobs (with their plans) so a new device has them all
    const onFetchMany = async (e) => {
      const d = e.detail || {}, ids = d.ids || [], out = [];
      try {
        for (let i = 0; i < ids.length; i += 10) {
          const { data, error } = await sb.from('jobs').select('*').in('id', ids.slice(i, i + 10)); // v8.4: with rev
          if (error) throw error; out.push(...(data || []));
        }
        emit('wd-cloud-jobs-fetched', { req: d.req, jobs: out });
      } catch (err) { emit('wd-cloud-jobs-fetched', { req: d.req, jobs: out, error: String((err && err.message) || err) }); }
    };
    window.addEventListener('wd-fetch-cloud-jobs', onFetchMany);
    // v7.40: a job deleted on one CRP device is marked cancelled in the account, so other devices can ask before removing it
    const onCancel = async (e) => {
      const d = e.detail || {}; if (!d.uid) return;
      try { const { error } = await sb.from('jobs').update({ status: 'cancelled', updated_at: new Date().toISOString() }).eq('plan_uid', d.uid); if (error) throw error;
        emit('wd-job-cancelled', { uid: d.uid, ok: true }); refreshInbox(); }
      catch (err) { emit('wd-job-cancelled', { uid: d.uid, ok: false, error: String((err && err.message) || err) }); }
    };
    window.addEventListener('wd-job-cancel', onCancel);
    // v7.5.7: ask crew on a job to fill in the post-flight log (the notify function checks they're on the job and emails them)
    const onRequestLog = async (e) => {
      const d = e.detail || {};
      try {
        const { data: job, error } = await sb.from('jobs').select('id').eq('plan_uid', d.uid).single();
        if (error || !job) throw error || new Error('Job not in the cloud yet: save it first');
        const { data, error: fe } = await sb.functions.invoke('notify', { body: { event: 'log_request', job_id: job.id, emails: d.emails || [], note: d.note || '' } });
        if (fe || (data && data.error)) throw new Error((data && data.error) || fe.message);
        emit('wd-request-log-result', { ok: true, sent: (data && data.sent) || 0, skipped: (data && data.skipped) || [], message: data && data.message });
        if (data && data.sent) emit('wd-job-event', { uid: d.uid, job_id: job.id, kind: 'email', text: `Asked ${data.sent} crew to fill in the post-flight log${(d.emails || []).length ? ': ' + d.emails.join(', ') : ''}${d.note ? ' · note: ' + d.note : ''}` });
      } catch (err) { emit('wd-request-log-result', { ok: false, error: String((err && err.message) || err) }); }
    };
    window.addEventListener('wd-request-log', onRequestLog);
    const onDecide = async (e) => { const d = e.detail || {}; try { await sb.rpc('decide_access', { p_id: d.id, p_status: d.status }); } catch (err) {} refreshInbox(); };
    window.addEventListener('wd-job-saved', onSaved); window.addEventListener('wd-cloud-publish', onPublish); window.addEventListener('wd-decide-access', onDecide);
    window.addEventListener('wd-cloud-refresh', refreshInbox);
    // v7.10: the company's shared settings (e.g. the OpenAIP key) for the CRP's other devices
    const loadCompany = async () => { try { const { data } = await sb.from('shared_data').select('data').eq('area', 'company').maybeSingle(); if (!dead) publish('wdCompanyShared', (data && data.data) || null, 'wd-company-shared'); } catch (e) {} };
    loadCompany();
    // v7.28: the CRP's whole company setup, saved to the account so every device the CRP signs in on gets it
    // v7.43: the CRP is signed off on every aircraft in the fleet and every approval (induction, EVLOS, OONP, night) by
    // default. Missing ones are recorded as ordinary checks (dated today), so they can be re-recorded in the registers;
    // switch it off in Registers & currency. Existing checks are never changed.
    let autoBusy = false;
    const autoSignCrp = async (data) => {
      if (autoBusy || dead || !data || (data.compliance || {}).crpAutoSignoff === false) return;
      autoBusy = true;
      try {
        const ppl = peopleRef.current.length ? peopleRef.current : await loadPeople();
        const mine = ppl.find(p => p.user_id === me.id && p.role === 'crp' && p.active !== false); if (!mine) return;
        const { data: have, error } = await sb.from('certifications').select('competency').eq('person_id', mine.id); if (error) return;
        const got = new Set((have || []).map(r => r.competency));
        const fleet = data.fleet || {};
        const todo = ['induction', 'evlos', 'oonp', 'night', ...Object.keys(fleet).filter(k => k && k.trim() && !(fleet[k] || {}).sample).map(k => 'type:' + k)].filter(c => !got.has(c));
        const day = new Date().toISOString().slice(0, 10), added = [];
        for (const c of todo) { if (dead) break;
          const { error: e2 } = await sb.rpc('record_check', { p_person: mine.id, p_competency: c, p_check_date: day, p_assessor: (mine.full_name || 'CRP') + ' (CRP, automatic sign-off)' });
          if (!e2) added.push(c); }
        if (added.length && !dead) { emit('wd-crp-auto-signed', { added }); window.dispatchEvent(new Event('wd-currency-refresh')); }
      } catch (e) { /* offline: try again next time the setup loads */ } finally { autoBusy = false; }
    };
    const loadSettings = async () => {
      try { const { data, error } = await sb.from('crp_store').select('data,hash,device,updated_at').eq('key', 'settings').maybeSingle();
        if (dead) return; if (error) throw error; publish('wdCrpSettings', data ? { ...data, at: Date.now() } : { none: true, at: Date.now() }, 'wd-crp-settings');
        if (data) autoSignCrp(data.data);
      } catch (e) { if (!dead) publish('wdCrpSettings', { error: String((e && e.message) || e), at: Date.now() }, 'wd-crp-settings'); }
    };
    const onSaveSettings = async (e) => { const d = e.detail || {};
      try { const { error } = await sb.from('crp_store').upsert({ key: 'settings', data: d.data, hash: d.hash, device: d.device || '' }, { onConflict: 'key' }); if (error) throw error;
        emit('wd-crp-settings-saved', { ok: true, hash: d.hash, data: d.data }); autoSignCrp(d.data);
      } catch (err) { emit('wd-crp-settings-saved', { ok: false, hash: d.hash, error: String((err && err.message) || err) }); } };
    const onVis = () => { if (document.visibilityState === 'visible') loadSettings(); };
    window.addEventListener('wd-crp-settings-save', onSaveSettings); window.addEventListener('wd-crp-settings-load', loadSettings); document.addEventListener('visibilitychange', onVis);
    loadSettings();
    // v7.11: crew currency (certifications + the 3-flights rule) and logged hours, for job checks and the registers
    const loadCurrency = async () => {
      try {
        const [{ data: rows, error }, { data: hours }, ex] = await Promise.all([sb.rpc('crew_currency'), sb.from('pilot_hours').select('person_id,rpa_type,flights,seconds'),
          Promise.resolve(sb.from('experience').select('person_id,rpa_type,hours')).catch(() => ({ data: [] }))]);
        if (error) throw error;
        const ppl = peopleRef.current.length ? peopleRef.current : await loadPeople();
        // v7.15: hours on type from the induction / imported register count towards OONP's 10 hours
        if (!dead) publish('wdCurrency', { rows: rows || [], hours: hours || [], experience: (ex && ex.data) || [], people: ppl, at: Date.now() }, 'wd-currency');
      } catch (e) { if (!dead) publish('wdCurrency', { rows: [], hours: [], people: peopleRef.current, error: String((e && e.message) || e), at: Date.now() }, 'wd-currency'); }
    };
    window.addEventListener('wd-currency-refresh', loadCurrency);
    loadPeople().then(() => { refreshInbox(); loadCurrency(); }); const iv = setInterval(refreshInbox, 60000);
    window.__wdCloudReady = true; window.dispatchEvent(new Event('wd-cloud-ready'));
    return () => { dead = true; clearInterval(iv); clearTimeout(pubTimer); window.removeEventListener('wd-job-saved', onSaved); window.removeEventListener('wd-fetch-cloud-jobs', onFetchMany); window.removeEventListener('wd-job-cancel', onCancel); window.removeEventListener('wd-request-rpic-sign', onAskSign); window.removeEventListener('wd-cloud-publish', onPublish); window.removeEventListener('wd-currency-refresh', loadCurrency);
      window.removeEventListener('wd-decide-access', onDecide); window.removeEventListener('wd-fetch-cloud-job', onFetch); window.removeEventListener('wd-request-log', onRequestLog); window.removeEventListener('wd-cloud-refresh', refreshInbox); window.__wdCloudReady = false;
      window.removeEventListener('wd-crp-settings-save', onSaveSettings); window.removeEventListener('wd-crp-settings-load', loadSettings); document.removeEventListener('visibilitychange', onVis); };
  }, [sb, isCrp, me && me.id]); // eslint-disable-line

  // ── v8.4: job heads (revision of every job this login can see), live via Supabase Realtime, polled as a back-up ──
  useEffect(() => {
    if (!(isCrp || isCrew)) { publish('wdJobHeads', null, 'wd-job-heads'); return; }
    let dead = false, heads = null, ch = null;
    const pub = () => publish('wdJobHeads', heads ? { ...heads } : null, 'wd-job-heads');
    const load = async () => {
      try { const { data, error } = await sb.from('job_heads').select('*'); if (dead) return;
        if (error) { heads = null; pub(); return; }
        const m = {}; (data || []).forEach(h => { if (h && h.plan_uid) m[h.plan_uid] = h; }); heads = m; pub();
      } catch (e) { /* offline: keep what we have */ }
    };
    load();
    try {
      if (typeof sb.channel === 'function') {
        ch = sb.channel('wd-job-heads').on('postgres_changes', { event: '*', schema: 'public', table: 'job_heads' }, (p) => {
          const h = p && p.new; if (!h || !h.plan_uid) return; heads = { ...(heads || {}), [h.plan_uid]: h }; pub(); }).subscribe();
      }
    } catch (e) { ch = null; }
    const iv = setInterval(load, 20000);
    const onFocus = () => load(); window.addEventListener('focus', onFocus); window.addEventListener('online', onFocus); window.addEventListener('wd-heads-refresh', onFocus);
    return () => { dead = true; clearInterval(iv); window.removeEventListener('focus', onFocus); window.removeEventListener('online', onFocus); window.removeEventListener('wd-heads-refresh', onFocus);
      try { if (ch && sb.removeChannel) sb.removeChannel(ch); } catch (e) {} };
  }, [sb, isCrp, isCrew, me && me.id]); // eslint-disable-line

  // ── Crew ─────────────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!isCrew) { publish('wdCrew', null, 'wd-crew'); return; }
    let dead = false, personId = null;
    const load = async () => {
      try {
        const { data: pe } = await sb.from('people').select('id,full_name,total_hours').eq('user_id', me.id).maybeSingle();
        personId = pe && pe.id;
        const [{ data: shared }, { data: jobs }, { data: roles }, { data: hours }, { data: grants }, sigs] = await Promise.all([
          sb.from('shared_data').select('area,data,updated_at'),
          sb.from('jobs').select('id,plan_uid,op_id,title,status,start_date,end_date,updated_at,approval:plan->approval').order('start_date', { ascending: false }),
          sb.from('job_crew').select('job_id,job_role').eq('person_id', personId || '00000000-0000-0000-0000-000000000000'),
          sb.from('pilot_hours').select('rpa_type,flights,seconds,last_flown'),
          sb.from('access_grants').select('id,area,status,requested_at,decided_at'),
          // v7.16: my own RPIC signatures, so Home can show which jobs still need mine
          Promise.resolve(sb.from('job_flights').select('id,job_id,created_at,flight').eq('person_id', personId || '00000000-0000-0000-0000-000000000000').order('created_at', { ascending: false }).limit(400)).catch(() => ({ data: [] })),
        ]);
        if (dead) return;
        const sh = {}; (shared || []).forEach(s => { sh[s.area] = s.data; });
        const role = {}; (roles || []).forEach(r => { role[r.job_id] = r.job_role; });
        const mySig = {}; ((sigs && sigs.data) || []).filter(f => f.flight && f.flight.kind === 'rpic_signature').forEach(f => { const at = f.created_at || new Date().toISOString(); if (!mySig[f.job_id] || String(at) > String(mySig[f.job_id])) mySig[f.job_id] = at; });
        const sign = (j) => {
          const ap = j.approval || (j.plan && j.plan.approval) || {};
          if (role[j.id] !== 'rpic' || !['draft', 'approved'].includes(j.status || 'draft')) return {};
          if (ap.rpSigned) return { signState: 'signed' };
          const asked = ap.rpRequest && ap.rpRequest.sentAt;
          if (mySig[j.id] && !(asked && String(asked) > String(mySig[j.id]))) return { signState: 'with_crp', mySignedAt: mySig[j.id] };
          return { signState: 'to_sign', toSign: true, askedAt: asked || null };
        };
        try { const { data: cm } = await sb.from('plan_comments').select('id,job_id,section,kind,status,author_name,parent_id,created_at').eq('status', 'open').limit(300); publish('wdOpenComments', cm || [], 'wd-open-comments'); } catch (e) {}
        publish('wdCrew', { personId, name: (pe && pe.full_name) || me.full_name || '', role: me.role, inductionHours: pe && pe.total_hours,
          company: sh.company || null, shared: sh, jobs: (jobs || []).map(j => { const { plan, approval, ...rest } = j; return { ...rest, myRole: role[j.id] || null, ...sign(j) }; }), hours: hours || [], grants: grants || [] }, 'wd-crew');
      } catch (e) { /* offline */ }
    };
    const onOpen = async (e) => {
      const id = e.detail && e.detail.id; if (!id) return;
      const { data, error } = await sb.from('jobs').select('*').eq('id', id).single();
      if (error || !data) { emit('wd-load-cloud-job', { error: (error && error.message) || 'Job not found', quiet: !!(e.detail && e.detail.quiet) }); return; }
      emit('wd-load-cloud-job', { job: { id: data.id, uid: data.plan_uid, opId: data.op_id, title: data.title, status: data.status, rev: data.rev }, plan: data.plan, quiet: !!(e.detail && e.detail.quiet) });
    };
    const onPush = async (e) => {
      const d = e.detail || {};
      try {
        if (!personId) await load();
        const rows = (d.flights || []).map(f => ({ job_id: d.jobId, person_id: personId, rpa: f.rpa, flight: f.flight }));
        if (!rows.length) { emit('wd-push-result', { ok: true, sent: 0 }); return; }
        const { data: ins, error } = await sb.from('job_flights').insert(rows).select('id,flight');
        if (error) throw error;
        // v7.67: "Log completed flight": tell the CRP (email) the log is complete and ready for final review
        let emailed = false;
        const mk = d.complete && (ins || []).find(r => r && r.flight && r.flight.kind === 'log_complete');
        if (mk) { try { const r = await sb.functions.invoke('notify', { body: { event: 'log_complete', flight_id: mk.id } }); emailed = !!(r && r.data && r.data.sent); } catch (x) { /* the CRP still sees it in Awaiting action */ } }
        emit('wd-push-result', { ok: true, sent: rows.length, keys: (d.flights || []).map(f => f.key), complete: !!d.complete, emailed });
      } catch (err) { emit('wd-push-result', { ok: false, error: String((err && err.message) || err) }); }
    };
    // v7.5.2: an RPIC signature on a company job goes to the CRP (stored with the job's crew entries) and emails them
    const onSign = async (e) => {
      const d = e.detail || {};
      try {
        if (!personId) await load();
        const { data, error } = await sb.from('job_flights').insert({ job_id: d.jobId, person_id: personId, rpa: null, flight: d.sig }).select('id').single();
        if (error) throw error;
        let emailed = false;
        try { const r = await sb.functions.invoke('notify', { body: { event: 'rpic_signed', flight_id: data.id } }); emailed = !!(r && r.data && r.data.sent); } catch (x) { /* the CRP still sees it in Awaiting action */ }
        emit('wd-signature-result', { ok: true, emailed }); load();
      } catch (err) { emit('wd-signature-result', { ok: false, error: String((err && err.message) || err) }); }
    };
    window.addEventListener('wd-push-signature', onSign);
    const onRequest = async (e) => { const d = e.detail || {}; try { const { error } = await sb.rpc('request_access', { p_area: d.area, p_note: d.note || null }); if (error) throw error; } catch (err) { emit('wd-request-result', { ok: false, error: String(err.message || err) }); } load(); };
    window.addEventListener('wd-open-cloud-job', onOpen); window.addEventListener('wd-push-flights', onPush); window.addEventListener('wd-request-access', onRequest); window.addEventListener('wd-cloud-refresh', load);
    load(); const iv = setInterval(load, 90000);
    return () => { dead = true; clearInterval(iv); window.removeEventListener('wd-open-cloud-job', onOpen); window.removeEventListener('wd-push-flights', onPush);
      window.removeEventListener('wd-request-access', onRequest); window.removeEventListener('wd-cloud-refresh', load); window.removeEventListener('wd-push-signature', onSign); };
  }, [sb, isCrew, me && me.id]); // eslint-disable-line
}

// v7.5.7: the CRP's view of one crew member. v8.25: four tabs: Overview (login dates, details, jobs, access), Sign-offs
// (what they're certified for, what they aren't, and a training link for what's next), Flights & hours, and History
// (emails sent to them, what they signed, logs they sent).
import { BackClose } from '../nav/backNav.js'; // v8.8
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { StatusPill } from './Induction.jsx';
import { crewJobs, crewTotals, signoffs, requestOpen, ROLE_ON } from '../crew/crewHistory.js';

const ROLE = { crp: 'CRP', pilot: 'Pilot', observer: 'Observer' };
const JOB_ROLE = { rpic: 'RPIC', pilot: 'Pilot', observer: 'Observer' };
const AREA = { fleet: 'Fleet management', batteries: 'Battery management', records: 'Job records', planning: 'Flight planning' };
const fmtD = (d) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? d : x.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }); };
const fmtDT = (d) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? String(d) : fmtD(d) + ', ' + x.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }); };
const fmtHM = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`; };
const HIST = { email: ['Emails', 'fa-envelope', 'text-sky-600'], signature: ['Signatures', 'fa-signature', 'text-emerald-600'], signoff: ['Sign-offs', 'fa-certificate', 'text-violet-600'], log: ['Flight logs', 'fa-file-lines', 'text-slate-500'], note: ['Notes', 'fa-note-sticky', 'text-slate-500'] };
const itemName = (i) => (i.startsWith('type:') ? i.slice(5) : ({ induction: 'Induction', evlos: 'EVLOS', oonp: 'OONP', night: 'Night', evlos_observer: 'EVLOS spotter' })[i] || i);

export default function CrewProfile({ sb, profile, onClose, onReview, login, onEdit, records = [], aliases = {}, fleetTypes = [], currencyRows = null, onTrain = null, onRecordCheck = null }) {
  const [st, setSt] = useState({ loading: true });
  const [tab, setTab] = useState('overview'), [pick, setPick] = useState([]), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [msg, setMsg] = useState(null), [hf, setHf] = useState('all'), [showAll, setShowAll] = useState(false);
  const load = useCallback(async () => {
    try {
      const q = sb.from('people').select('*');
      const { data: person } = await (profile.person_id ? q.eq('id', profile.person_id) : profile.id ? q.eq('user_id', profile.id) : q.eq('email', String(profile.email || '').toLowerCase())).maybeSingle();
      if (!person) { setSt({ loading: false, person: null }); return; }
      const [jc, hrs, gr, certs, ind, req, hist] = await Promise.all([
        sb.from('job_crew').select('job_role, jobs:job_id (id, plan_uid, op_id, title, status, start_date)').eq('person_id', person.id),
        sb.from('pilot_hours').select('rpa_type, flights, seconds, last_flown').eq('person_id', person.id),
        sb.from('access_grants').select('id, area, status, note, requested_at').eq('person_id', person.id),
        sb.from('certifications').select('competency, check_date, next_due, assessor').eq('person_id', person.id).order('next_due'),
        sb.from('signoff_records').select('id, status, created_at, person_signed_at, crp_signed_at, superseded_by, upgrade:answers->upgrade').eq('person_id', person.id).eq('type', 'pilot_induction').order('created_at', { ascending: false }),
        sb.from('training_requests').select('id, items, note, created_at, emailed_at, cancelled_at').eq('person_id', person.id).order('created_at', { ascending: false }),
        sb.rpc('crew_history', { p_person: person.id }),
      ]);
      const jobs = (jc.data || []).filter(r => r.jobs).map(r => ({ ...r.jobs, role: r.job_role })).sort((a, b) => String(b.start_date || '').localeCompare(String(a.start_date || '')));
      const recs = (ind.data || []).filter(r => !r.superseded_by);
      const h = !hist.error && hist.data && Array.isArray(hist.data.items) ? hist.data : null;
      setSt({ loading: false, person, jobs, hours: hrs.data || [], grants: gr.data || [], certs: certs.data || [], ind: recs.find(r => !r.upgrade) || null, up: recs.find(r => r.upgrade) || null,
        reqs: (!req.error && req.data) || [], hist: h, histErr: hist.error ? String(hist.error.message || hist.error) : h ? '' : 'missing' });
    } catch (e) { setSt({ loading: false, error: String(e.message || e) }); }
  }, [sb, profile.id, profile.email, profile.person_id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const k = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const decide = async (id, status) => { try { await sb.rpc('decide_access', { p_id: id, p_status: status }); } catch (e) {} window.dispatchEvent(new Event('wd-cloud-refresh')); load(); };
  const openJob = (j) => { window.dispatchEvent(new CustomEvent('wd-open-company-job', { detail: { id: j.id, uid: j.plan_uid, title: j.title } })); onClose(); };
  const p = st.person || {}, name = profile.full_name || p.full_name || profile.email;
  const tot = (st.hours || []).reduce((t, h) => t + (h.seconds || 0), 0), fl = (st.hours || []).reduce((t, h) => t + (h.flights || 0), 0);
  const flown = useMemo(() => crewJobs(records, name, aliases), [records, name, aliases]);
  const totals = useMemo(() => crewTotals(flown), [flown]);
  const so = useMemo(() => signoffs({ role: profile.role, rows: (st.person && currencyRows && currencyRows.filter(r => r.person_id === st.person.id).length ? currencyRows.filter(r => r.person_id === st.person.id) : st.certs) || [], fleetTypes }), [st.person, st.certs, currencyRows, fleetTypes, profile.role]);
  const openReq = (st.reqs || []).find(r => !r.cancelled_at && requestOpen(r, st.certs).length) || null;
  const log = (st.hist && st.hist.login) || {};
  const row = (k, v, tid) => v ? <div className="flex gap-3 py-1 text-sm" {...(tid ? { [`data-profile-${tid}`]: '1' } : {})}><span className="w-32 shrink-0 text-slate-500">{k}</span><span className="text-slate-800 font-medium min-w-0 break-words">{v}</span></div> : null;
  const head = 'text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5';
  const TABS = [['overview', 'Overview'], ['signoffs', 'Sign-offs'], ['flights', 'Flights & hours'], ['history', 'History']];
  const toggle = (id) => setPick(v => v.includes(id) ? v.filter(x => x !== id) : [...v, id]);
  const send = async (items) => {
    if (!onTrain || busy || !items.length) return;
    setBusy(true); setMsg(null);
    const r = await onTrain(items, note.trim(), st.person); setBusy(false);
    if (!r) return;
    setMsg(r); if (r.ok) { setPick([]); setNote(''); } load();
  };
  const cancelReq = async (r) => { const { error } = await sb.rpc('cancel_training_request', { p_id: r.id }); setMsg(error ? { ok: false, t: 'Not cancelled: ' + error.message } : { ok: true, t: 'Request cancelled.' }); load(); };
  const items = ((st.hist && st.hist.items) || []), shownHist = items.filter(i => hf === 'all' || i.kind === hf);
  const canTrain = !!(onTrain && !(login && login.self) && profile.active !== false);
  const statusPill = (s) => s === 'due_soon' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-800';
  const isPilot = profile.role !== 'observer';
  return (
    <div className="fixed inset-0 z-[4900] bg-slate-900/60 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto" data-testid="crew-profile" onClick={e => { if (e.target === e.currentTarget) onClose(); }}><BackClose onBack={onClose} />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl my-2 overflow-hidden">
        <div className="px-5 py-4 text-white flex items-center gap-3" style={{ background: 'linear-gradient(135deg,#1a0533 0%,#2d0a5e 60%,#4c1d95 100%)' }}>
          <div className="flex-1 min-w-0">
            <div className="text-xs uppercase tracking-widest opacity-75">{ROLE[profile.role] || profile.role}{profile.active === false ? ' · deactivated' : ''}</div>
            <h3 className="text-xl font-bold truncate" data-profile-name="1">{name}</h3>
            <div className="text-sm opacity-80 truncate">{profile.email}</div>
          </div>
          {onEdit && <button type="button" data-profile-edit="1" onClick={onEdit} className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white"><i className="fa-solid fa-pen mr-1"></i>Edit details</button>}
          <button type="button" onClick={onClose} aria-label="Close" className="text-white/80 hover:text-white text-2xl px-2"><i className="fa-solid fa-xmark"></i></button>
        </div>
        {st.person && <div className="flex gap-1 px-3 sm:px-4 pt-2 border-b border-slate-200 overflow-x-auto" role="tablist" data-profile-tabs="1">
          {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} data-profile-tab={k} onClick={() => setTab(k)}
            className={`px-3 py-2 text-sm font-semibold whitespace-nowrap border-b-2 ${tab === k ? 'border-violet-600 text-violet-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{l}</button>)}
        </div>}
        <div className="p-5 space-y-5">
          {st.loading && <p className="text-sm text-slate-500">Loading…</p>}
          {st.error && <p className="text-sm text-red-700">Couldn't load: {st.error}</p>}
          {!st.loading && !st.person && !st.error && <p className="text-sm text-slate-500">No crew record yet. It's created when they first sign in.</p>}

          {/* v7.87: their login, in one place (was a second crew list under Crew & users) */}
          {(tab === 'overview' || !st.person) && login && <div data-profile-login="1">
            <div className={head}>Login</div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-1.5 text-slate-600">Role
                <select value={profile.role} disabled={login.self} onChange={e => { if (window.confirm(`Change ${name}'s login role to ${ROLE[e.target.value]}?`)) login.setRole(e.target.value); }} className="text-xs border border-slate-300 rounded px-1.5 py-1" data-profile-role="1">
                  <option value="pilot">Pilot</option><option value="observer">Observer</option><option value="crp">CRP</option></select></label>
              {!login.self && profile.active !== false && <>
                <button type="button" data-profile-reset="1" onClick={login.reset} className="text-xs px-2.5 py-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50"><i className="fa-solid fa-key mr-1"></i>Send password reset</button>
                <button type="button" data-profile-link="1" onClick={login.link} className="text-xs px-2.5 py-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50"><i className="fa-solid fa-envelope mr-1"></i>Send sign-in link</button></>}
              {!login.self && <button type="button" data-profile-active="1" onClick={() => { if (profile.active === false || window.confirm(`Switch off ${name}'s login? They can't sign in until you switch it back on. Their records are kept.`)) { login.setActive(profile.active === false); onClose(); } }}
                className={`text-xs px-2.5 py-1.5 rounded border ${profile.active === false ? 'border-emerald-300 text-emerald-700' : 'border-slate-300 text-slate-600'}`}>{profile.active === false ? 'Switch login back on' : 'Switch off login'}</button>}
            </div>
            <p className="text-[11px] text-slate-400 mt-1">You never see or set their password: the reset email lets them choose a new one.</p>
          </div>}

          {st.person && tab === 'overview' && <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6" data-profile-logins="1">
              <div>{row('Invited', fmtD(log.invited_at || profile.invited_at), 'invited')}{row('Login created', login ? fmtDT(log.created_at || profile.created_at) || 'Date not available' : 'No login yet', 'created')}</div>
              <div>{row('Last signed in', fmtDT(log.last_sign_in_at), 'lastin')}{row('Last engaged', fmtD(p.date_last_engaged))}</div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center" data-profile-summary="1">
              {[['Signed off for', so.have.length, 'signoffs'], ['Flown with you', fmtHM(tot || totals.flown), 'flights'], ['Jobs', st.jobs.length, 'flights']].map(([l, v, t]) =>
                <button key={l} type="button" onClick={() => setTab(t)} className="rounded-xl border border-slate-200 hover:bg-slate-50 px-2 py-2.5"><span className="block text-lg font-bold text-slate-800">{v}</span><span className="block text-[11px] text-slate-500">{l}</span></button>)}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6" data-profile-details="1">
              <div>{row('ARN', p.arn)}{row('RePL', p.repl_no)}{row('Phone', p.phone)}{row('Address', p.address)}</div>
              <div>{row('Hours declared', p.total_hours != null ? p.total_hours + ' h' : '')}{row('Next of kin', [p.nok_name, p.nok_relationship, p.nok_phone].filter(Boolean).join(' · '))}{row('Medical expiry', fmtD(p.medical_expiry))}</div>
            </div>
            {p.notes && <div className="text-sm"><div className={head}>Notes</div><p className="text-slate-700 whitespace-pre-wrap">{p.notes}</p></div>}
            <div>
              <div className={head}>Jobs ({st.jobs.length})</div>
              {st.jobs.length ? <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden" data-profile-jobs="1">{st.jobs.map(j => (
                <div key={j.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-profile-job={j.id}>
                  <div className="flex-1 min-w-0"><div className="font-medium text-slate-800 truncate">{j.title || j.op_id}</div><div className="text-xs text-slate-500">{[fmtD(j.start_date), j.op_id, JOB_ROLE[j.role] || j.role].filter(Boolean).join(' · ')}</div></div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${j.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : j.status === 'completed' ? 'bg-slate-100 text-slate-700' : 'bg-amber-100 text-amber-900'}`}>{j.status === 'approved' ? 'Approved' : j.status === 'completed' ? 'Completed' : j.status === 'cancelled' ? 'Cancelled' : 'Draft'}</span>
                  <button type="button" data-profile-open={j.id} onClick={() => openJob(j)} className="text-xs font-semibold text-violet-700 hover:underline">Open</button>
                </div>))}</div>
                : <p className="text-sm text-slate-500">Not on any jobs. Name them as RPIC, pilot or observer on a plan and save it.</p>}
            </div>
            <div>
              <div className={head}>Access to company areas</div>
              <div className="divide-y divide-slate-100 text-sm" data-profile-access="1">{Object.keys(AREA).map(a => { const g = (st.grants || []).find(x => x.area === a), s = g && g.status;
                return <div key={a} className="flex items-center gap-2 py-1.5"><span className="flex-1">{AREA[a]}{g && g.note ? <span className="text-xs text-slate-500"> · “{g.note}”</span> : null}</span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${s === 'granted' ? 'bg-emerald-100 text-emerald-800' : s === 'requested' ? 'bg-sky-100 text-sky-800' : 'bg-slate-100 text-slate-500'}`}>{s === 'granted' ? 'Granted' : s === 'requested' ? 'Asked' : s === 'declined' ? 'Declined' : s === 'revoked' ? 'Revoked' : 'No access'}</span>
                  {g && s === 'requested' && <><button type="button" onClick={() => decide(g.id, 'granted')} className="text-xs font-semibold text-emerald-700">Grant</button><button type="button" onClick={() => decide(g.id, 'declined')} className="text-xs text-slate-500">Decline</button></>}
                  {g && s === 'granted' && <button type="button" onClick={() => decide(g.id, 'revoked')} className="text-xs text-rose-600">Revoke</button>}
                </div>; })}</div>
              <p className="text-[11px] text-slate-400 mt-1">Crew ask for access from their Home; you can grant it here or in Awaiting action.</p>
            </div>
          </>}

          {st.person && tab === 'signoffs' && <div className="space-y-5" data-profile-signoffs="1">
            {msg && msg.t && <p className={`text-sm rounded-lg px-3 py-2 ${msg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800'}`} data-profile-msg="1">{msg.t}</p>}
            {isPilot && <div className="flex items-center gap-2 flex-wrap text-sm" data-profile-induction={st.ind ? st.ind.status : 'none'}>
              <span className="font-semibold text-slate-700">Induction form</span>
              {st.ind ? <><StatusPill s={st.ind.status} /><span className="text-slate-500">{st.ind.crp_signed_at ? 'certified ' + fmtD(st.ind.crp_signed_at) : st.ind.person_signed_at ? 'submitted ' + fmtD(st.ind.person_signed_at) : ''}</span>
                {onReview && st.ind.status !== 'draft' && <button type="button" onClick={() => onReview(st.ind.id)} className="text-xs px-2 py-1 rounded border border-slate-300 font-semibold">{st.ind.status === 'awaiting_crp' ? 'Review' : 'View'}</button>}</>
                : <span className="text-slate-500">{so.have.some(x => x.id === 'induction') ? 'Not done in the planner (you recorded the sign-off yourself).' : 'Not started.'}</span>}
            </div>}
            {st.up && st.up.status !== 'certified' && <div className="flex items-center gap-2 flex-wrap text-sm" data-profile-upgrade={st.up.status}>
              <span className="font-semibold text-slate-700">{(st.up.upgrade || []).map(itemName).join(', ')} sign-off</span><StatusPill s={st.up.status} />
              {onReview && st.up.status !== 'draft' && <button type="button" onClick={() => onReview(st.up.id)} className="text-xs px-2 py-1 rounded border border-slate-300 font-semibold">{st.up.status === 'awaiting_crp' ? 'Review' : 'View'}</button>}</div>}
            <div>
              <div className={head}>Signed off for ({so.have.length})</div>
              {so.have.length ? <div className="divide-y divide-slate-100 text-sm" data-profile-have="1">{so.have.map(c => (
                <div key={c.id} className="flex items-center gap-2 py-1.5" data-have={c.id}><i className="fa-solid fa-circle-check text-emerald-600"></i>
                  <span className="flex-1 min-w-0"><span className="font-medium text-slate-800">{c.label}</span><span className="block text-xs text-slate-500">{['Checked ' + fmtD(c.checked), c.by].filter(Boolean).join(' · ')}</span></span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full border whitespace-nowrap ${statusPill(c.status)}`}>{c.due ? 'Due ' + fmtD(c.due) : 'Current'}</span></div>))}</div>
                : <p className="text-sm text-slate-500">Nothing yet.</p>}
            </div>
            {openReq && <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm text-sky-950 flex items-center gap-2 flex-wrap" data-profile-request="1">
              <span className="flex-1 min-w-[12rem]"><b>Training link sent {fmtD(openReq.emailed_at || openReq.created_at)}</b> for {requestOpen(openReq, st.certs).map(itemName).join(', ')}{openReq.emailed_at ? '' : ' (not emailed: it shows when they sign in)'}.</span>
              <button type="button" data-profile-req-cancel="1" onClick={() => cancelReq(openReq)} className="text-xs underline">Cancel it</button></div>}
            <div>
              <div className={head}>Not signed off for yet ({so.need.length})</div>
              {so.need.length ? <>
                <p className="text-xs text-slate-500 mb-1.5">{canTrain ? 'Tick what you want them to go for, then send the training link.' : 'What they could be signed off for next.'}</p>
                <div className="grid sm:grid-cols-2 gap-1.5" data-profile-need="1">{(showAll ? so.need : so.need.filter(c => !c.type || c.status === 'expired')).map(c => (
                  <label key={c.id} data-need={c.id} className={`flex items-center gap-2 text-sm rounded-lg border px-3 py-2 ${pick.includes(c.id) ? 'border-violet-400 bg-violet-50' : 'border-slate-200'} ${canTrain ? 'cursor-pointer' : ''}`}>
                    {canTrain && <input type="checkbox" checked={pick.includes(c.id)} onChange={() => toggle(c.id)} data-need-pick={c.id} />}
                    <span className="flex-1 min-w-0">{c.label}</span>{c.status === 'expired' && <span className="text-[11px] text-rose-700 whitespace-nowrap">expired {fmtD(c.due)}</span>}</label>))}</div>
                {so.need.some(c => c.type && c.status !== 'expired') && <button type="button" data-need-types="1" onClick={() => setShowAll(!showAll)} className="text-xs text-violet-700 underline mt-1.5">{showAll ? 'Hide aircraft' : `Show aircraft (${so.need.filter(c => c.type && c.status !== 'expired').length})`}</button>}
                {canTrain && pick.length > 0 && <div className="mt-3 rounded-xl border border-violet-200 bg-violet-50 p-3 space-y-2" data-profile-send="1">
                  <label className="block text-xs font-semibold text-slate-600">Note to {String(name).split(' ')[0]} (optional)<input value={note} onChange={e => setNote(e.target.value)} maxLength={500} data-train-note="1" className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" /></label>
                  {profile.role === 'observer' && pick.some(x => x !== 'evlos_observer') && <p className="text-xs text-slate-600" data-train-stepup="1">This makes {String(name).split(' ')[0]} a pilot in the planner. They do the pilot induction first; it isn't a sign-off until you certify them.</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" data-train-send="1" disabled={busy} onClick={() => send(pick)} className="text-sm font-semibold px-3 py-2 rounded-lg bg-violet-600 text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send training link'}</button>
                    {onRecordCheck && <button type="button" data-train-record="1" disabled={busy} onClick={() => setMsg({ record: true, date: new Date().toLocaleDateString('en-CA') })} className="text-sm px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700">Already checked: record it</button>}
                  </div>
                  {msg && msg.record && <div className="flex flex-wrap items-end gap-2" data-record-box="1">
                    <label className="text-xs font-semibold text-slate-600">Date you signed them off<input type="date" value={msg.date} max={new Date().toLocaleDateString('en-CA')} onChange={e => setMsg({ ...msg, date: e.target.value })} data-record-date="1" className="block mt-1 border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" /></label>
                    <button type="button" data-record-go="1" disabled={busy || !msg.date} onClick={async () => { setBusy(true); const r = await onRecordCheck(pick, msg.date, st.person); setBusy(false); setMsg(r); if (r.ok) setPick([]); load(); }} className="text-sm font-semibold px-3 py-2 rounded-lg bg-emerald-600 text-white disabled:opacity-50">Record {pick.length} sign-off{pick.length === 1 ? '' : 's'}</button></div>}
                </div>}
              </> : <p className="text-sm text-slate-500">Signed off for everything.</p>}
            </div>
          </div>}

          {st.person && tab === 'flights' && <div className="space-y-5" data-profile-flights="1">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-slate-200 px-3 py-2.5" data-profile-flown="1"><div className="text-lg font-bold text-slate-800">{fmtHM(tot || totals.flown)}</div><div className="text-xs text-slate-500">flown as pilot · {fl || totals.flights} flight{(fl || totals.flights) === 1 ? '' : 's'}</div></div>
              <div className="rounded-xl border border-slate-200 px-3 py-2.5" data-profile-crewtime="1"><div className="text-lg font-bold text-slate-800">{fmtHM(totals.crew)}</div><div className="text-xs text-slate-500">crew time as spotter or second pilot · {totals.crewJobs} job{totals.crewJobs === 1 ? '' : 's'}</div></div>
            </div>
            {st.hours.length > 0 && <div data-profile-hours="1"><div className={head}>By aircraft</div>
              <div className="divide-y divide-slate-100 text-sm">{st.hours.map(h => <div key={h.rpa_type} className="flex gap-3 py-1"><span className="flex-1">{h.rpa_type}</span><span className="text-slate-500">{h.flights} fl</span><span className="w-20 text-right font-semibold">{fmtHM(h.seconds)}</span></div>)}</div></div>}
            <div><div className={head}>Completed jobs ({flown.length})</div>
              {flown.length ? <div className="divide-y divide-slate-100 text-sm" data-profile-flightlist="1">{flown.map((j, i) => (
                <div key={j.uid || i} className="flex gap-3 py-1.5"><span className="flex-1 min-w-0"><span className="block font-medium text-slate-800 truncate">{j.title}</span><span className="block text-xs text-slate-500 truncate">{[fmtD(j.date), ROLE_ON[j.role], j.types.join(', ')].filter(Boolean).join(' · ')}</span></span>
                  <span className="text-slate-500 whitespace-nowrap">{j.flights} fl</span><span className="w-20 text-right font-semibold">{fmtHM(j.sec)}</span></div>))}</div>
                : <p className="text-sm text-slate-500">No completed flights yet. Jobs show here once you complete them.</p>}
              <p className="text-[11px] text-slate-400 mt-1.5">Crew time is the time in the air on jobs where they're named as spotter or second pilot. Only completed jobs count.</p></div>
          </div>}

          {st.person && tab === 'history' && <div data-profile-history="1">
            {st.hist ? <>
              <div className="flex flex-wrap gap-1 mb-2">{[['all', 'Everything'], ...Object.entries(HIST).filter(([k]) => items.some(i => i.kind === k)).map(([k, v]) => [k, v[0]])].map(([k, l]) =>
                <button key={k} type="button" data-hist-filter={k} onClick={() => setHf(k)} className={`text-xs px-2.5 py-1 rounded-full border ${hf === k ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 text-slate-700'}`}>{l} <span className="opacity-70">{k === 'all' ? items.length : items.filter(i => i.kind === k).length}</span></button>)}</div>
              {shownHist.length ? <ol className="divide-y divide-slate-100 text-sm">{shownHist.map((i, n) => { const h = HIST[i.kind] || HIST.note;
                return <li key={n} className="flex gap-3 py-2" data-hist={i.kind}><i className={`fa-solid ${h[1]} ${h[2]} mt-1 w-4 text-center`}></i><span className="flex-1 min-w-0"><span className="block text-slate-800">{i.text}</span>{i.job && <span className="block text-xs text-slate-500 truncate">{i.job}</span>}</span><span className="text-xs text-slate-500 whitespace-nowrap">{fmtDT(i.at)}</span></li>; })}</ol>
                : <p className="text-sm text-slate-500">Nothing recorded yet.</p>}
              <p className="text-[11px] text-slate-400 mt-2">Password resets, sign-in links and spotter training links are listed from v8.25 on. Earlier ones weren't recorded.</p>
            </> : <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-hist-setup="1">{/crew_history|schema cache|does not exist|missing/i.test(st.histErr) ? 'History needs one setup step: run migration 0024_crew_profile.sql in Supabase, then open this again.' : 'Couldn\'t load the history: ' + st.histErr}</p>}
          </div>}
        </div>
      </div>
    </div>
  );
}

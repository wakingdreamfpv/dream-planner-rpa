// v7.45: one Crew list. Each person is one row, whatever they are: pilot, observer, assessor (or several), with or
// without a login. Brings together the planner's own name lists (pilots, observers, assessors: what the job forms pick
// from), the account's crew records (sign-offs) and logins / invites. Nothing is deleted from the account here.
// v7.87: the one place for crew. Each row says where the person is up to and has one button for their next step
// (invite, review induction, countersign, send training link…), plus Edit and Reset password. "Waiting for you" at the
// top, "Add a team member" walks through pilot or EVLOS spotter. Logins (role, reset, sign-in link, switch off) live in
// each person's profile; the registers are the Register tab. The account panel no longer repeats the crew.
import React, { useEffect, useMemo, useState } from 'react';
import CrewProfile from '../cloud/CrewProfile.jsx';
import { CrpReview } from '../cloud/Induction.jsx';
import { CrpObserverReview, LinkSheet, makeLinkQr } from '../observer/Observer.jsx';

const low = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
const ROLE = { pilot: 'Pilot', observer: 'EVLOS spotter', assessor: 'Assessor' };
const ROLE_SHORT = { pilot: 'Pilot', observer: 'Spotter', assessor: 'Assessor' };
const LOGIN_ROLE = { crp: 'CRP', pilot: 'Pilot', observer: 'Observer' };
const todayMid = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
const fmtD = (d) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? String(d) : x.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }); };
const dueBadge = (iso, label) => {
  if (!iso) return null; const d = new Date(iso); if (isNaN(d.getTime())) return null;
  const days = Math.round((d - todayMid()) / 86400000);
  if (days < 0) return { t: `${label} expired`, c: 'bg-red-100 text-red-700' };
  if (days <= 30) return { t: `${label} due in ${days}d`, c: 'bg-amber-100 text-amber-800' };
  return null;
};
// v7.87: entries that look like someone's initials (e.g. "MR", "B.C."), saved by older versions from the job forms
export const looksLikeInitials = (name) => { const s = String(name || '').trim(); return !!s && !/\s/.test(s) && /^([A-Za-z]\.?){1,3}$/.test(s); };

// one row per person; exported for the tests
export function mergeCrew({ pilots = [], observers = [], assessors = [], records = [], logins = [], invites = [] }) {
  const out = [];
  const find = (name, email) => { const e = low(email), n = low(name);
    return (e && out.find(p => p.emails.includes(e))) || (n && out.find(p => p.key === n)) || null; };
  const get = (name, email) => {
    let p = find(name, email);
    if (!p) { p = { key: low(name) || low(email), name: String(name || email || '').trim(), emails: [], roles: {}, local: null, record: null, login: null, invite: null, extraOff: 0 }; out.push(p); }
    if (email && !p.emails.includes(low(email))) p.emails.push(low(email));
    return p;
  };
  pilots.forEach(x => { if (!x || !String(x.name || '').trim()) return; const p = get(x.name, x.email); p.roles.pilot = true; p.local = x; });
  observers.forEach(n => { if (String(n || '').trim()) get(n).roles.observer = true; });
  assessors.forEach(n => { if (String(n || '').trim()) get(n).roles.assessor = true; });
  records.forEach(r => { if (!r || !(r.full_name || r.email)) return;
    const p = find(r.full_name, r.email);
    if (p && p.record) { if (p.record.active === false && r.active !== false) { p.record = r; p.extraOff++; } else p.extraOff++; return; } // a switched-off duplicate stays out of the way
    const q = p || get(r.full_name, r.email); q.record = r; if (r.email && !q.emails.includes(low(r.email))) q.emails.push(low(r.email)); });
  logins.forEach(l => { if (!l) return; const p = get(l.full_name || l.email, l.email); if (!p.login || (l.active && !p.login.active)) p.login = l; });
  invites.filter(i => i && !i.accepted_user_id).forEach(i => { const p = find(i.full_name, i.email); if (p && p.login) return; const q = p || get(i.full_name, i.email); q.invite = i; });
  out.forEach(p => {
    const lr = (p.login && p.login.role) || (p.record && p.record.role) || (p.invite && p.invite.role) || '';
    p.accountRole = lr;
    p.isCrp = lr === 'crp';
    p.off = (p.record && p.record.active === false) || (p.login && p.login.active === false) ? true : false;
    p.email = (p.local && p.local.email) || (p.login && p.login.email) || (p.record && p.record.email) || (p.invite && p.invite.email) || '';
    p.arn = (p.local && p.local.arn) || (p.record && p.record.arn) || '';
  });
  return out.sort((a, b) => (a.off - b.off) || a.name.localeCompare(b.name));
}

// v7.87: where a person is up to, and the one thing to do next. Exported for the tests.
// info: { ind: latest pilot induction, obs: latest EVLOS observer sign-off, rows: their certifications (currency rows) }
export function nextStepFor(p, info = {}, opts = {}) {
  const cloud = !!opts.cloud, ind = info.ind, obs = info.obs, rows = info.rows || [];
  const cur = (comp) => rows.filter(r => r.competency === comp).sort((a, b) => String(b.next_due || '').localeCompare(String(a.next_due || '')))[0];
  const kind = p.roles.pilot || (!p.roles.observer && (p.accountRole === 'pilot' || p.isCrp)) ? 'pilot' : p.roles.observer || p.accountRole === 'observer' ? 'observer' : p.roles.assessor ? 'assessor' : 'none';
  const roleWord = p.isCrp ? 'CRP' : kind === 'pilot' ? 'Pilot' : kind === 'observer' ? 'EVLOS spotter' : kind === 'assessor' ? 'Assessor' : 'No role ticked';
  if (p.off) return { kind, text: roleWord + ' · switched off', tone: 'off' };
  if (p.isCrp) return { kind, text: 'CRP · you sign and approve plans', tone: 'ok' };
  if (!cloud) return { kind, text: roleWord, tone: 'plain' };
  if (kind === 'pilot') {
    if (ind && ind.status === 'awaiting_crp') return { kind, text: `Pilot · induction submitted ${fmtD(ind.person_signed_at)}`, tone: 'wait', action: { id: 'review', label: 'Review induction', primary: true } };
    if (!p.login && !p.invite) return { kind, text: 'Pilot · no login yet. Invite them to do their induction', tone: 'todo', action: { id: 'invite', label: 'Invite' } };
    if (!p.login && p.invite) return { kind, text: `Pilot · invited${p.invite.invited_at ? ' ' + fmtD(p.invite.invited_at) : ''}, not signed in yet`, tone: 'todo', action: { id: 'invite', label: 'Resend invite' } };
    if (!ind || ind.status === 'draft') return { kind, text: ind ? 'Pilot · induction started, not submitted' : 'Pilot · signed in, induction not started', tone: 'todo', action: { id: 'link', label: 'Send sign-in link' } };
    if (ind.status === 'not_yet_competent') return { kind, text: 'Pilot · not yet competent (they can start a new induction)', tone: 'bad', action: { id: 'review', label: 'View induction' } };
    const c = cur('induction');
    if (c && c.status === 'expired') return { kind, text: `Pilot · induction check expired ${fmtD(c.next_due)}`, tone: 'bad', action: { id: 'check', label: 'Record a check' } };
    if (c && c.status === 'due_soon') return { kind, text: `Pilot · inducted, check due ${fmtD(c.next_due)}`, tone: 'soon', action: { id: 'check', label: 'Record a check' } };
    return { kind, text: `Pilot · inducted${c && c.next_due ? ', current to ' + fmtD(c.next_due) : ''}`, tone: 'ok' };
  }
  if (kind === 'observer') {
    if (obs && obs.status === 'awaiting_crp') return { kind, text: `EVLOS spotter · signed ${fmtD(obs.signed_at)}, waiting for your countersignature`, tone: 'wait', action: { id: 'countersign', label: 'Countersign', primary: true } };
    const c = cur('evlos_observer');
    if (c && c.status !== 'expired') return { kind, text: `EVLOS spotter · ${c.status === 'due_soon' ? 'due' : 'current to'} ${fmtD(c.next_due)}`, tone: c.status === 'due_soon' ? 'soon' : 'ok', action: c.status === 'due_soon' ? { id: 'train', label: 'Send training link' } : null };
    if (c) return { kind, text: `EVLOS spotter · sign-off expired ${fmtD(c.next_due)}`, tone: 'bad', action: { id: 'train', label: 'Send training link' } };
    if (obs && obs.status === 'not_yet_competent') return { kind, text: 'EVLOS spotter · not yet competent', tone: 'bad', action: { id: 'train', label: 'Send training link' } };
    return { kind, text: 'EVLOS spotter · not trained yet', tone: 'todo', action: { id: 'train', label: 'Send training link' } };
  }
  if (kind === 'assessor') return { kind, text: 'Assessor · signs Preliminary Assessments', tone: 'plain' };
  return { kind, text: 'No role ticked: tick Pilot, Spotter or Assessor so they show on jobs', tone: 'todo' };
}

const TONE = { ok: 'text-emerald-700', soon: 'text-amber-700', bad: 'text-rose-700', wait: 'text-amber-800 font-semibold', todo: 'text-slate-600', plain: 'text-slate-500', off: 'text-slate-400' };

export default function CrewList({ pilots = [], observers = [], assessors = [], cloud = null, currency = null, onSave, onRegisters, onObserverRegister,
  sb = null, me = null, crpName = '', register = null }) {
  const [flt, setFlt] = useState('all'), [q, setQ] = useState(''), [edit, setEdit] = useState(null), [msg, setMsg] = useState('');
  const [ind, setInd] = useState({}), [obsRecs, setObsRecs] = useState([]), [reload, setReload] = useState(0), [patched, setPatched] = useState({});
  const [profile, setProfile] = useState(null), [review, setReview] = useState(null), [obsReview, setObsReview] = useState(null), [qr, setQr] = useState(null), [add, setAdd] = useState(null), [tidy, setTidy] = useState(false);
  const crew = useMemo(() => mergeCrew({ pilots, observers, assessors, records: (currency && currency.people) || [], logins: (cloud && cloud.people) || [], invites: (cloud && cloud.invites) || [] }),
    [pilots, observers, assessors, currency, cloud]);
  // v7.87: inductions and EVLOS observer sign-offs, so each row can say what's next
  useEffect(() => {
    if (!sb || !cloud) return; let dead = false;
    (async () => {
      try {
        const { data: recs } = await sb.from('signoff_records').select('id,status,created_at,person_signed_at,crp_signed_at,superseded_by,person_id,people:person_id (user_id,email,full_name)').eq('type', 'pilot_induction').order('created_at', { ascending: false });
        const m = {}; (recs || []).filter(r => r && !r.superseded_by).forEach(r => { const pe = r.people || {}; [r.person_id, pe.user_id, low(pe.email), low(pe.full_name)].filter(Boolean).forEach(k => { if (!m[k]) m[k] = r; }); });
        if (!dead) setInd(m);
      } catch (e) { /* offline */ }
      try { const { data } = await sb.rpc('observer_register'); if (!dead) setObsRecs(Array.isArray(data) ? data : []); } catch (e) { /* not CRP or offline */ }
    })();
    return () => { dead = true; };
  }, [sb, cloud, reload]);
  useEffect(() => { const h = () => setReload(k => k + 1); window.addEventListener('wd-cloud-refresh', h); window.addEventListener('wd-induction-changed', h); return () => { window.removeEventListener('wd-cloud-refresh', h); window.removeEventListener('wd-induction-changed', h); }; }, []);
  useEffect(() => { const h = (e) => { const t = e && e.detail; if (t) setFlt(t); }; window.addEventListener('wd-crew-tab', h); return () => window.removeEventListener('wd-crew-tab', h); }, []);
  const infoOf = (p) => {
    const keys = [p.record && p.record.id, p.login && p.login.id, ...p.emails, p.key].filter(Boolean);
    const i = keys.map(k => ind[k]).find(Boolean) || null;
    const os = obsRecs.filter(r => (p.record && r.person_id === p.record.id) || (r.email && p.emails.includes(low(r.email))) || low(r.full_name) === p.key)
      .sort((a, b) => String(b.signed_at || '').localeCompare(String(a.signed_at || '')));
    const obs = os.find(r => r.status === 'awaiting_crp') || os[0] || null;
    const rows = p.record && currency ? (currency.rows || []).filter(r => r.person_id === p.record.id) : [];
    return { ind: i, obs, rows };
  };
  const steps = useMemo(() => { const m = {}; crew.forEach(p => { m[p.key] = nextStepFor(p, infoOf(p), { cloud: !!cloud }); }); return m; }, [crew, ind, obsRecs, currency, cloud]); // eslint-disable-line
  const isRole = (p, r) => p.roles[r] || (r === 'pilot' && steps[p.key] && steps[p.key].kind === 'pilot' && !p.isCrp && !p.roles.observer) || (r === 'observer' && steps[p.key] && steps[p.key].kind === 'observer');
  const counts = { all: crew.filter(p => !p.off).length, pilot: crew.filter(p => !p.off && isRole(p, 'pilot')).length, observer: crew.filter(p => !p.off && isRole(p, 'observer')).length,
    assessor: crew.filter(p => !p.off && p.roles.assessor).length, off: crew.filter(p => p.off).length };
  const shown = crew.filter(p => flt === 'off' ? p.off : !p.off && (flt === 'all' || isRole(p, flt)))
    .filter(p => !q.trim() || low(p.name + ' ' + p.email + ' ' + p.arn).includes(low(q)));
  const waiting = [
    ...crew.filter(p => !p.off && steps[p.key] && steps[p.key].tone === 'wait').map(p => ({ p, t: steps[p.key].action.id === 'review' ? 'induction to review' : 'EVLOS sign-off to countersign' })),
    ...crew.filter(p => !p.off && !p.login && p.invite).map(p => ({ p, t: 'invited' + (p.invite.invited_at ? ' ' + fmtD(p.invite.invited_at) : '') + ', not signed in yet', soft: true })),
  ];
  const initialsLike = crew.filter(p => looksLikeInitials(p.name) && !p.login && !p.invite && !p.record && !p.arn && !p.email);

  // save the planner's name lists (what the job forms pick from) for one person
  const save = (f, orig) => {
    const name = f.name.trim(); if (!name) { setMsg('Add a name.'); return false; }
    const was = orig ? low(orig.name) : null;
    if (crew.some(p => p.key === low(name) && p.key !== was)) { setMsg(`${name} is already in the list.`); return false; }
    const drop = (n) => low(n) !== was && low(n) !== low(name);
    const prevLocal = (orig && orig.local) || {};
    const pil = pilots.filter(x => drop(x.name));
    if (f.pilot) pil.push({ ...prevLocal, name, arn: (f.arn || '').trim(), phone: (f.phone || '').trim(), email: (f.email || '').trim().toLowerCase(), medicalExpiry: f.medicalExpiry || '', trainingExpiry: f.trainingExpiry || '' });
    const obs = observers.filter(drop); if (f.observer) obs.push(name);
    const ass = assessors.filter(drop); if (f.assessor) ass.push(name);
    onSave && onSave({ pilots: pil, observers: obs, assessors: ass });
    // v7.87: their account crew record (sign-offs, logins) gets the same phone and ARN
    if (orig && orig.record && sb) { const ph = (f.phone || '').trim(), arn = (f.arn || '').trim(), patch = {};
      if (ph !== (orig.record.phone || '')) patch.phone = ph || null; if (f.pilot && arn !== (orig.record.arn || '')) patch.arn = arn || null;
      if (Object.keys(patch).length) setPatched(m => ({ ...m, [low(name)]: { ...(m[low(name)] || {}), ...patch } }));
      if (Object.keys(patch).length) sb.from('people').update(patch).eq('id', orig.record.id).then(({ error }) => { if (!error) window.dispatchEvent(new Event('wd-cloud-refresh')); }); }
    setMsg(orig ? `${name} saved.` : `${name} added.`); return true;
  };
  const formOf = (p) => ({ orig: p, name: p ? p.name : '', email: p ? p.email : '', arn: p ? p.arn : '', phone: (p && p.local && p.local.phone) || (p && patched[p.key] && patched[p.key].phone) || (p && p.record && p.record.phone) || '',
    medicalExpiry: (p && p.local && p.local.medicalExpiry) || '', trainingExpiry: (p && p.local && p.local.trainingExpiry) || '',
    pilot: p ? !!isRole(p, 'pilot') : true, observer: p ? !!isRole(p, 'observer') : false, assessor: p ? !!p.roles.assessor : false });
  const startEdit = (p) => { setMsg(''); setEdit(formOf(p)); };
  const toggleRole = (p, r) => { const f = formOf(p); f[r] = !p.roles[r]; save(f, p); };
  const remove = (p) => {
    if (!window.confirm(`Take ${p.name} off the planner's crew lists?\n\nThey stop showing in the pilot, spotter and assessor pickers on new jobs. Past jobs, sign-offs and any login are kept.`)) return;
    onSave && onSave({ pilots: pilots.filter(x => low(x.name) !== p.key), observers: observers.filter(n => low(n) !== p.key), assessors: assessors.filter(n => low(n) !== p.key) });
    setMsg(`${p.name} taken off the lists.`);
  };
  const tidyUp = (keys) => {
    const k = new Set(keys);
    onSave && onSave({ pilots: pilots.filter(x => !k.has(low(x.name))), observers: observers.filter(n => !k.has(low(n))), assessors: assessors.filter(n => !k.has(low(n))) });
    setMsg(`${keys.length} ${keys.length === 1 ? 'entry' : 'entries'} removed from the crew lists.`); setTidy(false);
  };
  const invite = async (p, emailIn, roleIn) => {
    if (!cloud || !cloud.invite) return;
    let e = low(emailIn || p.email);
    if (!e) { e = low(window.prompt(`Email address for ${p.name}'s login:`) || ''); if (!e) return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { window.alert('That doesn\'t look like an email address.'); return; }
    const role = roleIn || (isRole(p, 'pilot') || p.isCrp || p.accountRole === 'pilot' ? 'pilot' : 'observer');
    if (!roleIn && !window.confirm(`Send ${p.name} an invite to log in as ${LOGIN_ROLE[role]}?\n\n${e}\n\nThey get an email to set a password${role === 'pilot' ? ', then they do their induction' : ''}.`)) return;
    if (p.local && !p.local.email) onSave && onSave({ pilots: pilots.map(x => low(x.name) === p.key ? { ...x, email: e } : x), observers, assessors });
    const res = await cloud.invite({ full_name: p.name, email: e, role });
    setMsg(res && res.ok ? `Invite sent to ${e}.` : `Invite not sent: ${(res && res.msg) || 'try again'}`);
  };
  // v7.87: email a password reset (or a one-tap sign-in link) from the row; nobody ever sees the password
  const sendReset = async (p, kind = 'reset') => {
    if (!sb || !p.email) return;
    const back = location.origin + location.pathname;
    if (!window.confirm(kind === 'reset' ? `Email ${p.name} a link to choose a new password?\n\n${p.email}\n\nTheir current password keeps working until they change it.` : `Email ${p.name} a one-tap sign-in link?\n\n${p.email}\n\nUseful if their invite link expired or they're locked out.`)) return;
    const { error } = kind === 'reset' ? await sb.auth.resetPasswordForEmail(p.email, { redirectTo: back })
      : await sb.auth.signInWithOtp({ email: p.email, options: { shouldCreateUser: false, emailRedirectTo: back } });
    setMsg(error ? (/rate|seconds/i.test(error.message) ? 'Too many emails just now; wait a minute and try again.' : 'Not sent: ' + error.message)
      : (kind === 'reset' ? 'Password reset email sent to ' : 'Sign-in link sent to ') + p.email + '. It works once and expires after an hour.');
  };
  const setLogin = async (p, patch) => {
    if (!sb || !p.login) return;
    const { error } = await sb.from('profiles').update(patch).eq('id', p.login.id);
    setMsg(error ? 'Not changed: ' + error.message : 'Saved.'); if (!error) { cloud && cloud.refresh && cloud.refresh(); window.dispatchEvent(new Event('wd-cloud-refresh')); }
  };
  const trainingLink = async () => {
    if (!sb) return; const { data, error } = await sb.rpc('create_observer_token', { p_job_id: null, p_days: 7 });
    if (error || !data) { setMsg('Couldn\'t make the link: ' + ((error && error.message) || 'try again')); return; } setQr(makeLinkQr(data));
  };
  const openCountersign = async (p) => {
    const o = infoOf(p).obs; if (!sb || !o) return;
    const { data } = await sb.from('signoff_records').select('id,status,answers,person_signature,person_signed_at,people:person_id (full_name, phone, email)').eq('id', o.signoff_id).single();
    if (data) setObsReview({ ...data, job_title: o.job_title || (o.training ? 'Training' : '') });
  };
  const act = (p, id) => {
    if (id === 'invite') return invite(p);
    if (id === 'review') { const i = infoOf(p).ind; if (i) setReview(i.id); return; }
    if (id === 'countersign') return openCountersign(p);
    if (id === 'train') return trainingLink();
    if (id === 'link') return sendReset(p, 'link');
    if (id === 'check') { setFlt('register'); return; }
  };
  const openProfile = (p) => { if (cloud && (p.login || p.record)) setProfile(p); else startEdit(p); };

  const chip = 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full whitespace-nowrap';
  const inp = 'w-full text-sm border border-slate-300 rounded px-2 py-1';
  const form = edit && (
    <div className="border border-violet-200 bg-violet-50 rounded-xl p-3 space-y-2" data-crew-form="1">
      <div className="grid sm:grid-cols-3 gap-2">
        <label className="text-xs font-semibold text-slate-600">Name<input className={inp + ' mt-1'} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} data-crew-f-name="1" /></label>
        <label className="text-xs font-semibold text-slate-600">Email (needed for a login)<input type="email" className={inp + ' mt-1'} value={edit.email} onChange={e => setEdit({ ...edit, email: e.target.value })} data-crew-f-email="1" /></label>
        <label className="text-xs font-semibold text-slate-600">Phone<input type="tel" className={inp + ' mt-1'} value={edit.phone} onChange={e => setEdit({ ...edit, phone: e.target.value })} data-crew-f-phone="1" /></label>
      </div>
      <div className="flex flex-wrap gap-3 text-sm" data-crew-f-roles="1">
        {Object.entries(ROLE).map(([k, l]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={!!edit[k]} onChange={e => setEdit({ ...edit, [k]: e.target.checked })} data-crew-f-role={k} />{l}</label>)}
      </div>
      {edit.pilot && <div className="grid sm:grid-cols-3 gap-2">
        <label className="text-xs font-semibold text-slate-600">ARN<input className={inp + ' mt-1 font-mono'} value={edit.arn} onChange={e => setEdit({ ...edit, arn: e.target.value })} data-crew-f-arn="1" /></label>
        <label className="text-xs font-semibold text-slate-600">Medical expiry<input type="date" className={inp + ' mt-1'} value={edit.medicalExpiry} onChange={e => setEdit({ ...edit, medicalExpiry: e.target.value })} /></label>
        <label className="text-xs font-semibold text-slate-600">RePL / training currency due<input type="date" className={inp + ' mt-1'} value={edit.trainingExpiry} onChange={e => setEdit({ ...edit, trainingExpiry: e.target.value })} /></label>
      </div>}
      <p className="text-[11px] text-slate-500">Pilot, EVLOS spotter and Assessor decide which pickers they show in on a job.{edit.orig && edit.orig.login ? ' Their login (role, password, switch off) is in their profile: click their name.' : ''}</p>
      <div className="flex gap-2">
        <button type="button" data-crew-save="1" className="text-xs font-bold px-3 py-2 rounded-md bg-violet-700 text-white" onClick={() => { if (save(edit, edit.orig)) setEdit(null); }}>{edit.orig ? 'Save' : 'Add to crew'}</button>
        <button type="button" className="text-xs underline" onClick={() => setEdit(null)}>Cancel</button>
      </div>
    </div>);

  const TABS = [['all', 'Everyone'], ['pilot', 'Pilots'], ['observer', 'EVLOS spotters'], ['assessor', 'Assessors'], ...(counts.off ? [['off', 'Switched off']] : []), ...(register ? [['register', 'Register']] : [])];
  return (
    <div className="space-y-3" data-crew-list="1">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-crew-add="1" onClick={() => { setMsg(''); setAdd({ step: 1 }); }} className="text-xs font-semibold px-3 py-1.5 rounded-md bg-violet-700 text-white"><i className="fa-solid fa-user-plus mr-1"></i>Add a team member</button>
        <div className="flex flex-wrap gap-1">{TABS.map(([k, l]) => <button key={k} type="button" data-crew-tab={k} onClick={() => setFlt(k)}
          className={`text-xs px-2.5 py-1 rounded-full border ${flt === k ? 'bg-slate-800 border-slate-800 text-white' : 'bg-white border-slate-300 text-slate-700'}`}>{l}{counts[k] != null && <span className="opacity-70"> {counts[k]}</span>}</button>)}</div>
        {flt !== 'register' && <input placeholder="Search" value={q} onChange={e => setQ(e.target.value)} className="ml-auto text-xs border border-slate-300 rounded px-2 py-1 w-36" />}
      </div>
      {msg && <p className="text-xs text-emerald-800 bg-emerald-50 rounded-lg px-3 py-2" data-crew-msg="1">{msg}</p>}
      {flt !== 'register' && waiting.length > 0 && <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2" data-crew-waiting="1">
        <div className="text-xs font-bold text-amber-900 mb-1">Waiting for you ({waiting.filter(w => !w.soft).length}){waiting.some(w => w.soft) ? ' · invites not accepted yet' : ''}</div>
        <div className="flex flex-col gap-1">{waiting.map((w, i) => { const s = steps[w.p.key];
          return <div key={i} className="flex items-center gap-2 text-sm text-amber-950" data-crew-wait={w.p.name}><span className="flex-1"><b>{w.p.name}</b>: {w.t}</span>
            {w.soft ? <button type="button" onClick={() => invite(w.p)} className="text-xs underline text-amber-900">Resend</button>
              : <button type="button" data-crew-wait-go={w.p.name} onClick={() => act(w.p, s.action.id)} className="text-xs font-semibold px-2.5 py-1 rounded-md bg-amber-600 text-white">{s.action.label}</button>}</div>; })}</div>
      </div>}
      {flt !== 'register' && initialsLike.length > 0 && <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm" data-crew-tidy="1">
        <div className="flex items-center gap-2 flex-wrap"><i className="fa-solid fa-broom text-slate-500"></i><span className="flex-1">{initialsLike.length} {initialsLike.length === 1 ? 'entry looks' : 'entries look'} like initials typed on a job, not a person: <b>{initialsLike.map(p => p.name).join(', ')}</b></span>
          <button type="button" data-crew-tidy-open="1" onClick={() => setTidy(!tidy)} className="text-xs font-semibold px-2.5 py-1 rounded-md border border-slate-300 bg-white">{tidy ? 'Close' : 'Tidy up'}</button></div>
        {tidy && <TidyList items={initialsLike} onRemove={tidyUp} />}
      </div>}
      {flt === 'register' ? <div data-crew-register="1">{register}</div> : <>
        {edit && !edit.orig && form}
        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {shown.length === 0 && <p className="text-sm text-slate-500 px-3 py-3">Nobody here.</p>}
          {shown.map(p => {
            const s = steps[p.key] || {}, med = p.local && dueBadge(p.local.medicalExpiry, 'Medical'), trn = p.local && dueBadge(p.local.trainingExpiry, 'RePL currency');
            return (
              <div key={p.key} data-crew-person={p.name} className={p.off ? 'bg-slate-50 opacity-70' : ''}>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-sm">
                  <div className="flex-1 min-w-[12rem]">
                    <button type="button" data-crew-name={p.name} onClick={() => openProfile(p)} className="font-semibold text-slate-800 hover:text-violet-700 hover:underline text-left" title={cloud && (p.login || p.record) ? 'Open their profile: details, login, sign-offs, jobs' : 'Edit'}>{p.name}</button>
                    {p.isCrp && <span className={`${chip} ml-1.5 bg-violet-100 text-violet-800`}>CRP</span>}
                    {p.login && <span className={`${chip} ml-1.5 ${p.login.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'}`} data-login={p.login.active ? 'active' : 'inactive'} title={'Login · ' + LOGIN_ROLE[p.login.role]}><i className="fa-solid fa-user-check"></i>Login</span>}
                    {!p.login && p.invite && <span className={`${chip} ml-1.5 bg-amber-50 text-amber-800`} data-login="invited"><i className="fa-solid fa-envelope"></i>Invited</span>}
                    <div className={`text-xs ${TONE[s.tone] || 'text-slate-500'}`} data-crew-status={s.tone}>{s.text}</div>
                    <div className="text-[11px] text-slate-400">{[p.arn && 'ARN ' + p.arn, (p.local && p.local.phone) || (patched[p.key] && patched[p.key].phone) || (p.record && p.record.phone), p.email].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="flex flex-wrap gap-1" data-crew-roles={p.name}>
                    {Object.keys(ROLE).map(k => (
                      <button key={k} type="button" data-crew-role={k} data-on={p.roles[k] ? '1' : isRole(p, k) ? 'login' : '0'} disabled={p.off} onClick={() => toggleRole(p, k)}
                        title={p.roles[k] ? `Shows in the ${ROLE[k].toLowerCase()} picker on jobs. Click to stop.` : isRole(p, k) ? `Shows on jobs from their login. Click to keep them in the list too.` : `Click to add to the ${ROLE[k].toLowerCase()} picker on jobs`}
                        className={`text-[11px] px-2 py-0.5 rounded-full border ${p.roles[k] ? 'bg-indigo-600 border-indigo-600 text-white' : isRole(p, k) ? 'bg-indigo-50 border-indigo-300 text-indigo-700' : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700'}`}>{ROLE_SHORT[k]}</button>))}
                  </div>
                  {(med || trn) && <div className="flex flex-wrap gap-1">{med && <span className={`${chip} ${med.c}`}>{med.t}</span>}{trn && <span className={`${chip} ${trn.c}`}>{trn.t}</span>}</div>}
                  {s.action && !p.off && <button type="button" data-crew-next={s.action.id} onClick={() => act(p, s.action.id)}
                    className={`text-xs font-semibold px-2.5 py-1.5 rounded-md whitespace-nowrap ${s.action.primary ? 'bg-violet-600 text-white hover:bg-violet-700' : 'border border-violet-300 text-violet-800 hover:bg-violet-50'}`}>{s.action.label}</button>}
                  {!p.off && <div className="flex gap-0.5">
                    <button type="button" data-crew-edit={p.name} onClick={() => startEdit(p)} className="text-slate-400 hover:text-blue-600 p-1" title="Edit their details"><i className="fa-solid fa-pen text-sm"></i></button>
                    {p.login && p.login.active && !p.isCrp && sb && <button type="button" data-crew-reset={p.email} onClick={() => sendReset(p, 'reset')} className="text-slate-400 hover:text-violet-700 p-1" title="Email them a password reset"><i className="fa-solid fa-key text-sm"></i></button>}
                    {(p.roles.pilot || p.roles.observer || p.roles.assessor) && <button type="button" data-crew-remove={p.name} onClick={() => remove(p)} className="text-slate-400 hover:text-red-500 p-1" title="Take off the crew lists"><i className="fa-solid fa-trash-can text-sm"></i></button>}
                  </div>}
                </div>
                {edit && edit.orig && edit.orig.key === p.key && <div className="px-3 pb-3">{form}</div>}
              </div>);
          })}
        </div>
        <p className="text-[11px] text-slate-500">Click a name for their profile (details, login and role, password reset, sign-offs, jobs). Pilot / Spotter / Assessor decide which pickers they show in on a job. Names typed on a job aren't added here: add people with <b>Add a team member</b>.</p>
      </>}

      {add && <AddMember state={add} setState={setAdd} cloud={cloud} crew={crew}
        onDone={async (f, how) => {
          if (!save({ name: f.name, email: f.email, phone: f.phone, arn: f.arn, pilot: f.kind === 'pilot', observer: f.kind === 'observer', assessor: f.kind === 'assessor' || f.assessor }, null)) return false;
          const p = { name: f.name.trim(), key: low(f.name), email: f.email, roles: { [f.kind]: true }, local: null };
          if (how === 'invite') await invite(p, f.email, f.kind === 'observer' ? 'observer' : 'pilot');
          if (how === 'train') await trainingLink();
          if (how === 'device') { setFlt('register'); setTimeout(() => window.dispatchEvent(new CustomEvent('wd-crew-train-device')), 400); }
          return true;
        }} />}
      {profile && <CrewProfile sb={sb} profile={profile.login ? profile.login : { id: null, full_name: profile.name, email: profile.email, role: profile.accountRole || (isRole(profile, 'pilot') ? 'pilot' : 'observer'), active: !profile.off }}
        onClose={() => setProfile(null)} onReview={(id) => { setProfile(null); setReview(id); }}
        login={profile.login ? { self: me && profile.login.id === me.id, setRole: (r) => setLogin(profile, { role: r }), setActive: (a) => setLogin(profile, { active: a }),
          reset: () => sendReset(profile, 'reset'), link: () => sendReset(profile, 'link') } : null}
        onEdit={() => { const p = profile; setProfile(null); startEdit(p); }} />}
      {review && sb && <CrpReview sb={sb} me={me || { id: null, full_name: crpName, role: 'crp' }} id={review} onClose={() => { setReview(null); setReload(k => k + 1); window.dispatchEvent(new Event('wd-induction-changed')); }} />}
      {obsReview && <CrpObserverReview rec={obsReview} crpName={crpName} onClose={(ch) => { setObsReview(null); if (ch) setReload(k => k + 1); }} />}
      {qr && <LinkSheet qr={qr} setQr={setQr} title="EVLOS observer training" training />}
    </div>
  );
}

function TidyList({ items, onRemove }) {
  const [sel, setSel] = useState(() => items.map(p => p.key));
  return (
    <div className="mt-2 space-y-1.5" data-crew-tidy-list="1">
      <p className="text-xs text-slate-600">Older versions saved whatever was typed in a pilot box on a job as a crew member. These look like initials and have no ARN, email or login. Untick any that are real people.</p>
      {items.map(p => <label key={p.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sel.includes(p.key)} onChange={e => setSel(e.target.checked ? [...sel, p.key] : sel.filter(k => k !== p.key))} data-crew-tidy-item={p.name} />{p.name}</label>)}
      <button type="button" data-crew-tidy-go="1" disabled={!sel.length} onClick={() => onRemove(sel)} className="text-xs font-semibold px-3 py-1.5 rounded-md bg-slate-800 text-white disabled:opacity-40">Remove {sel.length} from the crew lists</button>
    </div>);
}

// v7.87: "Add a team member": pilot or EVLOS spotter (or assessor), their details, then how they're inducted
function AddMember({ state, setState, onDone, cloud, crew }) {
  const [f, setF] = useState({ kind: '', name: '', email: '', phone: '', arn: '', assessor: false }), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const step = state.step;
  const go = async (how) => {
    const name = f.name.trim(); if (!name) { setErr('Add their name.'); return; }
    if (crew.some(p => p.key === low(name))) { setErr(`${name} is already in your crew. Find them in the list instead.`); return; }
    if ((how === 'invite') && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) { setErr('Add their email: the invite goes there.'); return; }
    setBusy(true); const ok = await onDone({ ...f, email: f.email.trim().toLowerCase() }, how); setBusy(false);
    if (ok !== false) setState(null);
  };
  const inp = 'w-full text-sm border border-slate-300 rounded-lg px-3 py-2 mt-1';
  const Opt = ({ k, icon, title, sub }) => <button type="button" data-add-kind={k} onClick={() => { setF({ ...f, kind: k }); setErr(''); setState({ step: 2 }); }}
    className="text-left rounded-xl border border-slate-200 hover:border-violet-400 hover:bg-violet-50 p-3 flex gap-3 items-start"><i className={`fa-solid ${icon} text-violet-600 text-lg mt-0.5`}></i><span><span className="block font-semibold text-slate-800">{title}</span><span className="block text-xs text-slate-500">{sub}</span></span></button>;
  const Steps = ({ items }) => <ol className="space-y-1.5 text-sm text-slate-700" data-add-steps="1">{items.map((t, i) => <li key={i} className="flex gap-2"><span className="w-5 h-5 rounded-full bg-violet-100 text-violet-800 text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span><span>{t}</span></li>)}</ol>;
  return (
    <div className="fixed inset-0 z-[4950] bg-slate-900/60 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto print:hidden" data-add-member="1" onMouseDown={e => { if (e.target === e.currentTarget) setState(null); }}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2"><i className="fa-solid fa-user-plus text-violet-600"></i>
          <h3 className="font-bold text-slate-800 flex-1">{step === 1 ? 'Add a team member' : f.kind === 'pilot' ? 'Add a pilot' : f.kind === 'observer' ? 'Add an EVLOS spotter' : 'Add an assessor'}</h3>
          <button type="button" onClick={() => setState(null)} className="text-sm text-slate-500 hover:text-slate-800">Close</button></div>
        <div className="p-5 space-y-4">
          {step === 1 ? <div className="grid gap-2">
            <p className="text-sm text-slate-600">What will they do?</p>
            <Opt k="pilot" icon="fa-user-astronaut" title="Pilot" sub="Flies for you. Logs in, does their induction, you review and certify." />
            <Opt k="observer" icon="fa-binoculars" title="EVLOS spotter" sub="Watches the drone for the pilot. Signs off on their phone (no login), you countersign." />
            <Opt k="assessor" icon="fa-clipboard-check" title="Assessor only" sub="Signs Preliminary Assessments. No training steps." />
          </div> : <>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Full name<input className={inp} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} data-add-name="1" autoFocus /></label>
              <label className="text-xs font-semibold text-slate-600">Email{f.kind === 'pilot' ? ' (for their login)' : ' (optional)'}<input type="email" className={inp} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} data-add-email="1" /></label>
              <label className="text-xs font-semibold text-slate-600">Mobile<input type="tel" className={inp} value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} data-add-phone="1" /></label>
              {f.kind === 'pilot' && <label className="text-xs font-semibold text-slate-600">ARN (if you have it)<input className={inp + ' font-mono'} value={f.arn} onChange={e => setF({ ...f, arn: e.target.value })} /></label>}
              {f.kind !== 'assessor' && <label className="text-xs text-slate-600 flex items-center gap-2 self-end pb-2"><input type="checkbox" checked={f.assessor} onChange={e => setF({ ...f, assessor: e.target.checked })} />Also an assessor</label>}
            </div>
            {f.kind === 'pilot' && <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">How it works</div>
              <Steps items={['They get an email to set up their login.', 'They sign in and do their induction on their phone or computer (details, licence, hours, declaration).', 'It shows in Waiting for you here: you review it and certify them.']} />
            </div>}
            {f.kind === 'observer' && <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-500">How it works</div>
              <Steps items={['Send them the training link (or train them on this device).', 'They read the observer brief and the manual, and sign. No login needed.', 'It shows in Waiting for you here: you countersign. They\'re then current for 12 months and sign on to each job with one tick.']} />
            </div>}
            {err && <p className="text-sm text-red-700" data-add-err="1">{err}</p>}
            <div className="flex flex-col gap-2">
              {f.kind === 'pilot' && <>
                {cloud ? <button type="button" data-add-go="invite" disabled={busy} onClick={() => go('invite')} className="px-4 py-2.5 rounded-xl bg-violet-600 text-white font-semibold text-sm">Add and send their invite</button>
                  : <p className="text-xs text-slate-500">Logins and inductions work in the online planner when you're signed in.</p>}
                <button type="button" data-add-go="list" disabled={busy} onClick={() => go('list')} className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm">Just add to the crew list for now</button>
              </>}
              {f.kind === 'observer' && <>
                {cloud && <button type="button" data-add-go="train" disabled={busy} onClick={() => go('train')} className="px-4 py-2.5 rounded-xl bg-violet-600 text-white font-semibold text-sm">Add and send the training link</button>}
                {cloud && <button type="button" data-add-go="device" disabled={busy} onClick={() => go('device')} className="px-4 py-2 rounded-xl border border-violet-300 text-violet-800 text-sm">Add and train them on this device now</button>}
                <button type="button" data-add-go="list" disabled={busy} onClick={() => go('list')} className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm">Just add to the crew list (train them on the day)</button>
              </>}
              {f.kind === 'assessor' && <button type="button" data-add-go="list" disabled={busy} onClick={() => go('list')} className="px-4 py-2.5 rounded-xl bg-violet-600 text-white font-semibold text-sm">Add assessor</button>}
              <button type="button" onClick={() => setState({ step: 1 })} className="text-xs text-slate-500 underline self-start">Back</button>
            </div>
          </>}
        </div>
      </div>
    </div>);
}

// v7.45: one Crew list. Each person is one row, whatever they are: pilot, observer, assessor (or several), with or
// without a login. Brings together the planner's own name lists (pilots, observers, assessors: what the job forms pick
// from), the account's crew records (sign-offs) and logins / invites. Nothing is deleted from the account here.
// v7.87: the one place for crew. Each row says where the person is up to and has one button for their next step
// (invite, review induction, countersign, send training link…), plus Edit and Reset password. "Waiting for you" at the
// top, "Add a team member" walks through pilot or EVLOS spotter. Logins (role, reset, sign-in link, switch off) live in
// each person's profile; the registers are the Register tab. The account panel no longer repeats the crew.
import { BackClose, useSubTab } from '../nav/backNav.js'; // v8.8
import React, { useEffect, useMemo, useState } from 'react';
import CrewProfile from '../cloud/CrewProfile.jsx';
import { CrpReview } from '../cloud/Induction.jsx';
import { CrpObserverReview, LinkSheet, makeLinkQr } from '../observer/Observer.jsx';
import { APPROVALS } from '../cloud/inductionText.js';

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
// v8.2: two entries that are probably the same person (a typo): same first name, surname a letter or two apart,
// and at most one of them has a login / account record / invite (that one is kept)
const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
export const hasAccount = (p) => !!(p.login || p.record || p.invite);
const keepRank = (p) => (p.login ? 8 : 0) + (p.record ? 4 : 0) + (p.invite ? 2 : 0) + (p.local ? 1 : 0);
// two entries that are probably the same person: first names match (or one is short for the other: Rob / Robert) and the
// surnames are a letter or two apart (a typo), or the same surname with a middle name in one. Never two separate logins.
export function likelyDupes(crew) {
  const out = [], live = crew.filter(p => !p.off && String(p.name).trim().includes(' '));
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    const a = live[i], b = live[j]; if (a.login && b.login) continue;
    const at = a.key.split(' '), bt = b.key.split(' '), af = at[0], bf = bt[0], al = at[at.length - 1], bl = bt[bt.length - 1];
    const firstOk = af === bf || (Math.min(af.length, bf.length) >= 3 && (af.startsWith(bf) || bf.startsWith(af)));
    if (!firstOk || al.length < 3 || lev(al, bl) > 2) continue;
    const keep = keepRank(b) > keepRank(a) ? b : a;
    out.push({ keep, drop: keep === a ? b : a });
  }
  return out;
}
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
  records.forEach(r => { if (!r || !(r.full_name || r.email) || r.merged_into) return; // v8.2: merged-away records stay out of the list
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
const upName = (i) => (String(i).startsWith('type:') ? String(i).slice(5) : ({ induction: 'induction', evlos: 'EVLOS', oonp: 'OONP', night: 'night' })[i] || i);
// info: { ind: latest pilot induction, up: latest further sign-off (v8.25, e.g. OONP), obs: latest EVLOS observer sign-off, rows: their certifications (currency rows) }
export function nextStepFor(p, info = {}, opts = {}) {
  const cloud = !!opts.cloud, ind = info.ind, up = info.up, obs = info.obs, rows = info.rows || [];
  const cur = (comp) => rows.filter(r => r.competency === comp).sort((a, b) => String(b.next_due || '').localeCompare(String(a.next_due || '')))[0];
  const kind = p.roles.pilot || (!p.roles.observer && (p.accountRole === 'pilot' || p.isCrp)) ? 'pilot' : p.roles.observer || p.accountRole === 'observer' ? 'observer' : p.roles.assessor ? 'assessor' : 'none';
  const roleWord = p.isCrp ? 'CRP' : kind === 'pilot' ? 'Pilot' : kind === 'observer' ? 'EVLOS spotter' : kind === 'assessor' ? 'Assessor' : 'No role ticked';
  if (p.off) return { kind, text: roleWord + ' · switched off', tone: 'off' };
  if (p.isCrp) return { kind, text: 'CRP · you sign and approve plans', tone: 'ok' };
  if (!cloud) return { kind, text: roleWord, tone: 'plain' };
  if (kind === 'pilot') {
    if (ind && ind.status === 'awaiting_crp') return { kind, text: `Pilot · induction submitted ${fmtD(ind.person_signed_at)}`, tone: 'wait', action: { id: 'review', label: 'Review induction', primary: true } };
    if (up && up.status === 'awaiting_crp') return { kind, text: `Pilot · ${(up.upgrade || []).map(upName).join(', ')} sign-off submitted ${fmtD(up.person_signed_at)}`, tone: 'wait', action: { id: 'review', rec: up.id, label: 'Review sign-off', primary: true } };
    // v8.25: signed off by the CRP already (a recorded check), so an unfinished or missing form isn't "not inducted"
    const signed = cur('induction');
    if (signed && signed.status !== 'expired' && (!ind || ind.status === 'draft')) return { kind, text: `Pilot · inducted, ${signed.status === 'due_soon' ? 'check due' : 'current to'} ${fmtD(signed.next_due)}`, tone: signed.status === 'due_soon' ? 'soon' : 'ok', action: signed.status === 'due_soon' ? { id: 'check', label: 'Record a check' } : !p.login && !p.invite ? { id: 'invite', label: 'Invite' } : null };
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

export default function CrewList({ records = [], fleetTypes = [], pilots = [], observers = [], assessors = [], cloud = null, currency = null, onSave, onRegisters, onObserverRegister,
  sb = null, me = null, crpName = '', register = null, spotterRegister = null, aliases = {} }) {
  const [flt, setFlt] = useState('all'), [q, setQ] = useState(''), [edit, setEdit] = useState(null), [msg, setMsg] = useState('');
  useSubTab('crew', 'database', flt, setFlt); // v8.8
  const [ups, setUps] = useState({}), [ind, setInd] = useState({}), [obsRecs, setObsRecs] = useState([]), [reload, setReload] = useState(0), [patched, setPatched] = useState({});
  const [profile, setProfile] = useState(null), [review, setReview] = useState(null), [obsReview, setObsReview] = useState(null), [qr, setQr] = useState(null), [add, setAdd] = useState(null), [tidy, setTidy] = useState(false);
  const crew = useMemo(() => mergeCrew({ pilots, observers, assessors, records: (currency && currency.people) || [], logins: (cloud && cloud.people) || [], invites: (cloud && cloud.invites) || [] }),
    [pilots, observers, assessors, currency, cloud]);
  // v7.87: inductions and EVLOS observer sign-offs, so each row can say what's next
  useEffect(() => {
    if (!sb || !cloud) return; let dead = false;
    (async () => {
      try {
        const { data: recs } = await sb.from('signoff_records').select('id,status,created_at,person_signed_at,crp_signed_at,superseded_by,person_id,upgrade:answers->upgrade,people:person_id (user_id,email,full_name)').eq('type', 'pilot_induction').order('created_at', { ascending: false });
        const m = {}, u = {}; (recs || []).filter(r => r && !r.superseded_by).forEach(r => { const pe = r.people || {}, t = r.upgrade ? u : m; [r.person_id, pe.user_id, low(pe.email), low(pe.full_name)].filter(Boolean).forEach(k => { if (!t[k]) t[k] = r; }); });
        if (!dead) { setInd(m); setUps(u); }
      } catch (e) { /* offline */ }
      try { const { data } = await sb.rpc('observer_register'); if (!dead) setObsRecs(Array.isArray(data) ? data : []); } catch (e) { /* not CRP or offline */ }
    })();
    return () => { dead = true; };
  }, [sb, cloud, reload]);
  useEffect(() => { const h = () => setReload(k => k + 1); window.addEventListener('wd-cloud-refresh', h); window.addEventListener('wd-induction-changed', h); return () => { window.removeEventListener('wd-cloud-refresh', h); window.removeEventListener('wd-induction-changed', h); }; }, []);
  useEffect(() => { const h = (e) => { const t = e && e.detail; if (t) setFlt(t); }; window.addEventListener('wd-crew-tab', h); return () => window.removeEventListener('wd-crew-tab', h); }, []);
  const infoOf = (p) => {
    const keys = [p.record && p.record.id, p.login && p.login.id, ...p.emails, p.key].filter(Boolean);
    const i = keys.map(k => ind[k]).find(Boolean) || null, up = keys.map(k => ups[k]).find(Boolean) || null;
    const os = obsRecs.filter(r => (p.record && r.person_id === p.record.id) || (r.email && p.emails.includes(low(r.email))) || low(r.full_name) === p.key)
      .sort((a, b) => String(b.signed_at || '').localeCompare(String(a.signed_at || '')));
    const obs = os.find(r => r.status === 'awaiting_crp') || os[0] || null;
    const rows = p.record && currency ? (currency.rows || []).filter(r => r.person_id === p.record.id) : [];
    return { ind: i, up, obs, rows };
  };
  const steps = useMemo(() => { const m = {}; crew.forEach(p => { m[p.key] = nextStepFor(p, infoOf(p), { cloud: !!cloud }); }); return m; }, [crew, ind, ups, obsRecs, currency, cloud]); // eslint-disable-line
  const isRole = (p, r) => p.roles[r] || (r === 'pilot' && steps[p.key] && steps[p.key].kind === 'pilot' && !p.isCrp && !p.roles.observer) || (r === 'observer' && steps[p.key] && steps[p.key].kind === 'observer');
  const counts = { all: crew.filter(p => !p.off).length, pilot: crew.filter(p => !p.off && isRole(p, 'pilot')).length, observer: crew.filter(p => !p.off && isRole(p, 'observer')).length,
    assessor: crew.filter(p => !p.off && p.roles.assessor).length, off: crew.filter(p => p.off).length };
  const shown = crew.filter(p => flt === 'off' ? p.off : !p.off && (flt === 'all' || isRole(p, flt)))
    .filter(p => !q.trim() || low(p.name + ' ' + p.email + ' ' + p.arn).includes(low(q)));
  const waiting = [
    ...crew.filter(p => !p.off && steps[p.key] && steps[p.key].tone === 'wait').map(p => ({ p, t: steps[p.key].action.id === 'review' ? 'induction to review' : 'EVLOS sign-off to countersign' })),
    ...crew.filter(p => !p.off && !p.login && p.invite).map(p => ({ p, t: 'invited' + (p.invite.invited_at ? ' ' + fmtD(p.invite.invited_at) : '') + ', not signed in yet', soft: true })),
  ];
  const dupes = likelyDupes(crew), [mergeAsk, setMergeAsk] = useState(null), [trainedAsk, setTrainedAsk] = useState(null);
  // v8.2: a spotter the CRP trained and certified before the planner did it: record the sign-off (12 months from the date)
  const recordTrained = async () => {
    const t = trainedAsk; if (!t || !sb) return; const p = t.p;
    if (!t.date || t.date > new Date().toLocaleDateString('en-CA')) { setTrainedAsk({ ...t, err: 'Pick the date you signed them off (not in the future).' }); return; }
    setTrainedAsk({ ...t, busy: true, err: '' });
    let pid = p.record && p.record.id;
    if (!pid) { const { data, error } = await sb.from('people').insert({ full_name: p.name, role: 'observer', email: p.email || null, phone: (p.local && p.local.phone) || null, local_key: p.key }).select('id').single();
      if (error || !data) { setTrainedAsk({ ...t, busy: false, err: 'Couldn\'t add their crew record: ' + ((error && error.message) || 'try again') }); return; } pid = data.id; }
    const { error } = await sb.rpc('record_check', { p_person: pid, p_competency: 'evlos_observer', p_check_date: t.date, p_assessor: (crpName || 'CRP') + ' (CRP)', p_notes: 'Trained and certified by the CRP; recorded in Crew.' });
    if (error) { setTrainedAsk({ ...t, busy: false, err: 'Couldn\'t record it: ' + error.message }); return; }
    setTrainedAsk(null); setMsg(`${p.name} recorded as a trained EVLOS spotter from ${fmtD(t.date)} (current for 12 months).`);
    window.dispatchEvent(new Event('wd-currency-refresh')); window.dispatchEvent(new Event('wd-cloud-refresh'));
  };
  // v8.2: merge a duplicate into the person to keep. Jobs and records that name the duplicate count for the kept person
  // (their name is remembered as another name for them); nothing in past jobs or locked records is changed.
  const mergeInto = async (drop, keep) => {
    if (drop.login) { setMsg(`${drop.name} has their own login, so merge the other way round.`); setMergeAsk(null); return; }
    if (drop.record) { // v8.2: two crew records in the account: their jobs, checks and hours move across (signed records stay as they are)
      if (!keep.record || !sb) { setMsg(`To merge ${drop.name}'s account record, keep someone who has one too (or sign in online).`); setMergeAsk(null); return; }
      const { data, error } = await sb.rpc('merge_people', { p_keep: keep.record.id, p_drop: drop.record.id });
      if (error) { setMsg(`Couldn't merge: ${error.message}`); setMergeAsk(null); return; }
      window.dispatchEvent(new Event('wd-currency-refresh')); window.dispatchEvent(new Event('wd-cloud-refresh'));
    }
    const al = { ...(aliases || {}) }; Object.keys(al).forEach(k => { if (low(al[k]) === drop.key) al[k] = keep.name; }); al[drop.key] = keep.name;
    const isDrop = (n) => low(n) === drop.key, isKeep = (n) => low(n) === keep.key;
    let pil = pilots.filter(x => !isDrop(x.name));
    if (drop.local && !pilots.some(x => isKeep(x.name))) pil.push({ ...drop.local, name: keep.name, email: keep.email || drop.local.email || '', arn: keep.arn || drop.local.arn || '' });
    else if (drop.local) pil = pil.map(x => isKeep(x.name) ? { ...drop.local, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v !== '' && v != null)), name: x.name } : x);
    const obs = observers.filter(n => !isDrop(n)); if (drop.roles.observer && !obs.some(isKeep)) obs.push(keep.name);
    const ass = assessors.filter(n => !isDrop(n)); if (drop.roles.assessor && !ass.some(isKeep)) ass.push(keep.name);
    onSave && onSave({ pilots: pil, observers: obs, assessors: ass, aliases: al });
    setMergeAsk(null); setEdit(null);
    setMsg(`${drop.name} merged into ${keep.name}. Jobs that name ${drop.name} now count for ${keep.name}${cloud ? ' (their job list updates in a minute or two)' : ''}.`);
  };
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
  const invite = async (p, emailIn, roleIn, approvals, quiet) => {
    if (!cloud || !cloud.invite) return '';
    let e = low(emailIn || p.email);
    if (!e) { e = low(window.prompt(`Email address for ${p.name}'s login:`) || ''); if (!e) return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) { window.alert('That doesn\'t look like an email address.'); return; }
    const role = roleIn || (isRole(p, 'pilot') || p.isCrp || p.accountRole === 'pilot' ? 'pilot' : 'observer');
    if (!roleIn && !window.confirm(`Send ${p.name} an invite to log in as ${LOGIN_ROLE[role]}?\n\n${e}\n\nThey get an email to set a password${role === 'pilot' ? ', then they do their induction' : ''}.`)) return;
    if (p.local && !p.local.email) onSave && onSave({ pilots: pilots.map(x => low(x.name) === p.key ? { ...x, email: e } : x), observers, assessors });
    const res = await cloud.invite({ full_name: p.name, email: e, role, approvals: role === 'pilot' && approvals && approvals.length ? approvals : undefined });
    const t = res && res.ok ? `Induction invite sent to ${e}${role === 'pilot' && approvals && approvals.length ? ' (assessing ' + approvals.map(a => (APPROVALS.find(x => x.id === a) || {}).label.split(' (')[0]).join(', ') + ')' : ''}.` : `Invite not sent: ${(res && res.msg) || 'try again'}`;
    if (!quiet) setMsg(t); return t;
  };
  // v8.1: email the EVLOS spotter training link straight to them (or show the link / QR if there's no email)
  const sendTraining = async (email, quiet, pid) => {
    if (!sb) return ''; const { data, error } = await sb.rpc('create_observer_token', { p_job_id: null, p_days: 7 });
    if (error || !data) { const t = 'Couldn\'t make the training link: ' + ((error && error.message) || 'try again'); if (!quiet) setMsg(t); return t; }
    const qrv = makeLinkQr(data);
    if (email) {
      try {
        const r = await sb.functions.invoke('notify', { body: { event: 'observer_link', email, link: qrv.link, title: 'EVLOS observer training', training: true } });
        if (!r.error && r.data && r.data.sent) { noteSent(pid || (((currency && currency.people) || []).find(x => low(x.email) === low(email)) || {}).id, 'EVLOS spotter training link'); const t = `Spotter training link emailed to ${email}.`; if (!quiet) setMsg(t); return t; }
      } catch (e) { /* fall back to the sheet */ }
    }
    setQr(qrv); return email ? 'Couldn\'t email the training link, so here it is to copy or text.' : 'Spotter training link ready to text or show as a QR.';
  };
  // v8.25: keep a note of what was emailed to someone, for the History tab in their profile (needs migration 0024)
  const noteSent = async (pid, text) => { if (!sb || !pid) return; try { await sb.from('crew_events').insert({ person_id: pid, kind: 'email', text, who: crpName || '' }); } catch (e) { /* history only */ } };
  // v8.25: ask someone to get signed off for more: spotter training goes as the spotter link; everything else opens the
  // sign-off form in their login. A spotter going for pilot becomes a pilot login first (they aren't certified by that).
  const sendSignoffs = async (p, items, note, person) => {
    const spot = items.includes('evlos_observer'), rest = items.filter(i => i !== 'evlos_observer'), first = p.name.split(' ')[0], out = []; let ok = true;
    if (spot) { const t = await sendTraining(p.email || '', true, person && person.id); out.push(t); if (/couldn/i.test(t || '')) ok = false; }
    if (rest.length) {
      if (!p.login) { setProfile(null); setAdd({ person: p, pilot: true, appr: rest.filter(i => APPROVALS.some(a => a.id === i)) }); return null; }
      const stepUp = p.login.role === 'observer';
      if (stepUp) {
        if (!window.confirm(`Move ${p.name} up to a pilot login?\n\nThey get an email to do the pilot induction. They aren't signed off until you check and certify them. Their spotter sign-off stays.`)) return null;
        const { error } = await sb.from('profiles').update({ role: 'pilot' }).eq('id', p.login.id);
        if (error) return { ok: false, t: 'Not changed: ' + error.message };
        const f = formOf(p); save({ ...f, pilot: true }, p);
        setProfile(x => x && { ...x, login: { ...x.login, role: 'pilot' } });
      }
      const all = stepUp && !rest.includes('induction') ? ['induction', ...rest] : rest;
      const { data: id, error } = await sb.rpc('create_training_request', { p_person: person.id, p_items: all, p_note: note || null });
      if (error) return { ok: false, t: /create_training_request|schema cache|does not exist/i.test(error.message) ? 'This needs one setup step first: run migration 0024_crew_profile.sql in Supabase.' : 'Not sent: ' + error.message };
      let sent = false;
      try { const r = await sb.functions.invoke('training-link', { body: { request_id: id } }); sent = !r.error && r.data && r.data.sent; } catch (e) { /* they still see it when they sign in */ }
      out.push(sent ? `Training link emailed to ${p.email}.` : `${first} will see it when they sign in, but the email didn't go. You can text them: ${location.origin + location.pathname}#my-induction`);
      if (stepUp && cloud && cloud.refresh) cloud.refresh();
    }
    window.dispatchEvent(new Event('wd-cloud-refresh'));
    return { ok, t: out.filter(Boolean).join(' ') };
  };
  // v8.25: the CRP checked them already (on site, or on paper): record it with the date it happened
  const recordChecks = async (items, date, person) => {
    if (!date || date > new Date().toLocaleDateString('en-CA')) return { ok: false, t: 'Pick the date you signed them off (not in the future).' };
    const done = [];
    for (const c of items) { const { error } = await sb.rpc('record_check', { p_person: person.id, p_competency: c, p_check_date: date, p_assessor: (crpName || 'CRP') + ' (CRP)', p_notes: null });
      if (error) return { ok: false, t: `${done.length ? 'Recorded ' + done.length + ', then stopped. ' : ''}Couldn't record ${upName(c)}: ${error.message}` }; done.push(c); }
    window.dispatchEvent(new Event('wd-currency-refresh')); window.dispatchEvent(new Event('wd-cloud-refresh'));
    return { ok: true, t: `Recorded: ${done.map(upName).join(', ')}, signed off ${fmtD(date)}.` };
  };
  // v7.87: email a password reset (or a one-tap sign-in link) from the row; nobody ever sees the password
  const sendReset = async (p, kind = 'reset') => {
    if (!sb || !p.email) return;
    const back = location.origin + location.pathname;
    if (!window.confirm(kind === 'reset' ? `Email ${p.name} a link to choose a new password?\n\n${p.email}\n\nTheir current password keeps working until they change it.` : `Email ${p.name} a one-tap sign-in link?\n\n${p.email}\n\nUseful if their invite link expired or they're locked out.`)) return;
    const { error } = kind === 'reset' ? await sb.auth.resetPasswordForEmail(p.email, { redirectTo: back })
      : await sb.auth.signInWithOtp({ email: p.email, options: { shouldCreateUser: false, emailRedirectTo: back } });
    if (!error) noteSent(p.record && p.record.id, kind === 'reset' ? 'Password reset link' : 'One-tap sign-in link');
    setMsg(error ? (/rate|seconds/i.test(error.message) ? 'Too many emails just now; wait a minute and try again.' : 'Not sent: ' + error.message)
      : (kind === 'reset' ? 'Password reset email sent to ' : 'Sign-in link sent to ') + p.email + '. It works once and expires after an hour.');
  };
  const setLogin = async (p, patch) => {
    if (!sb || !p.login) return;
    const { error } = await sb.from('profiles').update(patch).eq('id', p.login.id);
    setMsg(error ? 'Not changed: ' + error.message : 'Saved.'); if (!error) { cloud && cloud.refresh && cloud.refresh(); window.dispatchEvent(new Event('wd-cloud-refresh')); }
  };
  const openCountersign = async (p) => {
    const o = infoOf(p).obs; if (!sb || !o) return;
    const { data } = await sb.from('signoff_records').select('id,status,answers,person_signature,person_signed_at,people:person_id (full_name, phone, email)').eq('id', o.signoff_id).single();
    if (data) setObsReview({ ...data, job_title: o.job_title || (o.training ? 'Training' : '') });
  };
  const act = (p, id) => {
    if (id === 'invite') { setMsg(''); setAdd({ person: p }); return; }
    if (id === 'review') { const s = steps[p.key], i = infoOf(p).ind; if (s && s.action && s.action.rec) setReview(s.action.rec); else if (i) setReview(i.id); return; }
    if (id === 'countersign') return openCountersign(p);
    if (id === 'train') return sendTraining(p.email || '');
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
      {edit.orig && !edit.orig.login && <label className="flex items-center gap-2 text-xs text-slate-600" data-crew-f-merge="1">This is a duplicate of
        <select className="border border-slate-300 rounded px-1.5 py-1 text-xs" value="" onChange={e => { const k = crew.find(p => p.key === e.target.value); if (k) setMergeAsk({ keep: k, drop: edit.orig }); }} data-crew-f-merge-pick="1">
          <option value="">choose who…</option>{crew.filter(p => p.key !== edit.orig.key && !p.off).map(p => <option key={p.key} value={p.key}>{p.name}{hasAccount(p) ? ' (login)' : ''}</option>)}</select></label>}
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
      {flt !== 'register' && dupes.length > 0 && <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm space-y-1" data-crew-dupes="1">
        {dupes.map((d, i) => <div key={i} className="flex items-center gap-2 flex-wrap" data-crew-dupe={d.drop.name}><i className="fa-solid fa-clone text-sky-600"></i>
          <span className="flex-1"><b>{d.keep.name}</b> and <b>{d.drop.name}</b> look like the same person.</span>
          <button type="button" data-crew-dupe-merge={d.drop.name} onClick={() => setMergeAsk(d)} className="text-xs font-semibold px-2.5 py-1 rounded-md bg-sky-700 text-white">Merge</button></div>)}
      </div>}
      {flt !== 'register' && initialsLike.length > 0 && <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm" data-crew-tidy="1">
        <div className="flex items-center gap-2 flex-wrap"><i className="fa-solid fa-broom text-slate-500"></i><span className="flex-1">{initialsLike.length} {initialsLike.length === 1 ? 'entry looks' : 'entries look'} like initials typed on a job, not a person: <b>{initialsLike.map(p => p.name).join(', ')}</b></span>
          <button type="button" data-crew-tidy-open="1" onClick={() => setTidy(!tidy)} className="text-xs font-semibold px-2.5 py-1 rounded-md border border-slate-300 bg-white">{tidy ? 'Close' : 'Tidy up'}</button></div>
        {tidy && <TidyList items={initialsLike} onRemove={tidyUp} />}
      </div>}
      {flt === 'register' ? <div data-crew-register="1">{register}</div> : <>
        {edit && !edit.orig && form}
        {flt === 'observer' && spotterRegister && <p className="text-xs text-slate-500">Spotters are listed first; their training sign-offs (train on this device, training link, countersign, CSV) are below.</p>}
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
                    {sb && s.kind === 'observer' && s.action && s.action.id === 'train' && <button type="button" data-crew-trained={p.name} onClick={() => { setMsg(''); setTrainedAsk({ p, date: new Date().toLocaleDateString('en-CA') }); }} className="text-slate-400 hover:text-emerald-700 p-1" title="Already trained? Record their EVLOS spotter sign-off"><i className="fa-solid fa-certificate text-sm"></i></button>}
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
        {flt === 'observer' && spotterRegister && <div className="pt-2" data-crew-spotter-reg="1">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">EVLOS spotter training &amp; sign-offs</div>{spotterRegister}</div>}
      </>}

      {trainedAsk && <div className="fixed inset-0 z-[4950] bg-slate-900/60 flex items-center justify-center p-3 print:hidden" data-crew-trained-ask="1" onMouseDown={e => { if (e.target === e.currentTarget) setTrainedAsk(null); }}><BackClose onBack={() => setTrainedAsk(null)} />
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-3 text-sm text-slate-700">
          <h3 className="font-bold text-slate-900"><i className="fa-solid fa-certificate text-emerald-600 mr-2"></i>Record {trainedAsk.p.name} as trained</h3>
          <p>For a spotter you've already trained and certified yourself. It's recorded as an EVLOS spotter sign-off by you, current for 12 months from the date.</p>
          <label className="block text-xs font-semibold text-slate-600">Date you signed them off<input type="date" value={trainedAsk.date} max={new Date().toLocaleDateString('en-CA')} onChange={e => setTrainedAsk({ ...trainedAsk, date: e.target.value })} data-crew-trained-date="1" className="mt-1 w-full border border-slate-300 rounded-lg px-3 py-2 text-sm" /></label>
          {trainedAsk.err && <p className="text-red-700 text-xs" data-crew-trained-err="1">{trainedAsk.err}</p>}
          <div className="flex justify-end gap-2"><button type="button" onClick={() => setTrainedAsk(null)} className="px-3 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="button" data-crew-trained-go="1" disabled={trainedAsk.busy} onClick={recordTrained} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-bold">{trainedAsk.busy ? 'Recording…' : 'Record sign-off'}</button></div>
        </div></div>}
      {mergeAsk && <div className="fixed inset-0 z-[4950] bg-slate-900/60 flex items-center justify-center p-3 print:hidden" data-crew-merge="1" onMouseDown={e => { if (e.target === e.currentTarget) setMergeAsk(null); }}><BackClose onBack={() => setMergeAsk(null)} />
        <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5 space-y-3 text-sm text-slate-700">
          <h3 className="font-bold text-slate-900"><i className="fa-solid fa-clone text-sky-600 mr-2"></i>Merge {mergeAsk.drop.name} into {mergeAsk.keep.name}?</h3>
          <ul className="list-disc pl-5 space-y-1">
            <li>Jobs and flight records that name <b>{mergeAsk.drop.name}</b> count for <b>{mergeAsk.keep.name}</b>: their job list, hours and currency.</li>
            <li>Past jobs and locked records aren't edited. The old spelling is remembered as another name for {mergeAsk.keep.name.split(' ')[0]}.</li>
            <li>{mergeAsk.drop.name} comes off the crew list{[mergeAsk.drop.roles.pilot && 'pilot', mergeAsk.drop.roles.observer && 'spotter', mergeAsk.drop.roles.assessor && 'assessor'].filter(Boolean).length ? '; ' + mergeAsk.keep.name + ' keeps their ' + [mergeAsk.drop.roles.pilot && 'pilot', mergeAsk.drop.roles.observer && 'spotter', mergeAsk.drop.roles.assessor && 'assessor'].filter(Boolean).join(' and ') + ' tick' : ''}.</li>
          </ul>
          {!mergeAsk.keep.login && !mergeAsk.drop.login && !(mergeAsk.keep.record && !mergeAsk.drop.record) && <button type="button" data-crew-merge-swap="1" onClick={() => setMergeAsk({ keep: mergeAsk.drop, drop: mergeAsk.keep })} className="text-xs underline text-sky-800">Keep {mergeAsk.drop.name} instead</button>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setMergeAsk(null)} className="px-3 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="button" data-crew-merge-go="1" onClick={() => mergeInto(mergeAsk.drop, mergeAsk.keep)} className="px-4 py-2 rounded-lg bg-sky-700 text-white text-sm font-bold">Merge</button></div>
        </div></div>}
      {add && <AddMember state={add} setState={setAdd} cloud={cloud} crew={crew} canTrain={!!sb} formOf={formOf}
        onDone={async (f, how) => {
          const orig = f.person || null, wantP = f.pilot, wantS = f.observer;
          const base = orig ? formOf(orig) : {};
          if (!save({ ...base, name: f.name, email: f.email, phone: f.phone, arn: f.arn, pilot: wantP || !!base.pilot, observer: wantS || !!base.observer, assessor: f.assessor || !!base.assessor }, orig)) return false;
          const p = orig ? { ...orig, email: f.email || orig.email } : { name: f.name.trim(), key: low(f.name), email: f.email, roles: { pilot: wantP, observer: wantS }, local: null };
          const out = [];
          if ((how === 'send' || how === 'device') && wantP) out.push(await invite(p, f.email, 'pilot', f.appr, true));
          if (how === 'send' && wantS) out.push(await sendTraining(f.email, true));
          if (how === 'device' && wantS) { setFlt('observer'); setTimeout(() => window.dispatchEvent(new CustomEvent('wd-crew-train-device')), 400); out.push('Hand this device to ' + f.name.trim() + ' for their spotter training.'); }
          setMsg([orig ? `${f.name.trim()} saved.` : `${f.name.trim()} added.`, ...out.filter(Boolean)].join(' '));
          return true;
        }} />}
      {profile && <CrewProfile sb={sb} profile={profile.login ? profile.login : { id: null, person_id: profile.record && profile.record.id, full_name: profile.name, email: profile.email, role: profile.accountRole || (isRole(profile, 'pilot') ? 'pilot' : 'observer'), active: !profile.off }}
        records={records} aliases={aliases} fleetTypes={fleetTypes} currencyRows={(currency && currency.rows) || null} onTrain={(items, note, person) => sendSignoffs(profile, items, note, person)} onRecordCheck={recordChecks}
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

// v8.1: "Add a team member" (and "Invite" on an existing row): their details, then tick what to send them:
// pilot induction (with any extra approvals to assess: EVLOS, OONP, night), EVLOS spotter training, or both. Assessor is a tick too.
function AddMember({ state, setState, onDone, cloud, crew, canTrain, formOf }) {
  const person = state.person || null;
  const [f, setF] = useState(() => {
    if (!person) return { name: '', email: '', phone: '', arn: '', pilot: false, appr: [], observer: false, assessor: false };
    const b = formOf(person);
    return { person, name: b.name, email: b.email || '', phone: b.phone || '', arn: b.arn || '', pilot: !!state.pilot || !!b.pilot || !b.observer, appr: state.appr || [], observer: !state.pilot && !!b.observer && !b.pilot, assessor: !!b.assessor };
  });
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const go = async (how) => {
    const name = f.name.trim(); if (!name) { setErr('Add their name.'); return; }
    if (!person && crew.some(p => p.key === low(name))) { setErr(`${name} is already in your crew. Find them in the list and use Invite there.`); return; }
    if (!f.pilot && !f.observer && !f.assessor) { setErr('Tick what they\'ll do: pilot induction, EVLOS spotter training, or assessor.'); return; }
    if (how === 'send' && !f.pilot && !f.observer) { setErr('Nothing to send to an assessor: use Add.'); return; }
    if ((how === 'send' || how === 'device') && f.pilot && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) { setErr('Add their email: the induction invite goes there.'); return; }
    if (f.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) { setErr('That email doesn\'t look right.'); return; }
    setBusy(true); const ok = await onDone({ ...f, name, email: f.email.trim().toLowerCase() }, how); setBusy(false);
    if (ok !== false) setState(null);
  };
  const inp = 'w-full text-sm border border-slate-300 rounded-lg px-3 py-2 mt-1';
  const Choice = ({ k, icon, title, sub, children }) => (
    <div className={`rounded-xl border p-3 ${f[k] ? 'border-violet-400 bg-violet-50' : 'border-slate-200'}`}>
      <label className="flex gap-3 items-start cursor-pointer">
        <input type="checkbox" className="mt-1 w-4 h-4" checked={!!f[k]} data-add-kind={k} onChange={e => { setF({ ...f, [k]: e.target.checked }); setErr(''); }} />
        <i className={`fa-solid ${icon} text-violet-600 text-lg mt-0.5`}></i>
        <span><span className="block font-semibold text-slate-800">{title}</span><span className="block text-xs text-slate-500">{sub}</span></span>
      </label>
      {f[k] && children}
    </div>);
  const steps = [
    ...(f.pilot ? ['Pilot: they get an email to set up their login, then do their induction on their phone or computer' + (f.appr.length ? ' (already ticked to be assessed for ' + f.appr.map(a => (APPROVALS.find(x => x.id === a) || {}).label.split(' (')[0]).join(', ') + ')' : '') + '. You review it and certify them.'] : []),
    ...(f.observer ? ['EVLOS spotter: they get the training link' + (f.email.trim() ? ' by email' : ' (text it or show the QR)') + ', read the observer brief and the manual, and sign. No login. You countersign; they\'re current for 12 months.'] : []),
    ...(f.pilot || f.observer ? ['It shows in Waiting for you here when it\'s ready for you.'] : []),
  ];
  const sendLabel = f.pilot && f.observer ? 'Add and send both' : f.pilot ? 'Add and send the induction invite' : 'Add and send the training link';
  return (
    <div className="fixed inset-0 z-[4950] bg-slate-900/60 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto print:hidden" data-add-member="1" onMouseDown={e => { if (e.target === e.currentTarget) setState(null); }}><BackClose onBack={() => setState(null)} />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2"><i className="fa-solid fa-user-plus text-violet-600"></i>
          <h3 className="font-bold text-slate-800 flex-1">{person ? 'Send ' + person.name + ' their induction' : 'Add a team member'}</h3>
          <button type="button" onClick={() => setState(null)} className="text-sm text-slate-500 hover:text-slate-800">Close</button></div>
        <div className="p-5 space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Full name<input className={inp} value={f.name} readOnly={!!person} onChange={e => setF({ ...f, name: e.target.value })} data-add-name="1" autoFocus={!person} /></label>
            <label className="text-xs font-semibold text-slate-600">Email{f.pilot ? ' (for their login)' : ' (to email the link)'}<input type="email" className={inp} value={f.email} onChange={e => setF({ ...f, email: e.target.value })} data-add-email="1" /></label>
            <label className="text-xs font-semibold text-slate-600">Mobile<input type="tel" className={inp} value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} data-add-phone="1" /></label>
            {f.pilot && <label className="text-xs font-semibold text-slate-600">ARN (if you have it)<input className={inp + ' font-mono'} value={f.arn} onChange={e => setF({ ...f, arn: e.target.value })} data-add-arn="1" /></label>}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-slate-700">What are you sending them? <span className="font-normal text-slate-500">Tick one or both.</span></p>
            <Choice k="pilot" icon="fa-user-astronaut" title="Pilot induction" sub="Login + induction (details, licence, hours, declaration). You review and certify.">
              <div className="mt-2 ml-7 pl-3 border-l-2 border-violet-200" data-add-appr-box="1">
                <div className="text-xs font-semibold text-slate-600 mb-1">Also assess them for <span className="font-normal text-slate-500">(induction and type are always assessed)</span></div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">{APPROVALS.map(x => <label key={x.id} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={f.appr.includes(x.id)} data-add-appr={x.id}
                  onChange={e => setF({ ...f, appr: e.target.checked ? [...f.appr, x.id] : f.appr.filter(y => y !== x.id) })} />{x.label.split(' (')[0]}</label>)}</div>
              </div>
            </Choice>
            <Choice k="observer" icon="fa-binoculars" title="EVLOS spotter training" sub="Training link on their phone, no login. You countersign. They sign on to each job with one tick." />
            <label className="flex items-center gap-2 text-sm text-slate-700 px-1"><input type="checkbox" checked={f.assessor} data-add-kind="assessor" onChange={e => { setF({ ...f, assessor: e.target.checked }); setErr(''); }} />Assessor (signs Preliminary Assessments, nothing to send)</label>
          </div>
          {steps.length > 0 && <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">What happens</div>
            <ol className="space-y-1.5 text-sm text-slate-700" data-add-steps="1">{steps.map((t, i) => <li key={i} className="flex gap-2"><span className="w-5 h-5 rounded-full bg-violet-100 text-violet-800 text-xs font-bold flex items-center justify-center shrink-0">{i + 1}</span><span>{t}</span></li>)}</ol>
          </div>}
          {err && <p className="text-sm text-red-700" data-add-err="1">{err}</p>}
          <div className="flex flex-col gap-2">
            {(f.pilot || f.observer) && (cloud || canTrain ? <button type="button" data-add-go="send" disabled={busy} onClick={() => go('send')} className="px-4 py-2.5 rounded-xl bg-violet-600 text-white font-semibold text-sm">{busy ? 'Sending…' : sendLabel}</button>
              : <p className="text-xs text-slate-500">Inductions and training links work in the online planner when you're signed in.</p>)}
            {f.observer && canTrain && <button type="button" data-add-go="device" disabled={busy} onClick={() => go('device')} className="px-4 py-2 rounded-xl border border-violet-300 text-violet-800 text-sm">{f.pilot ? 'Send the induction invite, and train them as a spotter on this device now' : 'Add and train them on this device now'}</button>}
            {!person && <button type="button" data-add-go="list" disabled={busy} onClick={() => go('list')} className={`px-4 py-2 rounded-xl text-sm ${f.pilot || f.observer ? 'border border-slate-300 text-slate-700' : 'bg-violet-600 text-white font-semibold'}`}>{f.pilot || f.observer ? 'Just add to the crew list for now' : 'Add'}</button>}
          </div>
        </div>
      </div>
    </div>);
}

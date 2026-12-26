// v7.85: email signing. The CRP or a pilot emails the plan (PDF attached) to the CRP, the RPIC or an observer; they open
// the link (no login) and press one button to sign. Also the page for that link (#sign=<token>).
import { BackClose } from '../nav/backNav.js'; // v8.8
import React, { useEffect, useState } from 'react';
import { getSupabase } from './client.js';
import { htmlToPdfBlob } from './pdfFile.js';

const btn = 'px-4 py-2.5 rounded-xl font-semibold text-sm';
const ROLE = { crp: 'Chief Remote Pilot (CRP)', rpic: 'Remote Pilot in Command (RPIC)', observer: 'EVLOS observer' };
export const signTokenFromHash = () => { const m = /^#sign=([a-f0-9]{40,80})$/i.exec((typeof location !== 'undefined' && location.hash) || ''); return m ? m[1] : null; };

// Make the PDF (once), make one request per person and email each. Returns [{ name, role, ok, error, attached }].
export async function sendSignRequests({ sb, people, planUid, fingerprint, title, summary, changes, note, pdfHtml, footer, declarations, onStep }) {
  sb = sb || getSupabase();
  let pdfPath = null, pdfErr = '';
  if (pdfHtml) {
    try {
      onStep && onStep('Making the PDF…');
      const blob = await htmlToPdfBlob(pdfHtml, { footer });
      const { data: s } = await sb.auth.getSession(); const uid = s && s.session && s.session.user && s.session.user.id;
      if (!uid) throw new Error('Not signed in');
      const path = uid + '/' + String(planUid).replace(/[^\w-]/g, '') + '-' + Date.now() + '.pdf';
      onStep && onStep('Uploading the PDF…');
      const { error } = await sb.storage.from('plan-pdfs').upload(path, blob, { contentType: 'application/pdf', upsert: false });
      if (error) throw error;
      pdfPath = path;
    } catch (e) { pdfErr = String((e && e.message) || e); }
  }
  const out = [];
  for (const p of people) {
    onStep && onStep('Emailing ' + p.name + '…');
    try {
      const { data, error } = await sb.rpc('create_sign_request', { p_plan_uid: planUid, p_role: p.role, p_name: p.name, p_email: p.email || null, p_fingerprint: fingerprint,
        p_title: title, p_summary: summary, p_changes: changes || [], p_note: note || null, p_pdf_path: pdfPath, p_declaration: (declarations || {})[p.role] || null });
      if (error || !data) throw error || new Error('No request made');
      const r = await sb.functions.invoke('sign-request', { body: { event: 'send', id: data.id, token: data.token } });
      const d = r && r.data;
      if (r && r.error) throw r.error;
      if (d && d.ok === false) throw new Error(d.error || 'Email failed');
      out.push({ ...p, ok: true, sent: !!(d && d.sent), message: d && d.message, attached: !!(d && d.attached) || !!pdfPath, id: data.id });
    } catch (e) { out.push({ ...p, ok: false, error: String((e && e.message) || e) }); }
  }
  if (pdfErr) out.pdfError = pdfErr;
  return out;
}

// The "Email for signing" dialog in the planner
export function SendForSigningDialog({ rows: initRows, changes, onSend, onClose, busy, step, result, canAttach = true, observerNote }) {
  const [rows, setRows] = useState(initRows);
  const [note, setNote] = useState(''), [attach, setAttach] = useState(canAttach);
  const set = (i, patch) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...patch } : r));
  const chosen = rows.filter(r => r.on);
  const bad = chosen.filter(r => !(r.role === 'crp' && !r.email) && !/^\S+@\S+\.\S+$/.test(String(r.email || '').trim()));
  return (
    <div className="fixed inset-0 z-[5200] bg-slate-900/60 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto print:hidden" data-sendsign="1"><BackClose onBack={onClose} />
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
          <i className="fa-solid fa-envelope-circle-check text-violet-600 text-lg"></i>
          <h3 className="font-bold text-slate-800 flex-1">{changes && changes.length ? 'Email the changes to re-sign' : 'Email the plan for signing'}</h3>
          <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-800 text-sm" data-sendsign-close="1">Close</button>
        </div>
        {result ? <div className="p-5 space-y-2" data-sendsign-result="1">
          {result.map((r, i) => <div key={i} className={`text-sm rounded-lg px-3 py-2 ${r.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-red-50 text-red-800'}`}>
            <i className={`fa-solid ${r.ok ? 'fa-check' : 'fa-triangle-exclamation'} mr-1`}></i><b>{r.name}</b> ({ROLE[r.role]}): {r.ok ? (r.sent ? 'emailed' + (r.attached ? ' with the PDF' : '') : (r.message || 'saved, email not sent')) : r.error}</div>)}
          {result.pdfError && <div className="text-xs text-amber-800">The PDF couldn't be made ({result.pdfError}), so it went without the attachment.</div>}
          <p className="text-xs text-slate-500">When they sign, you get an email, and the signature is added to the plan when you open the job (if the plan hasn't changed since).{result.some(r => r.ok && r.role === 'crp') ? ' The plan also shows on the CRP\'s Home, ready to review.' : ''}</p>
          <button type="button" onClick={onClose} className={btn + ' w-full bg-slate-800 text-white'}>Done</button>
        </div> : <div className="p-5 space-y-3">
          <p className="text-sm text-slate-600">They get the plan summary{attach ? ', the PDF' : ''} and a link. The link opens a page with <b>one button to sign</b>, no login needed. It works once, for 7 days, and only for this version of the plan.</p>
          {changes && changes.length > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-sendsign-changes="1"><b>Changes listed in the email:</b><ul className="list-disc ml-4 mt-1">{changes.slice(0, 8).map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
          <div className="space-y-2">{rows.map((r, i) => <div key={i} className={`rounded-xl border p-3 ${r.on ? 'border-violet-300 bg-violet-50/50' : 'border-slate-200'}`} data-sendsign-row={r.role}>
            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800 cursor-pointer"><input type="checkbox" checked={!!r.on} disabled={!!r.disabled} onChange={e => set(i, { on: e.target.checked })} />{r.name || '—'} <span className="font-normal text-slate-500">· {ROLE[r.role]}</span></label>
            {r.disabled ? <p className="text-xs text-slate-500 mt-1">{r.disabled}</p>
              : r.on && <input type="email" className="mt-2 w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" placeholder={r.role === 'crp' ? 'CRP email (blank: the company CRP)' : 'Email'} value={r.email || ''} onChange={e => set(i, { email: e.target.value })} data-sendsign-email={r.role} />}
          </div>)}</div>
          {observerNote && <p className="text-xs text-slate-500">{observerNote}</p>}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={attach} disabled={!canAttach} onChange={e => setAttach(e.target.checked)} data-sendsign-attach="1" />Attach the plan as a PDF</label>
          <textarea className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm" rows="2" placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} data-sendsign-note="1" />
          {bad.length > 0 && <p className="text-xs text-red-700">Add an email for {bad.map(b => b.name).join(', ')}.</p>}
          <button type="button" data-sendsign-go="1" disabled={busy || !chosen.length || bad.length > 0} onClick={() => onSend(chosen.map(r => ({ role: r.role, name: r.name, email: String(r.email || '').trim().toLowerCase() })), note.trim(), attach)}
            className={btn + ' w-full bg-violet-600 text-white disabled:opacity-40'}>{busy ? (step || 'Sending…') : `Email ${chosen.length || ''} ${chosen.length === 1 ? 'person' : 'people'}`}</button>
        </div>}
      </div>
    </div>
  );
}

// The page the email link opens (no login): summary, any changes, the declaration and one button
export function SignLinkApp({ token }) {
  const sb = getSupabase();
  const [st, setSt] = useState({ loading: true }), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [done, setDone] = useState(null);
  useEffect(() => { (async () => {
    try { const { data, error } = await sb.rpc('sign_request_open', { p_token: token }); if (error) throw error; setSt({ loading: false, d: data || { error: 'This link is not valid.' } }); }
    catch (e) { setSt({ loading: false, d: { error: navigator.onLine === false ? 'No signal. Open this link again when you have reception.' : 'Couldn\'t open this link: ' + ((e && e.message) || e) } }); }
  })(); }, [token]); // eslint-disable-line
  const sign = async () => {
    setBusy(true); setErr('');
    try {
      const { data, error } = await sb.rpc('sign_request_sign', { p_token: token }); if (error) throw error;
      setDone((data && data.signed_at) || new Date().toISOString());
      try { const r = sb.functions.invoke('sign-request', { body: { event: 'signed', token } }); if (r && r.catch) r.catch(() => {}); } catch (x) { /* best-effort */ }
    } catch (e) { setErr((e && e.message) || 'Couldn\'t sign.'); }
    setBusy(false);
  };
  const d = st.d || {}, changes = Array.isArray(d.changes) ? d.changes : [], resign = changes.length > 0;
  const signedAt = done || d.signed_at;
  const tm = (t) => { try { return new Date(t).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  return (
    <div className="min-h-[100dvh] bg-slate-100" data-sign-app="1">
      <div className="text-white px-4 py-4" style={{ background: 'linear-gradient(135deg,#1a0533 0%,#2d0a5e 60%,#4c1d95 100%)' }}>
        <div className="text-xs uppercase tracking-widest opacity-75">{d.company || 'Dream Flight RPA Planner'}</div>
        <h1 className="text-xl font-bold mt-0.5">{resign ? 'Accept changes and re-sign' : d.role === 'observer' ? 'Sign on for this job' : 'Sign the flight plan'}</h1>
        {d.title && <div className="text-sm opacity-85">{d.title}</div>}
      </div>
      <div className="max-w-xl mx-auto p-4 space-y-3">
        {st.loading ? <p className="text-slate-500 text-sm">Loading…</p>
          : d.error ? <div className="bg-white rounded-2xl p-6 text-center text-slate-700" data-sign-error="1">{d.error}</div>
          : signedAt ? <div className="bg-white rounded-2xl p-6 text-center space-y-2" data-sign-done="1"><i className="fa-solid fa-circle-check text-emerald-500 text-5xl"></i>
              <h2 className="text-lg font-bold text-slate-800">Signed, {String(d.name || '').split(' ')[0]}.</h2>
              <p className="text-sm text-slate-600">{d.role === 'observer' ? 'You\'re signed on as the EVLOS observer for this job.' : `Signed as ${ROLE[d.role]} ${tm(signedAt)}.`} {d.from ? d.from + ' has been told.' : ''}</p></div>
          : d.revoked ? <div className="bg-white rounded-2xl p-6 text-center text-slate-700" data-sign-error="revoked">A newer version of this plan was sent to you. Use the link in the latest email.</div>
          : d.expired ? <div className="bg-white rounded-2xl p-6 text-center text-slate-700" data-sign-error="expired">This link has expired. Ask {d.from || 'the sender'} to send the plan again.</div>
          : <>
            <div className="bg-white rounded-2xl p-4 sm:p-5 space-y-3">
              <p className="text-sm text-slate-700">{d.from ? <><b>{d.from}</b> has asked </> : 'You\'ve been asked '}<b>{d.name}</b> to {d.role === 'observer' ? 'sign on as the EVLOS observer for this job' : 'sign this flight plan as ' + ROLE[d.role]}{resign ? ', after changes to a plan you signed before' : ''}.</p>
              {resign && <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2" data-sign-changes="1"><div className="text-xs font-bold uppercase tracking-wide text-amber-900 mb-1">What changed since you signed</div>
                <ul className="list-disc ml-5 text-sm text-slate-800 space-y-0.5">{changes.map((c, i) => <li key={i}>{c}</li>)}</ul></div>}
              {d.note && <p className="text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2">Note: {d.note}</p>}
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm" data-sign-summary="1">{(d.summary || []).filter(r => Array.isArray(r) && r[1]).map(([k, v], i) => <React.Fragment key={i}><dt className="text-slate-500">{k}</dt><dd className="text-slate-800 font-medium">{v}</dd></React.Fragment>)}</dl>
              {d.pdf && <p className="text-xs text-slate-500"><i className="fa-solid fa-paperclip mr-1"></i>The full plan is attached to the email as a PDF.</p>}
            </div>
            {d.role === 'observer' && d.observer_current === false ? <div className="bg-white rounded-2xl p-4 text-sm text-slate-700" data-sign-error="observer">You need a current EVLOS observer sign-off before you can sign on by email. Ask {d.from || 'the CRP'} for the observer link.</div>
            : <div className="bg-white rounded-2xl p-4 sm:p-5 space-y-3">
              {d.declaration && <p className="text-sm text-slate-700 leading-relaxed" data-sign-declaration="1"><b>By signing you confirm:</b> {d.declaration}</p>}
              {err && <p className="text-sm text-red-700" data-sign-err="1">{err}</p>}
              <button type="button" data-sign-go="1" disabled={busy} onClick={sign} className={btn + ' w-full py-4 text-base bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50'}>
                <i className="fa-solid fa-signature mr-2"></i>{busy ? 'Signing…' : resign ? 'Accept changes and sign' : 'Accept and sign'}</button>
              <p className="text-xs text-slate-500 text-center">Signed as {d.name}, recorded with the date and time.</p>
            </div>}
          </>}
      </div>
    </div>
  );
}

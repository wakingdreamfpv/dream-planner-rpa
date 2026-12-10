// ═══ Dream Planner RPA v7.84 · edge function "crew-alert" (new) ═══
// Paste into: Supabase › Edge Functions › Deploy a new function › name it crew-alert › Code (replace everything) › Deploy.
// Verify JWT: OFF (observers signing on a job link have no login).
// Emails the CRP(s) with the person's details when:
//   { event: 'password' }  a signed-in pilot / observer sets or changes their password (sent with their login)
//   { event: 'sweep' }     after an EVLOS observer sign-off or an observer signing on for a job. It looks for sign-offs and
//                          sign-ons from the last 2 hours that haven't been emailed yet, so calling it can never send the
//                          same email twice or send anything else.
// Each email goes once (recorded in public.crew_alerts, migration 0016). The CRP can turn these emails off in
// Database & Settings › Email notifications ("Crew set a password or sign on as an EVLOS observer").
// Secrets: RESEND_API_KEY (as for notify), NOTIFY_FROM and APP_URL (optional).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const when = (d: unknown) => { const x = new Date(String(d || '')); return isNaN(x.getTime()) ? '' : x.toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }); };
const ROLE: Record<string, string> = { crp: 'CRP', pilot: 'Pilot', observer: 'Observer' };
const VIA: Record<string, string> = { link: 'on their own phone (job link)', login: 'logged in to the planner', device: "on the CRP's device" };

function page(heading: string, intro: string, rows: [string, unknown][], button: string, url: string) {
  const row = ([k, v]: [string, unknown]) => (v === 0 || v) ? `<tr><td style="padding:6px 12px 6px 0;color:#64748b;font-size:13px;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:6px 0;font-size:14px;color:#0f172a;white-space:pre-wrap;">${esc(v)}</td></tr>` : '';
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff;border-radius:14px;border:1px solid #e2e8f0;">
<tr><td style="background:#2d0a5e;padding:20px 26px;border-radius:14px 14px 0 0;"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#c4b5fd;font-weight:700;">Dream Flight RPA Planner</div>
<div style="font-size:20px;font-weight:800;color:#fff;margin-top:4px;">${esc(heading)}</div></td></tr>
<tr><td style="padding:22px 26px;"><p style="margin:0 0 14px;font-size:15px;line-height:1.5;color:#334155;">${intro}</p>
<table role="presentation" cellpadding="0" cellspacing="0">${rows.map(row).join('')}</table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px;"><tr><td style="border-radius:10px;background:#7c3aed;">
<a href="${esc(url)}" style="display:inline-block;padding:11px 22px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;">${esc(button)}</a></td></tr></table>
</td></tr></table></td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const resendKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('NOTIFY_FROM') || 'Dream Flight RPA Planner <planner@wakingdreamfpv.com>';
    const appUrl = Deno.env.get('APP_URL') || 'https://planner.wakingdreamfpv.com/';
    const body = await req.json().catch(() => ({}));
    const event = String(body.event || '');

    // the active CRPs who haven't turned these emails off
    const crpEmails = async (exceptUser?: string) => {
      const { data: crps } = await admin.from('profiles').select('id, email').eq('role', 'crp').eq('active', true);
      const list = (crps || []).filter((c: any) => c.email && c.id !== exceptUser);
      if (!list.length) return [];
      const { data: pf } = await admin.from('notification_prefs').select('user_id, events').in('user_id', list.map((c: any) => c.id));
      const off = new Set((pf || []).filter((x: any) => x.events && x.events.crew_alerts === false).map((x: any) => x.user_id));
      return list.filter((c: any) => !off.has(c.id)).map((c: any) => String(c.email));
    };
    // claim a key (only the first call gets true), so each email goes once
    const claim = async (key: string, kind: string) => {
      const { data, error } = await admin.from('crew_alerts').upsert({ key, kind }, { onConflict: 'key', ignoreDuplicates: true }).select('key');
      if (error) throw new Error('crew_alerts: ' + error.message + ' (run migration 0016)');
      return !!(data && data.length);
    };
    const unclaim = (key: string) => admin.from('crew_alerts').delete().eq('key', key);
    const send = async (to: string[], subject: string, html: string, replyTo?: string) => {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, subject, html, ...(replyTo && /^\S+@\S+\.\S+$/.test(replyTo) ? { reply_to: replyTo } : {}) }) });
      return r.ok;
    };
    const personRows = (p: any): [string, unknown][] => [['Name', p.full_name], ['Email', p.email], ['Mobile', p.phone], ['Address', p.address],
      ['ARN', p.arn], ['RePL no.', p.repl_no], ['Next of kin', [p.nok_name, p.nok_relationship ? '(' + p.nok_relationship + ')' : '', p.nok_phone].filter(Boolean).join(' ')],
      ['Total hours', p.total_hours], ['Medical expiry', p.medical_expiry], ['Training expiry', p.training_expiry]];
    const jobText = (j: any) => j ? [j.title, j.op_id ? '(' + j.op_id + ')' : '', j.start_date ? '· ' + j.start_date : ''].filter(Boolean).join(' ') : '';

    // ── a signed-in user set or changed their password ──────────────────────────────────────────────────
    if (event === 'password') {
      const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: who } = token ? await admin.auth.getUser(token) : { data: null };
      if (!who?.user) return json({ error: 'Not signed in' }, 401);
      const uid = who.user.id;
      const { data: prof } = await admin.from('profiles').select('full_name, email, role, active, created_at').eq('id', uid).single();
      if (!prof) return json({ ok: true, sent: 0 });
      const to = await crpEmails(uid);
      if (!to.length) return json({ ok: true, sent: 0, message: 'No CRP to email' });
      if (!resendKey) return json({ ok: true, sent: 0, message: 'Email not set up (RESEND_API_KEY missing)' });
      const { data: before } = await admin.from('crew_alerts').select('key').like('key', 'password:' + uid + ':%').limit(1);
      const key = 'password:' + uid + ':' + Math.floor(Date.now() / 600000);   // at most one email per person per 10 minutes
      if (!(await claim(key, 'password'))) return json({ ok: true, sent: 0 });
      const first = !(before && before.length);
      const { data: person } = await admin.from('people').select('*').eq('user_id', uid).maybeSingle();
      const p = { full_name: prof.full_name, email: prof.email, ...(person || {}) };
      const nm = p.full_name || prof.email, role = ROLE[prof.role] || prof.role;
      const subject = first ? `${nm} (${role}) has set up their planner login` : `${nm} (${role}) changed their planner password`;
      const html = page(first ? 'New login set up' : 'Password changed',
        `<b>${esc(nm)}</b> ${first ? 'has created a password for their planner login' : 'has changed their planner password'}${prof.active ? '' : ' (their login is <b>not active</b>)'}. Their details:`,
        [['Role', role], ...personRows(p), ['Invited / joined', when(prof.created_at)], ['Password set', when(new Date())], ['Device', (req.headers.get('user-agent') || '').slice(0, 160)]],
        'Open Crew & users', appUrl + '#settings');
      if (!(await send(to, subject, html, p.email))) { await unclaim(key); return json({ ok: false, error: 'Email failed' }, 502); }
      return json({ ok: true, sent: to.length });
    }

    // ── EVLOS observer sign-offs and observer sign-ons from the last 2 hours not emailed yet ────────────
    if (event === 'sweep') {
      const since = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      const { data: so } = await admin.from('signoff_records')
        .select('id, status, answers, person_signature, person_signed_at, created_at, job_id, people:person_id (*), jobs:job_id (title, op_id, start_date)')
        .eq('type', 'evlos_observer').gte('created_at', since).order('created_at').limit(20);
      const { data: bs } = await admin.from('job_signatures')
        .select('id, name, kind, note, declaration, signature, via, signed_at, person_id, job_id, people:person_id (*), jobs:job_id (title, op_id, start_date)')
        .eq('kind', 'brief').gte('signed_at', since).order('signed_at').limit(20);
      if (!(so || []).length && !(bs || []).length) return json({ ok: true, sent: 0 });
      const { data: done } = await admin.from('crew_alerts').select('key').in('key', [...(so || []).map((r: any) => 'signoff:' + r.id), ...(bs || []).map((r: any) => 'brief:' + r.id)]);
      const seen = new Set((done || []).map((d: any) => d.key));
      const todo = [...(so || []).filter((r: any) => !seen.has('signoff:' + r.id)).map((r: any) => ({ k: 'signoff:' + r.id, r })), ...(bs || []).filter((r: any) => !seen.has('brief:' + r.id)).map((r: any) => ({ k: 'brief:' + r.id, r }))];
      if (!todo.length) return json({ ok: true, sent: 0 });
      const to = await crpEmails();
      if (!to.length) return json({ ok: true, sent: 0, message: 'No CRP to email' });
      if (!resendKey) return json({ ok: true, sent: 0, message: 'Email not set up (RESEND_API_KEY missing)' });
      let sent = 0;
      for (const { k, r } of todo) {
        if (!(await claim(k, k.split(':')[0]))) continue;
        const p = r.people || {}, j = r.jobs || null, sig = (r.person_signature || r.signature || {}) as any;
        const sigText = sig.typed ? 'Typed: ' + sig.typed : sig.image ? 'Drawn signature' : 'Signed';
        let subject = '', html = '';
        if (k.startsWith('signoff:')) {
          const a = (r.answers || {}) as any, nm = p.full_name || a.name || 'An observer', training = a.training || !r.job_id;
          const status = ({ awaiting_crp: 'Waiting for your countersignature', certified: 'Certified', not_yet_competent: 'Not yet competent', draft: 'Draft' } as Record<string, string>)[r.status] || r.status;
          subject = `${nm} has done the EVLOS observer sign-off${training ? ' (training)' : j && j.title ? ': ' + j.title : ''}`;
          html = page('EVLOS observer sign-off',
            `<b>${esc(nm)}</b> has signed the EVLOS observer sign-off${r.status === 'awaiting_crp' ? '. It is waiting for you to check and countersign' : ''}. Their details:`,
            [...personRows({ ...p, full_name: nm }), ['Job', training ? 'Training session (no job)' : jobText(j)], ['How they signed', VIA[a.via] || (a.via ? a.via : '')],
              ['Signed', when(r.person_signed_at || r.created_at)], ['Signature', sigText], ['Declaration', a.declaration ? 'Ticked' : ''], ['Reviewed the plan', a.reviewedPlan ? 'Yes' : ''],
              ['Read the Operations Manual', a.manualRead ? 'Yes' + (a.manualVersion ? ' (version ' + a.manualVersion + ')' : '') : ''], ['Status', status]],
            r.status === 'awaiting_crp' ? 'Open the EVLOS observer register' : 'Open the planner', appUrl + '#settings');
        } else {
          const nm = p.full_name || r.name || 'An observer';
          const { data: cur } = r.person_id ? await admin.from('certifications').select('next_due').eq('person_id', r.person_id).eq('competency', 'evlos_observer').order('next_due', { ascending: false }).limit(1) : { data: null };
          subject = `${nm} has signed on as EVLOS observer${j && j.title ? ': ' + j.title : ''}`;
          html = page('Observer signed on for a job',
            `<b>${esc(nm)}</b> has signed on as the EVLOS observer for this job (briefed, fit for duty, will follow the Remote Pilot's directions). Their details:`,
            [...personRows({ ...p, full_name: nm }), ['Job', jobText(j)], ['How they signed', VIA[r.via] || r.via], ['Signed', when(r.signed_at)], ['Signature', sigText],
              ['Declaration', r.declaration], ['Note', r.note], ['EVLOS observer sign-off current until', (cur && cur[0] && cur[0].next_due) || '']],
            'Open the job', appUrl + '#job-comments=' + r.job_id);
        }
        if (await send(to, subject, html, p.email)) sent++; else await unclaim(k);
      }
      return json({ ok: true, sent });
    }
    return json({ error: 'Unknown event' }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
});

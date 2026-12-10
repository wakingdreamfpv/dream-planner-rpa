// ═══ Dream Planner RPA v7.86 · edge function "job-pack" (new) ═══
// Paste into: Supabase › Edge Functions › Deploy a new function › name it job-pack › Code (replace everything) › Deploy.
// Verify JWT: OFF (the hourly run from migration 0018 has no login).
// Emails the crew job pack: the plan PDF (WHS inspector view) and a short summary of the job, to everyone on the job
// (and the CRP), for approved jobs only.
//   { mode: 'cron' }              hourly: 9am (Brisbane) the day before; a job approved after that, 12 hours before it
//                                 starts (or straight away if that has passed). A re-approved plan goes out as an update.
//   { event: 'now', job_id }      the CRP (signed in) sends it straight away.
// Each approval of a job is emailed once. People can turn it off in Email notifications ("Job pack before each job").
// Secrets: RESEND_API_KEY (as for notify), NOTIFY_FROM and APP_URL (optional). Needs migration 0018.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const fileSafe = (s: string) => String(s || 'Job pack').replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Job pack';
const TZ = '+10:00';                       // Queensland (no daylight saving)
const HOUR = 3600 * 1000;
const hhmm = (t: unknown) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
const ymd = (d: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? m[0] : ''; };
const dmy = (d: string) => { const [y, m, x] = d.split('-'); return x + '/' + m + '/' + y; };
const dayBefore = (d: string) => { const t = new Date(d + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - 1); return t.toISOString().slice(0, 10); };
const CONS = 'ABCDE'; // A = catastrophic … E = negligible

// when the pack for this job should go (ms), and the start (ms)
export function schedule(startDate: string, startTime: string, readyAt: number) {
  const start = Date.parse(startDate + 'T' + (hhmm(startTime) || '08:00') + ':00' + TZ);
  const nine = Date.parse(dayBefore(startDate) + 'T09:00:00' + TZ);
  const sendAt = readyAt <= nine ? nine : Math.max(start - 12 * HOUR, readyAt);
  return { start, nine, sendAt };
}

function tldr(job: any, crew: { name: string; role: string }[]) {
  const pl = job.plan || {}, ov = pl.overview || {}, jsa = pl.jsa || {}, ap = pl.approval || {};
  const sd = ymd(ov.operationDate) || ymd(job.start_date), ed = ymd(ov.operationEndDate);
  const when = [sd ? dmy(sd) : '', ed && ed !== sd ? '→ ' + dmy(ed) : '', hhmm(ov.startTime) ? '· ' + hhmm(ov.startTime) + (hhmm(ov.endTime) ? '–' + hhmm(ov.endTime) : '') : ''].filter(Boolean).join(' ');
  const coords = (s: unknown) => { const m = String(s || '').match(/(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/); return m ? m[1] + ',' + m[2] : ''; };
  const launch = (ov.launchSites || []).find((x: any) => coords(x && x.coords)) || null;
  const rows: [string, string, string?][] = [
    ['When', when], ['Where', ov.location || '', launch ? 'https://www.google.com/maps/search/?api=1&query=' + coords(launch.coords) : ''],
    ['Launch site', launch ? (launch.name || 'Launch 1') + ' (' + coords(launch.coords) + ')' : ''],
    ['RPIC', ap.rpName || ov.rpic || ''], ['CRP', ap.crpName || ''],
    ['Crew', crew.map((c) => c.name + (c.role ? ' (' + c.role + ')' : '')).join(', ')],
    ['Aircraft', (ov.rpaTypes || []).join(', ')],
    ['Operation', (jsa.operationTypes || []).join(', ') + (pl.oonpMode && jsa.oonpPathway ? ' · OONP ' + jsa.oonpPathway : '')],
    ['Max height', jsa.maxOperatingHeightAgl ? jsa.maxOperatingHeightAgl + ' ft AGL' : ''],
    ['Airspace', jsa.airspaceClass || ''],
    ['NOTAMs', String(ap.notams || '').trim().slice(0, 300)],
    ['Task', String(ov.taskOverview || '').trim().slice(0, 300)],
  ];
  const score = (r: any) => (parseInt(r.initL) || 0) * 10 + (5 - Math.max(0, CONS.indexOf(String(r.initC || 'E').toUpperCase())));
  const risks = (pl.risks || []).filter((r: any) => r && String(r.hazard || '').trim()).sort((a: any, b: any) => score(b) - score(a)).slice(0, 5);
  const ec = ((jsa.emergencyContacts && jsa.emergencyContacts.rows) || []).filter((r: any) => r && (String(r.phone || '').trim() || String(r.name || '').trim())).slice(0, 6);
  return { rows, risks, ec, title: job.title || ov.operationName || 'Job', sd };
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
    const now = Date.now();
    let only: string | null = null;
    if (body.event === 'now') {
      const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: who } = auth ? await admin.auth.getUser(auth) : { data: null };
      const { data: me } = who?.user ? await admin.from('profiles').select('role, active').eq('id', who.user.id).single() : { data: null };
      if (!me || me.role !== 'crp' || !me.active) return json({ error: 'Only the CRP can send this' }, 403);
      only = String(body.job_id || '');
    } else if (body.mode !== 'cron') return json({ error: 'Unknown call' }, 400);
    if (!resendKey) return json({ ok: true, sent: 0, message: 'Email not set up (RESEND_API_KEY missing)' });

    const { data: packs } = await admin.from('job_packs').select('*, jobs:job_id (id, title, op_id, status, start_date, end_date, plan)');
    const todo = (packs || []).filter((p: any) => p.jobs && p.jobs.status === 'approved' && (only ? p.job_id === only : p.sent_key !== p.approved_key));
    const out: any[] = [];
    for (const p of todo) {
      const job = p.jobs, ov = (job.plan && job.plan.overview) || {}, sd = ymd(ov.operationDate) || ymd(job.start_date);
      if (!sd) { if (only) out.push({ job: job.title, error: 'No date on the job' }); continue; }
      const sc = schedule(sd, ov.startTime, Date.parse(p.ready_at));
      const update = !!p.sent_key && p.sent_key !== p.approved_key;
      if (!only && (now >= sc.start || (!update && now < sc.sendAt))) continue;
      // claim this approval, so it goes once
      let claim = admin.from('job_packs').update({ sent_key: p.approved_key, sent_at: new Date().toISOString() }).eq('job_id', p.job_id).eq('approved_key', p.approved_key);
      if (!only) claim = claim.or(`sent_key.is.null,sent_key.neq."${p.approved_key}"`);
      const { data: claimed } = await claim.select('job_id');
      if (!claimed || !claimed.length) continue;
      const { data: crewRows } = await admin.from('job_crew').select('job_role, people:person_id (full_name, email, user_id)').eq('job_id', p.job_id);
      const ROLE: Record<string, string> = { rpic: 'RPIC', pilot: 'pilot', observer: 'observer' };
      const crew = (crewRows || []).map((c: any) => ({ name: (c.people && c.people.full_name) || '', role: ROLE[c.job_role] || c.job_role, email: String((c.people && c.people.email) || '').toLowerCase(), user: c.people && c.people.user_id })).filter((c: any) => c.name);
      const { data: crps } = await admin.from('profiles').select('id, email').eq('role', 'crp').eq('active', true);
      let to = [...new Set([...crew.map((c: any) => c.email), ...(crps || []).map((c: any) => String(c.email || '').toLowerCase())].filter((e) => /^\S+@\S+\.\S+$/.test(e)))];
      // people who turned the job pack email off
      const { data: profs } = to.length ? await admin.from('profiles').select('id, email').in('email', to) : { data: [] };
      const { data: prefs } = (profs || []).length ? await admin.from('notification_prefs').select('user_id, events').in('user_id', (profs || []).map((x: any) => x.id)) : { data: [] };
      const off = new Set((prefs || []).filter((x: any) => x.events && x.events.job_pack === false).map((x: any) => x.user_id));
      const offEmails = new Set((profs || []).filter((x: any) => off.has(x.id)).map((x: any) => String(x.email).toLowerCase()));
      to = to.filter((e) => !offEmails.has(e));
      if (!to.length) { out.push({ job: job.title, sent: 0, message: 'Nobody on the job has an email' }); continue; }
      const t = tldr(job, crew);
      const attachments: any[] = [];
      if (p.pdf_path) { const { data: f } = await admin.storage.from('plan-pdfs').download(p.pdf_path); if (f) attachments.push({ filename: fileSafe(t.title) + ' - job pack.pdf', content: b64(new Uint8Array(await f.arrayBuffer())) }); }
      const row = ([k, v, link]: [string, string, string?]) => v ? `<tr><td style="padding:5px 12px 5px 0;color:#64748b;font-size:13px;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:5px 0;font-size:14px;color:#0f172a;white-space:pre-wrap;">${esc(v)}${link ? ` <a href="${esc(link)}" style="color:#7c3aed;">map</a>` : ''}</td></tr>` : '';
      const hz = t.risks.length ? `<div style="margin:14px 0 6px;font-size:12px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:.5px;">Key hazards</div><ul style="margin:0 0 0 18px;padding:0;font-size:14px;color:#1f2937;">${t.risks.map((r: any) => `<li style="margin:0 0 6px;"><b>${esc(r.hazard)}</b>${String(r.additionalControls || r.existingControls || '').trim() ? '<br><span style="color:#475569;font-size:13px;">' + esc(String(r.additionalControls || r.existingControls).trim().slice(0, 220)) + '</span>' : ''}</li>`).join('')}</ul>` : '';
      const ecs = t.ec.length ? `<div style="margin:14px 0 6px;font-size:12px;font-weight:700;color:#b91c1c;text-transform:uppercase;letter-spacing:.5px;">Emergency contacts</div><table role="presentation" cellpadding="0" cellspacing="0">${t.ec.map((r: any) => `<tr><td style="padding:3px 12px 3px 0;color:#64748b;font-size:13px;">${esc(r.role || '')}</td><td style="padding:3px 0;font-size:14px;">${esc([r.name, r.phone].filter(Boolean).join(' · '))}</td></tr>`).join('')}</table>` : '';
      const subject = (update ? 'Updated job pack: ' : 'Job pack: ') + t.title + (t.sd ? ' · ' + dmy(t.sd) : '');
      const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#fff;border-radius:14px;border:1px solid #e2e8f0;">
<tr><td style="background:#2d0a5e;padding:20px 26px;border-radius:14px 14px 0 0;"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#c4b5fd;font-weight:700;">${update ? 'Updated job pack' : 'Job pack'} · approved for flight</div>
<div style="font-size:20px;font-weight:800;color:#fff;margin-top:4px;">${esc(t.title)}</div>${job.op_id ? `<div style="font-size:12px;color:#ddd6fe;margin-top:2px;">${esc(job.op_id)}</div>` : ''}</td></tr>
<tr><td style="padding:22px 26px;">
<p style="margin:0 0 12px;font-size:15px;line-height:1.5;color:#334155;">${update ? 'The plan was changed and approved again since the last job pack. This is the current version.' : 'Here is the job at a glance. The full plan (WHS view) is attached as a PDF.'}</p>
<div style="font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px;">TL;DR</div>
<table role="presentation" cellpadding="0" cellspacing="0">${t.rows.map(row).join('')}</table>${hz}${ecs}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;"><tr><td style="border-radius:10px;background:#7c3aed;">
<a href="${esc(appUrl)}" style="display:inline-block;padding:11px 22px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;">Open the planner</a></td></tr></table>
<p style="margin:12px 0 0;font-size:12px;color:#64748b;">Check the weather, NOTAMs and site on the day. Anything not right? Tell the CRP before flying.${attachments.length ? '' : ' (The PDF wasn\'t ready, so it isn\'t attached: open the job in the planner.)'}</p></td></tr></table></td></tr></table></body></html>`;
      const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, subject, html, attachments }) });
      if (!res.ok) {
        await admin.from('job_packs').update({ sent_key: p.sent_key, sent_at: p.sent_at }).eq('job_id', p.job_id);
        out.push({ job: t.title, ok: false, error: 'Email failed: ' + (await res.text()).slice(0, 160) }); continue;
      }
      await admin.from('job_packs').update({ sent_to: to }).eq('job_id', p.job_id);
      out.push({ job: t.title, ok: true, sent: to.length, attached: attachments.length });
    }
    if (only && !out.length) return json({ ok: false, error: 'No job pack for this job yet: save the approved plan to the cloud first.' });
    return json({ ok: true, jobs: out, sent: out.reduce((s, x) => s + (x.sent || 0), 0) });
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
});

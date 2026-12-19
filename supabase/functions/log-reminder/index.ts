// ═══ Dream Planner RPA v8.12 · edge function "log-reminder" (new) ═══
// Paste into: Supabase › Edge Functions › Deploy a new function › name it log-reminder › Code (replace everything) › Deploy.
// Verify JWT: OFF (the daily run from migration 0022 has no login).
// Emails a pilot who hasn't logged their flights 7 days after the last day of a job: a link to the job's flight log and
// what to record. Runs once a day: { mode: 'cron' }.
//   Who: the RPIC and pilots on approved jobs (not observers). Drafts, cancelled and completed jobs are left alone.
//   Once per person per job. Only days 7 to 13 after the job, so turning this on doesn't email about old jobs.
//   People can turn it off in Email notifications. Someone with no planner login or email is noted in the job's history.
// Secrets: RESEND_API_KEY (as for notify), NOTIFY_FROM and APP_URL (optional). Needs migration 0022.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ymd = (d: unknown) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? m[0] : ''; };
const dmy = (d: string) => { const [y, m, x] = d.split('-'); return x + '/' + m + '/' + y; };
const FIRST_DAY = 7, LAST_DAY = 13;
const brisbaneToday = () => new Date(Date.now() + 10 * 3600 * 1000).toISOString().slice(0, 10); // no daylight saving
const daysSince = (d: string, today: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86400000);
const due = (d: string, today: string) => { if (!d) return false; const n = daysSince(d, today); return n >= FIRST_DAY && n <= LAST_DAY; };
const sameName = (a: unknown, b: unknown) => !!String(a || '').trim() && String(a).trim().toLowerCase() === String(b || '').trim().toLowerCase();

// flights already in the job's own record (added from the crew's logs, or put in by the CRP)
const recordFlights = (plan: any) => Object.values((((plan || {}).log || {}).rpaLogs) || {}).flatMap((r: any) => (r && r.flights) || [])
  .filter((f: any) => f && (parseFloat(f.duration) > 0 || f.telemetry));
const isOonp = (plan: any) => !!(plan && (plan.oonpMode || ((plan.jsa && plan.jsa.operationTypes) || []).includes('OONP') || recordFlights(plan).some((f: any) => f.oonp === true)));

function email(o: { first: string; title: string; opId: string; when: string; oonp: boolean; link: string; crp: string }) {
  const p = (t: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">${t}</p>`;
  const li = (t: string) => `<li style="margin:0 0 9px;">${t}</li>`;
  const head = (t: string) => `<div style="margin:18px 0 8px;font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:.5px;">${t}</div>`;
  const oonp = o.oonp ? `<div style="margin:14px 0;padding:12px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fcd34d;font-size:14px;line-height:1.5;color:#78350f;">
<b>This was an OONP job.</b> You also need to record the <b>minimum distance from people</b> you operated at, in metres. It goes in <b>Minimum distance from people</b>, in Part B. Mark each flight near people as <b>OONP</b> too.</div>` : '';
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;border:1px solid #e2e8f0;">
<tr><td style="background:#2d0a5e;padding:20px 26px;border-radius:14px 14px 0 0;"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#c4b5fd;font-weight:700;">Flight log reminder</div>
<div style="font-size:20px;font-weight:800;color:#fff;margin-top:4px;">${esc(o.title)}</div><div style="font-size:12px;color:#ddd6fe;margin-top:2px;">${esc([o.opId, o.when].filter(Boolean).join(' · '))}</div></td></tr>
<tr><td style="padding:24px 26px;">
${p(`Hi ${esc(o.first || 'there')},`)}
${p(`Your flights for <b>${esc(o.title)}</b> haven't been logged yet. Please log them now, while you still remember the details.`)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;"><tr><td style="border-radius:10px;background:#7c3aed;">
<a href="${esc(o.link)}" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;">Open the flight log</a></td></tr></table>
<p style="margin:0 0 4px;font-size:12px;color:#64748b;">Sign in with this email address and the job opens on its Flight Log.</p>
${head('What to record')}
<ol style="margin:0 0 0 20px;padding:0;font-size:14px;line-height:1.5;color:#1f2937;">
${li('<b>Every flight:</b> the aircraft, how long it was, and the batteries used.')}
${li('<b>Height segments for every flight:</b> open <b>Flight Height Profile</b> on the flight and enter the maximum height for each part, from take-off to landing. You can use feet or metres.')}
${li('<b>Operation summary:</b> what you did and how it went.')}
${li('<b>Issues or learnings:</b> anything that went wrong, nearly went wrong, or should be done differently next time. If there was nothing, write “Nil”.')}
</ol>${oonp}
${head('Then send it')}
${p('Press <b>Log completed flight</b> at the bottom of the Flight Log. That sends it to the Chief Remote Pilot for review.')}
<p style="margin:14px 0 0;font-size:13px;line-height:1.5;color:#64748b;">Didn't fly, or already sent your log another way? Reply to this email and tell ${esc(o.crp || 'the Chief Remote Pilot')}.</p>
</td></tr></table></td></tr></table></body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.mode !== 'cron') return json({ error: 'Unknown call' }, 400);
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const resendKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('NOTIFY_FROM') || 'Dream Flight RPA Planner <planner@wakingdreamfpv.com>';
    const appUrl = Deno.env.get('APP_URL') || 'https://planner.wakingdreamfpv.com/';
    if (!resendKey) return json({ ok: true, sent: 0, message: 'Email not set up (RESEND_API_KEY missing)' });
    const must = (r: any, what: string) => { if (r.error) throw new Error(what + ': ' + r.error.message); return r.data || []; };
    const today = brisbaneToday();

    const list = must(await admin.from('jobs').select('id, start_date, end_date').eq('status', 'approved'), 'jobs');
    const ids = list.filter((j: any) => due(ymd(j.end_date) || ymd(j.start_date), today)).map((j: any) => j.id);
    let sent = 0, skipped = 0, failed = 0;
    if (ids.length) {
      const jobs = must(await admin.from('jobs').select('id, title, op_id, status, start_date, end_date, plan').in('id', ids), 'jobs');
      const crew = must(await admin.from('job_crew').select('job_id, person_id, job_role, people:person_id (full_name, email, user_id, active)').in('job_id', ids), 'job_crew');
      const flights = must(await admin.from('job_flights').select('job_id, person_id, kind:flight->>kind').in('job_id', ids), 'job_flights');
      const crps = must(await admin.from('profiles').select('id, email, full_name').eq('role', 'crp').eq('active', true), 'profiles');
      const crpIds = new Set(crps.map((c: any) => c.id));
      const userIds = [...new Set(crew.map((c: any) => c.people && c.people.user_id).filter(Boolean))];
      const prefs = userIds.length ? must(await admin.from('notification_prefs').select('user_id, events').in('user_id', userIds), 'notification_prefs') : [];
      const off = new Set(prefs.filter((x: any) => x.events && x.events.log_reminder === false).map((x: any) => x.user_id));
      const note = (job: any, pid: string, kind: string, text: string) => admin.from('job_events')
        .upsert({ id: `log-reminder:${job.id}:${pid}`, job_id: job.id, kind, text, who: 'Automatic reminder', by_user: null }, { onConflict: 'id', ignoreDuplicates: true });

      for (const job of jobs) {
        const plan = job.plan || {}, ov = plan.overview || {};
        const first = ymd(ov.operationDate) || ymd(job.start_date), last = ymd(ov.operationEndDate) || ymd(job.end_date) || first;
        if (job.status !== 'approved' || !due(last, today)) continue;
        const pilots = crew.filter((c: any) => c.job_id === job.id && (c.job_role === 'rpic' || c.job_role === 'pilot') && c.people && c.people.active !== false);
        const rec = recordFlights(plan);
        for (const c of pilots) {
          const who = c.people, isCrp = crpIds.has(who.user_id);
          // logged: they sent a flight or a finished log, their flights are in the record, or the record has flights
          // and they're the only pilot it could be (the CRP's own flights always go straight into the record)
          const own = flights.some((f: any) => f.job_id === job.id && f.person_id === c.person_id && (!f.kind || f.kind === 'log_complete'));
          if (own || rec.some((f: any) => sameName(f.crewBy, who.full_name)) || (rec.length && pilots.length === 1) || (isCrp && rec.some((f: any) => !f.crewBy))) continue;
          if (who.user_id && off.has(who.user_id)) { skipped++; continue; }
          const to = String(who.email || '').trim().toLowerCase();
          if (!who.user_id || !/^\S+@\S+\.\S+$/.test(to)) { skipped++;
            await note(job, c.person_id, 'other', `No flight log from ${who.full_name} 7 days after the job. They couldn't be emailed a reminder: no planner ${who.user_id ? 'email' : 'login'}.`); continue; }
          // claim it first, so it can only go once
          const claim = must(await admin.from('log_reminders').upsert({ job_id: job.id, person_id: c.person_id, sent_to: to }, { onConflict: 'job_id,person_id', ignoreDuplicates: true }).select('job_id'), 'log_reminders');
          if (!claim.length) continue;
          const title = job.title || ov.operationName || job.op_id || 'your job';
          const html = email({ first: String(who.full_name || '').split(' ')[0], title, opId: job.op_id || '', when: dmy(first || last) + (first && last !== first ? ' – ' + dmy(last) : ''), oonp: isOonp(plan),
            link: appUrl.replace(/\/$/, '') + (isCrp ? '/#crew-log=' : '/#crew-job=') + job.id, crp: (crps[0] && crps[0].full_name) || '' });
          let ok = false;
          try {
            const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ from, to: [to], ...(crps[0] && crps[0].email ? { reply_to: crps[0].email } : {}), subject: `Please log your flights: ${title}`, html }) });
            ok = res.ok;
          } catch (_) { /* tried again tomorrow */ }
          if (!ok) { failed++; await admin.from('log_reminders').delete().eq('job_id', job.id).eq('person_id', c.person_id); continue; }
          sent++;
          await note(job, c.person_id, 'email', `Flight log reminder emailed to ${who.full_name} (7 days after the job, flights not logged)`);
        }
      }
    }
    return json({ ok: !failed, sent, skipped, failed }); // counts only: this call has no login
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'The reminder run failed. See the function log in Supabase.' }, 500);
  }
});

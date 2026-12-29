// ═══ Dream Planner RPA v8.25 · edge function "training-link" (new) ═══
// Paste into: Supabase › Edge Functions › Deploy a new function › name it training-link › Code (replace everything) › Deploy.
// Verify JWT: OFF (it checks the login itself). Run migration 0024 first.
// The CRP asks a crew member to get signed off for something more (e.g. OONP, night, another aircraft). This emails them
// a link that opens the sign-off form in the planner. Only an active CRP can call it: { request_id }.
// Secrets: RESEND_API_KEY (as for notify), NOTIFY_FROM and APP_URL (optional).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const NAMES: Record<string, string> = { induction: 'Pilot induction', evlos: 'EVLOS (extended visual line of sight)', oonp: 'OONP (operations over or near people)', night: 'Night operations' };
const label = (x: string) => x.startsWith('type:') ? 'Aircraft: ' + x.slice(5) : NAMES[x] || x;
const P = (t: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55;color:#334155;">${t}</p>`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: who } = token ? await admin.auth.getUser(token) : { data: null };
    if (!who?.user) return json({ error: 'Not signed in' }, 401);
    const { data: me } = await admin.from('profiles').select('role, active, full_name, email').eq('id', who.user.id).single();
    if (!me?.active || me.role !== 'crp') return json({ error: 'Only the CRP can send this' }, 403);

    const body = await req.json().catch(() => ({}));
    const { data: r } = await admin.from('training_requests').select('id, items, note, cancelled_at, people:person_id (full_name, email, active)').eq('id', String(body.request_id || '')).maybeSingle();
    if (!r || r.cancelled_at) return json({ error: 'That request is no longer open' }, 404);
    const person: any = r.people || {}, to = String(person.email || '').trim().toLowerCase();
    if (person.active === false) return json({ error: 'Their login is switched off' }, 400);
    if (!/^\S+@\S+\.\S+$/.test(to)) return json({ error: 'They have no email address' }, 400);
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (!resendKey) return json({ ok: true, sent: 0, message: 'Email not set up (RESEND_API_KEY missing)' });
    const from = Deno.env.get('NOTIFY_FROM') || 'Dream Flight RPA Planner <planner@wakingdreamfpv.com>';
    const link = (Deno.env.get('APP_URL') || 'https://planner.wakingdreamfpv.com/').replace(/\/$/, '') + '/#my-induction';
    const items = (r.items || []) as string[], first = String(person.full_name || '').split(' ')[0], by = me.full_name || 'The Chief Remote Pilot';
    const subject = 'Your next sign-off: ' + items.map((x) => label(x).split(' (')[0].replace('Aircraft: ', '')).join(', ');
    const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;border:1px solid #e2e8f0;">
<tr><td style="background:#2d0a5e;padding:20px 26px;border-radius:14px 14px 0 0;"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#c4b5fd;font-weight:700;">Crew sign-off</div>
<div style="font-size:20px;font-weight:800;color:#fff;margin-top:4px;">Your next sign-off</div></td></tr>
<tr><td style="padding:24px 26px;">${P(`Hi ${esc(first || 'there')},`)}${P(`${esc(by)} would like to sign you off for:`)}
<ul style="margin:0 0 14px 20px;padding:0;font-size:15px;line-height:1.6;color:#1f2937;">${items.map((x) => `<li>${esc(label(x))}</li>`).join('')}</ul>
${r.note ? P('Note: ' + esc(r.note)) : ''}${P('Read the parts of the Operations Manual that cover it, check your details and hours, then sign and submit. The Chief Remote Pilot does the check with you and certifies you.')}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;"><tr><td style="border-radius:10px;background:#7c3aed;">
<a href="${esc(link)}" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:700;color:#fff;text-decoration:none;">Start my sign-off</a></td></tr></table>
<p style="margin:0;font-size:12px;color:#64748b;">Sign in with this email address (${esc(to)}).</p></td></tr></table></td></tr></table></body></html>`;
    const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], ...(me.email ? { reply_to: me.email } : {}), subject, html }) });
    if (!res.ok) return json({ ok: false, error: 'Email failed: ' + (await res.text()).slice(0, 200) }, 502);
    await admin.from('training_requests').update({ emailed_at: new Date().toISOString() }).eq('id', r.id);
    return json({ ok: true, sent: 1, email: to });
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'The email could not be sent. See the function log in Supabase.' }, 500);
  }
});

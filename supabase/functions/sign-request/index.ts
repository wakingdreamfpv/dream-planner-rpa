// ═══ Dream Planner RPA v7.85 · edge function "sign-request" (new) ═══
// Paste into: Supabase › Edge Functions › Deploy a new function › name it sign-request › Code (replace everything) › Deploy.
// Verify JWT: OFF (the "signed" call comes from the sign page, which has no login).
//   { event: 'send', id, token }  the sender (signed in) emails a sign request made with create_sign_request():
//                                 the plan summary, any changes since they last signed, the PDF attached, and the link.
//                                 Each request is emailed once.
//   { event: 'signed', token }    after someone signs on the email page: tells the sender (and the CRP) once.
// Secrets: RESEND_API_KEY (as for notify), NOTIFY_FROM and APP_URL (optional). Needs migration 0017.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const ROLE: Record<string, string> = { crp: 'Chief Remote Pilot (CRP)', rpic: 'Remote Pilot in Command (RPIC)', observer: 'EVLOS observer' };
const sha256 = async (t: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))).map((b) => b.toString(16).padStart(2, '0')).join('');
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const fileSafe = (s: string) => String(s || 'Flight plan').replace(/[^\w .-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Flight plan';

function page(heading: string, html: string, button: string, url: string, foot: string) {
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;border:1px solid #e2e8f0;">
<tr><td style="background:#2d0a5e;padding:20px 26px;border-radius:14px 14px 0 0;"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#c4b5fd;font-weight:700;">Dream Flight RPA Planner</div>
<div style="font-size:20px;font-weight:800;color:#fff;margin-top:4px;">${esc(heading)}</div></td></tr>
<tr><td style="padding:22px 26px;">${html}
${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;"><tr><td style="border-radius:10px;background:#16a34a;">
<a href="${esc(url)}" style="display:inline-block;padding:13px 26px;font-size:16px;font-weight:800;color:#fff;text-decoration:none;">${esc(button)}</a></td></tr></table>` : ''}
<p style="margin:12px 0 0;font-size:12px;color:#64748b;line-height:1.5;">${foot}</p></td></tr></table></td></tr></table></body></html>`;
}
const P = (t: string) => `<p style="margin:0 0 10px;font-size:15px;line-height:1.55;color:#334155;">${t}</p>`;
const table = (rows: unknown) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 12px;">${(Array.isArray(rows) ? rows : []).filter((r: any) => Array.isArray(r) && r[1]).slice(0, 16)
  .map((r: any) => `<tr><td style="padding:5px 12px 5px 0;color:#64748b;font-size:13px;vertical-align:top;white-space:nowrap;">${esc(r[0])}</td><td style="padding:5px 0;font-size:14px;color:#0f172a;">${esc(r[1])}</td></tr>`).join('')}</table>`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
    const resendKey = Deno.env.get('RESEND_API_KEY');
    const from = Deno.env.get('NOTIFY_FROM') || 'Dream Flight RPA Planner <planner@wakingdreamfpv.com>';
    const appUrl = Deno.env.get('APP_URL') || 'https://planner.wakingdreamfpv.com/';
    const body = await req.json().catch(() => ({}));
    const event = String(body.event || ''), token = String(body.token || '');
    if (!/^[a-f0-9]{40,80}$/i.test(token)) return json({ error: 'No link' }, 400);
    const { data: r } = await admin.from('sign_requests').select('*').eq('token_hash', await sha256(token)).maybeSingle();
    if (!r) return json({ error: 'Request not found' }, 404);
    if (!resendKey) return json({ ok: true, sent: 0, message: 'Email not set up (RESEND_API_KEY missing)' });

    if (event === 'send') {
      const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: who } = auth ? await admin.auth.getUser(auth) : { data: null };
      if (!who?.user || who.user.id !== r.created_by) return json({ error: 'Only the sender can email this' }, 403);
      // claim it, so it's emailed once
      const { data: claimed } = await admin.from('sign_requests').update({ emailed_at: new Date().toISOString() }).eq('id', r.id).is('emailed_at', null).select('id');
      if (!claimed || !claimed.length) return json({ ok: true, sent: 0, message: 'Already emailed' });
      const attachments: any[] = [];
      if (r.pdf_path) {
        const { data: f } = await admin.storage.from('plan-pdfs').download(r.pdf_path);
        if (f) attachments.push({ filename: fileSafe(r.title) + '.pdf', content: b64(new Uint8Array(await f.arrayBuffer())) });
      }
      const changes: string[] = Array.isArray(r.changes) ? r.changes.map((x: unknown) => String(x)).slice(0, 20) : [];
      const resign = changes.length > 0, first = String(r.name || '').split(' ')[0];
      const what = r.role === 'observer' ? 'sign on as the EVLOS observer' : 'sign the flight plan as ' + ROLE[r.role];
      const subject = resign ? `Plan changed: accept and re-sign ${r.title || 'the flight plan'}` : `Please ${r.role === 'observer' ? 'sign on for' : 'sign'}: ${r.title || 'the flight plan'}`;
      const html = page(resign ? 'Changes to a plan you signed' : 'Flight plan to sign',
        P(`Hi ${esc(first)},`) +
        P(resign ? `<b>${esc(r.created_by_name)}</b> has changed <b>${esc(r.title)}</b> since you signed it, so your signature was taken off. Please check the changes and ${esc(what)} again.`
          : `<b>${esc(r.created_by_name)}</b> has asked you to ${esc(what)} for <b>${esc(r.title)}</b>.`) +
        (resign ? `<div style="margin:4px 0 12px;padding:10px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fcd34d;"><div style="font-size:12px;font-weight:700;color:#92400e;text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px;">What changed</div><ul style="margin:0 0 0 18px;padding:0;font-size:14px;color:#1f2937;">${changes.map((c) => `<li style="margin:0 0 4px;">${esc(c)}</li>`).join('')}</ul></div>` : '') +
        (r.note ? P('Note: ' + esc(r.note)) : '') + table(r.summary) +
        P(attachments.length ? 'The full plan is attached as a PDF.' : 'The full plan is in the planner.'),
        resign ? 'Accept changes and re-sign' : r.role === 'observer' ? 'Open and sign on' : 'Open and sign', appUrl + '#sign=' + token,
        'No login needed. The button opens a page with the summary and one button to sign. The link works once, for 7 days, and only for this version of the plan.');
      const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [r.email], subject, html, attachments }) });
      if (!res.ok) { await admin.from('sign_requests').update({ emailed_at: null }).eq('id', r.id); return json({ ok: false, error: 'Email failed: ' + (await res.text()).slice(0, 200) }, 502); }
      return json({ ok: true, sent: 1, attached: attachments.length });
    }

    if (event === 'signed') {
      if (!r.signed_at || Date.now() - new Date(r.signed_at).getTime() > 60 * 60 * 1000) return json({ ok: true, sent: 0 });
      const { data: claimed } = await admin.from('sign_requests').update({ signed_emailed_at: new Date().toISOString() }).eq('id', r.id).is('signed_emailed_at', null).select('id');
      if (!claimed || !claimed.length) return json({ ok: true, sent: 0 });
      const { data: sender } = r.created_by ? await admin.from('profiles').select('email').eq('id', r.created_by).maybeSingle() : { data: null };
      const { data: crps } = await admin.from('profiles').select('email').eq('role', 'crp').eq('active', true);
      const to = [...new Set([sender?.email, ...(crps || []).map((c: any) => c.email)].filter(Boolean).map((e) => String(e).toLowerCase()))].filter((e) => e !== String(r.email).toLowerCase());
      if (!to.length) return json({ ok: true, sent: 0 });
      const subject = r.role === 'observer' ? `${r.name} signed on as observer by email: ${r.title || ''}` : `${r.name} signed ${r.title || 'the plan'} as ${r.role === 'crp' ? 'CRP' : 'RPIC'} by email`;
      const html = page('Signed by email',
        P(`<b>${esc(r.name)}</b> (${esc(r.email)}) ${r.role === 'observer' ? 'signed on as the EVLOS observer for' : 'signed the flight plan as ' + esc(ROLE[r.role]) + ' for'} <b>${esc(r.title)}</b>${(Array.isArray(r.changes) && r.changes.length) ? ', accepting the changes' : ''}.`) +
        P(`Signed ${esc(new Date(r.signed_at).toLocaleString('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }))} from the emailed link.`) +
        P(r.role === 'observer' ? 'It shows on the job straight away.' : 'Open the job in the planner: the signature is added when the job opens (if the plan hasn\'t changed since it was sent). Then save the job.'),
        'Open the planner', appUrl, '');
      const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, subject, html }) });
      if (!res.ok) { await admin.from('sign_requests').update({ signed_emailed_at: null }).eq('id', r.id); return json({ ok: false, error: 'Email failed' }, 502); }
      return json({ ok: true, sent: to.length });
    }
    return json({ error: 'Unknown event' }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e).slice(0, 200) }, 500);
  }
});

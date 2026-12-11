# v7.85: re-sign after changes (pop-up with what changed + one button), emailing the plan with the PDF for signing,
# the no-login sign page (#sign=<token>), and signatures from the email added to the plan when the job opens.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
FP = "async()=>window.__wdFp.planFingerprint(window.__wdFpState())"
SEND = r"""window.__RPC = { create_sign_request: (a, T) => { (T.sign_requests = T.sign_requests || []).push({ id: 'sr' + T.sign_requests.length, ...a }); return { data: { id: 'sr' + (T.sign_requests.length - 1), token: 'f'.repeat(64) }, error: null }; } };
window.__INVOKE = (name, body) => name === 'sign-request' ? { data: { ok: true, sent: 1, attached: 1 }, error: null } : null;"""
def calls(pg, k, v): return [c for c in pg.evaluate('window.__calls') if c.get(k) == v]
def load(pg, plan):
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-'+p.overview.uid,uid:p.overview.uid,title:'Sign test',status:'draft'},plan:p}}))", plan)
    pg.wait_for_timeout(2500)
base = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']
with sync_playwright() as p:
    b = p.chromium.launch()
    # ── 1. CRP amends a signed, approved plan; on Authorisation the pop-up shows what changed and re-signs in one step ──
    pg, errs, dl = ctx_for(b, 'crp', extra=SEND); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate("()=>{const st=window.__WD_SUPABASE_MOCK__.storage; const f=st.from; st.from=(bk)=>{const o=f(bk); return {...o, upload: async (path, blob, opt)=>{window.__calls.push({upload: bk, path, type: blob && blob.type, size: blob && blob.size, head: blob ? await blob.slice(0,5).text() : ''}); return {error:null};}}}}")
    plan = json.loads(json.dumps(base)); plan['overview']['uid'] = 'uid-sign'
    plan['approval'].update({'crpName': 'Michael Rubio', 'crpSigned': True, 'crpDate': '2026-12-01', 'rpSigned': True, 'rpDate': '2026-12-01', 'flightAuthApproved': True, 'approvedAt': '2026-12-01T09:00:00Z'})
    load(pg, plan)
    fp0 = pg.evaluate(FP)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(800)
    R.check('no pop-up while nothing was withdrawn', pg.locator('[data-resign]').count() == 0)
    pg.locator('[data-amend]:visible').first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-amend-reason]').type('Launch site moved'); pg.click('[data-amend-ok]'); pg.wait_for_timeout(700)
    ap = pg.evaluate("()=>window.__wdFpState().approval")
    R.check('amending keeps who signed, outside the signed plan', ap.get('prevSigned', {}).get('crp', {}).get('name') == 'Michael Rubio' and ap['prevSigned'].get('rp', {}).get('name') == 'Mark Taylor' and not ap.get('crpSigned'))
    R.check('the kept copy does not change the plan version', pg.evaluate(FP) == fp0)
    pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(600)
    loc = pg.locator('input[name=location]:visible').first; loc.fill('Suncorp Stadium, west gate'); pg.wait_for_timeout(500)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(1000)
    m = pg.locator('[data-resign]')
    R.check('previously signed pop-up shows on Authorisation', m.count() == 1 and 'Previously signed' in m.inner_text())
    R.check('pop-up lists what changed', 'Operation details' in pg.locator('[data-resign-changes]').inner_text() and 'location' in pg.locator('[data-resign-changes]').inner_text(), pg.locator('[data-resign-changes]').inner_text()[:200])
    R.check('CRP: one button to accept and re-sign', pg.locator('[data-resign-go=crp]').count() == 1 and pg.locator('[data-resign-go=rp]').count() == 0)
    R.check('offers to email the RPIC to re-sign', pg.locator('[data-resign-email=rp]').count() == 1 and 'Mark Taylor' in pg.locator('[data-resign-email=rp]').inner_text())
    pg.click('[data-resign-go=crp]'); pg.wait_for_timeout(600)
    ap = pg.evaluate("()=>window.__wdFpState().approval")
    R.check('re-signed as CRP in one step', ap.get('crpSigned') is True and (ap.get('crpSig') or {}).get('method') == 'click' and pg.locator('[data-resign]').count() == 0)
    # ── 2. email the RPIC: PDF made and attached, changes listed ──
    pg.click('[data-sendsign-open]'); pg.wait_for_timeout(500)
    R.check('send dialog lists the RPIC (CRP doesn\'t email themselves)', pg.locator('[data-sendsign-row=rpic]').count() == 1 and pg.locator('[data-sendsign-row=crp]').count() == 0)
    R.check('send dialog shows the changes', pg.locator('[data-sendsign-changes]').count() == 1)
    pg.fill('[data-sendsign-email=rpic]', 'mark@example.com'); pg.click('[data-sendsign-go]')
    pg.wait_for_selector('[data-sendsign-result]', timeout=90000); pg.wait_for_timeout(300)
    up = calls(pg, 'upload', 'plan-pdfs')
    R.check('a real PDF file is made and uploaded', up and up[-1]['type'] == 'application/pdf' and up[-1]['head'] == '%PDF-' and up[-1]['size'] > 20000 and up[-1]['path'].startswith('u-crp/'), up[-1:])
    cr = calls(pg, 'rpc', 'create_sign_request')
    a = cr[-1]['args'] if cr else {}
    R.check('sign request for the RPIC, this plan version, with the changes and the PDF', a.get('p_role') == 'rpic' and a.get('p_email') == 'mark@example.com' and a.get('p_fingerprint') == pg.evaluate(FP)
            and any('location' in c for c in a.get('p_changes') or []) and a.get('p_pdf_path') == up[-1]['path'] and 'Remote Pilot in Command' in (a.get('p_declaration') or ''), a)
    inv = [c for c in calls(pg, 'invoke', 'sign-request')]
    R.check('emailed through sign-request', inv and inv[-1]['body'].get('event') == 'send' and inv[-1]['body'].get('token') == 'f' * 64)
    R.check('result says emailed with the PDF', 'emailed with the PDF' in pg.inner_text('[data-sendsign-result]'))
    pg.click('[data-sendsign-result] button:has-text("Done")'); pg.wait_for_timeout(300)
    # ── 3. the RPIC signs from the email: the signature lands on the plan when the job is open ──
    fp = pg.evaluate(FP)
    pg.evaluate("(fp)=>{window.__T.sign_requests=[{id:'sr9',plan_uid:'uid-sign',role:'rpic',name:'Mark Taylor',email:'mark@example.com',fingerprint:fp,signed_at:new Date().toISOString(),signature:{method:'email',email:'mark@example.com',typed:'Mark Taylor'},applied_at:null}]; window.dispatchEvent(new Event('focus'))}", fp)
    pg.wait_for_timeout(2500)
    ap = pg.evaluate("()=>window.__wdFpState().approval")
    R.check('email signature added as RPIC', ap.get('rpSigned') is True and (ap.get('rpSig') or {}).get('method') == 'email', {k: ap.get(k) for k in ['rpSigned', 'rpSig']})
    R.check('shown as signed by email', pg.locator('[data-sig-email]').count() >= 1)
    R.check('plan version unchanged by adding it', pg.evaluate(FP) == fp)
    # an old-version signature is not added
    pg.evaluate("()=>{window.__T.sign_requests=[{id:'sr10',plan_uid:'uid-sign',role:'crp',name:'Other CRP',email:'x@example.com',fingerprint:'sha256:old',signed_at:new Date().toISOString(),signature:{method:'email'},applied_at:null}]; window.dispatchEvent(new Event('focus'))}")
    pg.wait_for_timeout(2500)
    R.check('a signature for an older version is not added (and you are told)', pg.evaluate("()=>window.__wdFpState().approval.crpName") == 'Michael Rubio' and pg.locator('[data-oldsig]').count() == 1 and 'earlier version' in pg.inner_text('[data-oldsig]'))  # v8.4: a pop-up now, not an alert
    pg.click('[data-oldsig-dismiss]'); pg.wait_for_timeout(300)
    R.check('no page errors (CRP)', not errs, errs[:3])
    pg.context.close()
    # ── 4. the sign page from the email (no login) ──
    OPEN = r"""window.__RPC = { sign_request_open: () => ({ data: { role: 'rpic', name: 'Mark Taylor', title: 'Acme Concert', from: 'Michael Rubio', company: 'Waking Dream FPV', summary: [['Location', 'Suncorp Stadium, west gate'], ['Date(s)', '07/12/2026']], changes: ['Operation details (location)'], declaration: 'I accept the role of Remote Pilot in Command.', pdf: true }, error: null }),
      sign_request_sign: () => ({ data: { ok: true, signed_at: new Date().toISOString() }, error: null }) };"""
    pg, errs, dl = ctx_for(b, 'anon', {}, extra=OPEN)
    pg.goto(URL + '#sign=' + 'f' * 64); pg.wait_for_timeout(3500)
    R.check('sign page opens without a login', pg.locator('[data-sign-app]').count() == 1 and pg.locator('[data-testid=account-chip]').count() == 0)
    R.check('shows the changes, summary and declaration', pg.locator('[data-sign-changes]').count() == 1 and 'west gate' in pg.inner_text('[data-sign-summary]') and pg.locator('[data-sign-declaration]').count() == 1)
    R.check('one button: Accept changes and sign', pg.locator('[data-sign-go]').count() == 1 and 'Accept changes and sign' in pg.inner_text('[data-sign-go]'))
    R.check('nothing is signed just by opening the link', not calls(pg, 'rpc', 'sign_request_sign'))
    pg.click('[data-sign-go]'); pg.wait_for_timeout(800)
    R.check('signed with one click', len(calls(pg, 'rpc', 'sign_request_sign')) == 1 and pg.locator('[data-sign-done]').count() == 1)
    R.check('the sender is told', any((c.get('body') or {}).get('event') == 'signed' for c in calls(pg, 'invoke', 'sign-request')))
    R.check('no page errors (sign page)', not errs, errs[:3])
    pg.context.close()
    # ── 5. a pilot can email the plan to the CRP ──
    pg, errs, dl = ctx_for(b, 'pilot', extra=SEND); pg.goto(URL); pg.wait_for_timeout(5000)
    plan2 = json.loads(json.dumps(base)); plan2['overview']['uid'] = 'uid-pilot'; plan2['approval']['rpName'] = 'Test Pilot'
    load(pg, plan2); pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(800)
    pg.click('[data-sendsign-open]'); pg.wait_for_timeout(500)
    R.check('pilot: CRP offered (blank email = the company CRP), RPIC is themselves so not listed', pg.locator('[data-sendsign-row=crp]').count() == 1 and pg.locator('[data-sendsign-row=rpic]').count() == 0)
    pg.click('[data-sendsign-attach]'); pg.click('[data-sendsign-go]'); pg.wait_for_selector('[data-sendsign-result]', timeout=30000)
    a = calls(pg, 'rpc', 'create_sign_request')[-1]['args']
    R.check('pilot: request to the CRP without a PDF when untucked', a.get('p_role') == 'crp' and a.get('p_email') is None and a.get('p_pdf_path') is None and 'Chief Remote Pilot' in (a.get('p_declaration') or ''), a)
    R.check('no page errors (pilot)', not errs, errs[:3])
    b.close()
R.done()

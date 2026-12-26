# v8.21: a pilot's own plan, emailed to the CRP to sign, shows on the CRP's Home and opens as a job: with the pilot's signature,
# the CRP's signature if they signed from the email, and approved when nothing is missing. The pilot's copy can't sign for the CRP.
import sys, os, json, datetime; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
base = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']
now = datetime.datetime.now(datetime.timezone.utc); iso = lambda **k: (now - datetime.timedelta(**k)).strftime('%Y-%m-%dT%H:%M:%S.000Z')
FP = "(p)=>window.__wdFp.planFingerprint(p)"
SEND = r"""window.__RPC = { create_sign_request: (a, T) => { (T.sign_requests = T.sign_requests || []).push({ id: 'sr' + T.sign_requests.length, ...a }); return { data: { id: 'sr0', token: 'f'.repeat(64) }, error: null }; } };"""
CUR = [{'person_id': 'pp-p1', 'competency': c, 'check_date': '2026-06-01', 'due': '2099-01-01', 'status': 'current'} for c in
       ['induction', 'evlos', 'oonp', 'night'] + ['type:' + t for t in base['overview']['rpaTypes']]]
def plan_for(uid, **ap):
    p = json.loads(json.dumps(base)); p['overview'].update({'uid': uid, 'identifier': 'OP-2026-8742', 'rpic': 'Test Pilot', 'operationName': 'Day dance', 'clientName': 'Jack Clemes'})
    for k in ['evlosObserver', 'nvlosObserver', 'bvlosObserver']: p['jsa'][k] = ''
    p['overview']['supportPersonnel'] = ''
    p['approval'].update({'rpName': 'Test Pilot', 'rpSigned': True, 'rpDate': '2026-12-26', 'rpSig': {'method': 'click', 'at': iso(minutes=30)}, 'crpSigned': False, 'crpSig': None, 'flightAuthApproved': False, **ap})
    if 'log' in p: p['log'].update({'crewRP': 'Test Pilot', 'crewObserver': '', 'crewSecondRP': ''})
    return p
def req(uid, fp, **k):
    return {'id': 'sr-' + uid, 'plan_uid': uid, 'role': 'crp', 'name': 'Chief Remote Pilot', 'fingerprint': fp, 'title': 'Jack Clemes — Day dance', 'created_by': 'u-p1', 'created_by_name': 'Test Pilot',
            'created_at': iso(minutes=20), 'signed_at': None, 'signature': None, 'revoked': False, 'applied_at': None, **k}
def snap(uid, fp, plan, by='u-p1'): return {'plan_uid': uid, 'fingerprint': fp, 'plan': plan, 'created_by': by}
ST = "()=>{const s=window.__wdFpState();return {uid:s.overview.uid,id:s.overview.identifier,ap:s.approval}}"
def home(pg): pg.evaluate("()=>window.dispatchEvent(new Event('wd-cloud-refresh'))"); pg.wait_for_timeout(1200); pg.evaluate(JS_INC, 'Home'); pg.wait_for_timeout(700)
HRS = [{'person_id': 'pp-p1', 'rpa_type': t, 'flights': 60, 'seconds': 40 * 3600} for t in base['overview']['rpaTypes']]
def crp(b, seed, cur=True):
    seed = {**seed, 'pilot_hours': HRS if cur else []}
    pg, errs, dl = ctx_for(b, 'crp', seed, start='home', extra="window.__RPC={crew_currency:()=>({data:%s,error:null})};" % json.dumps(CUR if cur else [])); pg.goto(URL); pg.wait_for_timeout(5500); return pg, errs, dl
with sync_playwright() as p:
    b = p.chromium.launch()
    # ── 1. the pilot emails their own plan: the whole plan is kept with the request ──
    pg, errs, dl = ctx_for(b, 'pilot', extra=SEND); pg.goto(URL); pg.wait_for_timeout(5000)
    pl = plan_for('uid-own')
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'x',uid:p.overview.uid,title:'Own',status:'draft'},plan:p}}))", pl); pg.wait_for_timeout(2500)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(800); pg.click('[data-sendsign-open]'); pg.wait_for_timeout(500)
    pg.click('[data-sendsign-attach]'); pg.click('[data-sendsign-go]'); pg.wait_for_selector('[data-sendsign-result]', timeout=30000)
    sn = pg.evaluate("()=>window.__T.plan_snapshots"); full = [x for x in sn if x['fingerprint'].endswith('#full')]
    R.check('sending keeps the whole plan, checklist and log included', len(sn) == 2 and full and full[0]['plan'].get('checklist') and full[0]['plan'].get('log') and 'siteAttachments' not in full[0]['plan'], [list(x['plan']) for x in sn])
    R.check('the pilot is told it shows on the CRP\'s Home', "CRP's Home" in pg.inner_text('[data-sendsign-result]'))
    full = full[0]['plan']; fp = pg.evaluate(FP, full)
    R.check('no page errors (pilot)', not errs, errs[:3]); pg.context.close()
    # ── 2. signed from the email already: one press adds it with both signatures, approved ──
    sig = {'signed_at': iso(minutes=15), 'signature': {'method': 'email', 'typed': 'Chief', 'email': 'mike@wakingdreamfpv.com'}}
    pg, errs, dl = crp(b, {'sign_requests': [req('uid-own', fp, **sig)], 'plan_snapshots': [snap('uid-own', fp + '#full', full)]}); home(pg)
    row = pg.locator('[data-priority=plan-request]')
    R.check('Home shows the signed plan waiting to be added', row.count() == 1 and "You signed Test Pilot's plan" in row.inner_text(), row.count())
    row.locator('[data-priority-go]').click(); pg.wait_for_timeout(7000)
    s = pg.evaluate(ST); note = pg.locator('[data-job-note]').inner_text() if pg.locator('[data-job-note]').count() else ''
    R.check('it opens with both signatures', s['uid'] == 'uid-own' and s['ap'].get('rpSigned') and s['ap'].get('crpSigned') and s['ap']['crpSig']['method'] == 'email' and s['ap']['crpSig']['at'] == sig['signed_at'] and s['ap']['crpName'] == 'Michael Rubio', s['ap'].get('crpSig'))
    R.check('approved for flight, and saved as approved', s['ap'].get('flightAuthApproved') and any(x['overview']['uid'] == 'uid-own' for x in get_db(pg)['savedPlans']), note)
    R.check('the plan is still the version that was signed', pg.evaluate("async()=>window.__wdFp.planFingerprint(window.__wdFpState())") == fp)
    pg.wait_for_timeout(2500); j = [x for x in pg.evaluate("()=>window.__T.jobs") if x['plan_uid'] == 'uid-own']; jc = pg.evaluate("()=>window.__T.job_crew")
    R.check('in the account as approved, with the pilot on it as RPIC', j and j[0]['status'] == 'approved' and any(x['person_id'] == 'pp-p1' and x['job_role'] == 'rpic' for x in jc), [j and j[0]['status'], jc])
    home(pg); R.check('no longer waiting on Home', pg.locator('[data-await=plan-request]').count() == 0)
    R.check('no page errors (signed)', not errs, errs[:3]); pg.context.close()
    # ── 3. signed, but the pilot has no sign-offs on record: signatures kept, not approved, says why ──
    pg, errs, dl = crp(b, {'sign_requests': [req('uid-own', fp, **sig)], 'plan_snapshots': [snap('uid-own', fp + '#full', full)]}, cur=False); home(pg)
    pg.click('[data-priority=plan-request] [data-priority-go]'); pg.wait_for_timeout(7000); s = pg.evaluate(ST); note = pg.inner_text('[data-job-note]')
    R.check('not approved while crew records are missing; both signatures kept', s['ap'].get('crpSigned') and s['ap'].get('rpSigned') and not s['ap'].get('flightAuthApproved') and "isn't approved yet" in note and 'Test Pilot' in note, note)
    pg.context.close()
    # ── 4. not signed yet, and the copy claims the CRP signed and approved: none of that is taken ──
    bad = json.loads(json.dumps(full)); bad['approval'].update({'crpSigned': True, 'crpName': 'Michael Rubio', 'crpSig': {'method': 'click', 'at': iso(minutes=1)}, 'flightAuthApproved': True, 'approvedAt': iso(minutes=1), 'rpOverride': {'reason': 'x'}})
    mine = plan_for('uid-mine', rpSigned=False); mine['overview'].update({'operationName': 'My other job'})
    seedj = {'id': 'j1', 'plan_uid': 'uid-mine', 'op_id': 'OP-2026-8742', 'title': 'My other job', 'status': 'draft', 'plan': {**mine, 'id': 'OP-2026-8742', 'title': 'My other job', 'savedAt': iso(hours=2)}, 'updated_at': iso(hours=2)}
    pg, errs, dl = crp(b, {'jobs': [seedj], 'sign_requests': [req('uid-own', fp), req('uid-old', 'sha256:x', revoked=True)], 'plan_snapshots': [snap('uid-own', fp + '#full', bad)]}); pg.wait_for_timeout(2500); home(pg)
    row = pg.locator('[data-priority=plan-request]')
    R.check('Home shows the plan waiting for approval (replaced requests don\'t show)', row.count() == 1 and 'sent you a plan to approve' in row.inner_text(), row.count())
    row.locator('[data-priority-go]').click(); pg.wait_for_timeout(4500); s = pg.evaluate(ST)
    R.check('a pilot\'s copy cannot sign or approve for the CRP', s['uid'] == 'uid-own' and not s['ap'].get('crpSigned') and not s['ap'].get('crpSig') and not s['ap'].get('flightAuthApproved') and not s['ap'].get('rpOverride') and s['ap'].get('rpSigned'), s['ap'])
    dr = get_db(pg)['draftPlans']
    R.check('saved in drafts beside another job with the same number', {x['overview']['uid'] for x in dr} >= {'uid-own', 'uid-mine'}, [(x['id'], x['overview']['uid']) for x in dr])
    home(pg); R.check('stays on Home until signed; both jobs are listed', pg.locator('[data-priority=plan-request]').count() == 1)
    n = len(dl); pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(600); pg.evaluate("()=>window.dispatchEvent(new Event('input'))")
    pg.evaluate(JS_INC, 'Save draft'); pg.wait_for_timeout(1500)
    R.check('saving doesn\'t ask to change its number', not any('already used' in m for m in dl[n:]) and pg.evaluate(ST)['id'] == 'OP-2026-8742', dl[n:])
    home(pg); pg.click('[data-priority=plan-request] [data-await-act2]'); pg.wait_for_timeout(800)
    R.check('Dismiss takes it off the list, the draft stays', pg.locator('[data-priority=plan-request]').count() == 0 and any(x['overview']['uid'] == 'uid-own' for x in get_db(pg)['draftPlans']))
    R.check('no page errors (unsigned)', not errs, errs[:3]); pg.context.close()
    # ── 5. a copy that isn't the version sent is refused; a missing copy is explained ──
    wrong = json.loads(json.dumps(full)); wrong['overview']['location'] = 'Somewhere else'
    pg, errs, dl = crp(b, {'sign_requests': [req('uid-own', fp, **sig)], 'plan_snapshots': [snap('uid-own', fp + '#full', wrong)]}); home(pg)
    pg.click('[data-priority=plan-request] [data-priority-go]'); pg.wait_for_timeout(2500)
    R.check('a copy that differs from the signed version is never opened', any("isn't in your account" in m for m in dl) and pg.evaluate(ST)['uid'] != 'uid-own', dl)
    pg.context.close()
    # ── 6. the pilot, afterwards: older emailed plans send the rest; their old copy points to the company job ──
    old = {**json.loads(json.dumps(full)), 'id': 'OP-2026-8742', 'title': 'Day dance', 'status': 'draft', 'savedAt': iso(minutes=40)}
    pg, errs, dl = ctx_for(b, 'pilot', {'sign_requests': [req('uid-own', fp)], 'plan_snapshots': []}); pg.goto(URL); pg.wait_for_timeout(5000)
    put = "(p)=>new Promise(async r=>{const all=await indexedDB.databases();const n=(all.find(d=>/crew/.test(d.name))||{}).name;const q=indexedDB.open(n);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=g.result?JSON.parse(g.result):{};d.draftPlans=[p];st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(n)}}})"
    pg.wait_for_timeout(2500); pg.evaluate(JS_INC, 'Save draft'); pg.wait_for_timeout(1500); pg.evaluate(put, old); pg.reload(); pg.wait_for_timeout(9000)
    sn = pg.evaluate("()=>(window.__T.plan_snapshots||[]).map(x=>x.fingerprint)")
    R.check('a plan emailed before this version sends its full copy by itself', sn == [fp + '#full'], sn)
    pg.evaluate("(p)=>{window.__T.jobs=[{id:'j9',plan_uid:'uid-own',op_id:'OP-2026-8742',title:'Day dance',status:'approved',plan:p,updated_at:new Date().toISOString()}];window.__T.job_crew=[{job_id:'j9',person_id:'pp-p1',job_role:'rpic'}];window.dispatchEvent(new Event('wd-cloud-refresh'))}", full)
    open_draft(pg); pg.wait_for_timeout(1000)
    R.check('the pilot\'s old copy points to the approved company job', pg.locator('[data-company-copy=j9]').count() == 1 and 'approved' in pg.inner_text('[data-company-copy=j9]'))
    if pg.locator('[data-company-copy-open]').count(): pg.click('[data-company-copy-open]'); pg.wait_for_timeout(2000)
    R.check('opening it switches to the company job', pg.locator('[data-company-copy]').count() == 0)
    R.check('no page errors (pilot after)', not errs, errs[:3])
    b.close()
R.done()

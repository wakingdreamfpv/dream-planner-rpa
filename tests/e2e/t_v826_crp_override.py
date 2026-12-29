# v8.26: the CRP can fix an approved plan and keep the approval, correct a completed record, approve with items outstanding,
# and close a job with no flights. Each takes a reason that stays with the job. Crew can't do any of it.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
AP = {'crpName': 'Michael Rubio', 'rpName': 'Test Pilot', 'crpSigned': True, 'rpSigned': True, 'crpDate': '2026-12-04', 'rpDate': '2026-12-04', 'flightAuthApproved': True, 'approvedAt': '2026-12-04T01:00:00.000Z'}
PLAN = {'overview': {'uid': 'uid-s', 'identifier': 'OP-2026-0801', 'operationName': 'Rolling Sets', 'location': 'Park', 'operationDate': '2026-12-05'}, 'approval': AP}
TO = """(k)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);
  const p=d.draftPlans[0]; d.draftPlans=[]; if(k==='completed') d.completedFlights=[{...p,id:'rec-1',status:'completed',savedAt:'2026-12-05T09:00:00.000Z',completedAt:'2026-12-06T01:00:00.000Z'}]; else d.savedPlans=[{...p,status:'approved',savedAt:'2026-12-04T01:00:00.000Z'}];
  st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
mine = lambda d, k: [p for p in (d.get(k) or []) if (p.get('overview') or {}).get('uid') == 'uid-s']
label = lambda pg: pg.inner_text('[data-head-save]').strip().lower()
JOB = {'jobs': [{'id': 'job-1', 'plan_uid': 'uid-s', 'op_id': 'OP-2026-0801', 'title': 'Rolling Sets', 'status': 'completed', 'plan': {**PLAN}, 'updated_at': '2026-12-06T01:00:00Z'}]}
def setup(b, kind, seed=None, extra=''):
    pg, errs, dl = ctx_for(b, 'crp', seed, extra=extra); pg.goto(URL); pg.wait_for_timeout(4000)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800); put_plan(pg, PLAN); pg.evaluate(TO, kind); pg.reload(); pg.wait_for_timeout(5000)
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(500)
    ok = pg.evaluate("""(k)=>{const r=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim()===(k==='completed'?'Review':'Load')||(k!=='completed'&&/^(open|load|resume)/i.test(b.innerText.trim())));const h=r.find(b=>{let e=b;for(let i=0;i<4&&e;i++)e=e.parentElement;return e&&e.innerText.includes('Rolling Sets')});if(h)h.click();return !!h}""", kind)
    pg.wait_for_timeout(2500); return pg, errs, dl, ok
name = lambda pg: pg.locator('[data-req-anchor="operationName"], input').first
SETLOC = """(v)=>{const i=[...document.querySelectorAll('input,textarea')].find(x=>x.value==='Park');if(!i)return false;const p=i.tagName==='TEXTAREA'?HTMLTextAreaElement:HTMLInputElement;Object.getOwnPropertyDescriptor(p.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));return true}"""
with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. approved plan: fix and keep the approval
    pg, errs, dl, ok = setup(b, 'approved'); R.check('approved job opened', ok and pg.locator('[data-lock-banner]:visible').count() == 1, label(pg))
    pg.locator('[data-amend]:visible').first.click(); pg.wait_for_timeout(300)
    R.check('both choices offered', pg.locator('[data-amend-ok]').count() == 1 and pg.locator('[data-amend-fix]').count() == 1)
    pg.click('[data-amend-fix]'); pg.wait_for_timeout(200); R.check('needs a reason', pg.locator('[data-amend-err]').count() == 1)
    pg.locator('[data-amend-reason]').fill('Wrong park name'); pg.click('[data-amend-fix]'); pg.wait_for_timeout(500)
    R.check('unlocked, still approved', pg.locator('[data-fix-banner=approved]:visible').count() == 1 and pg.locator('[data-locked="1"]').count() == 0 and 'save job' in label(pg), label(pg))
    R.check('field edited', pg.evaluate(SETLOC, 'North Park')); pg.wait_for_timeout(400); n = len(dl)
    pg.locator('[data-fix-save]:visible').first.click(); pg.wait_for_timeout(1500)
    sp = mine(get_db(pg), 'savedPlans'); a = sp[0]['approval'] if sp else {}; c = (a.get('crpCorrections') or [{}])[-1]
    R.check('saved approved with both signatures, no draft', len(sp) == 1 and sp[0]['overview']['location'] == 'North Park' and a.get('flightAuthApproved') and a.get('crpSigned') and a.get('rpSigned') and a.get('approvedAt') == AP['approvedAt'] and not mine(get_db(pg), 'draftPlans'), a)
    R.check('who, why and what changed are recorded', c.get('reason') == 'Wrong park name' and c.get('by') == 'Michael Rubio' and len(c.get('changed') or []) == 1 and 'ocation' in c['changed'][0], c)
    R.check('locked again', pg.locator('[data-lock-banner]:visible').count() == 1 and pg.locator('[data-fix-banner]').count() == 0)
    R.check('in the job history', any('approval kept: Wrong park name' in h.get('text', '') for h in sp[0].get('history', []) or []) or 'approval kept: Wrong park name' in json.dumps(mine(get_db(pg), 'savedPlans')), [h.get('text') for h in sp[0].get('history', [])])
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Save PDF') or pg.evaluate(JS_INC, 'PDF'); pg.wait_for_timeout(1500)
    pdf = ''.join(pg.evaluate('window.__pdfs') or [])
    if pdf: R.check('on the PDF', 'data-pdf-corrections' in pdf and 'Wrong park name' in pdf)
    # nothing changed: nothing recorded
    pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(400)
    pg.locator('[data-amend]:visible').first.click(); pg.wait_for_timeout(200); pg.locator('[data-amend-reason]').fill('Just looking'); pg.click('[data-amend-fix]'); pg.wait_for_timeout(300)
    pg.locator('[data-fix-save]:visible').first.click(); pg.wait_for_timeout(1300)
    R.check('a fix that changed nothing leaves no record', len(mine(get_db(pg), 'savedPlans')[0]['approval'].get('crpCorrections') or []) == 1)
    # stop without saving
    pg.locator('[data-amend]:visible').first.click(); pg.wait_for_timeout(200); pg.locator('[data-amend-reason]').fill('Oops'); pg.click('[data-amend-fix]'); pg.wait_for_timeout(300)
    pg.evaluate(SETLOC.replace("'Park'", "'North Park'"), 'Elsewhere'); pg.wait_for_timeout(300); pg.locator('[data-fix-cancel]:visible').first.click(); pg.wait_for_timeout(1500)
    R.check('stop without saving puts it back and locks it', pg.evaluate("[...document.querySelectorAll('input,textarea')].some(x=>x.value==='North Park')") and pg.locator('[data-lock-banner]:visible').count() == 1)
    R.check('no page errors (approved)', not errs, errs[:3])

    # 2. completed record, in the account: the original is kept first
    SNAP = "window.__RPC = { snapshot_job: (a) => window.__SNAPFAIL ? ({ data: null, error: { message: 'offline' } }) : ({ data: { version: 1 }, error: null }) };"
    pg, errs, dl, ok = setup(b, 'completed', JOB, SNAP); R.check('record opened, says it can be corrected', ok and pg.locator('[data-record-banner]:visible').count() == 1, dl[-3:])
    pg.locator('[data-record-correct]:visible').first.click(); pg.wait_for_timeout(300)
    R.check('record: only the correction is offered', pg.locator('[data-amend-mode=record]').count() == 1 and pg.locator('[data-amend-fix]').count() == 0)
    pg.locator('[data-amend-reason]').fill('Park renamed'); pg.click('[data-amend-ok]'); pg.wait_for_timeout(400)
    pg.evaluate(SETLOC, 'South Park'); pg.wait_for_timeout(300); pg.evaluate('window.__SNAPFAIL = true'); n = len(dl)
    pg.locator('[data-fix-save]:visible').first.click(); pg.wait_for_timeout(1000)
    R.check('not saved if the original can\'t be kept, and says so', any('Not saved yet' in m for m in dl[n:]) and mine(get_db(pg), 'completedFlights')[0]['overview']['location'] == 'Park' and pg.locator('[data-fix-banner=completed]:visible').count() == 1, dl[n:])
    pg.evaluate('window.__SNAPFAIL = false; window.__calls.length = 0'); pg.locator('[data-fix-save]:visible').first.click(); pg.wait_for_timeout(1500)
    cf = mine(get_db(pg), 'completedFlights')
    R.check('corrected in place: one record, same completion date', len(cf) == 1 and cf[0]['id'] == 'rec-1' and cf[0]['overview']['location'] == 'South Park' and cf[0]['completedAt'] == '2026-12-06T01:00:00.000Z' and cf[0].get('correctedAt'), [len(cf)])
    snaps = [c for c in pg.evaluate('window.__calls') if c.get('rpc') == 'snapshot_job']
    R.check('the original was kept first', snaps and 'before a correction: Park renamed' in snaps[0]['args']['p_reason'], snaps)
    pg.wait_for_timeout(3000)
    up = [(c['payload'][0] if isinstance(c['payload'], list) else c['payload']) for c in pg.evaluate('window.__calls') if c.get('t') == 'jobs' and c.get('op') in ('upsert', 'insert', 'update')]; up = [x for x in up if x and (x.get('plan') or {}).get('overview', {}).get('uid') == 'uid-s']
    R.check('the account gets the corrected record, still completed', up and up[-1]['plan']['overview']['location'] == 'South Park' and up[-1]['status'] == 'completed', len(up))
    R.check('never a draft copy', not mine(get_db(pg), 'draftPlans'))
    # typing in the log first, then saving, asks for the reason
    pg.locator('nav button', has_text='Flight log').first.click(); pg.wait_for_timeout(600)
    pg.locator('textarea[placeholder^="Nil omissions"]').first.fill('Gate was 4'); pg.wait_for_timeout(300); pg.click('[data-head-save]'); pg.wait_for_timeout(400)
    R.check('Save on a completed record asks why', pg.locator('[data-amend-mode=record]').count() == 1)
    pg.locator('[data-amend-reason]').fill('Gate number'); pg.click('[data-amend-ok]'); pg.wait_for_timeout(1800)
    cf = mine(get_db(pg), 'completedFlights')
    R.check('log change saved as a second correction', 'Gate was 4' in json.dumps(cf[0]['log']) and len(cf[0]['approval']['crpCorrections']) == 2 and cf[0]['approval']['crpCorrections'][1].get('changed'), cf[0]['approval'].get('crpCorrections'))
    pg.evaluate(JS_INC, 'Log Completed Flight'); pg.wait_for_timeout(700)
    R.check('completing it again never makes a second record', len(mine(get_db(pg), 'completedFlights')) == 1)
    R.check('no page errors (record)', not errs, errs[:3])

    # 3. approve with items outstanding, 4. close with no flights
    pg, errs, dl = ctx_for(b, 'crp', start='approval'); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.click('[data-approve-anyway]'); pg.wait_for_timeout(200)
    pg.fill('[data-approve-anyway-reason]', 'Checked with the RPIC by phone, dates to be added'); pg.check('[data-approve-anyway-declare]')
    R.check('approve anyway still needs the CRP signature', pg.locator('[data-approve-anyway-sign]').count() == 1 and pg.locator('[data-approve-anyway-go]').is_disabled())
    pg.click('[data-sign-crp]'); sign_dialog(pg); pg.wait_for_timeout(500)
    items = pg.locator('[data-approve-anyway-form] li').count(); R.check('lists what is outstanding', items >= 2, items)
    pg.click('[data-approve-anyway-go]'); pg.wait_for_timeout(800)
    R.check('approved', pg.get_attribute('[data-approve-toggle]', 'aria-checked') == 'true')
    pg.wait_for_timeout(3000); sp = get_db(pg).get('savedPlans') or []; a = sp[0]['approval'] if sp else {}
    R.check('reason kept on every item and the RPIC signature', a.get('rpOverride', {}).get('reason', '').startswith('Checked with') and a.get('reqOverrides') and all(v['crp'] and v['reason'].startswith('Checked with') and v['by']['name'] for v in a['reqOverrides'].values()) and not a.get('rpSigned'), a.get('reqOverrides'))
    n = len(dl); pg.evaluate("window.dispatchEvent(new Event('x'))"); pg.locator('nav button', has_text='Flight log').first.click(); pg.wait_for_timeout(500); pg.click('[data-log-complete]'); pg.wait_for_timeout(1000)
    R.check('a job with no flights can be closed, after asking', any('No flights have a duration' in m for m in dl[n:]) and len(get_db(pg).get('completedFlights') or []) == 1, dl[n:])
    R.check('no page errors (approve)', not errs, errs[:3])

    # a completed record that was never marked approved, with live sync on: auto-save mustn't end the correction
    keep = PLAN['approval']; PLAN['approval'] = {**AP, 'flightAuthApproved': False}
    HEADS = {**JOB, 'job_heads': [{'job_id': 'job-1', 'plan_uid': 'uid-s', 'rev': 1, 'status': 'completed', 'updated_at': '2026-12-06T01:00:00Z'}]}
    pg, errs, dl, ok = setup(b, 'completed', HEADS, SNAP); PLAN['approval'] = keep
    R.check('live sync is on', pg.evaluate("Object.keys(window.wdJobHeads || {}).length") == 1)
    pg.locator('[data-record-correct]:visible').first.click(); pg.wait_for_timeout(300); pg.locator('[data-amend-reason]').fill('Typo'); pg.click('[data-amend-ok]'); pg.wait_for_timeout(300)
    pg.evaluate(SETLOC, 'East Park'); pg.wait_for_timeout(4500)
    R.check('still correcting after the auto-save time', pg.locator('[data-fix-banner=completed]:visible').count() == 1 and mine(get_db(pg), 'completedFlights')[0]['overview']['location'] == 'Park')
    pg.locator('[data-fix-save]:visible').first.click(); pg.wait_for_timeout(1300)
    R.check('saved once Save is pressed, no draft made', mine(get_db(pg), 'completedFlights')[0]['overview']['location'] == 'East Park' and not mine(get_db(pg), 'draftPlans'))

    # 5. pilots get none of it
    pg, errs, dl = ctx_for(b, 'pilot', start='approval'); pg.goto(URL); pg.wait_for_timeout(5000)
    R.check('pilot: no override controls', pg.locator('[data-approve-anyway], [data-amend-fix], [data-record-correct]').count() == 0)
    b.close()
R.done()

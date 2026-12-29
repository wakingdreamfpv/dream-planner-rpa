# v8.23: Save on an approved job keeps one approved copy (with the flight log), never a second draft.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
PLAN = {'overview': {'uid': 'uid-s', 'identifier': 'OP-2026-0801', 'operationName': 'Rolling Sets', 'location': 'Park', 'operationDate': '2026-12-05'},
  'approval': {'crpName': 'Michael Rubio', 'rpName': 'Test Pilot', 'crpSigned': True, 'rpSigned': True, 'crpDate': '2026-12-04', 'rpDate': '2026-12-04', 'flightAuthApproved': True, 'approvedAt': '2026-12-04T01:00:00.000Z'}}
MOVE = """()=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);
  d.savedPlans=[{...d.draftPlans[0],status:'approved',savedAt:'2026-12-04T01:00:00.000Z'}];st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
mine = lambda d, k: [p for p in (d.get(k) or []) if (p.get('overview') or {}).get('uid') == 'uid-s']
label = lambda pg: pg.inner_text('[data-head-save]').strip().lower()
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4000)
    R.check('a new job says Save draft', 'save draft' in label(pg), label(pg))
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    # the situation in the report: an approved copy plus a newer leftover draft of the same job, draft open
    put_plan(pg, PLAN); pg.evaluate(MOVE); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg); pg.wait_for_timeout(800)
    R.check('set up: one approved copy and one leftover draft', len(mine(get_db(pg), 'savedPlans')) == 1 and len(mine(get_db(pg), 'draftPlans')) == 1)
    R.check('approved job says Save job', 'save job' in label(pg), label(pg))
    pg.locator('nav button', has_text='Flight log').first.click(); pg.wait_for_timeout(600)
    f = pg.locator('textarea[placeholder^="Nil omissions"]').first; f.fill('Wrong gate listed'); pg.wait_for_timeout(300)
    n = len(dl); pg.click('[data-head-save]'); pg.wait_for_timeout(1500)
    d = get_db(pg); sp = mine(d, 'savedPlans')
    R.check('one copy left, approved, no draft', len(sp) == 1 and sp[0]['status'] == 'approved' and not mine(d, 'draftPlans'), [len(sp), len(mine(d, 'draftPlans'))])
    R.check('the flight log is in it', 'Wrong gate listed' in json.dumps(sp[0]['log']))
    R.check('approval and both signatures kept', all(sp[0]['approval'].get(k) for k in ('flightAuthApproved', 'crpSigned', 'rpSigned')) and sp[0]['approval']['rpDate'] == '2026-12-04')
    R.check('message says it is still approved', any('still approved' in m for m in dl[n:]) and not any('Draft saved' in m for m in dl[n:]), dl[n:])
    R.check('stays on the flight log', f.is_visible() and f.input_value() == 'Wrong gate listed')
    pg.wait_for_timeout(2500)
    up = [c for c in pg.evaluate('window.__calls') if c.get('t') == 'jobs' and c.get('op') in ('upsert', 'insert', 'update') and 'status' in ((c['payload'][0] if isinstance(c['payload'], list) else c['payload']) or {})]
    st = [(c['payload'][0] if isinstance(c['payload'], list) else c['payload']) for c in up]; st = [x['status'] for x in st if x.get('plan_uid', 'uid-s') == 'uid-s']
    R.check('the account gets it as approved', st and st[-1] == 'approved', st)
    # amending puts it back to a draft, as before
    pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(500)
    pg.locator('[data-amend]:visible').first.click(); pg.wait_for_timeout(300)
    pg.locator('[data-amend-reason]').type('Moved launch'); pg.click('[data-amend-ok]'); pg.wait_for_timeout(700)
    R.check('after amending it says Save draft', 'save draft' in label(pg), label(pg))
    pg.click('[data-head-save]'); pg.wait_for_timeout(1200)
    R.check('an amended job is saved as a draft', len(mine(get_db(pg), 'draftPlans')) == 1)
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

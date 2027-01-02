# v8.6: Job history at the bottom of the job pages: what changed (grouped per person per 30 min), emails sent (log
# requests, sign requests, job packs, links), signatures and approval, crew log entries; kept in the plan and the account.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SET = """(o)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);Object.assign(d,o);st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
PLAN = {'id': 'OP-2026-0101', 'title': 'Gardens', 'savedAt': '2026-12-10T00:00:00.000Z', 'status': 'draft',
        'overview': {'uid': 'u1', 'identifier': 'OP-2026-0101', 'operationName': 'Gardens', 'location': 'Park', 'operationDate': '2026-12-20'}, 'approval': {}, 'jsa': {}, 'risks': []}
SEED = {'jobs': [{'id': 'j1', 'plan_uid': 'u1', 'op_id': 'OP-2026-0101', 'title': 'Gardens', 'status': 'draft', 'plan': PLAN}],
  'sign_requests': [{'id': 's1', 'job_id': 'j1', 'role': 'rpic', 'name': 'Dmitry Mishchenko', 'email': 'd@example.com', 'emailed_at': '2026-12-11T01:00:00Z', 'opened_at': '2026-12-11T02:00:00Z', 'signed_at': '2026-12-11T02:05:00Z'}],
  'job_packs': [{'job_id': 'j1', 'sent_at': '2026-12-12T23:00:00Z', 'sent_key': 'k', 'sent_to': [{'name': 'Ben Curseri', 'email': 'b@x.com'}, {'name': 'Joel Skerman'}]}],
  'job_signatures': [{'id': 'g1', 'job_id': 'j1', 'name': 'Joel Skerman', 'role': 'observer', 'kind': 'brief', 'via': 'email', 'signed_at': '2026-12-13T00:00:00Z'}],
  'job_flights': [{'id': 'f1', 'job_id': 'j1', 'created_at': '2026-12-13T05:00:00Z', 'flight': {'kind': 'log_complete'}, 'people': {'full_name': 'Ben Curseri'}}],
  'job_events': [{'id': 'e0', 'job_id': 'j1', 'kind': 'email', 'text': 'Emailed Ben to log in and sign as RPIC', 'who': 'Michael Rubio', 'at': '2026-12-09T00:00:00Z'}]}
OPEN = """()=>{const bs=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim().startsWith('Resume')&&b.offsetParent);
  const b=bs.find(b=>{let e=b;for(let i=0;i<6&&e;i++){e=e.parentElement;if(e&&e.innerText.includes('OP-2026-0101')&&!(e.innerText.match(/OP-\d{4}-\d{4}/g)||[]).some(x=>x!=='OP-2026-0101'))return true}return false});if(b)b.click();return !!b}"""
INV = "window.__INVOKE = (name, body) => name === 'notify' && body && body.event === 'log_request' ? { data: { sent: 2 }, error: null } : null;"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=INV); pg.set_viewport_size({'width': 1300, 'height': 1100}); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate(SET, {'draftPlans': [PLAN]}); pg.reload(); pg.wait_for_timeout(7000)
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(800)
    if pg.get_attribute('[data-dbfold="dbsec-drafts"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-drafts"]')
    pg.wait_for_timeout(500); R.check('job opened', pg.evaluate(OPEN)); pg.wait_for_timeout(800)
    if pg.locator('[data-auto-draft-discard]').count(): pg.click('[data-auto-draft-discard]'); pg.wait_for_timeout(1500)
    R.check('Job history at the bottom of the job page', pg.locator('[data-job-history]:visible').count() == 1)
    # a change, saved
    pg.fill('[name="location"]', 'City Botanic Gardens'); pg.wait_for_timeout(300)
    pg.evaluate("()=>[...document.querySelectorAll('button')].find(b=>b.innerText.trim().toLowerCase().startsWith('save draft')).click()"); pg.wait_for_timeout(1500)
    # ask crew for the post-flight log
    pg.evaluate("()=>window.dispatchEvent(new CustomEvent('wd-request-log',{detail:{uid:'u1',emails:['b@x.com','j@x.com'],note:'by Friday'}}))"); pg.wait_for_timeout(1500)
    pg.click('[data-job-history-toggle]'); pg.wait_for_timeout(2000)
    txt = pg.inner_text('[data-job-history-list]')
    R.check('the change is listed with what changed', 'Changed Operation details' in txt and 'location' in txt.lower(), txt[:500])
    R.check('the post-flight log request email is listed', 'Asked 2 crew to fill in the post-flight log' in txt and 'by Friday' in txt)
    R.check('...and saved to the account', any(c.get('t') == 'job_events' and c.get('op') == 'insert' and 'post-flight' in c['payload']['text'] for c in pg.evaluate('window.__calls')))
    R.check('emailed for signing, opened, signed by email', 'Emailed the plan (PDF + one-click sign link) to Dmitry Mishchenko (RPIC)' in txt and 'opened the signing link' in txt and 'signed by email' in txt)
    R.check('job pack email with who it went to', 'Job pack (PDF + summary) emailed to 2 crew: Ben Curseri, Joel Skerman' in txt)
    R.check('crew sign-on and log complete', 'Joel Skerman signed on to the job' in txt and 'Ben Curseri marked their flight log complete' in txt)
    R.check('earlier events from other devices', 'Emailed Ben to log in and sign as RPIC' in txt)
    R.check('newest first', txt.index('Asked 2 crew') < txt.index('Emailed Ben to log in'))
    pg.click('[data-job-history-filter=email]'); pg.wait_for_timeout(300)
    t2 = pg.inner_text('[data-job-history-list]')
    R.check('filter: emails only', 'Asked 2 crew' in t2 and 'Changed Operation' not in t2 and 'signed by email' not in t2)
    pg.click('[data-job-history-filter=sign]'); pg.wait_for_timeout(300)
    R.check('filter: signatures', 'signed by email' in pg.inner_text('[data-job-history-list]'))
    db = get_db(pg); pl = [x for x in db['draftPlans'] if x['overview']['uid'] == 'u1'][0]
    R.check('history kept in the saved plan', any('post-flight' in h['text'] for h in pl.get('history', [])) and any(h['kind'] == 'edit' for h in pl.get('history', [])))
    # two more edits within 30 minutes → one line
    vis = pg.evaluate("()=>[...document.querySelectorAll('input[name],textarea[name]')].filter(e=>e.offsetParent!==null&&!e.disabled&&(e.type==='text'||e.tagName==='TEXTAREA')).map(e=>e.name)")
    fld = 'location' if 'location' in vis else [v for v in vis if v not in ('operationName',)][0]
    pg.fill(f'[name="{fld}"]', 'Roma Street Parkland'); pg.wait_for_timeout(300)
    pg.evaluate("()=>[...document.querySelectorAll('button')].find(b=>b.innerText.trim().toLowerCase().startsWith('save draft')).click()"); pg.wait_for_timeout(1500)
    db = get_db(pg); pl = [x for x in db['draftPlans'] if x['overview']['uid'] == 'u1'][0]; ed = [h for h in pl['history'] if h['kind'] == 'edit']
    R.check('edits by the same person within 30 min are one line', len(ed) == 1 and 'location' in ed[0]['text'].lower(), ed)
    R.check('no page errors', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

# v8.22: Accept on a suggested edit always answers next to the button; a signature date is never a suggested edit.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
def plan(approved): return {'overview': {'uid': 'uid-1', 'identifier': 'OP-2026-0301', 'operationName': 'Carnival', 'operationDate': '2026-11-20', 'location': 'Park', 'startTime': '09:00'},
  'approval': {'rpName': 'Test Pilot', 'crpName': 'Michael Rubio', 'crpSigned': approved, 'rpSigned': approved, 'flightAuthApproved': approved, 'approvedAt': '2026-11-06T01:00:00.000Z' if approved else ''}}
def sug(i, path, label, to): return {'id': i, 'job_id': 'jobs-1', 'section': path.split('.')[0], 'body': 'x', 'kind': 'suggestion', 'suggestion': {'path': path, 'label': label, 'from': '', 'to': to}, 'status': 'open', 'author_name': 'Test Pilot', 'author_role': 'pilot', 'created_at': '2026-12-23T00:17:00Z'}
C = [sug('d1', 'approval.rpDate', 'Rp Date', '2026-12-22'), sug('s1', 'overview.startTime', 'Start time', '07:00')]
def open_job(b, approved):
    pg, errs, dl = ctx_for(b, 'crp', {'jobs': [{'id': 'jobs-1', 'plan_uid': 'uid-1', 'title': 'Carnival', 'status': 'draft', 'start_date': '2026-11-20'}], 'plan_comments': [dict(c) for c in C]})
    pg.goto(URL); pg.wait_for_timeout(4000); pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, plan(approved)); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg)
    pg.click('[data-job-comments]'); pg.wait_for_timeout(1000)
    return pg, errs, dl
with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. approved job: the reason shows under the button, and one button amends and accepts
    pg, errs, dl = open_job(b, True)
    pg.click('[data-accept=s1]'); pg.wait_for_timeout(500)
    box = pg.locator('[data-thread=s1] [data-accept-problem]')
    R.check('the reason shows in the suggestion itself', box.count() == 1 and 'approved' in box.inner_text() and 'approved again' in box.inner_text())
    R.check('nothing changed yet', pg.evaluate('window.__wdSignable().overview.startTime') == '09:00' and pg.evaluate("window.__T.plan_comments.find(c=>c.id==='s1').status") == 'open')
    if os.environ.get('SHOT'): pg.screenshot(path=os.environ['SHOT'])
    pg.click('[data-accept-fix=s1]'); pg.wait_for_timeout(400)
    R.check('it asks for an amendment reason', pg.locator('[data-testid=amend-dialog]').count() == 1)
    pg.click('[data-amend-cancel]'); pg.wait_for_timeout(300)
    R.check('cancel keeps it approved and the suggestion open', pg.evaluate("window.__T.plan_comments.find(c=>c.id==='s1').status") == 'open' and pg.locator('[data-locked="1"]').count() > 0)
    pg.click('[data-accept=s1]'); pg.wait_for_timeout(400); pg.click('[data-accept-fix=s1]'); pg.wait_for_timeout(300)
    pg.locator('[data-amend-reason]').type('Earlier start'); pg.click('[data-amend-ok]'); pg.wait_for_timeout(1200)
    R.check('amended and accepted in one go', pg.evaluate('window.__wdSignable().overview.startTime') == '07:00' and pg.evaluate("window.__T.plan_comments.find(c=>c.id==='s1').status") == 'accepted')
    R.check('the plan is unlocked, so it must be approved again', pg.locator('[data-locked="1"]').count() == 0)
    R.check('told to save', any('Save the job to keep it' in m for m in dl))
    # 2. a signature date: nothing to accept, only dismiss
    R.check('signature date has no Accept button and says why', pg.locator('[data-accept=d1]').count() == 0 and pg.locator('[data-sign-note=d1]').count() == 1)
    pg.click('[data-dismiss-sign=d1]'); pg.wait_for_timeout(500)
    R.check('Dismiss closes it', pg.evaluate("window.__T.plan_comments.find(c=>c.id==='d1').status") == 'resolved' and pg.locator('[data-thread=d1]').count() == 0)
    R.check('no page errors', not errs, errs[:3]); pg.context.close()
    # 3. dismissing on an approved job leaves the approval and the date alone
    pg, errs, dl = open_job(b, True)
    pg.click('[data-dismiss-sign=d1]'); pg.wait_for_timeout(500)
    R.check('approved job stays approved after Dismiss', pg.locator('[data-locked="1"]').count() > 0 and pg.locator('[data-testid=amend-dialog]').count() == 0)
    pg.context.close()
    # 4. a draft: Accept works straight away
    pg, errs, dl = open_job(b, False)
    pg.click('[data-accept=s1]'); pg.wait_for_timeout(600)
    R.check('draft: accepted at once', pg.evaluate('window.__wdSignable().overview.startTime') == '07:00' and pg.locator('[data-accept-problem]').count() == 0)
    pg.context.close()
    # 5. a pilot signing as RPIC: the signature goes, no suggested edit
    pl = plan(False); job = {'id': 'jobs-1', 'plan_uid': 'uid-1', 'title': 'Carnival', 'status': 'draft', 'start_date': '2026-11-20', 'plan': pl}
    pg, errs, dl = ctx_for(b, 'pilot', {'jobs': [job], 'plan_comments': []})
    pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-1',uid:'uid-1',title:'Carnival',status:'draft'},plan:p}}))", pl); pg.wait_for_timeout(2500)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(600)
    pg.locator('[data-sign-rp]:visible').first.click(); sign_dialog(pg); pg.wait_for_timeout(600)
    R.check('pilot signed (date filled in)', bool(pg.input_value('input[name=rpDate]')))
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(2500)
    R.check('signing sends no suggested edit', pg.evaluate("window.__T.plan_comments.length") == 0, pg.evaluate("window.__T.plan_comments"))
    R.check('no page errors (pilot)', not errs, errs[:3]); pg.context.close()
    b.close()
R.done()

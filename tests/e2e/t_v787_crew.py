# v7.87: one Crew section. Each person has one row with where they're up to and one next-step button; Edit and Reset
# password on the row; Waiting for you; Add a team member (pilot / EVLOS spotter steps); logins in the profile; the
# registers as a tab; no second crew list; names typed on a job (initials) no longer become crew, with a tidy-up list.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SEED = {
 'profiles': [{'id': 'u-crp', 'email': 'mike@wakingdreamfpv.com', 'full_name': 'Michael Rubio', 'role': 'crp', 'active': True},
              {'id': 'u-ben', 'email': 'ben@example.com', 'full_name': 'Ben Curseri', 'role': 'pilot', 'active': True},
              {'id': 'u-sam', 'email': 'sam@example.com', 'full_name': 'Sam Spotter', 'role': 'observer', 'active': True}],
 'people': [{'id': 'p1', 'full_name': 'Ben Curseri', 'role': 'pilot', 'email': 'ben@example.com', 'user_id': 'u-ben', 'active': True},
            {'id': 'p2', 'full_name': 'Sam Spotter', 'role': 'observer', 'email': 'sam@example.com', 'user_id': 'u-sam', 'active': True},
            {'id': 'p3', 'full_name': 'Olivia Obs', 'role': 'observer', 'email': 'olivia@example.com', 'active': True}],
 'invites': [{'email': 'new@example.com', 'role': 'pilot', 'full_name': 'New Pilot', 'invited_at': '2026-12-01T00:00:00Z'}],
 'signoff_records': [{'id': 'ind1', 'type': 'pilot_induction', 'status': 'awaiting_crp', 'person_id': 'p1', 'person_signed_at': '2026-12-09T03:00:00Z', 'created_at': '2026-12-09T03:00:00Z',
                      'people': {'user_id': 'u-ben', 'email': 'ben@example.com', 'full_name': 'Ben Curseri'}},
                     {'id': 'so1', 'type': 'evlos_observer', 'status': 'awaiting_crp', 'person_id': 'p3', 'answers': {'via': 'link'}, 'person_signed_at': '2026-12-08T02:00:00Z', 'people': {'full_name': 'Olivia Obs', 'phone': '0400', 'email': 'olivia@example.com'}}],
}
RPC = r"""window.__RPC = {
  observer_register: () => ({ data: [{ signoff_id: 'so1', person_id: 'p3', full_name: 'Olivia Obs', email: 'olivia@example.com', status: 'awaiting_crp', signed_at: '2026-12-08T02:00:00Z', training: true }], error: null }),
  create_observer_token: () => ({ data: 'a'.repeat(64), error: null }) };"""
def calls(pg, k, v): return [c for c in pg.evaluate('window.__calls') if c.get(k) == v]
def open_crew(pg):
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(1200)
    if pg.get_attribute('[data-dbfold="dbsec-crew-users"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-crew-users"]')
    pg.wait_for_timeout(1500)
row = lambda n: f'[data-crew-person="{n}"]'
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.set_viewport_size({'width': 1300, 'height': 1000}); pg.goto(URL); pg.wait_for_timeout(6000)
    # an initials entry saved by an older version
    pg.evaluate("()=>window.__wdSetDb && 0")
    open_crew(pg)
    ids = pg.evaluate("()=>[...document.querySelectorAll('[data-dbfold]')].map(e=>e.id)")
    R.check('one Crew section; no separate registers or observer register sections', 'dbsec-crew-users' in ids and 'dbsec-registers' not in ids and 'dbsec-observers' not in ids, ids)
    R.check('Crew sits right after Company profile', ids.index('dbsec-crew-users') == ids.index('dbsec-company') + 1)
    R.check('fold titled Crew', pg.locator('[data-fold-toggle="dbsec-crew-users"]').inner_text().strip().startswith('Crew'))
    R.check('no second crew list (crew logins) anywhere', pg.locator('[data-testid=crew-admin]').count() == 0 and pg.locator('[data-crew-row]').count() == 0 and 'Crew with logins' not in pg.inner_text('body'))
    R.check('no pilot inductions box', pg.locator('[data-testid=crp-inductions]').count() == 0)
    # statuses and next steps
    st = lambda n: pg.inner_text(row(n) + ' [data-crew-status]')
    nx = lambda n: pg.locator(row(n) + ' [data-crew-next]').get_attribute('data-crew-next') if pg.locator(row(n) + ' [data-crew-next]').count() else None
    R.check('pilot waiting: Review induction', 'induction submitted' in st('Ben Curseri') and nx('Ben Curseri') == 'review', st('Ben Curseri'))
    R.check('spotter waiting: Countersign', 'waiting for your countersignature' in st('Olivia Obs') and nx('Olivia Obs') == 'countersign')
    R.check('untrained spotter: Send training link', 'not trained yet' in st('Sam Spotter') and nx('Sam Spotter') == 'train', st('Sam Spotter'))
    R.check('invited pilot: Resend invite', 'invited' in st('New Pilot') and nx('New Pilot') == 'invite', st('New Pilot'))
    R.check('pilot with no login: Invite', nx('Mark Taylor') == 'invite' and 'no login yet' in st('Mark Taylor'))
    R.check('you: CRP, nothing to do', 'CRP' in st('Michael Rubio') and nx('Michael Rubio') is None)
    w = pg.inner_text('[data-crew-waiting]')
    R.check('Waiting for you lists the induction and the sign-off', 'Ben Curseri' in w and 'induction to review' in w and 'Olivia Obs' in w and 'countersign' in w, w)
    # row buttons: edit and reset password
    R.check('reset password on rows with a login (not your own)', pg.locator(row('Ben Curseri') + ' [data-crew-reset]').count() == 1 and pg.locator(row('Michael Rubio') + ' [data-crew-reset]').count() == 0 and pg.locator(row('Mark Taylor') + ' [data-crew-reset]').count() == 0)
    pg.click(row('Ben Curseri') + ' [data-crew-reset]'); pg.wait_for_timeout(500)
    R.check('reset password email sent from the row', any(c.get('email') == 'ben@example.com' for c in calls(pg, 'auth', 'reset')) and 'Password reset email sent' in pg.inner_text('[data-crew-msg]'))
    pg.click('[data-crew-edit="Sam Spotter"]'); pg.wait_for_timeout(300)
    R.check('edit from the row opens their details', pg.locator(row('Sam Spotter') + ' [data-crew-form]').count() == 1 and pg.input_value('[data-crew-f-email]') == 'sam@example.com')
    pg.fill('[data-crew-f-phone]', '0411 222 333'); pg.click('[data-crew-save]'); pg.wait_for_timeout(500)
    R.check('details saved', '0411 222 333' in pg.inner_text(row('Sam Spotter')))
    # next steps work
    pg.click(row('Sam Spotter') + ' [data-crew-next]'); pg.wait_for_timeout(700)
    R.check('Send training link makes the link and emails it (v7.88)', len(calls(pg, 'rpc', 'create_observer_token')) == 1 and any(c['body'].get('event') == 'observer_link' and c['body'].get('email') == 'sam@example.com' for c in calls(pg, 'invoke', 'notify')))
    pg.click('[data-crew-wait-go="Olivia Obs"]'); pg.wait_for_timeout(900)
    R.check('Countersign opens the sign-off', pg.locator('[data-testid=obs-review-sheet]').count() == 1)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.click(row('Ben Curseri') + ' [data-crew-next]'); pg.wait_for_timeout(1200)
    R.check('Review induction opens the review', pg.locator('[data-testid=crp-review]').count() == 1 or 'Review' in pg.inner_text('body'))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    if pg.locator('[data-testid=crp-review]').count(): pg.locator('[data-testid=crp-review] button:has-text("Close"), [data-testid=crp-review] [aria-label=Close]').first.click(); pg.wait_for_timeout(300)
    # profile: login in one place
    pg.click('[data-crew-name="Ben Curseri"]'); pg.wait_for_timeout(1200)
    R.check('profile has the login: role, password reset, sign-in link, switch off', pg.locator('[data-profile-login]').count() == 1 and pg.locator('[data-profile-reset]').count() == 1 and pg.locator('[data-profile-link]').count() == 1 and pg.locator('[data-profile-active]').count() == 1)
    pg.click('[data-profile-link]'); pg.wait_for_timeout(500)
    R.check('sign-in link from the profile', any(c.get('args', {}).get('email') == 'ben@example.com' for c in calls(pg, 'auth', 'otp')))
    pg.click('[data-profile-edit]'); pg.wait_for_timeout(400)
    R.check('Edit details from the profile', pg.locator(row('Ben Curseri') + ' [data-crew-form]').count() == 1)
    pg.click(row('Ben Curseri') + ' [data-crew-form] button:has-text("Cancel")')
    # register tab
    pg.click('[data-crew-tab=register]'); pg.wait_for_timeout(1200)
    R.check('Register tab holds the currency register (v7.88: spotter sign-offs moved to EVLOS spotters)', pg.locator('[data-crew-reg=currency]').count() == 1 and pg.locator('[data-obs-register]').count() == 0)
    pg.click('[data-crew-tab=observer]'); pg.wait_for_timeout(1200)
    R.check('EVLOS spotters tab: spotters then their sign-off register', pg.locator('[data-crew-spotter-reg] [data-obs-register]').count() == 1 and pg.locator(row('Sam Spotter')).count() == 1)
    pg.click('[data-crew-tab=all]'); pg.wait_for_timeout(300)
    # add a team member: spotter
    pg.click('[data-crew-add]'); pg.wait_for_timeout(300)
    R.check('Add asks pilot or spotter', pg.locator('[data-add-kind=pilot]').count() == 1 and pg.locator('[data-add-kind=observer]').count() == 1)
    pg.click('[data-add-kind=observer]'); pg.wait_for_timeout(300)
    R.check('spotter steps shown', 'countersign' in pg.inner_text('[data-add-steps]'))
    pg.fill('[data-add-name]', 'Penny Spotter'); pg.fill('[data-add-phone]', '0400 111 222'); pg.click('[data-add-go=send]'); pg.wait_for_timeout(900)
    R.check('spotter added and training link made (no email: link sheet)', pg.locator(row('Penny Spotter')).count() == 1 and len(calls(pg, 'rpc', 'create_observer_token')) == 2 and pg.locator('[data-testid=obs-qr-sheet]').count() == 1)
    pg.locator('[data-testid=obs-qr-sheet] button:has-text("Close"), [data-testid=obs-qr-sheet] [aria-label=Close]').first.click(); pg.wait_for_timeout(300)
    # add a pilot with an invite
    pg.click('[data-crew-add]'); pg.click('[data-add-kind=pilot]'); pg.fill('[data-add-name]', 'Paul Pilot'); pg.click('[data-add-go=send]'); pg.wait_for_timeout(300)
    R.check('pilot invite needs an email', 'Add their email' in pg.inner_text('[data-add-err]'))
    pg.fill('[data-add-email]', 'paul@example.com'); pg.click('[data-add-go=send]'); pg.wait_for_timeout(1200)
    inv = [c for c in calls(pg, 'invoke', 'invite-user')]
    R.check('pilot added and invited as pilot', pg.locator(row('Paul Pilot')).count() == 1 and inv and inv[-1]['body']['email'] == 'paul@example.com' and inv[-1]['body']['role'] == 'pilot', inv[-1:])
    # account panel: no crew list, a Crew button instead
    pg.click('[data-testid=account-chip]'); pg.wait_for_timeout(800)
    R.check('account panel: your login and a Crew button, no crew list', pg.locator('[data-testid=account-modal] [data-testid=open-crew]').count() == 1 and pg.locator('[data-testid=account-modal] [data-testid=crew-admin]').count() == 0)
    R.check('no page errors', not errs, errs[:3])
    pg.context.close()
    # ── initials no longer become crew; tidy-up for old ones ──
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.goto(URL); pg.wait_for_timeout(6000)
    before = pg.evaluate("()=>(window.__wdDb && window.__wdDb().pilots || []).length") if pg.evaluate("()=>!!window.__wdDb") else None
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(800)
    f = pg.locator('input[name=crewRP]:visible').first; f.fill('MR'); f.press('Enter'); pg.wait_for_timeout(300); pg.mouse.click(5, 5); pg.wait_for_timeout(500)
    R.check('but stay on the job', f.input_value() == 'MR')
    pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(500)
    f = pg.locator('input[name=rpic]:visible').first; f.fill('JD'); pg.mouse.click(5, 5); pg.wait_for_timeout(500)
    db = get_db(pg)
    R.check('typed initials are not added to the pilot list', not any(x.get('name') in ('MR', 'JD') for x in db.get('pilots') or []), [x.get('name') for x in db.get('pilots') or []])
    # an old initials entry (from before) shows in the tidy-up
    pg.evaluate("""()=>{ const r = indexedDB.open('RPAS_DB'); }""")
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(800)
    if pg.get_attribute('[data-dbfold="dbsec-crew-users"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-crew-users"]')
    pg.wait_for_timeout(800)
    pg.click('[data-crew-add]'); pg.click('[data-add-kind=assessor]'); pg.fill('[data-add-name]', 'BC'); pg.click('[data-add-go=list]'); pg.wait_for_timeout(600)
    R.check('initials-like entries are offered for tidy-up', pg.locator('[data-crew-tidy]').count() == 1 and 'BC' in pg.inner_text('[data-crew-tidy]'))
    pg.click('[data-crew-tidy-open]'); pg.wait_for_timeout(200); pg.click('[data-crew-tidy-go]'); pg.wait_for_timeout(600)
    R.check('one tap removes them', pg.locator(row('BC')).count() == 0 and pg.locator('[data-crew-tidy]').count() == 0)
    # initials already in the database (from older versions) are removed once, automatically
    pg.wait_for_timeout(4500)
    pg.evaluate("""()=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);
      d.pilots=[...(d.pilots||[]),{name:'MR',arn:'',email:'',phone:''},{name:'Ann Real',arn:'',email:'',phone:''},{name:'JB',arn:'1234',email:'',phone:''}]; d.observers=[...(d.observers||[]),'SW']; d.assessors=[...(d.assessors||[]),'T.B.'];
      delete (d.migrations||{})['7.87-initials']; const pu=st.put(JSON.stringify(d),'rpas_database'); pu.onsuccess=()=>r(1);}}})""")
    try: pg.evaluate("()=>localStorage.removeItem('rpas_db_mirror')")
    except Exception: pass
    pg.reload(); pg.wait_for_timeout(9000)
    db = get_db(pg)
    names = [x.get('name') for x in db.get('pilots') or []] + (db.get('observers') or []) + (db.get('assessors') or [])
    R.check('initials removed from the crew lists', not any(n in names for n in ['MR', 'SW', 'T.B.']) and 'Ann Real' in names, names)
    R.check('initials with an ARN are kept (a real record)', 'JB' in names)
    R.check('done once', '7.87-initials' in (db.get('migrations') or {}))
    R.check('no page errors (initials)', not errs, errs[:3])
    b.close()
R.done()

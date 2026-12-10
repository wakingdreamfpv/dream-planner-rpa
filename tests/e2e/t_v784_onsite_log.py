# v7.84: the advanced OONP "On-site Pre-flight Tasks" (site walk, security / pyro / artist safety briefs, test flights)
# moved from the Authorisation step to the Flight Log (Section 4, Part A). They're stored in the flight log
# (log.onsiteTasks), not the signed plan, so filling them in on site never changes the approved plan's fingerprint.
# Replaces t_v782_onsite_preflight.py.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
ITEMS = ['Site walk', 'Security safety brief', 'Pyro safety brief', 'Artist safety brief', 'Test flight in show RF conditions', 'Test flight in daylight']
FP = "async()=>window.__wdFp.planFingerprint(window.__wdFpState())"
SEC = '[data-oonp-onsite]'
def click_state(pg, item, lab):
    pg.locator('%s [data-oonp-item=%s] button:text-is("%s")' % (SEC, item, lab)).click(); pg.wait_for_timeout(250)
def load(pg, plan):
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-'+p.overview.uid,uid:p.overview.uid,title:'Onsite',status:'draft'},plan:p}}))", plan)
    pg.wait_for_timeout(2500)
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    base = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']
    plan = json.loads(json.dumps(base)); plan['oonpMode'] = True; plan['overview']['uid'] = 'uid-onsite'
    plan['oonpSections'] = ['speed', 'logistics', 'equipment', 'consent', 'pyro', 'preflight']  # saved before v7.82
    load(pg, plan)
    fp0 = pg.evaluate(FP)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(900)
    R.check('not on the Authorisation step any more', not pg.locator(SEC).is_visible() and 'On-site Pre-flight Tasks' not in pg.locator('body').inner_text())
    R.check('pre-flight event sign-offs still on Authorisation', 'Pre-Flight Event Sign-offs' in pg.locator('body').inner_text())
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(900)
    sec = pg.locator(SEC)
    R.check('section shows on the flight log', sec.count() == 1 and sec.locator('text=On-site Pre-flight Tasks').count() == 1)
    txt = sec.inner_text()
    R.check('all six default items listed', all(i in txt for i in ITEMS), txt[:300])
    R.check('sits just above the pre-flight checklist', pg.evaluate("()=>{const a=document.querySelector('[data-oonp-onsite]'), b=document.querySelector('[data-pfc]'); return !!(a&&b&&(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING))}"))
    R.check('starts all to do', '0 done · 0 not needed · 6 still to do' in txt)
    click_state(pg, 'onsiteSiteWalk', 'Done'); click_state(pg, 'onsitePyroBrief', 'Not needed')
    pg.locator('%s [data-oonp-note=onsiteSiteWalk]' % SEC).fill('Walked with venue ops, 3pm, Sam 0400 000 000'); pg.wait_for_timeout(300)
    lg = pg.evaluate("()=>window.__wdFpState().log") if pg.evaluate("()=>!!(window.__wdFpState().log)") else None
    st = pg.evaluate("()=>window.__wdFpState().oonp")
    R.check('nothing written to the signed OONP data', not any(k.startswith('onsite') for k in (st.get('checkboxes') or {})) and 'onsiteNotes' not in st, st.get('checkboxes'))
    R.check('summary counts', '1 done · 1 not needed · 4 still to do' in sec.inner_text())
    R.check('no note box on a not-needed item', sec.locator('[data-oonp-note=onsitePyroBrief]').count() == 0)
    R.check('plan fingerprint unchanged (not part of the signed plan)', pg.evaluate(FP) == fp0)
    # saved with the job's log
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(1500)
    db = get_db(pg); rec = [x for x in (db.get('savedPlans') or []) + (db.get('draftPlans') or []) if ((x.get('overview') or {}).get('uid') == 'uid-onsite')]
    ot = (rec[-1].get('log') or {}).get('onsiteTasks') if rec else None
    R.check('saved in the flight log', bool(ot) and ot['items'].get('onsiteSiteWalk') == 'yes' and ot['items'].get('onsitePyroBrief') == 'na' and ot['notes'].get('onsiteSiteWalk', '').startswith('Walked'), (list(db.keys())[:20], ot))
    # PDF: printed in Section 4 Part A, not in the OONP block
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Export PDF'); pg.wait_for_timeout(3000)
    pdf = (pg.evaluate('window.__pdfs') or [''])[-1]
    R.check('PDF lists the on-site tasks', 'ON-SITE PRE-FLIGHT TASKS' in pdf and all(i in pdf for i in ITEMS), len(pdf))
    R.check('PDF shows the note and not-needed', 'Walked with venue ops' in pdf and '(not needed)' in pdf)
    R.check('PDF prints them in the post-flight log section', pdf.find('ON-SITE PRE-FLIGHT TASKS') > pdf.find('<!--S:postflight-->') > 0)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # edit: add an item as needed
    sec.locator('button:has-text("Edit")').first.click(); pg.wait_for_timeout(200)
    sec.locator('input[placeholder="New checklist item…"]').fill('Crowd barrier check'); sec.locator('button:has-text("+ Add")').click(); pg.wait_for_timeout(300)
    sec.locator('button:has-text("Done")').first.click(); pg.wait_for_timeout(200)
    R.check('added item shows', 'Crowd barrier check' in sec.inner_text() and '5 still to do' in sec.inner_text(), sec.inner_text()[-200:])
    # a plan from v7.82–7.83 with answers in the OONP data: shown, and the first change copies them into the log
    old = json.loads(json.dumps(base)); old['oonpMode'] = True; old['overview']['uid'] = 'uid-onsite-old'
    old.setdefault('oonp', {}).setdefault('checkboxes', {}).update({'onsiteSecurityBrief': True, 'onsiteTestDaylight': 'na'}); old['oonp']['onsiteNotes'] = {'onsiteSecurityBrief': 'Briefed by Jo'}
    load(pg, old); fpo = pg.evaluate(FP)
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(900)
    t2 = sec.inner_text()
    R.check('older answers still shown', sec.locator('[data-oonp-item=onsiteSecurityBrief][data-oonp-state=yes]').count() == 1 and sec.locator('[data-oonp-item=onsiteTestDaylight][data-oonp-state=na]').count() == 1, t2[:200])
    R.check('older note shown', sec.locator('[data-oonp-note=onsiteSecurityBrief]').input_value() == 'Briefed by Jo')
    click_state(pg, 'onsiteSiteWalk', 'Done')
    st2 = pg.evaluate("()=>window.__wdFpState().oonp")
    R.check('older plan keeps its signed OONP data and fingerprint', st2['checkboxes'].get('onsiteSecurityBrief') is True and pg.evaluate(FP) == fpo)
    R.check('older answers carried across', sec.locator('[data-oonp-item=onsiteSecurityBrief][data-oonp-state=yes]').count() == 1 and sec.locator('[data-oonp-item=onsiteSiteWalk][data-oonp-state=yes]').count() == 1)
    # hidden in Manage Sections → not shown on the log
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700); pg.evaluate(JS_INC, 'Manage Sections'); pg.wait_for_timeout(400)
    row = pg.locator('div.p-2\\.5:has-text("On-site Pre-flight Tasks")')
    R.check('section manager lists it', row.count() == 1)
    row.locator('button').first.click(); pg.wait_for_timeout(300); pg.keyboard.press('Escape'); pg.mouse.click(5, 5); pg.wait_for_timeout(300)
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(600)
    R.check('hidden section not shown', pg.locator(SEC).inner_text().strip() == '')
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

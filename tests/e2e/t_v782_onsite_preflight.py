# v7.82: advanced OONP "On-site Pre-flight Tasks" section: site walk, security / pyro / artist safety briefs, test flights in
# show RF conditions and in daylight, each Done / Not needed with a short note; editable items; PDF; signed plans unchanged.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
ITEMS = ['Site walk', 'Security safety brief', 'Pyro safety brief', 'Artist safety brief', 'Test flight in show RF conditions', 'Test flight in daylight']
FP = "async()=>window.__wdFp.planFingerprint(window.__wdFpState())"
SEC = '[data-oonp-onsite]'
def click_state(pg, item, lab):
    pg.locator('%s [data-oonp-item=%s] button:text-is("%s")' % (SEC, item, lab)).click(); pg.wait_for_timeout(250)
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.on('dialog', lambda d: d.accept()); pg.goto(URL); pg.wait_for_timeout(4500)
    plan = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']; plan['oonpMode'] = True; plan['overview']['uid'] = 'uid-onsite'
    # a section list saved before v7.82 (no 'onsite') still shows the new section
    plan['oonpSections'] = ['speed', 'logistics', 'equipment', 'consent', 'pyro', 'preflight']
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-o',uid:'uid-onsite',title:'Onsite',status:'draft'},plan:p}}))", plan)
    pg.wait_for_timeout(2500)
    fp0 = pg.evaluate(FP); so = pg.evaluate("()=>window.__wdSignable().oonp")
    R.check('loading an older plan adds nothing to the signed OONP data', 'onsiteNotes' not in so and not any(k.startswith('onsite') for k in (so.get('checkboxes') or {})), list(so.keys()))
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(900)
    sec = pg.locator(SEC)
    R.check('section shows on the approval step', sec.locator('text=On-site Pre-flight Tasks').count() == 1)
    txt = sec.inner_text()
    R.check('all six default items listed', all(i in txt for i in ITEMS), txt[:300])
    R.check('section sits before the pre-flight sign-offs', pg.evaluate("()=>{const a=document.querySelector('[data-oonp-onsite]'), b=[...document.querySelectorAll('span')].find(s=>s.innerText==='Pre-Flight Event Sign-offs'); return !!(a&&b&&(a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING))}"))
    R.check('starts all to do', '0 done · 0 not needed · 6 still to do' in txt)
    click_state(pg, 'onsiteSiteWalk', 'Done'); click_state(pg, 'onsitePyroBrief', 'Not needed')
    pg.locator('%s [data-oonp-note=onsiteSiteWalk]' % SEC).fill('Walked with venue ops, 3pm, Sam 0400 000 000'); pg.wait_for_timeout(300)
    st = pg.evaluate("()=>window.__wdFpState().oonp")
    R.check('answers saved in the plan', st['checkboxes'].get('onsiteSiteWalk') is True and st['checkboxes'].get('onsitePyroBrief') == 'na', st.get('checkboxes'))
    R.check('note saved in the plan', (st.get('onsiteNotes') or {}).get('onsiteSiteWalk', '').startswith('Walked with venue ops'))
    R.check('summary counts not needed apart from missing', '1 done · 1 not needed · 4 still to do' in sec.inner_text())
    R.check('no note box on a not-needed item', sec.locator('[data-oonp-note=onsitePyroBrief]').count() == 0)
    R.check('plan fingerprint changes once something is filled in', pg.evaluate(FP) != fp0)
    # PDF
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Export PDF'); pg.wait_for_timeout(3000)
    pdf = (pg.evaluate('window.__pdfs') or [''])[-1]
    R.check('PDF lists the on-site tasks', 'ON-SITE PRE-FLIGHT TASKS' in pdf and all(i in pdf for i in ITEMS), len(pdf))
    R.check('PDF shows the note and not-needed', 'Walked with venue ops' in pdf and '(not needed)' in pdf)
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # clearing everything gives back the original fingerprint (no leftover empty fields)
    pg.locator('%s [data-oonp-note=onsiteSiteWalk]' % SEC).fill(''); pg.wait_for_timeout(200)
    click_state(pg, 'onsiteSiteWalk', 'Done'); click_state(pg, 'onsitePyroBrief', 'Not needed')
    R.check('cleared plan matches its old fingerprint', pg.evaluate(FP) == fp0)
    # edit: add an item as needed
    sec.locator('button:has-text("Edit")').first.click(); pg.wait_for_timeout(200)
    sec.locator('input[placeholder="New checklist item…"]').fill('Crowd barrier check'); sec.locator('button:has-text("+ Add")').click(); pg.wait_for_timeout(300)
    sec.locator('button:has-text("Done")').first.click(); pg.wait_for_timeout(200)
    R.check('added item shows', 'Crowd barrier check' in sec.inner_text() and '7 still to do' in sec.inner_text())
    R.check('added item saved in setup', any(i['label'] == 'Crowd barrier check' for i in (get_db(pg).get('oonpChecklists') or {}).get('onsite', [])))
    # section manager: listed, can hide, and hiding is remembered with the plan
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700); pg.evaluate(JS_INC, 'Manage Sections'); pg.wait_for_timeout(400)
    row = pg.locator('div.p-2\\.5:has-text("On-site Pre-flight Tasks")')
    R.check('section manager lists it', row.count() == 1)
    row.locator('button').first.click(); pg.wait_for_timeout(300); pg.keyboard.press('Escape')
    pg.mouse.click(5, 5); pg.wait_for_timeout(300)
    R.check('hidden section stays hidden', get_db(pg).get('oonpOnsiteOff') is True and 'onsite' not in get_db(pg).get('oonpSections'))
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(600)
    R.check('hidden section not shown', pg.locator(SEC).inner_text().strip() == '')
    R.check('hiding it does not touch the signed plan', pg.evaluate(FP) == fp0)
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

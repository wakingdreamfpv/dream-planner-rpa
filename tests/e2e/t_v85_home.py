# v8.5: Home: drag cards by the title bar (mouse/touch), move to top; Current jobs (upcoming, then recently worked on);
# compliance cards compact; CRP sign-offs (inductions, EVLOS spotters, RPIC signatures) in a banner at the top.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SET = """(o)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);Object.assign(d,o);st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
def plan(i, name, date, saved, appr=False):
    return {'id': 'OP-2026-09' + str(i), 'title': name, 'savedAt': saved, 'status': 'approved' if appr else 'draft',
            'overview': {'uid': 'h' + str(i), 'identifier': 'OP-2026-09' + str(i), 'operationName': name, 'operationDate': date, 'clientName': 'C' + str(i)}, 'approval': {'flightAuthApproved': appr}}
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {}); pg.set_viewport_size({'width': 1400, 'height': 1100}); pg.goto(URL); pg.wait_for_timeout(6000)
    pg.evaluate(SET, {'draftPlans': [plan(1, 'Beach shoot', '2027-01-20', '2026-12-01T00:00:00Z'), plan(2, 'Old idea', '', '2026-12-11T00:00:00Z'), plan(3, 'Expo', '2027-01-05', '2026-11-01T00:00:00Z')],
                      'savedPlans': [plan(4, 'Approved gig', '', '2026-12-10T00:00:00Z', True)]})
    pg.evaluate("()=>localStorage.setItem('wd_dash_v1', JSON.stringify({order:['todo','actions','nextjob'], hidden:{}, size:{todo:'l'}}))")
    pg.reload(); pg.wait_for_timeout(6000); pg.click('[data-nav-home]'); pg.wait_for_timeout(1500)
    order = pg.evaluate("()=>[...document.querySelectorAll('[data-widget]')].map(e=>e.dataset.widget)")
    R.check('old layout moved once to the new one: Current jobs up top, compliance lower', order.index('nextjob') < order.index('todo') and order.index('awaiting') < order.index('todo'), order)
    R.check('card renamed Current jobs', 'Current jobs' in pg.inner_text('[data-widget=nextjob] header'))
    up = pg.locator('[data-current-job=upcoming]').all_inner_texts(); rc = pg.locator('[data-current-job=recent]').all_inner_texts()
    R.check('upcoming first, soonest first', len(up) == 2 and 'Expo' in up[0] and 'Beach shoot' in up[1], up)
    R.check('then recently worked on, newest edit first (drafts and approved)', len(rc) >= 2 and 'Old idea' in rc[0] and 'Approved gig' in rc[1], rc)
    R.check('compliance to-do is half width now', 'xl:col-span-6' in pg.get_attribute('[data-widget=todo]', 'class'))
    # priority banner
    pg.evaluate("()=>{window.wdAwaitingCount=2; window.dispatchEvent(new Event('wd-awaiting'))}"); pg.wait_for_timeout(800)
    R.check('sign-offs in a banner at the top', pg.locator('[data-crp-priority] [data-priority=induction]').count() == 1 and 'Needs your sign-off' in pg.inner_text('[data-crp-priority]'))
    R.check('banner comes before the cards', pg.evaluate("()=>{const b=document.querySelector('[data-crp-priority]'), g=document.querySelector('[data-widget]'); return !!(b.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING)}"))
    R.check('not repeated in Awaiting action', 'induction' not in pg.inner_text('[data-widget=awaiting]').lower())
    # drag with the mouse
    pg.click('[data-dash-edit]'); pg.wait_for_timeout(400)
    pg.locator('[data-widget=weather]').scroll_into_view_if_needed(); pg.wait_for_timeout(300)
    src = pg.locator('[data-dash-handle=weather]').bounding_box(); dst = pg.locator('[data-widget=nextjob]').bounding_box()
    pg.mouse.move(src['x'] + 60, src['y'] + 15); pg.mouse.down();  pg.mouse.move(src['x'] + 80, src['y'] + 40, steps=4)
    pg.mouse.move(dst['x'] + 100, dst['y'] + 40, steps=10); pg.wait_for_timeout(200)
    R.check('drop target highlighted', 'ring-2' in pg.get_attribute('[data-widget=nextjob]', 'class'))
    pg.mouse.up(); pg.wait_for_timeout(500)
    order = pg.evaluate("()=>[...document.querySelectorAll('[data-widget]')].map(e=>e.dataset.widget)")
    R.check('dragging moved the card', order.index('weather') < order.index('nextjob'), order)
    saved = pg.evaluate("()=>JSON.parse(localStorage.getItem('wd_dash_v1')).order")
    R.check('and it is saved', saved.index('weather') < saved.index('nextjob'))
    pg.click('[data-dash-top=kp]'); pg.wait_for_timeout(300)
    R.check('move to top', pg.evaluate("()=>document.querySelector('[data-widget]').dataset.widget") == 'kp')
    R.check('no page errors', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

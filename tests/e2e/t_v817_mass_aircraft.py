# v8.17: set one aircraft for many flights at once (all, or ticked ones) in Log dump and in the Home bulk import;
# and Log dump says so when nobody is signed in (a pilot was only offered the starter list, whose one FPV drone is a 5").
import sys, os, json, tempfile; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
def edgetx(day, hh, v):
    rows = ['Date,Time,FM,Alt(m),GSpd(kmh),RxBt(V),GPS']; st = lambda s: '%s,%02d:%02d:%02d.000' % (day, hh, s // 60, s % 60)
    for s in range(0, 5): rows.append(st(s) + ',OK,0,0,%.1f,-27.46 153.01' % v)
    for s in range(5, 65): rows.append(st(s) + ',ACRO,2,10,%.1f,-27.46 153.01' % (v - (s - 5) * 0.01))
    for s in range(65, 70): rows.append(st(s) + ',OK,0,0,%.1f,-27.46 153.01' % (v - 1))
    return '\n'.join(rows) + '\n'
tmp = tempfile.mkdtemp(); FILES = []
for h in range(1, 6):
    f = os.path.join(tmp, 'ELRS-3s-2026-12-11-0%d0000.csv' % h); open(f, 'w').write(edgetx('2026-12-11', h, 11.6)); FILES.append(f)
PAVO, W22, Q5 = 'Pavo 20 Pro', '2.2" whoop', '5" FPV quad (6S)'
AIRCRAFT = [{'name': PAVO, 'cells': '3', 'radioModel': ''}, {'name': W22, 'cells': '3', 'radioModel': ''}, {'name': Q5, 'cells': '6', 'radioModel': ''}]
plan = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']
plan['overview'].update(uid='uid-m', rpaTypes=[Q5]); plan['approval'] = dict(plan.get('approval') or {}, approvedTypes=[Q5]); plan['log'] = dict(plan.get('log') or {}, rpaLogs={})
job = {'id': 'job-m', 'plan_uid': 'uid-m', 'op_id': 'OP-M', 'title': 'Mass job', 'status': 'approved', 'plan': plan}
def dump(pg, files):
    with pg.expect_file_chooser() as fc: pg.evaluate("document.querySelector('[data-partc-logs]').click()")
    fc.value.set_files(files); pg.wait_for_selector('[data-testid=log-dump]', timeout=15000); pg.wait_for_timeout(500)
VALS = "()=>[...document.querySelectorAll('[data-dump-row] select')].map(s=>s.value)"
with sync_playwright() as p:
    b = p.chromium.launch()
    # ── a signed-in pilot: the whole company fleet, even when the job lists only the 5" ──
    pg, errs, dl = ctx_for(b, 'pilot', {'jobs': [job], 'job_crew': [{'job_id': 'job-m', 'person_id': 'pp-p1', 'job_role': 'pilot'}],
                                         'shared_data': [{'area': 'company', 'data': {'name': 'Waking Dream FPV', 'aircraft': AIRCRAFT}}]}, 'home')
    pg.goto(URL); pg.wait_for_timeout(4000)
    pg.evaluate("window.dispatchEvent(new CustomEvent('wd-open-cloud-job',{detail:{id:'job-m'}}))"); pg.wait_for_timeout(4000)
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(1200)
    dump(pg, FILES)
    opts = pg.evaluate("[...document.querySelectorAll('[data-dump-row] select')][0].innerText")
    R.check('pilot can choose the Pavo and the 2.2" as well as the 5"', all(x in opts for x in (PAVO, W22, Q5)), opts)
    R.check('signed in: no sign-in note', pg.locator('[data-dump-signin]').count() == 0)
    pg.select_option('[data-mass-rpa]', PAVO); pg.wait_for_timeout(200)
    R.check('nothing ticked: sets all 5 flights', pg.evaluate(VALS) == [PAVO] * 5, pg.evaluate(VALS))
    t = pg.locator('[data-mass-tick]')
    t.nth(1).click(); t.nth(3).click(modifiers=['Shift']); pg.wait_for_timeout(200)
    R.check('shift-click ticks the run', [t.nth(i).is_checked() for i in range(5)] == [False, True, True, True, False])
    R.check('label counts the selected flights', '3 selected flights' in pg.inner_text('[data-mass-label]'), pg.inner_text('[data-mass-label]'))
    pg.select_option('[data-mass-rpa]', W22); pg.wait_for_timeout(200)
    R.check('only the ticked flights change', pg.evaluate(VALS) == [PAVO, W22, W22, W22, PAVO], pg.evaluate(VALS))
    R.check('ticks clear, ready for the next group', not any(t.nth(i).is_checked() for i in range(5)))
    pg.locator('[data-dump-row] td:first-child input').nth(0).uncheck()
    pg.select_option('[data-mass-rpa]', Q5); pg.wait_for_timeout(200)
    R.check('a flight not being added is left alone', pg.evaluate(VALS) == [PAVO] + [Q5] * 4, pg.evaluate(VALS))
    pg.click('[data-mass-all]'); R.check('Select all ticks the flights being added', [t.nth(i).is_checked() for i in range(5)] == [False] + [True] * 4)
    pg.select_option('[data-mass-rpa]', PAVO)
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.wait_for_timeout(300)
    box = pg.locator('[data-mass-rpa]').bounding_box()
    R.check('phone: the menu fits on screen', box and box['x'] >= 0 and box['x'] + box['width'] <= 390, box)
    pg.screenshot(path=os.path.join(tmp, 'phone.png')); pg.set_viewport_size({'width': 1400, 'height': 950}); pg.wait_for_timeout(200)
    pg.screenshot(path=os.path.join(tmp, 'desktop.png')); print('SHOTS', tmp)
    pg.click('[data-dump-apply]'); pg.wait_for_timeout(1200)
    R.check('import puts them on the chosen drone', any('4 flights imported' in m and PAVO + ': 4' in m for m in dl), dl[-1:])
    R.check('no page errors (pilot)', not errs, errs[:2]); pg.context.close()
    # ── not signed in: say so ──
    pg, errs, dl = ctx_for(b, None, None, 'preliminary')
    pg.goto(URL); pg.wait_for_timeout(5000); pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(1200)
    dump(pg, FILES[:1])
    R.check('not signed in: a clear note and a Sign in button', pg.locator('[data-dump-signin]').count() == 1 and "You're not signed in" in pg.inner_text('[data-dump-signin]'))
    R.check('one flight: no mass bar', pg.locator('[data-mass-pick]').count() == 0)
    R.check('no page errors (not signed in)', not errs, errs[:2]); pg.context.close()
    # ── Home bulk import ──
    pg, errs, dl = ctx_for(b, 'crp', {'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Test Co'}}, 'hash': 'h0'}]}, 'home', "localStorage.setItem('wd_setup_synced', JSON.stringify({hash:'h0'}));")
    pg.goto(URL); pg.wait_for_timeout(2500)
    pg.evaluate("""(d)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const x=Object.assign(g.result?JSON.parse(g.result):{},d);st.put(JSON.stringify(x),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})""",
        {'companyProfile': {'name': 'Test Co'}, 'fleet': {a['name']: {'weight': 0.2, 'cells': a['cells']} for a in AIRCRAFT}, 'draftPlans': [{'id': 'OP-9', 'title': 'Whoop day', 'savedAt': '2026-12-01T00:00:00Z', 'status': 'draft',
          'overview': {'uid': 'u-w', 'identifier': 'OP-9', 'operationName': 'Whoop day', 'operationDate': '2026-12-11', 'rpaTypes': [Q5]}, 'approval': {}, 'log': {'rpaLogs': {}}}]})
    pg.reload(); pg.wait_for_timeout(5000)
    with pg.expect_file_chooser() as fc: pg.click('[data-dash-bulk-logs]')
    fc.value.set_files(FILES); pg.wait_for_selector('[data-testid=bulk-logs]', timeout=15000); pg.wait_for_timeout(500)
    BV = "()=>[...document.querySelectorAll('[data-bulk-rpa]')].map(s=>s.value)"
    pg.select_option('[data-mass-rpa]', PAVO); pg.wait_for_timeout(200)
    R.check('Home import: sets every flight', pg.evaluate(BV) == [PAVO] * 5, pg.evaluate(BV))
    pg.locator('[data-mass-tick]').nth(0).check(); pg.locator('[data-mass-tick]').nth(2).check()
    pg.select_option('[data-mass-rpa]', W22); pg.wait_for_timeout(200)
    R.check('Home import: sets just the ticked flights', pg.evaluate(BV) == [W22, PAVO, W22, PAVO, PAVO], pg.evaluate(BV))
    pg.screenshot(path=os.path.join(tmp, 'home.png'))
    R.check('no page errors (Home import)', not errs, errs[:2]); pg.context.close(); b.close()
R.done()

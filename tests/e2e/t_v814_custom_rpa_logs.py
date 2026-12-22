# v8.14: a job whose aircraft was entered as "Custom" + a typed name (e.g. a 2.2" custom cinewhoop) didn't offer that
# aircraft in Log dump — "Custom" was dropped and the typed name ignored, so a crew pilot only saw the rest of the fleet.
import sys, os, json, tempfile; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
def edgetx(day, hh, mm, v):
    rows = ['Date,Time,FM,Alt(m),GSpd(kmh),RxBt(V),GPS']
    st = lambda s: '%s,%02d:%02d:%02d.000' % (day, hh, mm + s // 60, s % 60)
    for s in range(0, 5): rows.append(st(s) + ',OK,12,0,%.1f,-37.81 144.96' % v)
    for s in range(5, 95): rows.append(st(s) + ',ACRO,%d,%d,%.1f,-37.81 144.96' % (12 + min(30, s - 5), 20 if s > 8 else 0, v - (s - 5) * 0.01))
    for s in range(95, 100): rows.append(st(s) + ',OK,12,0,%.1f,-37.81 144.96' % (v - 1))
    return '\n'.join(rows) + '\n'
tmp = tempfile.mkdtemp()
F1 = os.path.join(tmp, 'ELRS-3s-2026-12-11-194006.csv'); open(F1, 'w').write(edgetx('2026-12-11', 19, 40, 11.6))
CUSTOM = '2.2" Custom Cinewhoop'
AIRCRAFT = [{'name': '5" FPV quad (6S)', 'cells': '6', 'radioModel': ''}]
smp = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))
plan = smp['plan']; plan['overview']['uid'] = 'uid-m'; plan['overview']['rpaTypes'] = ['Custom']; plan['overview']['customRpaType'] = CUSTOM
plan['approval'] = dict(plan.get('approval') or {}, approvedTypes=['Custom'])
plan['log'] = dict(plan.get('log') or {}, rpaLogs={})
job = {'id': 'job-m', 'plan_uid': 'uid-m', 'op_id': 'OP-M', 'title': 'Melbourne job', 'status': 'approved', 'plan': plan}
GROUPS = "()=>{const s=document.querySelector('[data-testid=log-dump] select');if(!s)return null;return [...s.querySelectorAll('optgroup')].map(g=>[g.label,[...g.querySelectorAll('option')].map(o=>o.value)])}"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'pilot', {'jobs': [job], 'job_crew': [{'job_id': 'job-m', 'person_id': 'pp-p1', 'job_role': 'pilot'}],
                                         'shared_data': [{'area': 'company', 'data': {'name': 'Waking Dream FPV', 'aircraft': AIRCRAFT}}]}, 'home')
    pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate("window.dispatchEvent(new CustomEvent('wd-open-cloud-job',{detail:{id:'job-m'}}))"); pg.wait_for_timeout(5000)
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(1500)
    with pg.expect_file_chooser() as fc: pg.click('[data-log-dump]')
    fc.value.set_files([F1]); pg.wait_for_timeout(2500)
    g = pg.evaluate(GROUPS) or []
    R.check('the typed custom aircraft is offered "On this job"', g and g[0] == ['On this job', [CUSTOM]], g)
    allv = [v for _, l in g for v in l]
    R.check('"Custom" itself is not offered', 'Custom' not in allv, allv)
    pg.locator('[data-testid=log-dump] select').first.select_option(CUSTOM); pg.wait_for_timeout(200)
    pg.click('[data-dump-apply]'); pg.wait_for_timeout(1500)
    st = pg.evaluate("window.__wdFpState().overview.rpaTypes")
    R.check('flight imports under the custom aircraft', any('1 flight imported' in d for d in dl) and CUSTOM in st, (dl[-1:], st))
    R.check('no page errors', not errs, errs[:2])
    pg.context.close(); b.close()
R.done()

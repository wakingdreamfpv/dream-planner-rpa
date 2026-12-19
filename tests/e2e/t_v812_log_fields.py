# v8.12: the Flight Log asks for an operation summary, issues or learnings and (OONP jobs) the minimum distance from
# people. Pilots are told what's missing before they send. Answers from two pilots are both kept; the smallest distance wins.
import sys, os, json, copy, base64; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SHOT = os.environ.get('SHOT')
plan = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']
A = plan['overview']['rpaTypes'][0]; plan['overview']['uid'] = 'uid-lf'; plan['oonpMode'] = False; plan['jsa']['operationTypes'] = ['VLOS']
fl = lambda i, ht: {'id': i, 'label': 'F%d' % i, 'duration': '4', 'batteries': 'B1', 'segments': [{'id': 1, 'name': 'Take-Off', 'maxFt': ht, 'minFt': '', 'useRange': False}]}
plan['log'] = {'rpaLogs': {A: {'flights': [{'id': 1, 'duration': '', 'batteries': ''}]}}}
job = lambda p: {'id': 'job-lf', 'plan_uid': 'uid-lf', 'op_id': 'OP-LF', 'title': 'Fields', 'status': 'approved', 'plan': p}
load = "(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'job-lf',uid:'uid-lf',title:'Fields',status:'draft'},plan:p}}))"
with sync_playwright() as p:
    b = p.chromium.launch()
    # pilot
    op = copy.deepcopy(plan); op['jsa']['operationTypes'] = ['VLOS', 'OONP']; op['log']['rpaLogs'][A]['flights'] = [fl(11, '50'), fl(12, '')]
    pg, errs, dl = ctx_for(b, 'pilot', {'jobs': [job(op)], 'job_crew': [{'job_id': 'job-lf', 'person_id': 'pp-p1', 'job_role': 'pilot'}]}, 'home', "history.replaceState(null,'','#crew-job=job-lf');")
    pg.goto(URL); pg.wait_for_timeout(7000)
    R.check('the reminder link opens the job on its Flight Log', pg.locator('[data-log-complete]').is_visible() and pg.locator('textarea[name=learnings]').is_visible())
    d = pg.locator('[data-min-people-dist] input')
    R.check('OONP job: asks for the minimum distance from people', d.count() == 1 and d.is_visible())
    pg.locator('[data-log-complete]').click(); pg.wait_for_timeout(1500)
    m = next((x for x in dl if 'Still missing' in x), '')
    R.check('says what is missing before sending', all(t in m for t in ['Height segments on 1 flight', 'Operation summary', 'Issues or learnings', 'Minimum distance from people']), dl)
    pg.locator('textarea[name=comments]').fill('All shots done'); pg.locator('textarea[name=learnings]').fill('Nil'); d.fill('7.5'); pg.wait_for_timeout(400)
    if SHOT: pg.locator('textarea[name=comments]').scroll_into_view_if_needed(); pg.screenshot(path=SHOT)
    dl.clear(); pg.locator('[data-log-complete]').click(); pg.wait_for_timeout(2000)
    m = next((x for x in dl if 'Still missing' in x), '')
    R.check('once filled in, only the height is left', 'Height segments' in m and 'Operation summary' not in m and 'distance' not in m, dl)
    f = pg.evaluate("window.__T.job_flights.filter(f=>(f.flight||{}).kind==='post_flight').slice(-1)[0]")
    R.check('the answers go to the CRP', f and f['flight']['fields'].get('learnings') == 'Nil' and str(f['flight']['fields'].get('minPeopleDist')) == '7.5', f)
    R.check('no page errors (pilot)', not errs, errs[:3]); pg.context.close()
    # CRP: two pilots' answers
    pf = lambda i, who, flds: {'id': 'pf%d' % i, 'job_id': 'job-lf', 'person_id': who, 'rpa': None, 'created_at': '2026-12-12T0%d:00:00Z' % i, 'flight': {'kind': 'post_flight', 'fields': flds}}
    rows = [pf(1, 'pp-p1', {'comments': 'Main stage done', 'learnings': 'Bring spare props', 'minPeopleDist': '5'}), pf(2, 'pp-o1', {'comments': 'Crowd shots done', 'learnings': 'Nil', 'minPeopleDist': '12'})]
    cp = copy.deepcopy(op); cp['log']['rpaLogs'][A]['flights'] = [fl(11, '50')]
    pg, errs, dl = ctx_for(b, 'crp', {'jobs': [job(cp)], 'job_flights': rows}, 'home', "history.replaceState(null,'','#crew-log=job-lf');")
    pg.goto(URL); pg.wait_for_timeout(12000); pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(800)
    c = pg.locator('textarea[name=comments]').input_value(); l = pg.locator('textarea[name=learnings]').input_value(); dist = pg.locator('[data-min-people-dist] input').input_value()
    R.check('both pilots\' summaries and learnings are kept', 'Main stage done' in c and 'Crowd shots done' in c and 'Bring spare props' in l, [c, l])
    R.check('the smallest distance is kept', dist == '5', dist)
    R.check('no page errors (CRP)', not errs, errs[:3])
    # a job that isn't OONP, until a flight is marked OONP
    pg.context.close(); pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    q = copy.deepcopy(plan); q['log']['rpaLogs'][A]['flights'] = [fl(11, '50')]
    pg.evaluate(load, q); pg.wait_for_timeout(2500); pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(800)
    R.check('not OONP: no distance asked', pg.locator('[data-min-people-dist]').count() == 0 and pg.locator('textarea[name=learnings]').is_visible())
    pg.locator('button:text-is("OONP")').first.click(); pg.wait_for_timeout(400)
    R.check('marking a flight OONP brings it up', pg.locator('[data-min-people-dist]').count() == 1)
    R.check('no page errors', not errs, errs[:3]); pg.context.close()
    # phone form
    o = {'v': 1, 't': 'F', 'c': 'WD', 'j': {'title': 'F', 'identifier': 'OP-P', 'uid': 'u', 'rpaTypes': ['A'], 'oonp': 1}, 'b': [], 'o': {'A': []}, 'k': {}}
    for oonp in (1, 0):
        if not oonp: del o['j']['oonp']
        ph = b.new_context(viewport={'width': 390, 'height': 844}).new_page(); ph.goto(URL + '#crew=j' + base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')); ph.wait_for_timeout(2500)
        R.check('phone form: learnings, and distance ' + ('on OONP jobs' if oonp else 'hidden otherwise'), ph.locator('#learnings').is_visible() and ph.locator('#minPeopleDist').is_visible() == bool(oonp))
    if SHOT:
        e = b.new_page(viewport={'width': 640, 'height': 1060}); e.goto('file://' + os.path.join(os.path.dirname(SHOT), 'mail.html')); e.screenshot(path=SHOT.replace('.png', '-mail.png'), full_page=True)
    b.close()
R.done()

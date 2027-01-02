# v8.28: the high-energy parts of a flight are marked on the map, and on the height and speed chart.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server(); SHOTS = os.environ.get('WD_SHOTS')
SET_LOCAL = """(d)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const x=g.result?JSON.parse(g.result):{};Object.assign(x,d);st.put(JSON.stringify(x),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
def flight(fid, oonp, spikes, start):
    tr = []
    for s in range(0, 181, 2):
        h = 8 + sum(max(0, top - 8) * max(0, 1 - abs(s - at) / 12) for at, top in spikes); h = 0 if s in (0, 180) else round(h, 1)
        tr.append([s, h, 18 if 0 < s < 180 else 0, -27.4508 + 0.0006 * (s % 60) / 60 + s * 4e-6, 153.0325 + 0.000008 * s, 12, 5, 90, 9, 30, 10])
    mx = max(p[1] for p in tr)
    return {'id': fid, 'duration': '3', 'oonp': oonp, 'segments': [], 'source': 'telemetry', 'telemetry': {'startMs': start, 'endMs': start + 180000, 'durationSec': 180, 'rebased': True, 'altRef': 'takeoff', 'clock': 'local', 'trace': tr, 'maxAltM': mx, 'maxSpeedKmh': 18, 'maxDistM': 90, 'home': [-27.4508, 153.0325], 'keAt': {'v': 5, 'h': mx}, 'minSats': 9, 'maxSats': 10}}
def job(kg):
    return {'fleet': {'Pavo': {'weight': kg, 'cells': '3'}}, 'draftPlans': [{'id': 'OP-2026-0901', 'title': 'Energy', 'savedAt': '2026-12-31T00:00:00Z', 'status': 'draft', 'overview': {'uid': 'u-e', 'identifier': 'OP-2026-0901', 'operationName': 'Energy', 'operationDate': '2026-12-31', 'rpaTypes': ['Pavo']},
        'log': {'rpaLogs': {'Pavo': {'flights': [flight(1, True, [(60, 30), (130, 54)], 1798700000000), flight(2, True, [], 1798710000000)]}}}}]}
with sync_playwright() as p:
    b = p.chromium.launch()
    def opened(kg, oonp=True):
        pg, errs, dl = ctx_for(b, 'crp', start='home'); pg.goto(URL); pg.wait_for_timeout(2000); d = job(kg)
        if not oonp: d['draftPlans'][0]['log']['rpaLogs']['Pavo']['flights'][0]['oonp'] = False
        pg.evaluate(SET_LOCAL, d); pg.reload(); pg.wait_for_timeout(3500); open_draft(pg); pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(1500); return pg, errs
    pg, errs = opened(0.15)
    R.check('the small chart marks both spikes, and nothing on the low flight', pg.locator('[data-tlm-panel]').nth(0).locator('[data-ke-band]').count() == 2 and pg.locator('[data-tlm-panel]').nth(1).locator('[data-ke-band]').count() == 0)
    pg.locator('[data-tlm-open]').nth(0).click(); pg.wait_for_timeout(1200); D = '[data-testid=tlm-detail] '
    R.check('height and speed lines are both marked, at both spikes', [pg.locator(D + '[data-ke-line=%s]' % k).count() for k in ('height', 'speed')] == [2, 2])
    lb = pg.locator(D + '[data-ke-label]').all_text_contents(); R.check('the chart names the energy of each spike', lb and lb[0] == '81.3 J' and len(lb) == 2, lb)
    hasL = pg.evaluate('!!window.L'); R.check('the map library is there', hasL)
    R.check('the map marks the same parts of the route in red', pg.locator(D + 'path.wd-ke-hot').count() >= 4, pg.locator(D + 'path.wd-ke-hot').count())
    tip = pg.locator(D + '.wd-ke-tip').all_inner_texts(); R.check('the map names the peak and the other spike', 'Peak 81.3 J' in tip and len(tip) == 2, tip)
    R.check('legend and list', 'Over 34 J' in pg.inner_text(D + '[data-tlm-map] >> xpath=..') and pg.locator(D + '[data-ke-row]').count() == 2)
    pg.locator(D + '[data-ke-row]').first.click(); pg.wait_for_timeout(200); R.check('tapping a spike finds it on the chart and map', 'At 2:10' in pg.inner_text('[data-testid=tlm-detail]').replace('02:10', '2:10') or '2m 10s' in pg.inner_text('[data-testid=tlm-detail]'), pg.locator(D + '[data-tlm-readout]').inner_text()); 
    R.check('energy is in the readout', pg.locator(D + '[data-ke-readout]').count() == 1)
    if SHOTS: pg.screenshot(path=os.path.join(SHOTS, 'energy.png')); pg.locator(D + '[data-tlm-chart=alt]').scroll_into_view_if_needed(); pg.screenshot(path=os.path.join(SHOTS, 'energy2.png'))
    pg.click('[data-tlm-close]'); pg.wait_for_timeout(300); pg.locator('[data-tlm-open]').nth(1).click(); pg.wait_for_timeout(900)
    R.check('a flight under 34 J: its peak is named, nothing in red', pg.locator(D + '.wd-ke-tip').count() == 1 and pg.locator(D + 'path.wd-ke-hot').count() == 0 and pg.locator(D + '[data-ke-band]').count() == 0)
    R.check('no page errors', not errs, errs[:3]); pg.context.close()
    # a 1 kg aircraft, not over people, is over 34 J nearly all the time: show its spikes. Over people: everything over 34 J
    pg, errs = opened(1.0, False); pg.locator('[data-tlm-open]').nth(0).click(); pg.wait_for_timeout(900)
    R.check('heavier aircraft away from people: only the highest part', pg.locator(D + '[data-tlm-chart=alt] [data-ke-band]').count() == 1 and 'Highest energy' in pg.inner_text(D + '[data-ke-list]')); pg.context.close()
    pg, errs = opened(1.0); pg.locator('[data-tlm-open]').nth(0).click(); pg.wait_for_timeout(900)
    R.check('over people: everything over 34 J, always', 'Over 34 J' in pg.inner_text(D + '[data-ke-list]')); b.close()
R.done()

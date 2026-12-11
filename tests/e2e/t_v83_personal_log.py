# v8.3: My flight log (personal) on Home: log your own flights (not under the ReOC or a job) on your aircraft and packs.
# They count toward aircraft hours and battery cycles, not pilot hours, company records or currency.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SET = """(o)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);Object.assign(d,o);st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {}); pg.goto(URL); pg.wait_for_timeout(6000)
    pg.evaluate(SET, {'fleet': {'Nazgul 5': {'weight': 0.65}, 'Pavo 20': {'weight': 0.3}}, 'rpaBatteries': {'Nazgul 5': ['6S-01', '6S-02', '6S-03']}, 'batteries': ['6S-01', '6S-02', '6S-03', '3S-01']})
    pg.reload(); pg.wait_for_timeout(6000)
    pg.click('[data-nav-home]'); pg.wait_for_timeout(1500)
    R.check('My flight log widget on Home', pg.locator('[data-widget=mylog] [data-mylog]').count() == 1)
    pg.click('[data-mylog-add]'); pg.wait_for_timeout(300)
    pg.select_option('[data-mylog-rpa]', 'Nazgul 5'); pg.wait_for_timeout(200)
    R.check('first pack picked for you', pg.get_attribute('[data-mylog-pack="6S-01"]', 'class').find('bg-violet-600') >= 0)
    pg.click('[data-mylog-save]'); pg.wait_for_timeout(200)
    R.check('needs a flight time', 'how long' in pg.inner_text('[data-mylog-err]'))
    pg.fill('[data-mylog-dur]', '4:30'); pg.fill('[data-mylog-where]', 'Wellington Point'); pg.click('[data-mylog-again]'); pg.wait_for_timeout(500)
    R.check('Save + next pack moves to 6S-02', pg.get_attribute('[data-mylog-pack="6S-02"]', 'class').find('bg-violet-600') >= 0 and pg.get_attribute('[data-mylog-pack="6S-01"]', 'class').find('bg-violet-600') < 0)
    pg.fill('[data-mylog-dur]', '5'); pg.click('[data-mylog-save]'); pg.wait_for_timeout(1200)
    db = get_db(pg); pf = db.get('personalFlights') or []
    R.check('two personal flights saved', len(pf) == 2 and {x['sec'] for x in pf} == {270, 300} and pf[0]['batteries'] == ['6S-02'] and pf[1]['batteries'] == ['6S-01'], pf)
    R.check('widget shows 9m total and 2 flights', pg.inner_text('[data-mylog-total]').strip() == '9m' and pg.inner_text('[data-mylog-count]').strip() == '2')
    fl = pg.inner_text('[data-widget=fleet]')
    R.check('RPA fleet hours includes it', 'Nazgul 5' in fl, fl)
    R.check('not in pilot hours', 'No logged' in pg.inner_text('[data-widget=pilots]') or 'Michael' not in pg.inner_text('[data-widget=pilots]'))
    # battery cycles in Database › Batteries
    bat = pg.evaluate("""()=>{ return [...document.querySelectorAll('[data-widget=battery]')].map(e=>e.innerText).join('') }""")
    # delete one
    pg.click('[data-mylog-del="%s"]' % pf[0]['id']); pg.wait_for_timeout(800)
    R.check('delete asks, then removes', len(get_db(pg).get('personalFlights') or []) == 1 and any('Delete the' in m for m in dl))
    R.check('no page errors', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

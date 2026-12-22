# v7.76: templates for the OONP per-drone speed & height limits table (avg safe speed / height + measures).
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
DR = ['DJI Avata 2', 'DJI Mini 4 Pro']
PLAN = {'overview': {'uid': 'uid-lt', 'identifier': 'OP-2026-0775', 'operationName': 'Limits Job', 'operationDate': '2026-12-01', 'rpaTypes': DR, 'rpic': 'Test Pilot', 'location': 'Brisbane'},
        'oonpMode': True, 'oonp': {'droneSpeedLimits': {'DJI Avata 2': {'avgSafe': '5m/10kph'}}}}
BUILTIN = 'OONP FPV — throttle-limited, VO callouts'
SPEED = 'Throttle limited to 60-70% in OONP zone, OSD speed display active and monitored, VO briefed on max speed limits, Hardware speed cap configured on drone'
HEIGHT = 'OSD altitude display prominent in goggles view, Visual height markers identified, VO provides altitude callouts'
ROW = "(r)=>{const td=document.querySelector('[data-limit-row=\"'+r+'\"]');const tr=td&&td.closest('tr');if(!tr)return null;const i=[...tr.querySelectorAll('input:not([type=checkbox])')].map(x=>x.value);const t=[...tr.querySelectorAll('textarea')].map(x=>x.value);return {w:i[0],s15:i[1],s34:i[2],h15:i[3],h34:i[4],avg:i[5],sp:t[0],ht:t[1],tpl:(tr.querySelector('[data-limit-tpl-used]')||{}).innerText||''}}"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Test Co'}}, 'hash': 'h0'}]})
    pg.goto(URL); pg.wait_for_timeout(4000)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, PLAN); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(800)
    R.check('template bar shows on the limits table', pg.locator('[data-limit-tpl-bar]').count() == 1)
    opts = pg.evaluate("[...document.querySelectorAll('[data-limit-tpl-pick] option')].map(o=>o.textContent)")
    R.check('built-in template listed', BUILTIN in opts, opts)
    before = pg.evaluate(ROW, 'DJI Avata 2'); mini0 = pg.evaluate(ROW, 'DJI Mini 4 Pro')
    # one drone from its own menu
    pg.select_option('[data-limit-row="DJI Mini 4 Pro"] [data-limit-tpl-row]', 'b_oonpFpvThrottle'); pg.wait_for_timeout(400)
    m = pg.evaluate(ROW, 'DJI Mini 4 Pro'); a = pg.evaluate(ROW, 'DJI Avata 2')
    R.check('one drone: avg / speed / height measures filled', m['avg'] == '10m/30kph' and m['sp'] == SPEED and m['ht'] == HEIGHT, m)
    R.check('one drone: calculated limits unchanged', [m[k] for k in ('s15', 's34', 'h15', 'h34')] == [mini0[k] for k in ('s15', 's34', 'h15', 'h34')], (m, mini0))
    R.check('one drone: the other drone untouched', a['avg'] == '5m/10kph' and a['sp'] == '', a)
    R.check('row says which template', 'Template: ' + BUILTIN in m['tpl'], m['tpl'])
    # all drones (asks before replacing Avata's own value)
    n = len(dl); pg.select_option('[data-limit-tpl-pick]', 'b_oonpFpvThrottle'); pg.click('[data-limit-tpl-apply-all]'); pg.wait_for_timeout(500)
    R.check('asks before replacing values already filled in', len(dl) > n and 'DJI Avata 2' in dl[-1] and 'not changed' in dl[-1], dl[-1:])
    a = pg.evaluate(ROW, 'DJI Avata 2')
    R.check('all drones filled', a['avg'] == '10m/30kph' and a['sp'] == SPEED and a['ht'] == HEIGHT, a)
    R.check('calculated limits unchanged', [a[k] for k in ('s15', 's34', 'h15', 'h34')] == [before[k] for k in ('s15', 's34', 'h15', 'h34')], (a, before))
    R.check('job default shown', BUILTIN in pg.inner_text('[data-limit-tpl-default]'))
    # edit freely, stray commas tidied, "(edited)"
    ta = pg.locator('[data-limit-row="DJI Avata 2"]').locator('xpath=..').locator('textarea').nth(1)
    ta.fill('OSD altitude display prominent in goggles view, , Visual height markers identified, , VO provides altitude callouts, Barometer hold'); ta.blur(); pg.wait_for_timeout(300)
    a = pg.evaluate(ROW, 'DJI Avata 2')
    R.check('edit kept and ", ," tidied', a['ht'] == HEIGHT + ', Barometer hold', a['ht'])
    R.check('row marked edited', '(edited)' in a['tpl'], a['tpl'])
    # save as own template
    pg.evaluate("window.prompt=()=>'Avata night'")
    pg.click('[data-limit-row="DJI Avata 2"] [data-limit-tpl-save]'); pg.wait_for_timeout(500)
    d = get_db(pg) or {}
    ct = (d.get('customLimitTemplates') or {}).get('Avata night') or {}
    R.check('saved template in the company database', ct.get('heightMeasures') == HEIGHT + ', Barometer hold' and ct.get('avgSafe') == '10m/30kph', ct)
    opts = pg.evaluate("[...document.querySelectorAll('[data-limit-tpl-pick] option')].map(o=>o.textContent)")
    R.check('own template in the picker', 'Avata night' in opts, opts)
    # saved with the plan
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(1000)
    d = get_db(pg) or {}
    dr = next((x for x in d.get('draftPlans') or [] if (x.get('overview') or {}).get('uid') == 'uid-lt'), {})
    lim = ((dr.get('oonp') or {}).get('droneSpeedLimits') or {})
    R.check('values saved with the plan', (lim.get('DJI Mini 4 Pro') or {}).get('speedMeasures') == SPEED and (lim.get('DJI Avata 2') or {}).get('template') == 'Avata night' and (dr.get('oonp') or {}).get('limitTemplateDefault') == 'b_oonpFpvThrottle', lim)
    # settings library
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(600)
    pg.evaluate("()=>{const s=document.getElementById('dbsec-limit-library'); if(s&&s.tagName==='DETAILS') s.open=true; const h=[...document.querySelectorAll('summary,button')].find(x=>x.innerText.includes('Speed & height limit templates')); h&&h.click(); return !!h}"); pg.wait_for_timeout(500)
    R.check('library lists built-in and own', pg.locator('[data-limitlib-row=builtin][data-limitlib-name="%s"]' % BUILTIN).count() == 1 and pg.locator('[data-limitlib-row=custom][data-limitlib-name="Avata night"]').count() == 1)
    pg.click('[data-limitlib-name="Avata night"] button >> nth=0'); pg.wait_for_timeout(300)
    pg.fill('[data-limitlib-name="Avata night"] [data-limitlib-field=avgSafe]', '8m/25kph'); pg.wait_for_timeout(200)
    pg.fill('[data-limitlib-name="Avata night"] [data-limitlib-field=avgSafe]', '8m/25kph '); pg.wait_for_timeout(200)
    focused = pg.evaluate("document.activeElement && document.activeElement.dataset.limitlibField")
    R.check('editing in the library keeps focus', focused == 'avgSafe', focused)
    pg.locator('[data-limitlib-name="Avata night"] [data-limitlib-field=avgSafe]').blur(); pg.wait_for_timeout(1200)
    v = ((get_db(pg) or {}).get('customLimitTemplates') or {}).get('Avata night', {}).get('avgSafe')
    R.check('library edit saved (and tidied)', v == '8m/25kph', repr(v))
    R.check('built-in is read-only', pg.locator('[data-limitlib-name="%s"] [data-limitlib-del]' % BUILTIN).count() == 0)
    pg.evaluate("window.prompt=()=>'Copy of FPV'")
    pg.click('[data-limitlib-name="%s"] [data-limitlib-dup]' % BUILTIN); pg.wait_for_timeout(400)
    R.check('duplicate built-in into own', ((get_db(pg) or {}).get('customLimitTemplates') or {}).get('Copy of FPV', {}).get('speedMeasures') == SPEED)
    pg.click('[data-limitlib-name="Copy of FPV"] [data-limitlib-del]'); pg.wait_for_timeout(400)
    R.check('delete own template', 'Copy of FPV' not in ((get_db(pg) or {}).get('customLimitTemplates') or {}))
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

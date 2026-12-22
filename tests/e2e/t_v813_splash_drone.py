# v8.13: the ballistic splash visualiser can be worked out for any drone on the job, and drones in the
# OONP per-drone limits table can be switched to non-OONP (no limits, skipped by templates, plain row in the PDF).
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
A, M = 'DJI Avata 2', 'DJI Mini 4 Pro'
PLAN = {'overview': {'uid': 'uid-sd', 'identifier': 'OP-2026-0813', 'operationName': 'Splash Job', 'operationDate': '2026-12-01', 'rpaTypes': [A, M], 'rpic': 'Test Pilot', 'location': 'Brisbane'},
        'oonpMode': True, 'oonp': {'droneSpeedLimits': {}},
        'keData': {'enabled': True, 'rpa': A, 'weight': 0.41, 'useAero': False, 'rho': 1.225, 'cd': 1.2, 'area': 0.05},
        'extraKe': [{'id': 1, 'rpa': M, 'weight': 0.249, 'useAero': False, 'rho': 1.225, 'cd': 1.2, 'area': 0.05}],
        'ballistic': {'enabled': True, 'height': 10, 'speed': 5}}
BAL = "(()=>{const s=document.querySelector('[data-pdf-ballistic]');return s?{rpa:s.dataset.rpa,ke:s.dataset.ke}:null})()"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Test Co'}}, 'hash': 'h0'}]})
    pg.goto(URL); pg.wait_for_timeout(4000)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, PLAN); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(800)

    # ── splash visualiser drone picker ──
    opts = pg.evaluate("[...document.querySelectorAll('[data-ballistic-rpa] option')].map(o=>o.value)")
    R.check('picker lists both drones', A in opts and M in opts, opts)
    b0 = pg.evaluate(BAL)
    # 0.41 kg, 10 m, 5 m/s freefall: 0.5*0.41*(25+2*9.81*10) = 45.35 J
    R.check('starts on the main KE chart drone', b0 and b0['rpa'] == A and b0['ke'] == '45.3', b0)
    pg.select_option('[data-ballistic-rpa]', M); pg.wait_for_timeout(400)
    b1 = pg.evaluate(BAL)
    # 0.249 kg: 0.5*0.249*(25+196.2) = 27.54 J
    R.check('switching drone recalculates the impact energy', b1 and b1['rpa'] == M and b1['ke'] == '27.5', b1)

    # ── non-OONP switch ──
    R.check('each drone has an OONP switch', pg.locator('[data-limit-oonp] input').count() == 2)
    pg.click('[data-limit-oonp="%s"] input' % M); pg.wait_for_timeout(300)
    R.check('switched-off drone shows as non-OONP', pg.locator('[data-limit-nonoonp="%s"]' % M).count() == 1 and 'Non-OONP' in pg.inner_text('[data-limit-nonoonp="%s"]' % M))
    R.check('other drone keeps its limits', pg.locator('[data-limit-nonoonp="%s"]' % A).count() == 0)
    pg.select_option('[data-limit-tpl-pick]', 'b_oonpFpvThrottle'); pg.click('[data-limit-tpl-apply-all]'); pg.wait_for_timeout(500)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(1000)
    d = get_db(pg) or {}
    dr = next((x for x in d.get('draftPlans') or [] if (x.get('overview') or {}).get('uid') == 'uid-sd'), {})
    lim = ((dr.get('oonp') or {}).get('droneSpeedLimits') or {})
    R.check('non-OONP flag saved with the plan', (lim.get(M) or {}).get('nonOonp') is True, lim)
    R.check('"use for all drones" skips the non-OONP drone', (lim.get(A) or {}).get('avgSafe') == '10m/30kph' and not (lim.get(M) or {}).get('avgSafe'), lim)
    R.check('drone choice saved with the plan', (dr.get('ballistic') or {}).get('rpa') == M, dr.get('ballistic'))
    # switch back on
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(600)
    pg.click('[data-limit-oonp="%s"] input' % M); pg.wait_for_timeout(300)
    R.check('switching back on restores the limits row', pg.locator('[data-limit-nonoonp="%s"]' % M).count() == 0 and pg.locator('[data-limit-row="%s"]' % M).locator('xpath=..').locator('input[type=text]').count() >= 4)
    # "Add chart for new RPA" is one button, below the last KE chart
    pos = pg.evaluate("""(()=>{const bs=[...document.querySelectorAll('button')].filter(x=>x.innerText.includes('Add chart for new RPA'));const ch=[...document.querySelectorAll('[data-pdf-ke]')];
      if(!bs.length||!ch.length)return null;return {n:bs.length,below:bs[0].getBoundingClientRect().top>ch[ch.length-1].getBoundingClientRect().bottom-1}})()""")
    R.check('one "Add chart for new RPA" button, below the last chart', pos and pos['n'] == 1 and pos['below'], pos)
    R.check('no page errors', not errs, errs[:3])
    b.close()

    # ── v8.13: a slow sign-in after a reload must not drop the owner into the blank visitor copy ──
    SLOW = ("(()=>{const t0=Date.now();let v;Object.defineProperty(window,'wdAuth',{configurable:true,get(){return Date.now()-t0<9000?undefined:v},set(x){v=x}});"
            "setTimeout(()=>window.dispatchEvent(new Event('wd-auth')),9500)})()")
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Test Co'}}, 'hash': 'h0'}]})
    pg.goto(URL); pg.wait_for_timeout(4000)
    pg.context.add_init_script('if (window.top === window) {' + SLOW + '}')
    loads = []; pg.on('load', lambda *_: loads.append(pg.evaluate("({ns: window.__WD_NS, email: localStorage.getItem('wd_auth_email')})")))
    pg.reload(); pg.wait_for_timeout(12000)
    R.check('slow sign-in does not reload into the blank visitor copy', len(loads) == 1 and all(x['ns'] == '' for x in loads), loads)
    st = pg.evaluate("({ns: window.__WD_NS, email: localStorage.getItem('wd_auth_email')})")
    R.check('slow sign-in keeps the owner copy and the account', st['ns'] == '' and st['email'] == 'mike@wakingdreamfpv.com', st)
    R.check('no page errors (slow sign-in)', not errs, errs[:3])
    b.close()
R.done()

# v8.11: built-in risk template for night riverside fireworks / NYE (guarded Mini near people, Mavic 30 m clear).
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
V = 'oonpP2NightFireworks'
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700)
    sel = pg.locator('select:has(option[value=%s])' % V).first
    R.check('template listed', sel.count() == 1 and 'Night riverside fireworks' in pg.inner_text('option[value=%s]' % V))
    sel.select_option(V); pg.wait_for_timeout(200)
    pg.evaluate("()=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Load'&&x.offsetParent); b&&b.click(); return !!b}"); pg.wait_for_timeout(1200)
    rs = pg.evaluate('()=>window.__wdFpState().risks')
    F = ['hazard', 'riskDescription', 'existingControls', 'additionalControls', 'initL', 'initC', 'resL', 'resC', 'riskOwner']
    R.check('22 complete risks loaded', len(rs) == 22 and all(r.get(f) for r in rs for f in F), len(rs))
    R.check('numbered in order', [r['refNo'] for r in rs] == ['%03d' % i for i in range(1, 23)])
    R.check('residual never worse than initial', all(int(r['resL']) <= int(r['initL']) and r['resC'] >= r['initC'] for r in rs))
    txt = ' '.join(r['hazard'] + r['existingControls'] for r in rs)
    R.check('key controls there', all(s in txt for s in ['≤15 J', 'max 4 m above the ground at up to 4.5 m/s', 'at least 30 m horizontally', 'counter-drone', 'live telemetry', 'solid structures only']))
    R.check('no Schedule 1.3 risk (resolved with CASA)', all('Schedule 1.3' not in r['hazard'] + r['riskDescription'] for r in rs))
    pg.screenshot(path='/tmp/nye.png', full_page=True)
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

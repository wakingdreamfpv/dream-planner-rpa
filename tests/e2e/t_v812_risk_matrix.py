# v8.12: risk ratings follow the Ops Manual V7 Table 9 (High / Medium / Low, no Extreme).
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
MAN = {5: 'HHHMM', 4: 'HHMMM', 3: 'HMMML', 2: 'MMMLL', 1: 'MLLLL'}
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700)
    pg.evaluate("()=>{const b=[...document.querySelectorAll('button')].find(x=>/Show Matrix/.test(x.innerText)&&x.offsetParent); b&&b.click()}"); pg.wait_for_timeout(800)
    txt = pg.inner_text('body')
    got = {L: ''.join(('H' if '%d%s - HIGH' % (L, c) in txt else 'M' if '%d%s - MEDIUM' % (L, c) in txt else 'L' if '%d%s - LOW' % (L, c) in txt else '?') for c in 'ABCDE') for L in MAN}
    R.check('all 25 squares match Table 9', got == MAN, got)
    R.check('no Extreme level', 'EXTREME' not in txt.upper().replace('EXTREMELY', ''))
    R.check('acceptance levels shown', all(s in txt for s in ['Acceptance level', 'CEO', 'The activity must be suspended', 'Activity can continue only after acceptance']))
    pg.screenshot(path='/tmp/matrix.png', full_page=True)
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

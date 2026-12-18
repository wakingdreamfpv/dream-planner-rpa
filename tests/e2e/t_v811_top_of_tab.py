# v8.11: moving to another tab (Next, Back button, side menu) opens it at the top. The browser's Back still returns to where you were.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
Y = '()=>Math.round(window.scrollY)'
def press(pg, text):
    pg.evaluate("(t)=>{const b=[...document.querySelectorAll('main button, button')].filter(x=>x.offsetParent&&x.innerText.trim().startsWith(t)).pop(); b.scrollIntoView({block:'center',behavior:'instant'}); }", text); pg.wait_for_timeout(250)
    was = pg.evaluate(Y)
    pg.locator('button:visible', has_text=text).last.click(); seen = []
    for _ in range(8): pg.wait_for_timeout(200); seen.append(pg.evaluate(Y))
    return was, seen
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vw in (('computer', (1366, 800)), ('phone', (390, 844))):
        pg, errs, dl = ctx_for(b, 'crp', start='home'); pg.set_viewport_size({'width': vw[0], 'height': vw[1]}); pg.goto(URL); pg.wait_for_timeout(5000)
        pg.evaluate("()=>{const b=[...document.querySelectorAll('[data-side-nav] button,[data-mobile-tabs] button')].find(x=>/Prelim|Plan/.test(x.innerText)&&x.offsetParent); b&&b.click()}"); pg.wait_for_timeout(900)
        for t in ('Next: JSA', 'Next: Authorisation', 'Next: Flight Log'):
            was, seen = press(pg, t)
            R.check('%s: %s opens at the top' % (name, t), was > 300 and all(s == 0 for s in seen), (was, seen))
        pg.evaluate('()=>window.scrollTo({top:500,behavior:"instant"})'); pg.wait_for_timeout(200)
        pg.evaluate('()=>history.back()'); pg.wait_for_timeout(1300)
        R.check('%s: the browser Back returns to where you were' % name, pg.evaluate(Y) > 300, pg.evaluate(Y))
        if name == 'computer':
            pg.locator('[data-side-nav] button', has_text='JSA').first.click(); pg.wait_for_timeout(900)
            R.check('side menu opens at the top', pg.evaluate(Y) == 0, pg.evaluate(Y))
            pg.evaluate('()=>window.scrollTo({top:700,behavior:"instant"})'); pg.wait_for_timeout(200)
            pg.locator('[data-side-nav] button', has_text='JSA').first.click(); pg.wait_for_timeout(500)
            R.check('no page errors', not errs, errs[:3])
        pg.context.close()
    b.close()
R.done()

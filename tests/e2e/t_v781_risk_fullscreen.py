# v7.81: the risk register opens full screen (same table, still editable). Close or Esc goes back.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
LOAD = "()=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Load'&&x.offsetParent); b&&b.click(); return !!b}"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700)
    pg.locator('select:has(option[value=standardVlos])').first.select_option('standardVlos'); pg.evaluate(LOAD); pg.wait_for_timeout(900)
    btn = pg.locator('[data-risk-fullscreen]').first
    R.check('a Full screen button sits by the register', btn.is_visible() and 'Full screen' in btn.inner_text())
    btn.click(); pg.wait_for_timeout(400)
    box = pg.evaluate("()=>{const r=document.querySelector('[data-risk-section]').getBoundingClientRect(); return {top_el: (document.elementFromPoint(innerWidth-40, 8)||{}).closest && document.elementFromPoint(innerWidth-40, 8).closest('[data-risk-section]') ? 'full' : 'other', w:r.width,h:r.height,mode:document.querySelector('[data-risk-section]').dataset.riskSection,vw:innerWidth,vh:innerHeight}}")
    R.check('opening fills the whole window', box['mode'] == 'full' and box['w'] >= box['vw'] - 20 and box['h'] >= box['vh'] - 30 and box['top_el'] == 'full', box)
    R.check('the page behind doesn\'t scroll', pg.evaluate("document.body.style.overflow") == 'hidden')
    # still editable in full screen
    ce = pg.locator('[data-risk-section=full] [data-risk-register] table [contenteditable]').first
    ce.click(); pg.keyboard.press('Meta+a'); pg.keyboard.type('Edited in full screen'); pg.locator('[data-risk-section=full] h3').first.click(); pg.wait_for_timeout(300)
    R.check('risks can be edited in full screen', 'Edited in full screen' in pg.evaluate("()=>window.__wdFpState().risks.map(r=>r.hazard).join('|')"))
    # scroll down: the Close button stays at the top
    pg.evaluate("document.querySelector('[data-risk-section]').scrollTop = 4000"); pg.wait_for_timeout(300)
    R.check('Close stays in view when scrolled down', pg.evaluate("()=>{const r=document.querySelector('[data-risk-fullscreen]').getBoundingClientRect(); return r.top>=0&&r.bottom<=innerHeight}"))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    R.check('Esc goes back to the page, edits kept', pg.evaluate("document.querySelector('[data-risk-section]').dataset.riskSection") == 'inline' and pg.evaluate("document.body.style.overflow") == '' and 'Edited in full screen' in pg.evaluate("()=>window.__wdFpState().risks.map(r=>r.hazard).join('|')"))
    btn.click(); pg.wait_for_timeout(300); pg.locator('[data-risk-fullscreen]').first.click(); pg.wait_for_timeout(300)
    R.check('Close full screen button goes back too', pg.evaluate("document.querySelector('[data-risk-section]').dataset.riskSection") == 'inline')
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

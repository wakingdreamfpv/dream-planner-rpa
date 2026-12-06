# v7.80: loading a risk template replaces the register instead of adding to it, and asks first when there are
# risks already. Saying no keeps the register as it was.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
LOAD = "()=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Load'&&x.offsetParent); b&&b.click(); return !!b}"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700)
    risks = lambda: pg.evaluate("()=>window.__wdFpState().risks.filter(r=>r.hazard&&r.hazard.trim()).map(r=>r.hazard)")
    total = lambda: pg.evaluate("()=>window.__wdFpState().risks.length")
    sel = pg.locator('select:has(option[value=standardVlos])').first
    def load(v): sel.select_option(v); pg.wait_for_timeout(200); pg.evaluate(LOAD); pg.wait_for_timeout(900)
    n0 = len(dl); load('standardVlos'); first = risks()
    R.check('empty register: the template loads with no question', len(first) > 3 and len(dl) == n0, (len(first), dl[n0:]))
    # say no: nothing changes
    pg.evaluate("()=>{window.__c=window.confirm; window.confirm=(m)=>{window.__asked=m; return false}}")
    load('motorsport')
    R.check('with risks already there it asks first, saying how many will be removed', 'replaces the %d risks' % len(first) in (pg.evaluate('window.__asked') or ''), pg.evaluate('window.__asked'))
    R.check('saying no keeps the register exactly as it was', risks() == first and total() == len(first))
    pg.evaluate("()=>{window.confirm=window.__c}")
    # say yes: replaced, not added on
    load('motorsport'); second = risks()
    R.check('saying yes replaces the register with just the new template', len(second) > 0 and total() == len(second) and set(second) != set(first), (len(first), len(second)))
    R.check('...none of the earlier template\'s risks are left over', total() < len(first) + len(second) and second[:len(first)] != first, (len(first), len(second), total()))
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

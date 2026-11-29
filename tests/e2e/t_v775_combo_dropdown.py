# v7.75: the Media Delivery Format dropdown (last field in the OONP equipment card) was cut off by the card's edge.
# Drop-down lists of these fields now float over the page, so the whole list shows and can be picked from.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    # switch OONP on (the toggle sits next to its heading)
    plan = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']; plan['oonpMode'] = True; plan['overview']['uid'] = 'uid-combo'
    (plan.setdefault('oonp', {}))['mediaFormat'] = ''
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-c',uid:'uid-combo',title:'Combo',status:'draft'},plan:p}}))", plan)
    pg.wait_for_timeout(2500); pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(900)
    inp = pg.locator('input[name=mediaFormat]').first
    R.check('(setup) the Media Delivery Format field shows with OONP on', inp.count() == 1 and inp.is_visible())
    inp.scroll_into_view_if_needed(); inp.fill(''); inp.click(); pg.wait_for_timeout(400)
    lst = pg.locator('ul[data-combo-list=mediaFormat]')
    R.check('the list opens', lst.count() == 1 and lst.is_visible())
    R.check('the list is not inside the card (floats over the page)', pg.evaluate("()=>document.querySelector('ul[data-combo-list=mediaFormat]').parentElement===document.body"))
    # the last option is actually visible on screen, i.e. nothing sits on top of it and it isn't clipped
    vis = pg.evaluate("""()=>{const ul=document.querySelector('ul[data-combo-list=mediaFormat]'); const li=[...ul.querySelectorAll('li')];
        li[li.length-1].scrollIntoView({block:'nearest'}); const r=li[li.length-1].getBoundingClientRect();
        const el=document.elementFromPoint(r.left+r.width/2, r.top+r.height/2); return {n:li.length, ok: ul.contains(el)}}""")
    R.check('every option can be seen, including the last', vis['n'] >= 7 and vis['ok'], vis)
    pg.locator('ul[data-combo-list=mediaFormat] li', has_text='ProRes 422 4K 30fps').click(); pg.wait_for_timeout(300)
    R.check('picking an option fills the field and closes the list', inp.input_value() == 'ProRes 422 4K 30fps' and pg.locator('ul[data-combo-list=mediaFormat]').count() == 0, inp.input_value())
    # typing a new value still offers "Add … to database", and clicking outside closes it
    inp.fill('8K test format'); pg.wait_for_timeout(300)
    R.check('a new value offers "Add to database"', 'Add "8K test format" to database' in pg.inner_text('ul[data-combo-list=mediaFormat]'))
    pg.mouse.click(5, 5); pg.wait_for_timeout(400)
    R.check('clicking elsewhere closes the list', pg.locator('ul[data-combo-list=mediaFormat]').count() == 0)
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

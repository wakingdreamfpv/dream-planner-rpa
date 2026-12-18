# v7.79: risk templates softened to "as needed" wording (Mike's Tweed Heads edits), and a new built-in
# "Fully outdoor music festival (not near an aerodrome)" template copied from the Rolling Sets register.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
NEW = 'oonpP2OutdoorFestivalOpen'; FEST = 'oonpP2OutdoorFestival'
def load(pg, v):
    pg.locator('select:has(option[value=%s])' % v).first.select_option(v); pg.wait_for_timeout(200)
    pg.evaluate("()=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Load'&&x.offsetParent); b&&b.click(); return !!b}"); pg.wait_for_timeout(1200)
    # page text without the template dropdowns (their option names mention other templates)
    return pg.evaluate("()=>{let t=document.body.innerText; document.querySelectorAll('option').forEach(o=>{ if (o.text) t=t.split(o.text).join(''); }); return t}")
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate(JS_INC, 'JSA & Risk'); pg.wait_for_timeout(700)
    R.check('new template listed', 'not near an aerodrome' in pg.inner_text('option[value=%s]' % NEW))
    txt = load(pg, NEW)
    R.check('new template loaded', all(s in txt for s in ['Height limits — 120 m AGL max, 20 m max over people', 'site not within 5 nm of an aerodrome', 'Lightest suitable RPA flown for each shot over people', 'Max altitude set to 20 m AGL in pre flight safety brief', 'before firing if required from the pyro team']))
    R.check('no sub-250 g or 45 m limit in new template', all(s not in txt for s in ['sub-250 g', '45 m', '3 nm']))
    txt = load(pg, FEST)
    R.check('festival keeps aerodrome limits', all(s in txt for s in ['outdoor festival, sub-250 g', 'regulation 101.075', 'Height limits — 45 m zone max, 20 m max over people']))
    R.check('festival has Mike edits', all(s in txt for s in ['in pre flight safety brief', 'No flight in heavy rain, storms or lightning', 'radio headsets if possible', 'nearest clear spot if required for safety', 'Signal scan before gates open']))
    R.check('festival old strict wording gone', all(s not in txt for s in ['Rotate pilot and VO duties', 'in the flight controller / app for every aircraft', 'told where batteries are kept']))
    txt = load(pg, 'standardVlos')
    R.check('standard VLOS softened, 30 m kept', 'soft barriers if needed' in txt and 'Increase signage density' not in txt and 'Minimum 30 m clearance' in txt)
    txt = load(pg, 'oonpP2NightEventLifter')
    R.check('night lifter: Schedule 1.3 hold point gone (v8.12)', 'HOLD POINT' not in txt and 'Schedule 1.3' not in txt and 'where the aircraft allows' in txt)
    R.check('no page errors', not errs, errs[:3])
    b.close()
R.done()

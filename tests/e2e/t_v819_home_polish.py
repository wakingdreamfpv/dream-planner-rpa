# v8.19: Home restyle. Header order (account, New operation, Unsaved changes, Save draft, Export PDF); "Unsaved" only once;
# one line-icon style at 18 px with one colour per section (side menu = phone tab bar); one Current job card (holds Awaiting
# action); 5 even Quick action tiles; one Flying conditions card (one location, 5 tiles); no text under 12 px or small
# all-caps on Home; focus rings; phone header with a ⋯ menu; old saved layouts move to the new cards once.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()

SMALL = """(sel)=>{const out=[];document.querySelectorAll(sel).forEach(root=>root.querySelectorAll('*').forEach(el=>{
  if(!el.offsetParent&&getComputedStyle(el).position!=='fixed')return; const own=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()); if(!own)return;
  const cs=getComputedStyle(el); if(parseFloat(cs.fontSize)<12||cs.textTransform==='uppercase')out.push(el.textContent.trim().slice(0,30)+' '+cs.fontSize+' '+cs.textTransform)}));return out}"""
COLOR = "(sel)=>[...document.querySelectorAll(sel)].map(e=>getComputedStyle(e.querySelector('svg.wd-ic').parentElement).color)"

with sync_playwright() as p:
    b = p.chromium.launch()
    # an old (v8.5) layout: weather and Kp hidden, the rest of the conditions cards on
    old = {'v': 2, 'order': ['kp', 'todo', 'actions', 'nextjob', 'awaiting', 'weather', 'gonogo'], 'hidden': {'weather': True, 'kp': True, 'notes': True}, 'size': {'awaiting': 'l'}}
    pg, errs, dl = ctx_for(b, 'crp', {}, extra="localStorage.setItem('wd_dash_v1', %s)" % json.dumps(json.dumps(old)))
    pg.goto(URL); pg.wait_for_timeout(5000)
    pg.fill('input[name="operationName"]', 'Sunset shoot'); pg.wait_for_timeout(400)
    pg.click('[data-nav-home]'); pg.wait_for_timeout(1500)

    # header
    order = pg.evaluate("""()=>[...document.querySelectorAll('[data-header-actions] > *')].filter(e=>e.offsetParent).map(e=>e.id||e.dataset.saveState&&'unsaved'||e.dataset.headNew&&'new'||e.dataset.headSave&&'save'||(e.querySelector('[data-head-pdf]')?'pdf':'')||e.dataset.liveSync&&'live'||'?')""")
    R.check('header buttons in order: account, New operation, Unsaved changes, Save draft, Export PDF', [x for x in order if x != 'live'] == ['wd-account-slot', 'new', 'unsaved', 'save', 'pdf'], order)
    R.check('yellow "Unsaved changes" pill', 'Unsaved changes' in pg.inner_text('[data-save-state=dirty]') and 'bg-amber-400' in pg.get_attribute('[data-save-state]', 'class'))
    R.check('sentence case labels', pg.inner_text('[data-head-new]').strip() == 'New operation' and pg.inner_text('[data-head-save]').strip() == 'Save draft')
    R.check('New operation is an outline button', 'border-white/40' in pg.get_attribute('[data-head-new]', 'class'))
    R.check('Tools / HUD Studio / Flight log keep icons', pg.locator('[data-head-tools] a svg.wd-ic').count() == 3)
    R.check('job bar has no second "Unsaved" tag', pg.locator('[data-job-bar-status=Unsaved]').count() == 0 and 'Unsaved' not in pg.inner_text('[data-job-bar]'))
    R.check('Beta tag still there', pg.inner_text('header [data-beta-badge]').strip() == 'Beta')

    # icons: one style, one size; section colours the same in the side menu and the phone tab bar
    sizes = pg.evaluate("()=>[...document.querySelectorAll('[data-side-nav] svg.wd-ic, header svg.wd-ic, [data-home] [data-widget] header svg.wd-ic')].map(s=>s.getAttribute('width'))")
    R.check('line icons at 18 px in the side menu, header and card titles', len(sizes) > 10 and set(sizes) == {'18'}, set(sizes))
    R.check('side menu has no Font Awesome icons left', pg.locator('[data-side-nav] i.fa-solid').count() == 0)
    side = pg.evaluate(COLOR, '[data-side-nav] [data-nav]:not([aria-current])')
    want = {'preliminary': 'rgb(37, 99, 235)', 'jsa': 'rgb(245, 158, 11)', 'approval': 'rgb(219, 39, 119)', 'log': 'rgb(13, 148, 136)', 'compliance': 'rgb(22, 163, 74)', 'database': 'rgb(79, 70, 229)'}
    got = dict(zip(pg.evaluate("()=>[...document.querySelectorAll('[data-side-nav] [data-nav]:not([aria-current])')].map(e=>e.dataset.nav)"), side))
    R.check('section colours: Preliminary blue, JSA amber, Authorisation pink, Flight log teal, Compliance green, Database indigo', all(got.get(k) == v for k, v in want.items()), got)
    R.check('side menu labels in sentence case', all(t in pg.inner_text('[data-side-nav]') for t in ['Flight log', 'Compliance calendar', 'Database & settings']))

    # Current job card
    w = pg.evaluate("()=>[...document.querySelectorAll('[data-widget]')].map(e=>e.dataset.widget)")
    R.check('old layout moved: Current job, Quick actions, Flying conditions up top', w[:3] == ['nextjob', 'actions', 'conditions'], w)
    R.check('no separate Awaiting action or weather cards', not any(k in w for k in ['awaiting', 'weather', 'gonogo', 'daylight', 'sunpath', 'kp']), w)
    R.check('Flying conditions not hidden (some of the old cards were on)', 'conditions' in w)
    cj = pg.inner_text('[data-widget=nextjob]')
    R.check('Current job: Draft tag, job ID and date', pg.inner_text('[data-current-status]') == 'Draft' and pg.locator('[data-current-id]').inner_text().startswith('OP-') and pg.locator('[data-current-date]').count() == 1, cj[:200])
    n = int(pg.get_attribute('[data-current-missing]', 'data-current-missing'))
    R.check('red "N mandatory items left" pill', n > 0 and ('%d mandatory items left' % n) in cj and 'bg-rose-100' in pg.get_attribute('[data-current-missing]', 'class'))
    R.check('Awaiting action lives in the card', pg.locator('[data-widget=nextjob] [data-awaiting]').count() == 1)
    R.check('the open job\'s missing items are not listed twice', cj.count('mandatory item') == 1, cj[:400])
    R.check('one big purple Continue button', pg.locator('[data-widget=nextjob] [data-dash-continue]').count() == 1 and 'bg-violet-600' in pg.get_attribute('[data-dash-continue]', 'class') and 'Continue current job' in pg.inner_text('[data-dash-continue]'))

    # Quick actions
    tiles = pg.locator('[data-widget=actions] .wd-tile')
    labels = [t.strip() for t in tiles.all_inner_texts()]
    R.check('Quick actions: 5 tiles in order', labels == ['New operation', 'Log flights', 'Import radio logs', 'Plan & map', 'Export backup'], labels)
    boxes = [tiles.nth(i).bounding_box() for i in range(tiles.count())]
    R.check('one even row of equal tiles', len({round(x['width']) for x in boxes}) == 1 and len({round(x['y']) for x in boxes}) == 1, boxes)
    R.check('each tile has a coloured icon on top', all(tiles.nth(i).locator('svg.wd-ic').count() == 1 for i in range(5)))

    # Flying conditions
    R.check('one usual location search + Use my location', pg.locator('[data-widget=conditions] [data-wx-search]').count() == 1 and pg.locator('[data-widget=conditions] [data-wx-gps]').count() == 1)
    ct = pg.locator('[data-widget=conditions] [data-cond]')
    R.check('5 condition tiles', [ct.nth(i).get_attribute('data-cond') for i in range(ct.count())] == ['weather', 'gonogo', 'daylight', 'sunpath', 'kp'])
    R.check('"Set a location" not repeated', 'Set a location' not in pg.inner_text('[data-home]'))
    cb = [ct.nth(i).bounding_box() for i in range(5)]
    R.check('even row of tiles', len({round(x['width']) for x in cb}) == 1 and len({round(x['y']) for x in cb}) == 1)
    pg.click('[data-cond=kp]'); pg.wait_for_timeout(300)
    R.check('a tile opens its detail', pg.locator('[data-cond-detail=kp]').count() == 1)

    # text
    small = pg.evaluate(SMALL, '[data-home], header, [data-job-bar], [data-side-nav]')
    R.check('no text under 12 px or small all-caps on Home', not small, small[:8])
    R.check('no transition-all left', pg.evaluate("()=>document.querySelectorAll('[class*=transition-all]').length") == 0)
    R.check(':focus-visible outline on buttons, links and fields', pg.evaluate("()=>[...document.styleSheets].some(s=>{try{return [...s.cssRules].some(r=>/focus-visible/.test(r.selectorText||'')&&/button/.test(r.selectorText)&&/input/.test(r.selectorText))}catch(e){return false}})"))

    # actions still work
    pg.click('[data-current-show-missing]'); pg.wait_for_timeout(800)
    R.check('Show me what\'s missing goes to the first missing item', pg.locator('[data-nav][aria-current=page]').get_attribute('data-nav') != 'home')
    pg.click('[data-nav-home]'); pg.wait_for_timeout(800)
    pg.click('[data-dash-continue]'); pg.wait_for_timeout(600)
    R.check('Continue current job opens the job', pg.locator('[data-nav=preliminary][aria-current=page]').count() == 1)
    R.check('no page errors', not errs, errs[:3])
    pg.context.close()

    # phone
    pg, errs, dl = ctx_for(b, 'crp', {})
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.fill('input[name="operationName"]', 'Sunset shoot'); pg.click('[data-mtab=home]'); pg.wait_for_timeout(1500)
    vis = lambda s: pg.locator(s).first.is_visible()
    R.check('phone header: title, avatar, orange Save and a ⋯ menu', vis('[data-head-company]') and vis('[data-testid=account-chip]') and vis('[data-head-save]') and vis('[data-head-more]'))
    R.check('...New operation and Export PDF are not in the bar', not vis('[data-head-new]') and not vis('[data-head-pdf]'))
    hb, tb = pg.locator('[data-head-save]').bounding_box(), pg.locator('[data-head-tools]').bounding_box()
    R.check('Tools / HUD Studio / Flight log on a row under it', tb['y'] > hb['y'] + hb['height'] - 2 and vis('[data-head-tool=hud]'))
    pg.click('[data-head-more]'); pg.wait_for_timeout(300)
    R.check('⋯ menu holds New operation and Export PDF', vis('[data-head-menu-new]') and vis('[data-head-menu-pdf]'))
    pg.click('[data-head-more]', force=True); pg.wait_for_timeout(200)
    qb = [pg.locator('[data-widget=actions] .wd-tile').nth(i).bounding_box() for i in range(4)]
    R.check('Quick actions as a 2-column grid', abs(qb[0]['y'] - qb[1]['y']) < 2 and qb[2]['y'] > qb[0]['y'] + 10 and abs(qb[0]['x'] - qb[2]['x']) < 2)
    tabs = pg.locator('[data-mtab]')
    R.check('tab bar keeps 7 tabs with line icons', tabs.count() == 7 and pg.locator('[data-mtab] svg.wd-ic').count() == 7)
    tcol = dict(zip(pg.evaluate("()=>[...document.querySelectorAll('[data-mtab]')].map(e=>e.dataset.mtab)"), pg.evaluate(COLOR, '[data-mtab]')))
    R.check('tab bar uses the section colours', all(tcol.get(k) == v for k, v in want.items()), tcol)
    R.check('tab labels 11 px', pg.evaluate("()=>getComputedStyle(document.querySelector('[data-mtab]')).fontSize") == '11px')
    R.check('count badges still on the tabs', pg.locator('[data-mtab-left=preliminary]').count() == 1)
    R.check('body overflow-x is clip on phones', pg.evaluate("()=>getComputedStyle(document.body).overflowX") == 'clip')
    small = pg.evaluate(SMALL, '[data-home], header, [data-job-bar]')
    R.check('phone: no text under 12 px on Home', not small, small[:8])
    R.check('no page errors (phone)', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

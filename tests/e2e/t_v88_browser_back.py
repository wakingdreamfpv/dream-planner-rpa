# v8.8: the browser's Back and Forward follow the tabs and pop-ups. Navigation only: typing, saved data and the open job stay put.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
TAB = "()=>{const m={'Home':'home','Preliminary':'preliminary','JSA':'jsa','Authorisation':'approval','Flight Log':'log','Compliance':'compliance','Database':'database'};const b=[...document.querySelectorAll('[data-side-nav] button')].find(b=>/bg-violet-700|bg-blue-50 |bg-teal-700|bg-purple-800/.test(b.className));if(!b)return '';const t=b.innerText.trim();return m[Object.keys(m).find(k=>t.startsWith(k))]||t}"
MTAB = "()=>{const b=document.querySelector('[data-mobile-tabs] [aria-current=page]');return b&&b.dataset.mtab}"
UID = "()=>window.__wdFpState().overview.uid"
LOAD = "()=>{const b=[...document.querySelectorAll('button')].find(x=>x.innerText.trim()==='Load'&&x.offsetParent); b&&b.click(); return !!b}"
RISKS = "()=>window.__wdFpState().risks.map(r=>r.hazard).join('|')"
OUT = URL + 'icon-192.png'  # stands in for the page you came from
def tab(pg): return pg.evaluate(TAB)
def nav(pg, t): pg.locator('[data-side-nav] button', has_text=t).first.click(); pg.wait_for_timeout(450)
def back(pg, n=1):
    for _ in range(n): pg.evaluate('()=>{history.back()}'); pg.wait_for_timeout(600)
def fwd(pg): pg.evaluate('()=>{history.forward()}'); pg.wait_for_timeout(600)
def idx(pg): return pg.evaluate('()=>history.state.wdNav.i')

with sync_playwright() as p:
    b = p.chromium.launch()
    # ── 1. tabs, Forward, scroll, first screen ──
    pg, errs, dl = ctx_for(b, 'crp', start='home'); pg.goto(OUT); pg.goto(URL); pg.wait_for_timeout(5000)
    R.check('opens on Home', tab(pg) == 'home', tab(pg)); url0 = pg.url
    nav(pg, 'Preliminary'); pg.evaluate('()=>window.scrollTo(0,900)'); pg.wait_for_timeout(300)
    nav(pg, 'JSA'); pg.evaluate('()=>window.scrollTo(0,300)'); pg.wait_for_timeout(300)
    nav(pg, 'Flight Log'); uid = pg.evaluate(UID)
    back(pg); R.check('Back: Flight Log → JSA', tab(pg) == 'jsa', tab(pg))
    R.check('...where it was scrolled to', abs(pg.evaluate('scrollY') - 300) < 5, pg.evaluate('scrollY'))
    back(pg); R.check('Back: JSA → Preliminary', tab(pg) == 'preliminary', tab(pg))
    R.check('...where it was scrolled to', abs(pg.evaluate('scrollY') - 900) < 5, pg.evaluate('scrollY'))
    fwd(pg); R.check('Forward goes to JSA again', tab(pg) == 'jsa' and abs(pg.evaluate('scrollY') - 300) < 5, (tab(pg), pg.evaluate('scrollY')))
    fwd(pg); R.check('Forward to Flight Log', tab(pg) == 'log', tab(pg))
    back(pg, 3); R.check('Back to Home', tab(pg) == 'home' and idx(pg) == 0, (tab(pg), idx(pg)))
    R.check('the address never changed, same job open', pg.url == url0 and pg.evaluate(UID) == uid, pg.url)
    # several tabs without pressing: pressing the same tab twice adds nothing
    nav(pg, 'JSA'); nav(pg, 'JSA'); back(pg); R.check('same tab twice is one step', tab(pg) == 'home', tab(pg))

    # ── 2. sub-tabs ──
    nav(pg, 'Database'); pg.wait_for_timeout(500)
    ctab = "()=>{const b=[...document.querySelectorAll('[data-crew-tab]')].find(b=>/bg-(violet|slate)-(6|7|8)00|border-violet-[5-9]00/.test(b.className));return b&&b.dataset.crewTab}"
    pg.click('[data-crew-tab=pilot]'); pg.wait_for_timeout(300); pg.click('[data-crew-tab=register]'); pg.wait_for_timeout(800)
    pg.click('[data-cur-tab=oonp]'); pg.wait_for_timeout(300); was = pg.evaluate(ctab)
    back(pg); R.check('Back inside the register: OONP → All', tab(pg) == 'database' and pg.evaluate(ctab) == was == 'register', (pg.evaluate(ctab), was))
    back(pg); R.check('Back: Crew register → Pilots', pg.evaluate(ctab) == 'pilot' and tab(pg) == 'database', pg.evaluate(ctab))
    back(pg); R.check('Back: Pilots → Everyone', pg.evaluate(ctab) == 'all', pg.evaluate(ctab))
    fwd(pg); fwd(pg); fwd(pg); R.check('Forward reopens the register on OONP', pg.evaluate(ctab) == 'register' and 'violet' in pg.get_attribute('[data-cur-tab=oonp]', 'class').split('hover')[0], pg.evaluate(ctab))
    back(pg, 4); R.check('then Back to Home', tab(pg) == 'home', tab(pg))

    # ── 3. full-screen risk register: typed text kept, Back closes it, nothing left behind ──
    nav(pg, 'JSA')
    pg.locator('select:has(option[value=standardVlos])').first.select_option('standardVlos'); pg.evaluate(LOAD); pg.wait_for_timeout(900)
    full = "()=>document.querySelector('[data-risk-section]').dataset.riskSection"
    pg.locator('[data-risk-fullscreen]').first.click(); pg.wait_for_timeout(400); i0 = idx(pg)
    ce = pg.locator('[data-risk-section=full] [data-risk-register] table [contenteditable]').first
    ce.click(); pg.keyboard.press('Meta+a'); pg.keyboard.press('Control+a'); pg.keyboard.type('Typed then Back')
    back(pg)
    R.check('Back closes the full-screen risk register', pg.evaluate(full) == 'inline' and tab(pg) == 'jsa' and idx(pg) == i0 - 1, (pg.evaluate(full), tab(pg)))
    R.check('half-typed text is kept', 'Typed then Back' in pg.evaluate(RISKS), pg.evaluate(RISKS)[:200])
    fwd(pg); R.check('Forward doesn\'t get stuck on a closed panel', tab(pg) == 'jsa' and pg.evaluate(full) == 'inline' and idx(pg) == i0 - 1, idx(pg))
    pg.locator('[data-risk-fullscreen]').first.click(); pg.wait_for_timeout(400); pg.locator('[data-risk-fullscreen]').first.click(); pg.wait_for_timeout(500)
    R.check('closing it with its button leaves no extra step', idx(pg) == i0 - 1, idx(pg))
    back(pg); R.check('so the next Back goes to the page before', tab(pg) == 'home', tab(pg))

    # ── 4. typed text in a form survives Back and Forward, nothing is saved or undone by it ──
    nav(pg, 'Preliminary'); nm = pg.locator('input[name=operationName]'); nm.fill('Back button job'); pg.wait_for_timeout(300)
    nav(pg, 'JSA'); nav(pg, 'Preliminary'); nm.click(); pg.keyboard.press('End'); pg.keyboard.type(' two')
    n_saves = pg.evaluate("()=>window.__calls.filter(c=>c.t==='jobs').length"); before = get_db(pg)
    back(pg); back(pg); fwd(pg); fwd(pg)
    R.check('typing is still there after Back and Forward', nm.input_value() == 'Back button job two' and pg.evaluate("()=>window.__wdFpState().overview.operationName") == 'Back button job two', nm.input_value())
    after = get_db(pg)
    R.check('Back saved nothing and changed no job', after['draftPlans'] == before['draftPlans'] and after['savedPlans'] == before['savedPlans'] and pg.evaluate("()=>window.__calls.filter(c=>c.t==='jobs').length") == n_saves and pg.evaluate(UID) == uid)

    # ── 5. ops map and sign dialog ──
    pg.locator('[data-open-opsmap]').first.click(); pg.wait_for_timeout(1200)
    R.check('ops map open', pg.locator('[data-opsmap]').count() == 1)
    back(pg); R.check('Back closes the ops map', pg.locator('[data-opsmap]').count() == 0 and tab(pg) == 'preliminary', tab(pg))
    nav(pg, 'Authorisation'); pg.click('[data-sign-crp]'); pg.wait_for_timeout(500)
    R.check('sign dialog open', pg.locator('[data-testid=sign-dialog]').count() == 1)
    back(pg); R.check('Back closes the sign dialog, nothing signed', pg.locator('[data-testid=sign-dialog]').count() == 0 and tab(pg) == 'approval' and not pg.evaluate("()=>window.__wdFpState().approval.crpSigned"), tab(pg))
    # a pop-up that closes and moves to another tab in one click
    pg.click('[data-sign-rp]'); pg.wait_for_timeout(500); pg.click('[data-sig-review=jsa]'); pg.wait_for_timeout(700)
    R.check('"JSA & risks" in the sign dialog goes there', tab(pg) == 'jsa' and pg.locator('[data-testid=sign-dialog]').count() == 0, tab(pg))
    back(pg); R.check('...and one Back returns', tab(pg) == 'approval', tab(pg))

    # ── 6. "are you sure" still asks, and No keeps the panel and the step ──
    nav(pg, 'Database'); pg.click('[data-crew-tab=observer]'); pg.wait_for_timeout(700)
    pg.locator('[data-reg-train-device]').first.click(); pg.wait_for_timeout(500)
    pg.fill('[data-obs-f=name]', 'Olivia Obs'); pg.fill('[data-obs-f=phone]', '0400000000')
    pg.locator('[data-testid=reg-device-sheet] input[type=checkbox]').first.check()
    if pg.locator('[data-testid=reg-device-sheet] canvas').count():
        bx = pg.locator('[data-testid=reg-device-sheet] canvas').first; bx.scroll_into_view_if_needed(); q = bx.bounding_box()
        pg.mouse.move(q['x'] + 20, q['y'] + 20); pg.mouse.down(); pg.mouse.move(q['x'] + 90, q['y'] + 60, steps=8); pg.mouse.up(); pg.wait_for_timeout(300)
    pg.click('[data-obs-submit]'); pg.wait_for_timeout(500)
    R.check('second step of the sign-off is open', pg.locator('[data-crp-part]').count() == 1)
    pg.evaluate("()=>{window.__asked=[];window.confirm=(m)=>{window.__asked.push(m);return false}}"); i1 = idx(pg)
    back(pg); R.check('Back asks first; No keeps it open', pg.evaluate('window.__asked.length') == 1 and pg.locator('[data-crp-part]').count() == 1 and idx(pg) == i1, (pg.evaluate('window.__asked'), idx(pg), i1))
    pg.evaluate("()=>{window.confirm=()=>true}"); back(pg)
    R.check('Yes closes it', pg.locator('[data-testid=reg-device-sheet]').count() == 0 and tab(pg) == 'database', tab(pg))

    # ── 7. a #link opened in this tab, and a sign-in link's details ──
    nav(pg, 'Flight Log'); pg.evaluate("()=>{location.hash='#awaiting'}"); pg.wait_for_timeout(700)
    R.check('#awaiting opens Home and clears the address', tab(pg) == 'home' and '#' not in pg.url, (tab(pg), pg.url))
    back(pg); R.check('one Back returns to the Flight Log', tab(pg) == 'log' and '#' not in pg.url, (tab(pg), pg.url))
    pg.evaluate("()=>{history.replaceState(history.state,'',location.pathname+'#access_token=FAKE&refresh_token=FAKE&type=magiclink'); location.hash=''}"); pg.wait_for_timeout(900)
    u1 = pg.url; back(pg); u2 = pg.url; fwd(pg)
    R.check('a sign-in link\'s details aren\'t left behind Back', 'token' not in u1 + u2 + pg.url, (u1, u2, pg.url))

    # ── 8. reload with a panel open, then out of the site from the first screen ──
    nav(pg, 'JSA'); pg.locator('[data-risk-fullscreen]').first.click(); pg.wait_for_timeout(400); i2 = idx(pg)
    pg.reload(); pg.wait_for_timeout(5000)
    R.check('reload with a panel open: the step for it is gone', idx(pg) == i2 - 1 and pg.evaluate(full) == 'inline', (idx(pg), i2))
    for _ in range(idx(pg)): back(pg)
    R.check('first screen reached', idx(pg) == 0 and pg.url == url0, idx(pg))
    pg.go_back(); pg.wait_for_timeout(800)
    R.check('one more Back leaves the site (no trap)', pg.url == OUT, pg.url)
    R.check('no page errors', not errs, errs[:3]); pg.context.close()

    # ── 9. opened from an emailed link: the first screen is where the link leads ──
    job = {'id': 'job-ax', 'plan_uid': 'uid-ax', 'title': 'Linked job', 'status': 'planning', 'created_by': 'u-crp', 'updated_at': '2026-12-10T00:00:00Z',
           'plan': {'id': 'OP-2026-950', 'title': 'Linked job', 'status': 'draft', 'savedAt': '2026-12-10T00:00:00Z', 'overview': {'uid': 'uid-ax', 'identifier': 'OP-2026-950', 'operationName': 'Linked job'}, 'approval': {}}}
    pg, errs, dl = ctx_for(b, 'crp', {'jobs': [job]}, 'home'); pg.goto(OUT); pg.goto(URL + '#crew-log=job-ax'); pg.wait_for_timeout(12000)
    R.check('job link opens the job and clears the address', tab(pg) == 'log' and '#' not in pg.url, (tab(pg), pg.url, dl[:2]))
    R.check('...as the first screen', idx(pg) == 0, idx(pg))
    nav(pg, 'JSA'); back(pg); R.check('Back returns to where the link led', tab(pg) == 'log' and pg.evaluate(UID) == 'uid-ax', tab(pg))
    # opening another job, then Back: the page changes, the open job doesn't
    R.check('no page errors (link)', not errs, errs[:3]); pg.context.close()

    # ── 9b. a link opened behind a welcome pop-up (both at start-up) is used once and never comes back ──
    pg, errs, dl = ctx_for(b, 'anon', None, 'home'); pg.goto(URL + '?sample'); pg.wait_for_timeout(6000)
    nm = pg.locator('input[name=operationName]'); R.check('?sample opens the sample, address cleared', 'Suncorp' in nm.input_value() and '?' not in pg.url, pg.url)
    nm.fill('Changed by me'); seen = []
    nav(pg, 'JSA'); pg.locator('[data-risk-fullscreen]').first.click(); pg.wait_for_timeout(400)
    for _ in range(idx(pg)): back(pg); seen.append(pg.url)
    R.check('Back to the start: the link isn\'t there or opened again', idx(pg) == 0 and not any('sample' in u for u in seen) and pg.evaluate("()=>window.__wdFpState().overview.operationName") == 'Changed by me', seen)
    R.check('no page errors (?sample)', not errs, errs[:2]); pg.context.close()

    # ── 10. phone ──
    pg, errs, dl = ctx_for(b, 'crp', start='home'); pg.set_viewport_size({'width': 390, 'height': 800}); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.click('[data-mtab=jsa]'); pg.wait_for_timeout(500); pg.click('[data-mtab=log]'); pg.wait_for_timeout(500)
    back(pg); a = pg.evaluate(MTAB); back(pg); R.check('phone tabs: Back twice returns to Home', a == 'jsa' and pg.evaluate(MTAB) == 'home', (a, pg.evaluate(MTAB)))
    R.check('no page errors (phone)', not errs, errs[:3]); pg.context.close()

    # ── 11. the single offline file ──
    ctx = b.new_context(viewport={'width': 1400, 'height': 950}); ctx.add_init_script("try{localStorage.setItem('wd_welcomed','1');localStorage.setItem('wd_free_intro','1')}catch(e){}")
    pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.goto('file://' + os.path.join(ROOT, 'dist-single', 'index.html').replace(' ', '%20')); pg.wait_for_timeout(5000)
    nav(pg, 'JSA'); nav(pg, 'Flight Log'); back(pg); a = tab(pg); fwd(pg)
    R.check('offline file: Back and Forward work', a == 'jsa' and tab(pg) == 'log', (a, tab(pg)))
    R.check('no page errors (offline file)', not errs, errs[:3])
    b.close()
R.done()

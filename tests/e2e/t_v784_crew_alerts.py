# v7.84: the CRP is emailed (edge function "crew-alert") when crew set a password, do the EVLOS observer sign-off, or sign
# on for a job as an observer. The planner asks the function after each of these; the function decides what's new.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
RPC = r"""window.__RPC = {
  get_observer_form: () => ({ data: { job: { title: 'Bridge Shoot', start_date: '2026-11-20' }, company: 'Waking Dream FPV', overview: { location: 'Story Bridge', rpic: 'Test Pilot' }, jsa: {}, risks: [] }, error: null }),
  observer_link_status: (a) => ({ data: /0432/.test(a.p_phone) ? { current: true, due: '2027-09-01', signed: [] } : { current: false }, error: null }),
  sign_job_brief_link: () => ({ data: 'sig1', error: null }),
  submit_observer_signoff: () => ({ data: 'so1', error: null }),
};"""
def alerts(pg, ev): return [c for c in pg.evaluate('window.__calls') if c.get('invoke') == 'crew-alert' and (c.get('body') or {}).get('event') == ev]
with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. a pilot sets their password from the account panel
    pg, errs, dl = ctx_for(b, 'pilot'); pg.goto(URL); pg.wait_for_timeout(6000)
    pg.click('[data-testid=account-chip]'); pg.wait_for_timeout(800)
    pg.click('[data-testid=account-modal] [data-testid=pw-change]'); pg.wait_for_timeout(400)
    f = pg.locator('[data-testid=account-modal] [data-testid=setpw-form] input[type=password]')
    R.check('no email before a password is saved', not alerts(pg, 'password'))
    f.nth(0).fill('a-good-password-1'); f.nth(1).fill('a-good-password-1'); pg.click('[data-testid=account-modal] [data-testid=setpw-form] button[type=submit]'); pg.wait_for_timeout(800)
    R.check('password set: the CRP email is asked for', len(alerts(pg, 'password')) == 1)
    R.check('no page errors (pilot)', not errs, errs[:3])
    pg.context.close()
    # 2. a trained observer signs on for a job from the link (no login)
    pg, errs, dl = ctx_for(b, 'anon', {}, extra=RPC)
    pg.goto(URL + '#observer=' + 'c' * 64); pg.wait_for_timeout(3500)
    pg.fill('[data-obs-who-name]', 'Obs One'); pg.fill('[data-obs-who-phone]', '0432 785 806'); pg.click('[data-obs-who-go]'); pg.wait_for_timeout(800)
    R.check('nothing sent before signing', not alerts(pg, 'sweep'))
    pg.check('[data-testid=brief-ok]')
    if pg.locator('[data-testid=brief-sig] button:has-text("Type my name")').count(): pg.click('[data-testid=brief-sig] button:has-text("Type my name")')
    pg.fill('[data-sig-typed]', 'Obs One'); pg.click('[data-brief-submit]'); pg.wait_for_timeout(800)
    R.check('signed on: the CRP email is asked for', pg.locator('[data-brief-done=brief]').count() == 1 and len(alerts(pg, 'sweep')) == 1)
    R.check('no page errors (observer link)', not errs, errs[:3])
    pg.context.close()
    # 3. the CRP can turn these emails off
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(1200)
    ok = pg.evaluate("()=>!!document.querySelector('[data-event=crew_alerts]')")
    if not ok:
        pg.evaluate("()=>{[...document.querySelectorAll('summary,button')].filter(b=>/Email notifications/.test(b.innerText)).forEach(b=>b.click())}"); pg.wait_for_timeout(800)
        ok = pg.evaluate("()=>!!document.querySelector('[data-event=crew_alerts]')")
    R.check('Email notifications: crew password / EVLOS sign-on switch', ok)
    b.close()
R.done()

# v8.1: Add a team member: tick pilot induction (with EVLOS / OONP / night to assess), EVLOS spotter training, or both.
# The spotter sign-off register lives in Crew › EVLOS spotters. Invite on an existing row opens the same choices.
# The pilot's induction starts with the approvals the CRP asked for ticked.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SEED = {'invites': [], 'people': [{'id': 'p9', 'full_name': 'Ivy Invitee', 'role': 'pilot', 'email': 'ivy@example.com', 'active': True}]}
RPC = r"""window.__RPC = { observer_register: () => ({ data: [], error: null }), create_observer_token: () => ({ data: 'b'.repeat(64), error: null }) };"""
def calls(pg, k, v): return [c for c in pg.evaluate('window.__calls') if c.get(k) == v]
row = lambda n: f'[data-crew-person="{n}"]'
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.goto(URL); pg.wait_for_timeout(6000)
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(1200)
    if pg.get_attribute('[data-dbfold="dbsec-crew-users"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-crew-users"]')
    pg.wait_for_timeout(1500)
    # spotter register in the EVLOS spotters tab
    pg.click('[data-crew-tab=observer]'); pg.wait_for_timeout(1000)
    R.check('EVLOS spotters tab has the spotter sign-off register', pg.locator('[data-crew-spotter-reg] [data-obs-register]').count() == 1)
    pg.click('[data-crew-tab=register]'); pg.wait_for_timeout(800)
    R.check('Register tab no longer repeats it', pg.locator('[data-obs-register]').count() == 0 and pg.locator('[data-crew-reg=currency]').count() == 1)
    pg.click('[data-crew-tab=all]'); pg.wait_for_timeout(300)
    # add: nothing ticked
    pg.click('[data-crew-add]'); pg.wait_for_timeout(300)
    pg.fill('[data-add-name]', 'Bella Both'); pg.click('[data-add-go=list]'); pg.wait_for_timeout(200)
    R.check('must tick something', 'Tick what' in pg.inner_text('[data-add-err]'))
    R.check('approval ticks only show with pilot induction', pg.locator('[data-add-appr]').count() == 0)
    pg.click('[data-add-kind=pilot]'); pg.wait_for_timeout(200)
    R.check('pilot induction shows EVLOS / OONP / Night', all(pg.locator(f'[data-add-appr={a}]').count() == 1 for a in ['evlos', 'oonp', 'night']))
    pg.click('[data-add-appr=oonp]'); pg.click('[data-add-appr=evlos]'); pg.click('[data-add-kind=observer]'); pg.wait_for_timeout(200)
    st = pg.inner_text('[data-add-steps]')
    R.check('steps cover both, with the approvals', 'Pilot:' in st and 'EVLOS spotter:' in st and 'OONP' in st and 'EVLOS' in st, st)
    R.check('button sends both', 'both' in pg.inner_text('[data-add-go=send]'))
    pg.click('[data-add-go=send]'); pg.wait_for_timeout(300)
    R.check('pilot induction needs an email', 'Add their email' in pg.inner_text('[data-add-err]'))
    pg.fill('[data-add-email]', 'bella@example.com'); pg.fill('[data-add-phone]', '0400 000 111'); pg.click('[data-add-go=send]'); pg.wait_for_timeout(1500)
    inv = calls(pg, 'invoke', 'invite-user'); nt = [c for c in calls(pg, 'invoke', 'notify') if c['body'].get('event') == 'observer_link']
    R.check('invited as a pilot with OONP + EVLOS to assess', inv and inv[-1]['body']['role'] == 'pilot' and sorted(inv[-1]['body'].get('approvals') or []) == ['evlos', 'oonp'], inv[-1:])
    R.check('spotter training link emailed to them', nt and nt[-1]['body']['email'] == 'bella@example.com' and nt[-1]['body']['training'] is True and '#observer=' in nt[-1]['body']['link'])
    R.check('one row, both pilot and spotter', pg.locator(row('Bella Both')).count() == 1)
    db = get_db(pg)
    R.check('saved as pilot and spotter', any(x['name'] == 'Bella Both' for x in db['pilots']) and 'Bella Both' in db['observers'], (db.get('observers'),))
    R.check('message says both were sent', 'Induction invite sent' in pg.inner_text('[data-crew-list]') and 'training link emailed' in pg.inner_text('[data-crew-list]'))
    # pilot only, no approvals: no approvals key sent
    pg.click('[data-crew-add]'); pg.click('[data-add-kind=pilot]'); pg.fill('[data-add-name]', 'Pete Plain'); pg.fill('[data-add-email]', 'pete@example.com'); pg.click('[data-add-go=send]'); pg.wait_for_timeout(1200)
    inv = calls(pg, 'invoke', 'invite-user')
    R.check('pilot without extras: no approvals sent, no training link', inv[-1]['body']['email'] == 'pete@example.com' and not inv[-1]['body'].get('approvals') and len([c for c in calls(pg, 'invoke', 'notify') if c['body'].get('event') == 'observer_link']) == 1)
    # existing pilot with no login: Invite opens the same choices
    pg.click(row('Ivy Invitee') + ' [data-crew-next]'); pg.wait_for_timeout(500)
    R.check('Invite on a row opens the choices, name filled', pg.locator('[data-add-member]').count() == 1 and pg.input_value('[data-add-name]') == 'Ivy Invitee' and pg.is_checked('[data-add-kind=pilot]'))
    pg.click('[data-add-appr=night]'); pg.click('[data-add-go=send]'); pg.wait_for_timeout(1200)
    inv = calls(pg, 'invoke', 'invite-user')
    R.check('existing person invited with Night to assess', inv[-1]['body']['email'] == 'ivy@example.com' and inv[-1]['body'].get('approvals') == ['night'], inv[-1:])
    # spotter only, train on this device
    pg.click('[data-crew-add]'); pg.click('[data-add-kind=observer]'); pg.fill('[data-add-name]', 'Dev Device'); pg.click('[data-add-go=device]'); pg.wait_for_timeout(1500)
    R.check('train on this device opens the sheet on the EVLOS spotters tab', pg.locator('[data-testid=reg-device-sheet]').count() == 1 and pg.get_attribute('[data-crew-tab=observer]', 'class').find('bg-slate-800') >= 0)
    R.check('no page errors (CRP)', not errs, errs[:3])
    pg.context.close()
    # ── the pilot's induction starts with what the CRP asked for ──
    pg, errs, dl = ctx_for(b, 'pilot', {}, extra="window.__META={invited_by:'Michael Rubio',welcomed_at:'x',approvals:['oonp','evlos']};"); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.click('[data-testid=account-chip]'); pg.wait_for_timeout(1500)
    pg.locator('[data-testid=ind-open]:visible').first.click(); pg.wait_for_timeout(1200)
    R.check('induction: OONP and EVLOS pre-ticked, night not', pg.is_checked('[data-testid=appr-oonp]') and pg.is_checked('[data-testid=appr-evlos]') and not pg.is_checked('[data-testid=appr-night]'))
    R.check('induction says the CRP asked for them', 'asked to assess you for' in pg.inner_text('[data-appr-asked]'))
    R.check('no page errors (pilot)', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

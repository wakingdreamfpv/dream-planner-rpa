# v8.25: fuller crew profile (login dates, sign-offs held and missing, training links, flights & crew time, history),
# further sign-offs for pilots who are already inducted, and spotter -> pilot.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
CERT = lambda pid, c, d='2026-05-07', due='2027-05-07': {'person_id': pid, 'competency': c, 'check_date': d, 'next_due': due, 'assessor': 'Michael Rubio (CRP)'}
SEED = {
 'profiles': [{'id': 'u-crp', 'email': 'mike@wakingdreamfpv.com', 'full_name': 'Michael Rubio', 'role': 'crp', 'active': True},
              {'id': 'u-bh', 'email': 'bh@example.com', 'full_name': 'Brendan Holl', 'role': 'pilot', 'active': True, 'created_at': '2026-12-28T01:00:00Z'},
              {'id': 'u-sam', 'email': 'sam@example.com', 'full_name': 'Sam Spotter', 'role': 'observer', 'active': True}],
 'people': [{'id': 'p1', 'full_name': 'Brendan Holl', 'role': 'pilot', 'email': 'bh@example.com', 'user_id': 'u-bh', 'active': True, 'arn': '126'},
            {'id': 'p2', 'full_name': 'Sam Spotter', 'role': 'observer', 'email': 'sam@example.com', 'user_id': 'u-sam', 'active': True}],
 'certifications': [CERT('p1', 'induction'), CERT('p1', 'evlos'), CERT('p1', 'type:Mavic 4 Pro'), CERT('p1', 'night', '2025-01-01', '2026-01-01'), CERT('p2', 'evlos_observer')],
 'signoff_records': [{'id': 'ind1', 'type': 'pilot_induction', 'status': 'draft', 'person_id': 'p1', 'created_at': '2026-12-28T03:00:00Z', 'people': {'user_id': 'u-bh', 'email': 'bh@example.com', 'full_name': 'Brendan Holl'}}],
 'pilot_hours': [{'person_id': 'p1', 'rpa_type': 'Mavic 4 Pro', 'flights': 3, 'seconds': 4500}],
 'training_requests': [],
}
RPC = r"""window.__RPC = {
  crew_currency: () => ({ data: (window.__T.certifications || []).map(c => ({ ...c, due: c.next_due, status: c.next_due < '2026-12-29' ? 'expired' : 'current' })), error: null }),
  create_training_request: (a) => { const id = 'rq' + (window.__T.training_requests.length + 1); window.__T.training_requests.unshift({ id, person_id: a.p_person, items: a.p_items, note: a.p_note, created_at: new Date().toISOString(), cancelled_at: null }); return { data: id, error: null }; },
  cancel_training_request: (a) => { window.__T.training_requests.forEach(r => { if (r.id === a.p_id) r.cancelled_at = new Date().toISOString(); }); return { data: null, error: null }; },
  record_check: (a) => { window.__T.certifications.push({ person_id: a.p_person, competency: a.p_competency, check_date: a.p_check_date, next_due: '2027-12-01', assessor: a.p_assessor }); return { data: 'c1', error: null }; },
  create_observer_token: () => ({ data: 'a'.repeat(64), error: null }),
  crew_history: () => window.__NOHIST ? ({ data: null, error: { message: 'Could not find the function public.crew_history in the schema cache' } }) : ({ data: { login: { invited_at: '2026-12-27T01:00:00Z', created_at: '2026-12-28T01:00:00Z', last_sign_in_at: '2026-12-29T02:00:00Z' }, items: [
     { at: '2026-12-29T03:00:00Z', kind: 'email', text: 'Job pack', job: 'NYE Fireworks' }, { at: '2026-12-28T05:00:00Z', kind: 'signature', text: 'Signed as RPIC (own login)', job: 'NYE Fireworks' }, { at: '2026-12-27T01:00:00Z', kind: 'email', text: 'Invited to the planner as pilot' }] }, error: null }) };"""
calls = lambda pg, k, v: [c for c in pg.evaluate('window.__calls') if c.get(k) == v]
row = lambda n: f'[data-crew-person="{n}"]'
def crew(pg):
    pg.wait_for_timeout(5500); pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(1000)
    if pg.get_attribute('[data-dbfold="dbsec-crew-users"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-crew-users"]')
    pg.wait_for_timeout(1500)
def openp(pg, n): pg.click(f'[data-crew-name="{n}"]'); pg.wait_for_selector('[data-profile-tab]', timeout=8000); pg.wait_for_timeout(300)
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.set_viewport_size({'width': 1200, 'height': 1000}); pg.goto(URL); crew(pg)
    st = pg.inner_text(row('Brendan Holl') + ' [data-crew-status]')
    R.check('already signed off by the CRP: shows inducted, not "started"', 'inducted' in st and 'not submitted' not in st, st)
    openp(pg, 'Brendan Holl')
    t = pg.inner_text('[data-testid=crew-profile]')
    R.check('overview: login created, invited, last signed in', '28 Dec 2026' in pg.inner_text('[data-profile-created]') and '27 Dec 2026' in pg.inner_text('[data-profile-invited]') and '29 Dec 2026' in pg.inner_text('[data-profile-lastin]'), t[:300])
    pg.click('[data-profile-tab=signoffs]'); pg.wait_for_timeout(200)
    have = pg.eval_on_selector_all('[data-have]', 'e=>e.map(x=>x.dataset.have)'); need = pg.eval_on_selector_all('[data-need]', 'e=>e.map(x=>x.dataset.need)')
    R.check('signed off for', set(have) == {'induction', 'evlos', 'type:Mavic 4 Pro'}, have)
    R.check('not signed off for: OONP, spotter, and night (expired)', {'oonp', 'night', 'evlos_observer'} <= set(need) and 'expired' in pg.inner_text('[data-need=night]') and 'evlos' not in need, need)
    if pg.locator('[data-need-types]').count(): pg.click('[data-need-types]'); pg.wait_for_timeout(150)
    R.check('aircraft not yet signed off are listed', any(x.startswith('type:') for x in pg.eval_on_selector_all('[data-need]', 'e=>e.map(x=>x.dataset.need)')))
    pg.click('[data-need-pick=oonp]'); pg.fill('[data-train-note]', 'Bring your logbook'); pg.click('[data-train-send]'); pg.wait_for_timeout(900)
    rq = calls(pg, 'rpc', 'create_training_request')
    R.check('training link: request made and emailed', len(rq) == 1 and rq[0]['args']['p_items'] == ['oonp'] and rq[0]['args']['p_note'] == 'Bring your logbook' and len(calls(pg, 'invoke', 'training-link')) == 1 and 'emailed to bh@example.com' in pg.inner_text('[data-profile-msg]'), rq)
    R.check('the open request shows', 'OONP' in pg.inner_text('[data-profile-request]'))
    pg.click('[data-profile-req-cancel]'); pg.wait_for_timeout(700)
    R.check('and can be cancelled', pg.locator('[data-profile-request]').count() == 0)
    pg.click('[data-need-pick=night]'); pg.click('[data-train-record]'); pg.fill('[data-record-date]', '2026-12-01'); pg.click('[data-record-go]'); pg.wait_for_timeout(900)
    rc = calls(pg, 'rpc', 'record_check')
    R.check('already checked: recorded with the date it happened', len(rc) == 1 and rc[0]['args']['p_competency'] == 'night' and rc[0]['args']['p_check_date'] == '2026-12-01' and pg.locator('[data-have=night]').count() == 1, rc)
    pg.click('[data-profile-tab=flights]'); pg.wait_for_timeout(200)
    R.check('hours flown and by aircraft', '1h 15m' in pg.inner_text('[data-profile-flown]') and 'Mavic 4 Pro' in pg.inner_text('[data-profile-hours]'))
    R.check('crew time shown', 'crew time' in pg.inner_text('[data-profile-crewtime]'))
    pg.click('[data-profile-tab=history]'); pg.wait_for_timeout(200)
    R.check('history lists emails and signatures', pg.locator('[data-hist]').count() == 3)
    pg.click('[data-hist-filter=signature]'); pg.wait_for_timeout(150)
    R.check('history can be filtered', pg.locator('[data-hist]').count() == 1 and 'NYE Fireworks' in pg.inner_text('[data-hist]'))
    pg.set_viewport_size({'width': 375, 'height': 800}); pg.wait_for_timeout(300)
    for k in ('overview', 'signoffs', 'flights', 'history'):
        pg.click(f'[data-profile-tab={k}]'); pg.wait_for_timeout(150)
        R.check(f'phone: {k} fits', pg.evaluate("()=>{const e=document.querySelector('[data-testid=crew-profile]');return e.scrollWidth<=e.clientWidth+1}"))
    pg.set_viewport_size({'width': 1200, 'height': 1000})
    pg.click('[data-profile-tab=overview]'); pg.click('[data-profile-reset]'); pg.wait_for_timeout(500)
    R.check('password reset is noted for the history', any(c.get('t') == 'crew_events' and c['payload']['person_id'] == 'p1' for c in pg.evaluate('window.__calls')))
    pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    # spotter -> pilot
    openp(pg, 'Sam Spotter'); pg.click('[data-profile-tab=signoffs]'); pg.click('[data-need-pick=evlos]'); pg.wait_for_timeout(150)
    R.check('spotter: says it makes them a pilot login, not a sign-off', 'until you certify' in pg.inner_text('[data-train-stepup]'))
    pg.click('[data-train-send]'); pg.wait_for_timeout(1200)
    last = calls(pg, 'rpc', 'create_training_request')[-1]['args']
    R.check('spotter moved up: pilot login + induction asked for', any(c.get('t') == 'profiles' and c.get('op') == 'update' and c['payload'] == {'role': 'pilot'} for c in pg.evaluate('window.__calls')) and set(last['p_items']) == {'induction', 'evlos'} and last['p_person'] == 'p2', last)
    R.check('nothing certified by that', not any(c['args']['p_person'] == 'p2' for c in calls(pg, 'rpc', 'record_check')))
    pg.keyboard.press('Escape')
    # set-up step not run yet
    pg.evaluate('window.__NOHIST = true'); pg.wait_for_timeout(300); openp(pg, 'Brendan Holl'); pg.click('[data-profile-tab=history]'); pg.wait_for_timeout(200)
    R.check('history says which set-up step is missing', '0024' in pg.inner_text('[data-hist-setup]'))
    R.check('no page errors (CRP)', not errs, errs[:3])

    # the pilot: inducted, asked for OONP
    PS = {'people': [{'id': 'pp-p1', 'user_id': 'u-p1', 'full_name': 'Test Pilot', 'email': 'pilot@test.com', 'phone': '04', 'arn': '1', 'repl_no': '1', 'nok_name': 'N', 'nok_phone': '0', 'total_hours': 42}],
          'fleet_types': [{'name': 'Pavo 20 Pro', 'active': True}], 'certifications': [CERT('pp-p1', 'induction'), CERT('pp-p1', 'type:Pavo 20 Pro')],
          'signoff_records': [{'id': 'old', 'type': 'pilot_induction', 'status': 'certified', 'person_id': 'pp-p1', 'created_at': '2026-05-07T00:00:00Z', 'answers': {'types': ['Pavo 20 Pro'], 'typeHours': {'Pavo 20 Pro': 20}, 'declaration': True}}],
          'training_requests': [{'id': 'rq1', 'person_id': 'pp-p1', 'items': ['oonp'], 'note': 'Bring your logbook', 'requested_by_name': 'Michael Rubio', 'created_at': '2026-12-29T00:00:00Z', 'cancelled_at': None}]}
    pg, errs, dl = ctx_for(b, 'pilot', PS, extra="window.__RPC = { submit_induction: () => ({ data: null, error: null }) };"); pg.goto(URL); pg.wait_for_timeout(5500)
    pg.evaluate("window.dispatchEvent(new Event('wd-open-account'))"); pg.wait_for_timeout(1200)
    f = pg.locator('[data-testid=further-signoff]').first
    R.check('pilot sees the next sign-off and the note', 'OONP' in f.inner_text() and 'Bring your logbook' in f.inner_text())
    pg.locator('[data-testid=further-open] >> visible=true').first.click(); pg.wait_for_timeout(900)
    R.check('form is for that sign-off, filled from last time, unsigned', 'Further sign-off: OONP' in pg.inner_text('[data-testid=ind-form]') and pg.is_checked('[data-testid=appr-oonp]') and pg.input_value('[data-type-hours="Pavo 20 Pro"]') == '20' and not pg.is_checked('[data-testid=ind-decl]'))
    pg.click('[data-testid=ind-save]'); pg.wait_for_timeout(700)
    ins = [c for c in pg.evaluate('window.__calls') if c.get('t') == 'signoff_records' and c.get('op') == 'insert']
    R.check('kept as its own record; the signed induction is untouched', len(ins) == 1 and ins[0]['payload']['answers']['upgrade'] == ['oonp'] and pg.evaluate("window.__T.signoff_records.find(r=>r.id==='old').status") == 'certified', ins)
    R.check('no page errors (pilot)', not errs, errs[:3])

    # the CRP reviews it: only OONP is ticked
    CS = {'people': SEED['people'], 'signoff_records': [{'id': 'up1', 'type': 'pilot_induction', 'status': 'awaiting_crp', 'person_id': 'p1', 'created_at': '2026-12-29T00:00:00Z', 'person_signed_at': '2026-12-29T00:00:00Z', 'upgrade': ['oonp'],
          'answers': {'upgrade': ['oonp'], 'types': ['Mavic 4 Pro'], 'approvals': ['oonp'], 'declaration': True}, 'people': {'user_id': 'u-bh', 'email': 'bh@example.com', 'full_name': 'Brendan Holl'}}], 'profiles': SEED['profiles'], 'certifications': SEED['certifications']}
    pg, errs, dl = ctx_for(b, 'crp', CS, extra=RPC); pg.goto(URL); crew(pg)
    R.check('crew list: OONP sign-off to review', 'OONP sign-off submitted' in pg.inner_text(row('Brendan Holl') + ' [data-crew-status]'), pg.inner_text(row('Brendan Holl')))
    pg.click(row('Brendan Holl') + ' [data-crew-next]'); pg.wait_for_timeout(1000)
    R.check('review ticks only OONP', pg.is_checked('[data-testid=chk-oonp]') and not pg.is_checked('[data-testid=chk-induction]') and not pg.is_checked('[data-testid=chk-type]'))
    R.check('no page errors (review)', not errs, errs[:3])
    b.close()
R.done() if hasattr(R, 'done') else None

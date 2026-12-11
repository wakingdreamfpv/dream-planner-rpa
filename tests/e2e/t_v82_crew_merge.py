# v8.2: merge duplicate crew (typos, Rob/Robert, a middle name), jobs keep counting for the kept person; two spotters typed
# in one box become two crew members; a spotter the CRP already trained can be recorded as trained.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SEED = {
 'profiles': [{'id': 'u-crp', 'email': 'mike@wakingdreamfpv.com', 'full_name': 'Michael Rubio', 'role': 'crp', 'active': True},
              {'id': 'u-joel', 'email': 'joelskerman@gmail.com', 'full_name': 'Joel Skerman', 'role': 'observer', 'active': True},
              {'id': 'u-sam', 'email': 'info@runikfilms.com', 'full_name': 'Samuel Perez', 'role': 'observer', 'active': True}],
 'people': [{'id': 'pj', 'full_name': 'Joel Skerman', 'role': 'observer', 'email': 'joelskerman@gmail.com', 'user_id': 'u-joel', 'active': True},
            {'id': 'ps', 'full_name': 'Samuel Perez', 'role': 'observer', 'email': 'info@runikfilms.com', 'user_id': 'u-sam', 'active': True},
            {'id': 'psd', 'full_name': 'Samuel David Perez', 'role': 'observer', 'active': True},
            {'id': 'pr', 'full_name': 'Robert Mulally', 'role': 'observer', 'active': True}],
}
RPC = r"""window.__RPC = { observer_register: () => ({ data: [], error: null }),
  merge_people: (a, T) => { const d = (T.people || []).find(p => p.id === a.p_drop); if (d) { d.active = false; d.merged_into = a.p_keep; } return { data: { ok: true, jobs: 2, checks: 0 }, error: null }; },
  record_check: () => ({ data: 'c1', error: null }) };"""
def calls(pg, k, v): return [c for c in pg.evaluate('window.__calls') if c.get(k) == v]
row = lambda n: f'[data-crew-person="{n}"]'
def open_crew(pg):
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(1200)
    if pg.get_attribute('[data-dbfold="dbsec-crew-users"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-crew-users"]')
    pg.wait_for_timeout(1500)
SET_LISTS = """(o)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const d=JSON.parse(g.result);Object.assign(d,o);st.put(JSON.stringify(d),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.set_viewport_size({'width': 1300, 'height': 1000}); pg.goto(URL); pg.wait_for_timeout(6000)
    pg.evaluate(SET_LISTS, {'observers': ['Joel Skermen', 'Rob Mulallay', 'Rob Mulally', 'Pip Humphrys, Kalvin Gueli']})
    pg.reload(); pg.wait_for_timeout(6000); open_crew(pg)
    # two spotters in one entry are split
    db = get_db(pg)
    R.check('"Pip Humphrys, Kalvin Gueli" became two spotters', 'Pip Humphrys' in db['observers'] and 'Kalvin Gueli' in db['observers'] and not any(',' in o for o in db['observers']), db['observers'])
    R.check('two rows, no combined row', pg.locator(row('Pip Humphrys')).count() == 1 and pg.locator(row('Kalvin Gueli')).count() == 1 and pg.locator(row('Pip Humphrys, Kalvin Gueli')).count() == 0)
    dup = pg.inner_text('[data-crew-dupes]')
    R.check('duplicates spotted: Joel typo, Rob/Robert, Samuel with a middle name', all(x in dup for x in ['Joel Skermen', 'Rob Mulally', 'Rob Mulallay', 'Samuel David Perez']), dup)
    R.check('Pip and Kalvin are not suggested', 'Pip' not in dup and 'Kalvin' not in dup)
    # Joel: local typo into the login
    pg.click('[data-crew-dupe-merge="Joel Skermen"]'); pg.wait_for_timeout(300)
    R.check('merge explains past jobs are kept', 'count for' in pg.inner_text('[data-crew-merge]') and pg.locator('[data-crew-merge-swap]').count() == 0)
    pg.click('[data-crew-merge-go]'); pg.wait_for_timeout(1200)
    db = get_db(pg)
    R.check('Joel Skermen gone from the list, remembered as Joel Skerman', 'Joel Skermen' not in db['observers'] and (db.get('crewAliases') or {}).get('joel skermen') == 'Joel Skerman', db.get('crewAliases'))
    R.check('one Joel row', pg.locator(row('Joel Skermen')).count() == 0 and pg.locator(row('Joel Skerman')).count() == 1)
    # Rob x2 into Robert (who has an account record)
    for n in ['Rob Mulallay', 'Rob Mulally']:
        pg.click(f'[data-crew-dupe-merge="{n}"]'); pg.wait_for_timeout(300)
        R.check(f'{n} merges into Robert Mulally (the account record)', 'into Robert Mulally' in pg.inner_text('[data-crew-merge] h3'), pg.inner_text('[data-crew-merge] h3'))
        pg.click('[data-crew-merge-go]'); pg.wait_for_timeout(1000)
    db = get_db(pg); al = db.get('crewAliases') or {}
    R.check('both Robs now count for Robert', al.get('rob mulally') == 'Robert Mulally' and al.get('rob mulallay') == 'Robert Mulally' and not any(o.startswith('Rob ') for o in db['observers']), (al, db['observers']))
    R.check('Robert keeps the spotter tick', 'Robert Mulally' in db['observers'])
    # Samuel: two account records → merge_people
    pg.click('[data-crew-dupe-merge="Samuel David Perez"]'); pg.wait_for_timeout(300); pg.click('[data-crew-merge-go]'); pg.wait_for_timeout(1500)
    mp = calls(pg, 'rpc', 'merge_people')
    R.check('Samuel David Perez merged into Samuel Perez in the account', mp and mp[-1]['args'] == {'p_keep': 'ps', 'p_drop': 'psd'}, mp)
    R.check('no duplicates left to suggest', pg.locator('[data-crew-dupes]').count() == 0)
    # jobs that name an old spelling are sent with the kept name
    R.check('a job naming "Joel Skermen" goes to the account as Joel Skerman', pg.evaluate("()=>{const a=window.wdCrewAliases||{};return a['joel skermen']}") == 'Joel Skerman')
    # Robert: already trained by Mike
    R.check('Robert shows a "record as trained" button', pg.locator('[data-crew-trained="Robert Mulally"]').count() == 1)
    pg.click('[data-crew-trained="Robert Mulally"]'); pg.wait_for_timeout(300)
    pg.fill('[data-crew-trained-date]', '2026-11-20'); pg.click('[data-crew-trained-go]'); pg.wait_for_timeout(1200)
    rc = calls(pg, 'rpc', 'record_check')
    R.check('recorded as an EVLOS spotter sign-off by the CRP on that date', rc and rc[-1]['args']['p_person'] == 'pr' and rc[-1]['args']['p_competency'] == 'evlos_observer' and rc[-1]['args']['p_check_date'] == '2026-11-20' and 'CRP' in rc[-1]['args']['p_assessor'], rc[-1:])
    R.check('message confirms it', 'trained EVLOS spotter' in pg.inner_text('[data-crew-msg]'))
    # a local-only spotter gets an account record first
    pg.click('[data-crew-trained="Kalvin Gueli"]'); pg.wait_for_timeout(300); pg.click('[data-crew-trained-go]'); pg.wait_for_timeout(1200)
    ins = [c for c in pg.evaluate('window.__calls') if c.get('t') == 'people' and c.get('op') == 'insert']
    rc = calls(pg, 'rpc', 'record_check')
    R.check('Kalvin: crew record made, then the sign-off', ins and ins[-1]['payload']['full_name'] == 'Kalvin Gueli' and rc[-1]['args']['p_person'].startswith('people-'), (ins[-1:], rc[-1:]))
    # adding two spotters in one go from a job box
    pg.evaluate(SET_LISTS, {'observers': []}); 
    R.check('no page errors', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

# v8.28: the upload card on a draft that saves itself (live sync), in a pilot's company job, and with no account.
import sys, os, json, tempfile; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
def edgetx(day, hh, mm, v):
    rows = ['Date,Time,FM,Alt(m),GSpd(kmh),RxBt(V),GPS']
    st = lambda s: '%s,%02d:%02d:%02d.000' % (day, hh, mm + s // 60, s % 60)
    for s in range(0, 5): rows.append(st(s) + ',OK,12,0,%.1f,-37.81 144.96' % v)
    for s in range(5, 95): rows.append(st(s) + ',ACRO,%d,%d,%.1f,-37.81 144.96' % (12 + min(30, s - 5), 20 if s > 8 else 0, v - (s - 5) * 0.01))
    for s in range(95, 100): rows.append(st(s) + ',OK,12,0,%.1f,-37.81 144.96' % (v - 1))
    return '\n'.join(rows) + '\n'
tmp = tempfile.mkdtemp(); F1 = os.path.join(tmp, 'Nazgul5-2026-12-20-100000.csv'); open(F1, 'w').write(edgetx('2026-12-20', 10, 0, 25.0))
PLAN = {'overview': {'uid': 'u1', 'identifier': 'OP-2026-0101', 'operationName': 'Gardens', 'location': 'Park', 'clientName': 'Council', 'startTime': '09:00', 'endTime': '17:00', 'operationDate': '2026-12-20', 'taskOverview': 'Flythrough', 'rpaTypes': ['Nazgul 5']},
        'jsa': {'airspaceClass': 'G', 'operationTypes': ['VLOS']}, 'risks': [], 'approval': {'rpName': 'Dmitry Mishchenko'}, 'title': 'Gardens', 'savedAt': '2026-12-10T00:00:00.000Z', 'id': 'OP-2026-0101'}
SEED = {'jobs': [{'id': 'j1', 'plan_uid': 'u1', 'op_id': 'OP-2026-0101', 'title': 'Gardens', 'status': 'draft', 'start_date': '2026-12-20', 'rev': 3, 'plan': PLAN, 'updated_at': '2026-12-10T00:00:00Z'}],
        'job_heads': [{'plan_uid': 'u1', 'job_id': 'j1', 'rev': 3, 'status': 'draft', 'updated_name': 'Michael Rubio', 'updated_device': 'dev-other'}]}
RPC = r"""window.__RPC = {
  save_job: (a, T) => { T.jobs = T.jobs || []; T.job_heads = T.job_heads || []; const r = a.p_row; let j = T.jobs.find(x => x.plan_uid === r.plan_uid);
    window.__saves = (window.__saves || []).concat([{ base: a.p_base_rev, plan: JSON.parse(JSON.stringify(r.plan)) }]);
    if (j && a.p_base_rev != null && j.rev !== a.p_base_rev && JSON.stringify(j.plan) !== JSON.stringify(r.plan))
      return { data: { conflict: true, id: j.id, rev: j.rev, plan: JSON.parse(JSON.stringify(j.plan)), status: j.status, updated_name: 'Ben Curseri', updated_device: 'dev-ben' }, error: null };
    if (!j) { j = { id: 'j-' + r.plan_uid, plan_uid: r.plan_uid, rev: 0 }; T.jobs.push(j); }
    Object.assign(j, { title: r.title, status: r.status, plan: JSON.parse(JSON.stringify(r.plan)), rev: j.rev + 1, updated_device: a.p_device });
    let h = T.job_heads.find(x => x.plan_uid === r.plan_uid); if (!h) { h = { plan_uid: r.plan_uid, job_id: j.id }; T.job_heads.push(h); } Object.assign(h, { rev: j.rev, status: j.status, updated_name: 'Michael Rubio', updated_device: a.p_device });
    return { data: { ok: true, id: j.id, rev: j.rev }, error: null }; } };
window.__remote = (patch, opts) => { const T = window.__SEED; const j = T.jobs.find(x => x.plan_uid === 'u1'); const p = JSON.parse(JSON.stringify(j.plan));
  Object.keys(patch).forEach(k => { p[k] = Object.assign({}, p[k] || {}, patch[k]); }); j.plan = p; j.rev++;
  if (!(opts && opts.quiet)) { const h = T.job_heads.find(x => x.plan_uid === 'u1'); h.rev = j.rev; h.updated_name = 'Ben Curseri'; h.updated_device = 'dev-ben'; window.dispatchEvent(new Event('wd-heads-refresh')); } return j.rev; };"""
def job(pg): return pg.evaluate("()=>JSON.parse(JSON.stringify(window.__SEED.jobs.find(x=>x.plan_uid==='u1')))")
OPEN = """()=>{const bs=[...document.querySelectorAll('button')].filter(b=>b.innerText.trim().startsWith('Resume')&&b.offsetParent);
  const b=bs.find(b=>{let e=b;for(let i=0;i<6&&e;i++){e=e.parentElement;if(e&&e.innerText.includes('OP-2026-0101')&&!(e.innerText.match(/OP-\d{4}-\d{4}/g)||[]).some(x=>x!=='OP-2026-0101'))return true}return false});if(b)b.click();return !!b}"""
def open_job(pg):
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(800)
    if pg.get_attribute('[data-dbfold="dbsec-drafts"]', 'data-open') != '1': pg.click('[data-fold-toggle="dbsec-drafts"]')
    pg.wait_for_timeout(600); ok = pg.evaluate(OPEN); pg.wait_for_timeout(800)
    if pg.locator('[data-auto-draft-discard]').count(): pg.click('[data-auto-draft-discard]'); pg.wait_for_timeout(1500)
    return ok

st = lambda pg: pg.get_attribute('[data-log-upload]', 'data-log-upload') if pg.locator('[data-log-upload]').count() else None
def wait(pg, want, ms=12000):
    for _ in range(ms // 100):
        if st(pg) == want: return True
        pg.wait_for_timeout(100)
    return False
USED = []
def dump(pg):
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(1000)
    with pg.expect_file_chooser() as fc: pg.click('[data-log-dump]')
    fc.value.set_files([F1]); pg.wait_for_selector('[data-dump-apply]')
    for i in range(pg.locator('[data-testid=log-dump] select').count()):
        s = pg.locator('[data-testid=log-dump] select').nth(i)
        v = s.evaluate("e=>{const o=[...e.options].find(o=>o.value&&(o.value==='Nazgul 5'||o.text.includes('Nazgul 5')));return o?o.value:(([...e.options].find(o=>o.value)||{}).value||'')}"); s.select_option(v, timeout=3000); USED.append(v)
    pg.wait_for_timeout(200); pg.click('[data-dump-apply]')
with sync_playwright() as p:
    b = p.chromium.launch()
    # a draft with live sync: nothing to press
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.goto(URL); pg.wait_for_timeout(8000); open_job(pg); pg.wait_for_timeout(1500)
    dump(pg); pg.wait_for_selector('[data-log-upload]', timeout=5000); R.check('draft: no Save asked for, it is uploading by itself', st(pg) in ('wait', 'sending', 'done') and pg.locator('[data-upload-save]').count() == 0, st(pg))
    R.check('draft: finishes by itself', wait(pg, 'done'), st(pg))
    n = pg.evaluate("(r)=>window.__T.jobs.map(j=>((((((j.plan||{}).log||{}).rpaLogs||{})[r]||{}).flights)||[]).length)", USED[0])
    R.check('...and the account has the flight, on one job', sorted(n)[-1] == 1 and sum(n) == 1, n); R.check('no page errors (draft)', not errs, errs[:3]); pg.context.close()
    # a pilot's company job
    CJ = {'id': 'job-m', 'plan_uid': 'u1', 'op_id': 'OP-2026-0101', 'title': 'Gardens', 'status': 'approved', 'plan': PLAN}
    pg, errs, dl = ctx_for(b, 'pilot', {'jobs': [CJ], 'job_crew': [{'job_id': 'job-m', 'person_id': 'pp-p1', 'job_role': 'pilot'}]}, 'home'); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate("window.dispatchEvent(new CustomEvent('wd-open-cloud-job',{detail:{id:'job-m'}}))"); pg.wait_for_timeout(5000)
    dump(pg); R.check('pilot: says it is not sent yet and what to press', wait(pg, 'crew') and 'Log completed flight' in pg.inner_text('[data-log-upload]'), st(pg))
    pg.click('[data-upload-close]'); pg.wait_for_timeout(200)
    pg.evaluate(JS_INC, 'Log Completed Flight'); pg.wait_for_timeout(2500)
    R.check('pilot: sent', any('Log completed' in d and 'sent to the CRP' in d for d in dl), dl[-2:])
    R.check('pilot: no card left saying otherwise', st(pg) in (None, 'done'), st(pg)); R.check('no page errors (pilot)', not errs, errs[:3]); pg.context.close()
    # free edition
    pg, errs, dl = ctx_for(b, None); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate("window.dispatchEvent(new CustomEvent('wd-log-upload',{detail:{n:1,starts:[5],rows:[{uid:'x',title:'Mine',n:1,starts:[5]}]}}))")
    R.check('no account: says saved on this device, never uploaded', wait(pg, 'local', 3000) and 'pload' not in pg.inner_text('[data-log-upload]'), st(pg)); R.check('no page errors (free)', not errs, errs[:3])
    b.close()
R.done()

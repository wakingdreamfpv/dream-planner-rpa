# v8.9: one device never clashes with its own earlier save, and the "changed in two places" pop-up shows what differs.
# Slow replies, a lost reply, and the account's copy coming back before the reply all used to look like another device.
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
PLAN = {'overview': {'uid': 'u1', 'identifier': 'OP-2026-0101', 'operationName': 'Gardens', 'location': 'Park', 'clientName': 'Council', 'startTime': '09:00', 'endTime': '17:00', 'operationDate': '2026-12-20', 'taskOverview': 'Flythrough', 'rpaTypes': []},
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
def val(pg, n): return pg.input_value(f'[name="{n}"]')

# the account stores each save straight away, but the reply is slow (or lost)
SLOW = r"""{ const sv = sessionStorage.getItem('t_seed'); if (sv) window.__SEED = JSON.parse(sv); }""" + RPC + r"""
{ const real = window.__RPC.save_job; window.__delay = 0; window.__lose = 0; window.__inflight = 0; window.__maxInflight = 0;
  window.__RPC.save_job = (a, T) => { const r = real(a, T); if (r.data && r.data.conflict) window.__refused = (window.__refused || 0) + 1;
    window.__inflight++; window.__maxInflight = Math.max(window.__maxInflight, window.__inflight); const lose = window.__lose > 0 ? (window.__lose--, true) : false;
    return new Promise(res => setTimeout(() => { window.__inflight--; res(lose ? { data: null, error: { message: 'Failed to fetch' } } : r); }, window.__delay)); }; }"""
def pops(pg): return pg.locator('[data-reconcile]').count()
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=SLOW); pg.goto(URL); pg.wait_for_timeout(8000)
    open_job(pg); pg.wait_for_timeout(1500)
    pg.evaluate("()=>{window.__delay=9000}")
    # 1) keep typing while replies are slow, and the account's copy comes back first
    seen = 0
    for i, (f, v) in enumerate([('operationName', 'Wildlands'), ('location', 'Showgrounds'), ('operationName', 'Wildlands 2026'), ('location', 'Brisbane Showgrounds'), ('startTime', '08:30'), ('operationName', 'Wildlands 2026 NYE')]):
        pg.fill(f'[name="{f}"]', v); pg.wait_for_timeout(2200); pg.evaluate("()=>window.dispatchEvent(new Event('wd-heads-refresh'))"); pg.wait_for_timeout(2200); seen = max(seen, pops(pg))
    R.check('one browser, slow connection: no "changed in two places"', seen == 0, pg.inner_text('[data-reconcile]') if pops(pg) else seen)
    if pops(pg): R.done(); sys.exit(1)
    R.check('what was typed is still in the form', val(pg, 'operationName') == 'Wildlands 2026 NYE' and val(pg, 'location') == 'Brisbane Showgrounds', val(pg, 'operationName'))
    pg.evaluate("()=>{window.__delay=0}"); pg.wait_for_timeout(22000)
    o = job(pg)['plan']['overview']
    R.check('the account ends up with the latest of everything', o['operationName'] == 'Wildlands 2026 NYE' and o['location'] == 'Brisbane Showgrounds' and o['startTime'] == '08:30', o)
    R.check('saves of one job go one at a time', pg.evaluate('window.__maxInflight') == 1, pg.evaluate('window.__maxInflight'))
    # 2) the reply is lost after the account stored it; the same field is then changed again
    pg.evaluate("()=>{window.__lose=1;window.__refused=0}"); pg.fill('[name="startTime"]', '07:00'); pg.wait_for_timeout(5500)
    pg.fill('[name="startTime"]', '06:15'); pg.wait_for_timeout(8000)
    R.check('lost reply: no pop-up, latest value saved', pops(pg) == 0 and val(pg, 'startTime') == '06:15' and job(pg)['plan']['overview']['startTime'] == '06:15', job(pg)['plan']['overview']['startTime'])
    # 3) lost reply, then the page is reloaded before the next change
    pg.evaluate("()=>{window.__delay=20000}"); pg.fill('[name="endTime"]', '22:00')
    pg.wait_for_function("()=>window.__SEED.jobs.find(x=>x.plan_uid==='u1').plan.overview.endTime==='22:00'", timeout=15000)
    pg.evaluate("()=>sessionStorage.setItem('t_seed', JSON.stringify(window.__SEED))")
    pg.reload(); pg.wait_for_timeout(8000); open_job(pg); pg.wait_for_timeout(1500)
    pg.fill('[name="endTime"]', '23:30'); pg.wait_for_timeout(8000)
    R.check('lost reply then reload: no pop-up, latest value saved', pops(pg) == 0 and job(pg)['plan']['overview']['endTime'] == '23:30', job(pg)['plan']['overview']['endTime'])
    # an edit made while the save is under way, or just after it, is saved without touching anything else
    n0 = len(pg.evaluate('()=>window.__saves||[]')); pg.fill('[name="location"]', 'Gate 1')
    for _ in range(80):
        if len(pg.evaluate('()=>window.__saves||[]')) > n0 or pg.locator('[data-live-sync=saving]').count(): break
        pg.wait_for_timeout(50)
    pg.wait_for_timeout(300); pg.fill('[name="location"]', 'Gate 2'); pg.wait_for_timeout(9000)
    R.check('an edit just after an auto-save is saved too', job(pg)['plan']['overview']['location'] == 'Gate 2', job(pg)['plan']['overview']['location'])
    n1 = len(pg.evaluate('()=>window.__saves||[]')); pg.wait_for_timeout(9000)
    R.check('nothing keeps saving when nothing changes', len(pg.evaluate('()=>window.__saves||[]')) == n1)
    # 4) really another device: history joins by itself, the same field still asks, and the difference is visible
    pg.fill('[name="taskOverview"]', 'Fly the crowd line, then the stage, then the gardens path at dusk, then back to the launch point beside the sound desk and hold. Finish at 9 pm.'); pg.wait_for_timeout(200)
    pg.evaluate("""()=>{ const T=window.__SEED, j=T.jobs.find(x=>x.plan_uid==='u1'); const h=(j.plan.history||[]).map(e=>e.kind==='edit'?{...e,at:new Date().toISOString(),sections:['JSA › from Ben'],text:'Changed JSA › from Ben'}:e);
      j.plan = {...j.plan, history:h}; window.__remote({ overview: { taskOverview: 'Fly the crowd line, then the stage, then the gardens path at dusk, then back to the launch point beside the sound desk and hold. Finish at 10 pm.' } }); }"""); pg.wait_for_timeout(3500)
    labels = pg.eval_on_selector_all('[data-reconcile-clash]', 'e=>e.map(x=>x.dataset.reconcileClash)')
    R.check('another device: only the real clash is asked about, not the job history', labels == ['Operation details › task overview'], labels)
    marks = pg.eval_on_selector_all('[data-reconcile] mark', 'e=>e.map(x=>x.innerText.trim())')
    R.check('the part that differs is highlighted', marks == ['9', '10'], marks)
    pg.click('[data-reconcile-pick=mine]'); pg.click('[data-reconcile-save]'); pg.wait_for_timeout(11000)
    h = job(pg)['plan']['history']; ed = [e for e in h if e['kind'] == 'edit']
    R.check('history keeps the other device\'s entry and ours', any('JSA › from Ben' in e['sections'] and 'Operation details › location' in e['sections'] for e in ed), [e['sections'][-6:] for e in ed])
    R.check('no page errors', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

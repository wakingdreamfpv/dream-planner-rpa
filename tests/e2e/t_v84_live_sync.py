# v8.4: live sync. Jobs carry a revision; changes from another device arrive by themselves; nothing changed here → taken in
# place; different parts changed → merged; the same field changed on both → Reconcile pop-up with the differences to pick;
# the open draft saves itself; a save refused because another device saved first is merged and sent again;
# an emailed signature on an older version shows what changed and offers to send the new version.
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
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', SEED, extra=RPC); pg.goto(URL); pg.wait_for_timeout(8000)
    db = get_db(pg)
    R.check('the job comes down from the account', any((x.get('overview') or {}).get('uid') == 'u1' for x in db.get('draftPlans', [])))
    R.check('its revision is remembered', (pg.evaluate("()=>JSON.parse(localStorage.getItem('wd_job_rev')||'{}').u1") or 0) >= 3)
    open_job(pg); pg.wait_for_timeout(1500); pg.evaluate("()=>window.__SEED.jobs[0].rev"); base0 = job(pg)['rev']
    R.check('job open', val(pg, 'operationName') == 'Gardens', val(pg, 'operationName'))
    R.check('live sync shown', pg.locator('[data-live-sync]').count() == 1)
    # 1) changed elsewhere, nothing changed here → updated in place
    pg.evaluate("()=>window.__remote({ overview: { location: 'City Park' } })"); pg.wait_for_timeout(3500)
    R.check('another device\'s change shows here by itself', val(pg, 'location') == 'City Park', val(pg, 'location'))
    R.check('a note says who changed what', 'Updated from Ben Curseri' in pg.inner_text('[data-job-note]') and 'location' in pg.inner_text('[data-job-note]').lower(), pg.inner_text('[data-job-note]') if pg.locator('[data-job-note]').count() else '')
    R.check('still on the same page (not sent back to the start)', pg.locator('[name="location"]').is_visible())
    R.check('revision moved on', pg.evaluate("()=>JSON.parse(localStorage.getItem('wd_job_rev')||'{}').u1") == base0 + 1)
    # 2) edit here + different edit there → merged, then saved by itself on top of the new revision
    pg.fill('[name="operationName"]', 'Enchanted Gardens'); pg.wait_for_timeout(300)
    pg.evaluate("()=>window.__remote({ overview: { clientName: 'Brisbane City Council' } })"); pg.wait_for_timeout(3500)
    R.check('merged: my name change kept', val(pg, 'operationName') == 'Enchanted Gardens')
    R.check('merged: their client change brought in', pg.input_value('[name="clientName"]') == 'Brisbane City Council', pg.input_value('[name="clientName"]'))
    pg.wait_for_timeout(6000)
    j = job(pg); sv = pg.evaluate("()=>window.__saves||[]")
    R.check('saved to the account by itself, with both changes', j['plan']['overview']['operationName'] == 'Enchanted Gardens' and j['plan']['overview']['clientName'] == 'Brisbane City Council', j['plan']['overview'])
    R.check('saved on top of the revision it merged with', sv and sv[-1]['base'] == base0 + 2, [s['base'] for s in sv])
    R.check('chip says synced', pg.get_attribute('[data-live-sync]', 'data-live-sync') == 'synced', pg.get_attribute('[data-live-sync]', 'data-live-sync'))
    # 3) same field changed in both → Reconcile
    pg.fill('[name="startTime"]', '08:00'); pg.wait_for_timeout(200)
    pg.evaluate("()=>window.__remote({ overview: { startTime: '10:00' } })"); pg.wait_for_timeout(3500)
    R.check('Reconcile pop-up for the clash', pg.locator('[data-reconcile]').count() == 1 and pg.locator('[data-reconcile-clash]').count() == 1, pg.locator('[data-reconcile-clash]').count())
    txt = pg.inner_text('[data-reconcile]')
    R.check('it shows both values and who', '08:00' in txt and '10:00' in txt and 'Ben Curseri' in txt and 'start time' in txt.lower(), txt[:300])
    R.check('chip says changes to review', pg.get_attribute('[data-live-sync]', 'data-live-sync') == 'review')
    nsv = len(pg.evaluate("()=>window.__saves||[]")); pg.wait_for_timeout(4000)
    R.check('nothing is saved while it waits for you', len(pg.evaluate("()=>window.__saves||[]")) == nsv)
    pg.click('[data-reconcile-pick=theirs]'); pg.click('[data-reconcile-save]'); pg.wait_for_timeout(5000)
    R.check('their time taken', val(pg, 'startTime') == '10:00')
    j = job(pg)
    R.check('reconciled version saved to the account', j['plan']['overview']['startTime'] == '10:00' and j['plan']['overview']['operationName'] == 'Enchanted Gardens' and pg.evaluate("()=>(window.__saves||[]).slice(-1)[0].base") == base0 + 4, (j['plan']['overview'], pg.evaluate("()=>(window.__saves||[]).slice(-1)[0].base")))
    # 4) a save refused (another device saved, this one didn't hear yet) → merged and sent again
    pg.evaluate("()=>window.__remote({ jsa: { airspaceClass: 'C' } }, { quiet: true })")
    pg.fill('[name="location"]', 'City Botanic Gardens'); pg.wait_for_timeout(9000)
    j = job(pg); sv = pg.evaluate("()=>window.__saves||[]")
    R.check('refused save merged and sent again: both changes in the account', j['plan']['overview']['location'] == 'City Botanic Gardens' and j['plan']['jsa']['airspaceClass'] == 'C', (j['plan']['overview'].get('location'), j['plan']['jsa'].get('airspaceClass'), [s['base'] for s in sv]))
    R.check('no page errors', not errs, errs[:3])
    pg.context.close()
    # 5) an emailed signature on an older version: what changed + send the new version
    SEED2 = json.loads(json.dumps(SEED))
    SEED2['sign_requests'] = [{'id': 'sr1', 'role': 'rpic', 'name': 'Dmitry Mishchenko', 'email': 'd@example.com', 'fingerprint': 'sha256:old', 'signed_at': '2026-12-10T21:00:00Z', 'signature': {'method': 'click'}, 'applied_at': None, 'plan_uid': 'u1'}]
    old = json.loads(json.dumps(PLAN)); old['overview']['location'] = 'Somewhere else'; old['jsa']['airspaceClass'] = 'D'
    SEED2['plan_snapshots'] = [{'plan_uid': 'u1', 'fingerprint': 'sha256:old', 'plan': old}]
    pg, errs, dl = ctx_for(b, 'crp', SEED2, extra=RPC); pg.goto(URL); pg.wait_for_timeout(8000)
    open_job(pg); pg.wait_for_timeout(4000)
    R.check('pop-up: signed an earlier version', pg.locator('[data-oldsig]').count() == 1 and 'Dmitry Mishchenko signed an earlier version' in pg.inner_text('[data-oldsig]'))
    ch = pg.inner_text('[data-oldsig-changes]') if pg.locator('[data-oldsig-changes]').count() else ''
    R.check('it lists what changed since', 'Operation details' in ch and 'JSA' in ch, ch)
    R.check('one button to email the new version', 'Email Dmitry the new version to sign' in pg.inner_text('[data-oldsig-resend]'))
    pg.click('[data-oldsig-resend]'); pg.wait_for_timeout(1200)
    R.check('opens Email for signing with Dmitry', pg.locator('[data-oldsig]').count() == 0 and 'Dmitry' in pg.inner_text('body') and any(c.get('rpc') == 'sign_request_applied' for c in pg.evaluate('window.__calls')))
    R.check('no page errors (2)', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

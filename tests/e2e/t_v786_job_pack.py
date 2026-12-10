# v7.86: crew job pack. After the CRP saves an approved plan to the cloud, the planner makes the PDF (WHS view) once per
# approval and records it (set_job_pack); the job-pack function emails it with a summary before the job. "Send to crew now".
import sys, os, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
EXTRA = r"""window.__RPC = { set_job_pack: (a, T) => { T.job_packs = [{ job_id: a.p_job_id, pdf_path: a.p_path, approved_key: a.p_key, ready_at: new Date().toISOString(), sent_key: null }]; return { data: null, error: null }; } };
window.__INVOKE = (name, body, T) => { if (name !== 'job-pack') return null; (T.job_packs || []).forEach(p => { p.sent_key = p.approved_key; p.sent_at = new Date().toISOString(); p.sent_to = ['a@b.com', 'c@d.com']; }); return { data: { ok: true, sent: 2 }, error: null }; };"""
def calls(pg, k, v): return [c for c in pg.evaluate('window.__calls') if c.get(k) == v]
with sync_playwright() as p:
    b = p.chromium.launch()
    seed = {'jobs': [{'id': 'jobs-p', 'plan_uid': 'uid-pack', 'title': 'Pack test', 'status': 'approved', 'start_date': '2026-12-20'}]}
    pg, errs, dl = ctx_for(b, 'crp', seed, extra=EXTRA); pg.goto(URL); pg.wait_for_timeout(5000)
    pg.evaluate("()=>{const st=window.__WD_SUPABASE_MOCK__.storage; const f=st.from; st.from=(bk)=>{const o=f(bk); return {...o, upload: async (path, blob)=>{window.__calls.push({upload: bk, path, type: blob && blob.type, head: blob ? await blob.slice(0,5).text() : '', size: blob && blob.size}); return {error:null};}}}}")
    plan = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']; plan['overview']['uid'] = 'uid-pack'
    plan['approval'].update({'crpName': 'Michael Rubio', 'crpSigned': True, 'rpSigned': True, 'flightAuthApproved': True, 'approvedAt': '2026-12-10T01:00:00.000Z'})
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-p',uid:'uid-pack',title:'Pack test',status:'approved'},plan:p}}))", plan)
    pg.wait_for_timeout(2500)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(1000)
    R.check('job pack bar on an approved company job', pg.locator('[data-jobpack]').count() == 1 and '9am the day before' in pg.inner_text('[data-jobpack]'))
    pg.evaluate("()=>window.dispatchEvent(new CustomEvent('wd-job-synced',{detail:{ok:true,jobId:'jobs-p',uid:'uid-pack'}}))")
    pg.wait_for_function("()=>window.__calls.some(c=>c.rpc==='set_job_pack')", timeout=90000); pg.wait_for_timeout(800)
    up = calls(pg, 'upload', 'plan-pdfs'); sj = calls(pg, 'rpc', 'set_job_pack')
    R.check('the job pack PDF is made and uploaded', up and up[-1]['head'] == '%PDF-' and '/pack-jobs-p-' in up[-1]['path'], up[-1:])
    R.check('recorded for this approval', sj and sj[-1]['args']['p_key'] == '2026-12-10T01:00:00.000Z' and sj[-1]['args']['p_path'] == up[-1]['path'])
    R.check('bar says it is ready', pg.locator('[data-jobpack=ready]').count() == 1)
    pg.evaluate("()=>window.dispatchEvent(new CustomEvent('wd-job-synced',{detail:{ok:true,jobId:'jobs-p',uid:'uid-pack'}}))"); pg.wait_for_timeout(2500)
    R.check('saving again does not make it again', len(calls(pg, 'rpc', 'set_job_pack')) == 1)
    pg.click('[data-jobpack-now]'); pg.wait_for_timeout(1500)
    inv = calls(pg, 'invoke', 'job-pack')
    R.check('Send to crew now', inv and inv[-1]['body'] == {'event': 'now', 'job_id': 'jobs-p'} and 'Sent to 2 people' in pg.inner_text('[data-jobpack]'))
    R.check('bar shows it was emailed', pg.locator('[data-jobpack=sent]').count() == 1)
    R.check('no page errors', not errs, errs[:3])
    pg.context.close()
    # drafts: no job pack
    pg, errs, dl = ctx_for(b, 'crp', seed, extra=EXTRA); pg.goto(URL); pg.wait_for_timeout(5000)
    plan['approval'].update({'flightAuthApproved': False});
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'jobs-p',uid:'uid-pack',title:'Pack test',status:'draft'},plan:p}}))", plan); pg.wait_for_timeout(2500)
    pg.evaluate("()=>window.dispatchEvent(new CustomEvent('wd-job-synced',{detail:{ok:true,jobId:'jobs-p',uid:'uid-pack'}}))"); pg.wait_for_timeout(3000)
    pg.evaluate(JS_INC, 'Authorisation'); pg.wait_for_timeout(800)
    R.check('draft: no job pack made or shown', not calls(pg, 'rpc', 'set_job_pack') and pg.locator('[data-jobpack]').count() == 0)
    b.close()
R.done()

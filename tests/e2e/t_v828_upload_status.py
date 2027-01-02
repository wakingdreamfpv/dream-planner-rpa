# v8.28: the flight log upload card: reading → uploading → finished, and what it says when it can't finish by itself.
import sys, os, tempfile; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server(); SHOTS = os.environ.get('WD_SHOTS')
SET_LOCAL = """(d)=>new Promise(r=>{const q=indexedDB.open('wakingdream_planner',1);q.onsuccess=()=>{const st=q.result.transaction('kv','readwrite').objectStore('kv');const g=st.get('rpas_database');g.onsuccess=()=>{const x=g.result?JSON.parse(g.result):{};Object.assign(x,d);st.put(JSON.stringify(x),'rpas_database');st.transaction.oncomplete=()=>r(1)}}})"""
def edgetx(day, hh):
    rows = ['Date,Time,FM,Alt(m),GSpd(kmh),RxBt(V),GPS']; st = lambda s: '%s,%02d:%02d:%02d.000' % (day, hh, s // 60, s % 60)
    for s in range(0, 5): rows.append(st(s) + ',OK,12,0,25.0,-27.4 153.0')
    for s in range(5, 95): rows.append(st(s) + ',ACRO,%d,20,%.1f,-27.4 153.0' % (12 + min(30, s - 5), 25 - s * 0.01))
    for s in range(95, 100): rows.append(st(s) + ',OK,12,0,24.0,-27.4 153.0')
    return '\n'.join(rows) + '\n'
tmp = tempfile.mkdtemp(); F = []
for h in (8, 9, 10, 11): F.append(os.path.join(tmp, 'Nazgul5-2026-11-15-%02d0000.csv' % h)); open(F[-1], 'w').write(edgetx('2026-11-15', h))
FLEET = {'Nazgul 5': {'weight': 0.65, 'cells': '6', 'radioModel': 'Nazgul5'}}
def job(uid, op, title, status='draft', ap=None): return {'id': op, 'title': title, 'savedAt': '2026-11-10T00:00:00Z', 'status': status, 'approval': ap or {}, 'log': {}, 'overview': {'uid': uid, 'identifier': op, 'operationName': title, 'operationDate': '2026-11-15', 'rpaTypes': ['Nazgul 5']}}
RPC = """window.__mode='slow'; window.__RPC = { save_job: (a, T) => new Promise(res => { const m = window.__mode;
  if (m === 'fail') return res({ data: null, error: { message: 'Server is busy' } });
  const go = () => { if (window.__hold) return setTimeout(go, 50); window.__last = a.p_row; res({ data: { ok: true, id: 'j-' + a.p_row.plan_uid, rev: (window.__r = (window.__r || 0) + 1) }, error: null }); }; go(); }) }; window.__hold = true;"""
st = lambda pg: pg.get_attribute('[data-log-upload]', 'data-log-upload') if pg.locator('[data-log-upload]').count() else None
def wait(pg, want, ms=12000):
    for _ in range(ms // 100):
        if st(pg) == want: return True
        pg.wait_for_timeout(100)
    return False
def shot(pg, n):
    if SHOTS: pg.screenshot(path=os.path.join(SHOTS, n + '.png'))
def start(b, seed_local, tab='home', role='crp', extra=''):
    pg, errs, dl = ctx_for(b, role, seed={'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Waking Dream FPV'}}, 'hash': 'h0'}]}, start=tab,
                           extra="localStorage.setItem('wd_setup_synced', JSON.stringify({hash:'h0'}));localStorage.setItem('wd_tlm_clock','local');" + RPC + extra)
    pg.goto(URL); pg.wait_for_timeout(2500); pg.evaluate(SET_LOCAL, {'companyProfile': {'name': 'Waking Dream FPV'}, 'fleet': FLEET, **seed_local}); pg.reload(); pg.wait_for_timeout(5000)
    pg.evaluate('window.__hold = false'); pg.wait_for_timeout(3500); pg.evaluate('window.__hold = true'); return pg, errs, dl
def bulk(pg, files, uid):
    with pg.expect_file_chooser() as fc: pg.click('[data-dash-bulk-logs]')
    fc.value.set_files(files); pg.wait_for_selector('[data-bulk-apply]'); 
    for i in range(pg.locator('[data-bulk-job]').count()): pg.locator('[data-bulk-job]').nth(i).select_option(uid)
    pg.wait_for_timeout(200); pg.click('[data-bulk-apply]'); pg.wait_for_selector('[data-bulk-done]')
with sync_playwright() as p:
    b = p.chromium.launch()
    # 1. from Home
    pg, errs, dl = start(b, {'draftPlans': [job('u-a', 'OP-2026-0301', 'Indoor test')]})
    pg.evaluate("window.__p=[];window.addEventListener('wd-progress',e=>{const d=e.detail;if(d)window.__p.push([d.state,d.phase,d.i])})")
    R.check('nothing showing before an import', st(pg) is None)
    bulk(pg, F[:2], 'u-a')
    ph = pg.evaluate('window.__p'); R.check('reading, then finding flights, is shown', any(x[1] == 'Reading' for x in ph) and any(x[1] == 'Finding flights' and x[2] == 1 for x in ph), ph)
    R.check('the "added" window shows the upload too', pg.locator('[data-bulk-done] [data-upload-line]').count() == 1); shot(pg, '1-added')
    pg.locator('[data-testid=bulk-logs] button[title=Close]').click()
    R.check('uploading shows while it is on its way', wait(pg, 'sending') and 'Uploading 2 flights' in pg.inner_text('[data-log-upload]'), st(pg)); pg.wait_for_timeout(6000)
    R.check('still uploading until the account answers, with seconds', st(pg) == 'sending' and ' s' in pg.inner_text('[data-upload-line]'), pg.inner_text('[data-log-upload]')); shot(pg, '2-uploading')
    pg.evaluate('window.__hold = false')
    R.check('finished once the account has it', wait(pg, 'done') and 'Finished: 2 flights uploaded' in pg.inner_text('[data-log-upload]') and 'Uploaded to your account at' in pg.inner_text('[data-log-upload]')); shot(pg, '3-finished')
    R.check('...and it really has the flights', len(pg.evaluate("window.__last.plan.log.rpaLogs['Nazgul 5'].flights")) == 2)
    pg.wait_for_timeout(3000); R.check('finished stays until closed', st(pg) == 'done'); pg.click('[data-upload-close]'); pg.wait_for_timeout(200); R.check('closes', st(pg) is None)
    # 2. refused, then Try again
    pg.evaluate("window.__mode='fail'"); bulk(pg, F[2:3], 'u-a'); pg.locator('[data-testid=bulk-logs] button[title=Close]').click()
    R.check('a failed upload says so, and why', wait(pg, 'error', 20000) and 'Server is busy' in pg.inner_text('[data-log-upload]') and 'saved on this device' in pg.inner_text('[data-log-upload]'), st(pg)); shot(pg, '4-failed')
    pg.evaluate("window.__mode='slow'"); pg.click('[data-upload-retry]'); R.check('Try again finishes it', wait(pg, 'done'), st(pg)); pg.click('[data-upload-close]')
    # 3. offline, then back
    pg.context.set_offline(True); pg.wait_for_timeout(300); pg.evaluate("window.__mode='fail'"); bulk(pg, F[3:], 'u-a'); pg.locator('[data-testid=bulk-logs] button[title=Close]').click(); pg.wait_for_timeout(3000)
    R.check('offline says it waits for internet', st(pg) == 'offline', st(pg)); shot(pg, '5-offline')
    pg.evaluate("window.__mode='slow'"); pg.context.set_offline(False)
    R.check('uploads by itself once back online', wait(pg, 'done'), st(pg)); R.check('no page errors (home)', not errs, errs[:3]); pg.context.close()
    # 4. into an open approved job: it needs Save job
    AP = {'crpName': 'Michael Rubio', 'rpName': 'Test Pilot', 'crpSigned': True, 'rpSigned': True, 'crpDate': '2026-11-10', 'rpDate': '2026-11-10', 'flightAuthApproved': True, 'approvedAt': '2026-11-10T01:00:00.000Z', 'approvedTypes': ['Nazgul 5']}
    pg, errs, dl = start(b, {'draftPlans': [], 'savedPlans': [job('u-b', 'OP-2026-0302', 'Approved job', 'approved', AP)]})
    pg.evaluate(JS_INC, 'Database & Settings'); pg.wait_for_timeout(800)
    pg.evaluate("()=>{const r=[...document.querySelectorAll('button')].filter(b=>/^(load|open)$/i.test(b.innerText.trim()));const h=r.find(b=>{let e=b;for(let i=0;i<6&&e;i++){e=e.parentElement;if(e&&e.innerText.includes('OP-2026-0302'))return true}return false});if(h)h.click()}"); pg.wait_for_timeout(2500)
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(1000)
    with pg.expect_file_chooser() as fc: pg.locator('[data-log-dump]').click()
    fc.value.set_files(F[:1]); pg.wait_for_selector('[data-dump-apply]'); pg.click('[data-dump-apply]')
    R.check('open approved job: says it is not saved, with the button', wait(pg, 'save') and pg.inner_text('[data-upload-save]').strip() == 'Save job', (st(pg), pg.inner_text('[data-log-upload]') if st(pg) else '')); pg.wait_for_timeout(400); shot(pg, '6-not-saved')
    if pg.locator('[data-upload-save]').count(): pg.click('[data-upload-save]')
    ok = wait(pg, 'sending'); pg.evaluate('window.__hold = false'); R.check('Save job uploads it, through to finished', ok and wait(pg, 'done'), st(pg))
    R.check('no page errors (job)', not errs, errs[:3]); pg.set_viewport_size({'width': 390, 'height': 800}); pg.wait_for_timeout(500); shot(pg, '7-phone'); pg.context.close()
    b.close()
R.done()

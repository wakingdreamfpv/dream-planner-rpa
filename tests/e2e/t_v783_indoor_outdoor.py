# v7.83: the advanced ops map can switch between Outdoor (satellite) and Indoor (floor plan) at any time. Mike picked
# Indoor by mistake and couldn't get the satellite map back. Switching keeps the other mode's drawings aside (hidden,
# never deleted) and brings them back when you switch back. Outdoor opens at the job's launch site.
import sys, os, json, math; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
SHOTS = os.environ.get('WD_SHOTS', '')
LAT, LNG = -27.4637, 153.0359
IN_ZONE = {'id': 'iz', 'kind': 'exclusion', 'shape': 'poly', 'name': 'Stage edge', 'pts': [[0, 0], [0, 10], [8, 10], [8, 0]]}
OPS = {'v': 1, 'mode': 'plan', 'settings': {'oonpColour': 'green'}, 'overlay': None, 'zones': [IN_ZONE], 'paths': [], 'points': []}
PLAN = {'overview': {'uid': 'uid-783', 'identifier': 'OP-2026-0783', 'operationName': 'Indoor Outdoor Test', 'operationDate': '2026-12-06', 'rpaTypes': ['DJI Avata 2'], 'location': 'Brisbane'},
        'mapData': {'launches': [{'id': 1, 'x': 40, 'y': 50, 'label': 'Launch 1', 'lat': LAT, 'lng': LNG}]}, 'opsMap': OPS}
TERR = "window.__WD_SAT = false; window.__WD_BUILDINGS = () => []; window.__WD_TERRAIN = async (lls) => ({ src: 'test terrain', elev: lls.map(() => 10) });"
mode = lambda pg: pg.get_attribute('[data-opsmap="editor"]', 'data-ops-mode')
zones = lambda pg: pg.locator('[data-ops-map] path.leaflet-interactive').count()
tiles = lambda pg: pg.evaluate("()=>[...document.querySelectorAll('[data-ops-map] .leaflet-tile-pane img')].map(i=>i.getAttribute('src')||'')")
def tile_xy(lat, lng, z):
    n = 2 ** z; x = int((lng + 180) / 360 * n); y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n); return x, y
def saved(pg):
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(2000)
    return next(d for d in get_db(pg)['draftPlans'] if (d.get('overview') or {}).get('uid') == 'uid-783').get('opsMap')
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {'jobs': [{'id': 'jobs-1', 'plan_uid': 'uid-783', 'title': 'Indoor Outdoor Test', 'status': 'draft', 'start_date': '2026-12-06'}]}, extra=TERR)
    pg.goto(URL); pg.wait_for_timeout(4500); pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, PLAN); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg); pg.wait_for_timeout(800)
    pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(500)
    # Mike's stuck job: saved on Indoor with a drawing
    pg.locator('[data-open-opsmap]').first.click(); pg.wait_for_timeout(2500)
    R.check('a job saved on Indoor opens on Indoor', mode(pg) == 'plan', mode(pg))
    R.check('the Outdoor / Indoor switch is in the header', pg.locator('[data-ops-modeswitch] [data-ops-mode-btn]').count() == 2)
    R.check('Outdoor (satellite) can be picked', pg.locator('[data-ops-mode-btn="geo"]').is_enabled() and 'Outdoor (satellite)' in pg.inner_text('[data-ops-mode-btn="geo"]'))
    R.check('Indoor is shown as the current choice', pg.get_attribute('[data-ops-mode-btn="plan"]', 'aria-pressed') == 'true')
    R.check('the indoor zone shows', zones(pg) == 1, zones(pg))
    R.check('no satellite tiles indoors', not tiles(pg))
    if SHOTS: pg.screenshot(path=os.path.join(SHOTS, 'v783-indoor.png'))
    # back to Outdoor
    pg.click('[data-ops-mode-btn="geo"]'); pg.wait_for_timeout(1500)
    R.check('switching to Outdoor works', mode(pg) == 'geo', mode(pg))
    t = tiles(pg); x, y = tile_xy(LAT, LNG, 18)
    R.check('the satellite map is back', any('lyrs=y' in s or 'World_Imagery' in s for s in t), t[:2])
    R.check('...at the job launch site', any(('x=%d&y=%d&z=18' % (x, y)) in s or s.endswith('/18/%d/%d' % (y, x)) for s in t), t[:3])
    R.check('the indoor zone is hidden, not drawn on the satellite map', zones(pg) == 0, zones(pg))
    R.check('Indoor is marked "kept"', pg.locator('[data-ops-kept="plan"]').count() == 1)
    R.check('a message says the indoor drawings are kept', 'indoor drawings are kept' in pg.inner_text('body'))
    if SHOTS: pg.screenshot(path=os.path.join(SHOTS, 'v783-outdoor.png'))
    # draw an outdoor exclusion zone
    pg.click('[data-ops-tool="zone-exclusion"]'); pg.wait_for_timeout(300)
    box = pg.locator('[data-ops-map]').bounding_box(); cx, cy = box['x'] + box['width'] * 0.4, box['y'] + box['height'] * 0.4
    for dx, dy in [(0, 0), (80, 0), (80, 60)]: pg.mouse.click(cx + dx, cy + dy); pg.wait_for_timeout(250)
    pg.mouse.dblclick(cx, cy + 60); pg.wait_for_timeout(800)
    R.check('an outdoor zone can be drawn', zones(pg) == 1, zones(pg))
    pg.click('[data-ops-close]'); pg.wait_for_timeout(800)
    om = saved(pg)
    R.check('saved on Outdoor with the outdoor zone', om and om['mode'] == 'geo' and len(om['zones']) == 1 and om['zones'][0]['pts'][0][0] < -27, om and om.get('mode'))
    R.check('the indoor zone is saved too (kept aside, not deleted)', om and om.get('stash', {}).get('plan', {}).get('zones', [{}])[0].get('name') == 'Stage edge', om and om.get('stash'))
    # reopen and switch to Indoor, then back
    pg.locator('[data-open-opsmap]').first.click(); pg.wait_for_timeout(2500)
    R.check('reopens on Outdoor', mode(pg) == 'geo')
    pg.click('[data-ops-mode-btn="plan"]'); pg.wait_for_timeout(1200)
    R.check('Indoor again brings the indoor zone back', mode(pg) == 'plan' and zones(pg) == 1 and 'Stage edge' in pg.inner_text('body'))
    R.check('Outdoor is now marked "kept"', pg.locator('[data-ops-kept="geo"]').count() == 1)
    pg.click('[data-ops-mode-btn="geo"]'); pg.wait_for_timeout(1500)
    R.check('Outdoor again brings the outdoor zone back', mode(pg) == 'geo' and zones(pg) == 1)
    pg.click('[data-ops-close]'); pg.wait_for_timeout(800)
    om = saved(pg)
    R.check('nothing lost after switching back and forth', len(om['zones']) == 1 and len(om['stash']['plan']['zones']) == 1)
    R.check('no page errors', not errs, errs[:3])
    pg.context.close()
    # a brand-new map started on Indoor with nothing drawn can still go Outdoor
    pg, errs, dl = ctx_for(b, 'crp', {}, extra=TERR)
    pg.goto(URL); pg.wait_for_timeout(4500); pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(500)
    pg.locator('[data-open-opsmap]').first.click(); pg.wait_for_timeout(1200)
    pg.click('[data-ops-start="plan"]'); pg.wait_for_timeout(1200)
    R.check('new map on Indoor', mode(pg) == 'plan')
    pg.click('[data-ops-mode-btn="geo"]'); pg.wait_for_timeout(1200)
    R.check('...switches to Outdoor with the satellite map', mode(pg) == 'geo' and len(tiles(pg)) > 0)
    R.check('...and nothing is marked kept (nothing was drawn)', pg.locator('[data-ops-kept]').count() == 0)
    R.check('no page errors (new map)', not errs, errs[:3])
    b.close()
R.done()

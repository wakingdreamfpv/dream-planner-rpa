# v8.10: the drone camera saves itself at each waypoint and marker (direction, tilt, height, lens) and comes back when you
# return, also after closing; it stays with its point; flying off a point doesn't change it; no 3D redraw when it saves.
import sys, os, math; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
LAT, LNG = -28.0, 153.43
KX = 111320 * math.cos(math.radians(LAT)); E = lambda m: LNG + m / KX; N = lambda m: LAT + m / 111320
TERR = "window.__WD_SAT = false; window.__WD_BUILDINGS = () => []; window.__WD_TERRAIN = async (lls) => ({ src: 'test terrain', elev: lls.map(() => 30) });"
C = [[LAT, E(-50), 0], [N(20), E(0), 10], [N(-20), E(50), 10], [LAT, E(100), 40]]
OPS = {'v': 1, 'mode': 'geo', 'settings': {}, 'overlay': None, 'views': [], 'zones': [], 'points': [{'id': 't1', 'kind': 'tlz', 'lat': LAT, 'lng': E(-50), 'title': 'TLZ', 'size': 5}, {'id': 's1', 'kind': 'poi', 'lat': N(40), 'lng': E(20), 'title': 'Stage'}],
       'paths': [{'id': 'pa', 'name': 'Path A', 'speed': 5, 'drone': '', 'ctrl': C, 'pts': [list(q) for q in C], 'lineKey': None}]}
G = lambda pg: pg.evaluate("()=>({hd:+document.querySelector('[data-ops-dc-heading]').value, tilt:+document.querySelector('[data-ops-dc-tilt]').value, agl:+document.querySelector('[data-ops-dc-agl]').value, lens:document.querySelector('#dc-lens').value, at:document.querySelector('[data-ops-wp-at]').dataset.opsWpAt, st:(document.querySelector('[data-ops-camstate]')||{dataset:{}}).dataset.opsCamstate})")
def opsmap(pg): pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(1500); return [x for x in get_db(pg)['draftPlans'] if x['id'] == 'OP-2026-0810'][0]['opsMap']
def nxt(pg, d='next'): pg.click(f'[data-ops-wp="{d}"]'); pg.wait_for_timeout(700)
def setv(pg, k, v): pg.fill(f'input[aria-label="{k}"]', str(v)); pg.wait_for_timeout(150)
def openmap(pg): pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(500); pg.locator('[data-open-opsmap]').first.click(); pg.wait_for_timeout(2500)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader']); pg, errs, dl = ctx_for(b, 'crp', extra=TERR); pg.goto(URL); pg.wait_for_timeout(4500)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, {'overview': {'uid': 'u-810', 'identifier': 'OP-2026-0810', 'operationName': 'Cameras'}, 'opsMap': OPS}); pg.reload(); pg.wait_for_timeout(5000)
    open_draft(pg); pg.wait_for_timeout(800); openmap(pg)
    pg.click('[data-ops-dronecam]'); pg.wait_for_timeout(5000)
    nxt(pg); nxt(pg); g0 = G(pg)
    R.check('an untouched waypoint looks at the next one, nothing saved yet', g0['at'] == '2' and g0['st'] == 'none', g0)
    pg.evaluate("()=>{window.__sc=window.__WD_3D.scene}")
    setv(pg, 'heading', 200); setv(pg, 'tilt', -42); pg.select_option('#dc-lens', 'm4-70'); pg.wait_for_timeout(1200)
    R.check('turning the camera saves by itself', G(pg)['st'] == 'saved', G(pg))
    R.check('...without redrawing the 3D scene', pg.evaluate("()=>window.__sc===window.__WD_3D.scene"))
    nxt(pg); g3 = G(pg)
    R.check('waypoint 3 is its own view', g3['at'] == '3' and g3['hd'] != 200 and g3['st'] == 'none', g3)
    setv(pg, 'heading', 95); setv(pg, 'agl', 18)
    nxt(pg, 'prev'); g2 = G(pg)   # straight away: saved on leaving
    R.check('back at waypoint 2: direction, tilt, height and lens as set', g2 == {'hd': 200, 'tilt': -42, 'agl': 10, 'lens': 'm4-70', 'at': '2', 'st': 'saved'}, g2)
    nxt(pg); g3 = G(pg)
    R.check('waypoint 3 kept its direction and new height, saved on moving on', g3['hd'] == 95 and g3['agl'] == 18 and g3['st'] == 'saved', g3)
    # flying off
    pg.evaluate("()=>document.activeElement && document.activeElement.blur()"); pg.keyboard.press('ArrowUp'); pg.keyboard.press('ArrowUp'); pg.keyboard.press('d'); pg.wait_for_timeout(1200)
    R.check('flying away says so', G(pg)['st'] == 'off' and 'waypoint 3' in pg.inner_text('[data-ops-camstate]'), G(pg))
   
    pg.click('[data-ops-cam-back]'); pg.wait_for_timeout(900); g = G(pg)
    R.check('Back to it: the saved view is unchanged', g['hd'] == 95 and g['agl'] == 18 and g['st'] == 'saved', g)
   
    # move the waypoint here
    nxt(pg); pg.evaluate("()=>document.activeElement && document.activeElement.blur()"); pg.keyboard.press('ArrowRight'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(700); la = float(pg.input_value('#dc-lng'))
    la2 = float(pg.input_value('#dc-lat')); pg.click('[data-ops-cam-move]'); pg.wait_for_timeout(1500)
    R.check('Move the waypoint here', G(pg)['st'] == 'saved' and abs(float(pg.input_value('#dc-lng')) - la) < 1e-6, G(pg))
    # leave, come back
    pg.click('[data-ops-dronecam]'); pg.wait_for_timeout(800); pg.click('[data-ops-dronecam]'); pg.wait_for_timeout(1500)
    R.check('leaving the camera and coming back: same waypoint and view', G(pg)['at'] == '4' and G(pg)['st'] == 'saved', G(pg))
    # reset + undo
    nxt(pg, 'prev'); pg.click('[data-ops-cam-reset]'); pg.wait_for_timeout(900); g = G(pg)
    R.check('Reset: looks at the next waypoint again, height kept', g['st'] == 'none' and g['hd'] != 95 and g['agl'] == 18, g)
    pg.evaluate("()=>document.activeElement && document.activeElement.blur()"); pg.keyboard.press('Control+z'); pg.wait_for_timeout(900)
    R.check('Undo brings the saved view back', G(pg)['hd'] == 95 and G(pg)['st'] == 'saved', G(pg))
    # marker
    pg.click('[data-ops-dronecam]'); pg.wait_for_timeout(700)
    pg.locator('[data-ops-inspector] button:has-text("Stage")').first.click(); pg.wait_for_timeout(500); pg.click('[data-ops-dc-from="point"]'); pg.wait_for_timeout(1500)
    setv(pg, 'heading', 310); setv(pg, 'agl', 22)
    pg.click('[data-ops-close]'); pg.wait_for_timeout(800)   # closed at once: still saved
    m = opsmap(pg); pa = m['paths'][0]; st = [q for q in m['points'] if q['id'] == 's1'][0]
    R.check('kept in the job: waypoints 2, 3, 4 and the marker', [bool(c) for c in pa['cams']] == [False, True, True, True] and st['cam']['heading'] == 310 and st['cam']['agl'] == 22, (pa.get('cams'), st))
    R.check('a height set at a waypoint is the flight path height there, others untouched', [q[2] for q in pa['ctrl']] == [0, 10, 18, 40], pa['ctrl'])
    R.check('the moved waypoint moved', abs(pa['ctrl'][3][0] - la2) < 1e-6 and abs(pa['ctrl'][3][0] - LAT) > 1e-6, pa['ctrl'][3])
    # reload, and cameras follow their points
    pg.reload(); pg.wait_for_timeout(5000); open_draft(pg); pg.wait_for_timeout(800); openmap(pg)
    pg.locator('[data-ops-inspector] button:has-text("Path A")').first.click(); pg.wait_for_timeout(500)
    R.check('points with a saved view are marked in the list', pg.locator('[data-ops-ptcam]').count() == 3)
    pg.click('button[aria-label="Delete point 1"]'); pg.wait_for_timeout(700)
    pg.click('[data-ops-ptcam="0"]'); pg.wait_for_timeout(4000); g = G(pg)
    R.check('after a reload and deleting point 1, the view is still with its own point', g['hd'] == 200 and g['tilt'] == -42 and g['lens'] == 'm4-70' and g['at'] == '1', g)
    R.check('no page errors', not errs, errs[:3])
    pg.context.close(); b.close()
R.done()

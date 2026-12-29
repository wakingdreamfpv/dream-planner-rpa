# v8.27: the PDF gives each path's lowest and highest height, not every point.
import sys, os; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
A = [[-27.47 + i * 1e-5, 153.02, 10 + (i % 90) + 0.4, 4.0] for i in range(500)]
OM = {'v': 1, 'mode': 'map', 'zones': [], 'points': [], 'views': [], 'settings': {},
      'paths': [{'id': 'pa', 'name': 'Path A', 'drone': 'Mavic 4 Pro', 'speed': 5, 'pts': A}, {'id': 'pb', 'name': 'Path B', 'drone': 'Mini 5 Pro', 'speed': 5, 'pts': [[-27.47, 153.02, 12], [-27.471, 153.021, 12]]}]}
with sync_playwright() as p:
    b = p.chromium.launch(); pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4000)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, {'overview': {'identifier': 'OP-2026-0827', 'operationName': 'NYE', 'location': '-27.47, 153.02'}, 'opsMap': OM}); pg.reload(); pg.wait_for_timeout(4500); open_draft(pg)
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Export PDF'); pg.wait_for_timeout(3000)
    h = ''.join(pg.evaluate('window.__pdfs') or []); i = h.find('Height above take-off'); t = h[i:h.find('</table>', i)] if i >= 0 else ''
    R.check('path table is in the PDF', 'Path A' in t and 'Path B' in t, len(h))
    R.check('lowest to highest', '10.4 to 99.4 m' in t, t[:900])
    R.check('and the highest above the ground', 'highest above the ground: 95.4 m' in t)
    R.check('a level path shows one height', '>12 m<' in t)
    R.check('no list of points', len(t) < 2500 and '2: 11.4' not in h, len(t))
    R.check('no page errors', not errs, errs[:3]); b.close()
R.done()

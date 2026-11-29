# v7.77: site map additions Mike asked for: Pathway 2 zones (informed / non-informed consent), an "Other" zone you name
# and colour yourself (filled, dashed or outline), and custom markers with your own label, icon and colour. They show in
# the key and legend, save with the plan, go to the cloud, print on the PDF and show on share links.
import sys, os, json, math; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
LAT, LNG = -27.4637, 153.0359
KX = 111320 * math.cos(math.radians(LAT)); E = lambda m: LNG + m / KX; N = lambda m: LAT + m / 110574
sq = lambda x0, y0, x1, y1: [[N(y0), E(x0)], [N(y0), E(x1)], [N(y1), E(x1)], [N(y1), E(x0)]]
TERR = "window.__WD_SAT = false; window.__WD_BUILDINGS = () => []; window.__WD_TERRAIN = async (lls) => ({ src: 'test terrain', elev: lls.map(() => 10) });"
Z = [{'id': 'pa', 'kind': 'p2ic', 'shape': 'poly', 'name': 'Consenting crew', 'ground': 0, 'h': 5, 'v': 3, 'pts': sq(-60, -40, -10, 40)},
     {'id': 'pb', 'kind': 'p2nc', 'shape': 'poly', 'name': 'Public walkway', 'ground': 0, 'h': 5, 'v': 3, 'pts': sq(0, -40, 50, 40)},
     {'id': 'oa', 'kind': 'other', 'shape': 'circle', 'name': 'Press area', 'typeName': 'Media pit', 'color': '#db2777', 'style': 'dashed', 'c': [N(70), E(0)], 'r': 12}]
PTS = [{'id': 'm1', 'kind': 'custom', 'lat': N(-60), 'lng': E(30), 'title': 'Medic tent', 'text': 'St John', 'icon': 'aid', 'color': '#dc2626'}]
OPS = {'v': 1, 'mode': 'geo', 'settings': {}, 'overlay': None, 'views': [], 'zones': Z, 'points': PTS, 'paths': []}
PLAN = {'overview': {'uid': 'uid-775', 'identifier': 'OP-2026-0775', 'operationName': 'Zones Test', 'operationDate': '2026-12-05', 'rpaTypes': ['DJI Avata 2'], 'location': 'Brisbane'}, 'opsMap': OPS}
RPC = r"""window.__RPC = { create_plan_link: (a, T) => { (T.plan_links = T.plan_links || []).push({ id: 'L9', snapshot: a.p_snapshot }); return { data: { id: 'L9', token: 'e'.repeat(64) }, error: null }; },
  plan_link_open: () => ({ data: window.__LINK, error: null }) };"""
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {'jobs': [{'id': 'jobs-1', 'plan_uid': 'uid-775', 'title': 'Zones Test', 'status': 'draft', 'start_date': '2026-12-05'}]}, extra=TERR + RPC)
    pg.goto(URL); pg.wait_for_timeout(4500); pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, PLAN); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg); pg.wait_for_timeout(800)
    pg.evaluate(JS_INC, 'Preliminary'); pg.wait_for_timeout(500)
    pg.locator('[data-open-opsmap]').first.click(); pg.wait_for_timeout(2500)
    tools = pg.evaluate("()=>[...document.querySelectorAll('[data-ops-tool]')].map(e=>e.dataset.opsTool+'|'+e.innerText.trim())")
    R.check('Zones list has both Pathway 2 zones and Other (custom)', all(t in tools for t in ['zone-p2ic|Pathway 2 (informed consent)', 'zone-p2nc|Pathway 2 (non-informed consent)', 'zone-other|Other (custom)']), tools)
    R.check('Points & notes has Custom marker', 'custom|Custom marker' in tools, tools)
    paths = pg.evaluate("()=>[...document.querySelectorAll('[data-ops-map] path.leaflet-interactive')].map(e=>(e.getAttribute('stroke')||'')+'|'+(e.getAttribute('stroke-dasharray')||''))")
    R.check('Pathway 2 informed consent draws solid teal', '#0f766e|' in paths, paths)
    R.check('Pathway 2 non-informed consent draws dashed pink', '#be185d|3 5' in paths, paths)
    R.check('custom zone draws in its own colour, dashed', any(x.startswith('#9e1c56|8 6') for x in paths), paths)
    R.check('custom marker shows its icon on the map', pg.locator('[data-ops-custom-pt="aid"]').count() == 1)
    if not pg.locator('[data-ops-key]').count(): pg.locator('label:has-text("Key (list") input').check(); pg.wait_for_timeout(300)
    key = pg.inner_text('[data-ops-key]'); leg = pg.inner_text('[data-ops-legend]')
    R.check('key lists the zones with their types and the marker', all(x in key for x in ['Consenting crew', 'P2 INFORMED CONSENT', 'P2 NON-INFORMED CONSENT', 'Press area', 'MEDIA PIT', 'Medic tent']), key)
    R.check('legend shows Pathway 2 zones, the custom zone type and the marker', all(x in leg for x in ['Pathway 2 (informed consent)', 'Pathway 2 (non-informed consent)', 'Media pit', 'Medic tent']), leg)
    # draw a new Other zone and set it up
    pg.click('[data-ops-tool="zone-other"]'); pg.wait_for_timeout(300)
    box = pg.locator('[data-ops-map]').bounding_box(); cx, cy = box['x'] + box['width'] * 0.15, box['y'] + box['height'] * 0.2
    for dx, dy in [(0, 0), (60, 0), (60, 50)]: pg.mouse.click(cx + dx, cy + dy); pg.wait_for_timeout(250)
    pg.mouse.dblclick(cx, cy + 50); pg.wait_for_timeout(800)
    R.check('a new Other zone opens its custom settings', pg.locator('[data-ops-custom-zone]').count() == 1)
    R.check('...starting with the look of the last custom zone', pg.input_value('#oz-type') == 'Media pit', pg.input_value('#oz-type'))
    pg.fill('#oz-type', 'Staging area'); pg.click('[data-ops-zcolour="#ca8a04"]'); pg.click('[data-ops-zstyle="outline"]'); pg.wait_for_timeout(500)
    R.check('outline-only custom zone has no fill on the map', pg.evaluate("()=>[...document.querySelectorAll('[data-ops-map] path.leaflet-interactive')].some(e=>e.getAttribute('stroke')==='#916303' && e.getAttribute('fill-opacity')==='0')"))
    R.check('the new type shows in the legend', 'Staging area' in pg.inner_text('[data-ops-legend]'))
    # place a custom marker
    pg.click('[data-ops-tool="custom"]'); pg.wait_for_timeout(300); pg.mouse.click(box['x'] + box['width'] * 0.8, box['y'] + box['height'] * 0.2); pg.wait_for_timeout(600)
    R.check('a custom marker opens its icon and colour picker', pg.locator('[data-ops-custom-point]').count() == 1)
    pg.fill('#opt-title', 'Fire extinguisher'); pg.click('[data-ops-picon="fire"]'); pg.click('[data-ops-pcolour="#ea580c"]'); pg.wait_for_timeout(500)
    R.check('...and shows on the map with that icon', pg.locator('[data-ops-custom-pt="fire"]').count() == 1)
    R.check('...and in the legend', 'Fire extinguisher' in pg.inner_text('[data-ops-legend]'))
    pg.click('[data-ops-view="3d"]'); pg.wait_for_timeout(6000)
    R.check('3D view builds with the new zones and markers', pg.evaluate("()=>{let n=0; window.__WD_3D && window.__WD_3D.scene.traverse(o=>{ if(o.userData && o.userData.marker==='custom') n++; }); return n;}") == 2)
    pg.click('[data-ops-view="2d"]'); pg.wait_for_timeout(800)
    pg.click('[data-ops-close]'); pg.wait_for_timeout(800)
    pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(2500)
    om = next(d for d in get_db(pg)['draftPlans'] if (d.get('overview') or {}).get('uid') == 'uid-775')['opsMap']
    oz = [z for z in om['zones'] if z.get('typeName') == 'Staging area']; cp = [q for q in om['points'] if q.get('title') == 'Fire extinguisher']
    R.check('custom zone saves its type, colour and style with the plan', len(oz) == 1 and oz[0]['color'] == '#ca8a04' and oz[0]['style'] == 'outline' and oz[0]['kind'] == 'other', oz)
    R.check('custom marker saves its label, icon and colour', len(cp) == 1 and cp[0]['icon'] == 'fire' and cp[0]['color'] == '#ea580c' and cp[0]['kind'] == 'custom', cp)
    R.check('Pathway 2 zones save with the plan', sorted(z['kind'] for z in om['zones'] if z['kind'].startswith('p2')) == ['p2ic', 'p2nc'])
    sent = json.dumps([c for c in pg.evaluate('window.__calls') if c.get('t') == 'jobs'])
    R.check('the new zones and markers go to the cloud with the plan', all(x in sent for x in ['Staging area', 'Fire extinguisher', 'p2nc', '"icon": "aid"']), sent[:300])
    # PDF
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Export PDF'); pg.wait_for_timeout(3000)
    pdf = (pg.evaluate('window.__pdfs') or [''])[-1]
    R.check('PDF zone table names the Pathway 2 and custom zone types', all(x in pdf for x in ['>Pathway 2 (informed consent)<', '>Pathway 2 (non-informed consent)<', '>Media pit<', '>Staging area<']), len(pdf))
    R.check('PDF legend lists the custom zones and markers', 'Staging area &nbsp;' in pdf and 'Medic tent &nbsp;' in pdf and 'Fire extinguisher &nbsp;' in pdf)
    R.check('PDF marker table lists the custom markers', 'Custom marker: Medic tent' in pdf and 'Custom marker: Fire extinguisher' in pdf)
    R.check('PDF map data carries the marker colour and icon', '"ch":"✚"' in pdf or '"ch":"\\u271a"' in pdf, '')
    R.check('no page errors (planner)', not errs, errs[:3])
    # share link
    pg.click('[data-job-share]'); pg.wait_for_timeout(800); pg.click('[data-share-aud=client]'); pg.select_option('[data-share-view]', 'client'); pg.fill('[data-share-label]', 'c'); pg.click('[data-share-make]'); pg.wait_for_timeout(1500)
    cr = [c for c in pg.evaluate('window.__calls') if c.get('rpc') == 'create_plan_link']
    snap = json.loads(cr[-1]['args']['p_snapshot']) if cr else {}
    R.check('share link data includes the new zones and markers', all(x in json.dumps(snap) for x in ['p2ic', 'Staging area', 'Fire extinguisher']), list(snap.keys()))
    pg.context.close()
    link = {'title': 'Zones Test', 'company': 'Waking Dream FPV', 'audience': 'client', 'view_name': 'x', 'snapshot_at': '2026-11-29T01:00:00Z', 'can_suggest': False, 'snapshot': json.dumps(snap), 'comments': []}
    pg, errs, dl = ctx_for(b, 'anon', {}, extra=TERR + RPC + 'window.__LINK=' + json.dumps(link) + ';')
    pg.goto(URL + '#plan=' + 'e' * 64); pg.wait_for_timeout(4500)
    st = pg.evaluate("()=>[...document.querySelectorAll('[data-pv-map2d] path.leaflet-interactive')].map(e=>(e.getAttribute('stroke')||'')+'|'+(e.getAttribute('stroke-dasharray')||'')+'|'+(e.getAttribute('fill')||''))")
    R.check('share link map draws Pathway 2 zones in their colours', any(x.startswith('#0f766e|') for x in st) and any(x.startswith('#be185d|3 5') for x in st), st)
    R.check('share link map draws the custom zone and marker colours', any(x.startswith('#916303|') for x in st) and any(x.endswith('|#ea580c') for x in st), st)
    tbl = pg.inner_text('body')
    R.check('share link zone list names the types', 'Pathway 2 (non-informed consent)' in tbl and 'Staging area' in tbl, '')
    R.check('no page errors (share link)', not errs, errs[:3])
    b.close()
R.done()

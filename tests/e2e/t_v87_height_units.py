# v8.7: manual height segments can be typed in feet or metres; the other unit shows in grey beside the box.
# Flights keep feet (maxFt / minFt), the MOS §10.05 logger keeps metres, whatever unit is picked.
import sys, os, json, base64; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()
GREY = 'rgb(148, 163, 184)'
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp'); pg.goto(URL); pg.wait_for_timeout(4500)
    plan = json.load(open(os.path.join(ROOT, 'public/demo/acme-suncorp.json')))['plan']
    rpa = plan['overview']['rpaTypes'][0]; plan['overview']['uid'] = 'uid-units'
    seg = lambda i, n, ft: {'id': i, 'name': n, 'maxFt': ft, 'minFt': '', 'useRange': False}
    plan['log'] = {**(plan.get('log') or {}), 'rpaLogs': {rpa: {'fpvEnabled': True, 'flights': [{'id': 1, 'label': 'One', 'duration': '4', 'batteries': '', 'showHeights': True, 'segments': [seg(1, 'Take-Off', '100'), seg(2, 'Ops', ''), seg(3, 'Landing', '')]}]}}}
    pg.evaluate("(p)=>window.dispatchEvent(new CustomEvent('wd-load-cloud-job',{detail:{job:{id:'j-u',uid:p.overview.uid,title:'Units',status:'draft'},plan:p}}))", plan); pg.wait_for_timeout(2500)
    pg.evaluate(JS_INC, 'Flight Log'); pg.wait_for_timeout(900)
    tb = pg.locator('table:has(th:has-text("Min Height"))').first
    sg = lambda: pg.evaluate("(r)=>window.__wdFpState().log ? window.__wdFpState().log.rpaLogs[r] : null", rpa)
    box = lambda i: tb.locator('tbody tr').nth(i).locator('input[type=number]').first
    oth = lambda i: tb.locator('tbody tr').nth(i).locator('[data-height-other]').first
    tog = lambda u: pg.locator('[data-height-unit-btn=%s]' % u).last.click()
    R.check('starts in feet, metres in grey', 'Max Height (ft)'.lower() in tb.inner_text().lower() and box(0).input_value() == '100' and oth(0).inner_text() == '30.5 m', [box(0).input_value(), oth(0).inner_text()])
    R.check('the other unit is grey', oth(0).evaluate('e=>getComputedStyle(e).color') == GREY)
    tog('m'); pg.wait_for_timeout(300)
    R.check('switching to metres converts the box, feet now grey', 'max height (m)' in tb.inner_text().lower() and box(0).input_value() == '30.5' and oth(0).inner_text() == '100 ft', [box(0).input_value(), oth(0).inner_text()])
    box(1).click(); pg.keyboard.type('45.5'); pg.wait_for_timeout(200)
    R.check('typing a decimal in metres keeps what was typed', box(1).input_value() == '45.5' and oth(1).inner_text() == '149.3 ft', [box(1).input_value(), oth(1).inner_text()])
    box(1).fill('120'); pg.wait_for_timeout(200)
    R.check('120 m is within 400 ft', '393.7 ft' == oth(1).inner_text() and 'YES' in tb.locator('tbody tr').nth(1).inner_text())
    box(2).fill('123'); box(2).blur(); pg.wait_for_timeout(200)
    R.check('123 m is flagged over 400 ft', 'NO' in tb.locator('tbody tr').nth(2).inner_text() and box(2).input_value() == '123')
    box(2).fill('1'); tb.locator('tbody tr').nth(1).locator('button').first.click(); pg.wait_for_timeout(200)
    mn = tb.locator('tbody tr').nth(1).locator('input[type=number]').nth(1); mn.fill('20'); pg.wait_for_timeout(200)
    R.check('minimum height converts too', tb.locator('tbody tr').nth(1).locator('[data-height-other]').nth(1).inner_text() == '65.6 ft')
    if os.environ.get('SHOT'): tb.scroll_into_view_if_needed(); pg.screenshot(path=os.environ['SHOT'])
    tog('ft'); pg.wait_for_timeout(300)
    R.check('back to feet: the original height is untouched', box(0).input_value() == '100' and box(1).input_value() == '393.7', [box(0).input_value(), box(1).input_value()])
    # MOS logger: same switch, metres stored
    mos = pg.locator('[data-mos-segs]').first
    mb = mos.locator('input[type=number]').first
    mb.fill('400'); mb.blur(); pg.wait_for_timeout(300)
    row = mos.locator('tbody tr').first
    R.check('MOS logger takes feet: 400 ft is allowed, 121.9 m in grey', mb.input_value() == '400' and 'YES' in row.inner_text() and row.locator('[data-height-other]').inner_text() == '121.9 m', [mb.input_value(), row.inner_text()])
    row.locator('button', has_text='+').click(); pg.wait_for_timeout(300)
    R.check('the + button steps in feet and flags over 400', mb.input_value() == '410' and 'NO' in row.inner_text(), mb.input_value())
    tog('m'); pg.reload(); pg.wait_for_timeout(3500)
    R.check('the choice is remembered', pg.evaluate("localStorage.getItem('wd_height_unit')") == 'm')
    R.check('no page errors', not errs, errs[:3])
    # crew phone form
    o = {'v': 1, 't': 'Units', 'c': 'WD', 'j': {'title': 'Units', 'identifier': 'OP-U', 'uid': 'u', 'rpaTypes': ['Drone A']}, 'b': [], 'o': {'Drone A': []}, 'k': {}}
    c = b.new_context(viewport={'width': 390, 'height': 844}); ph = c.new_page(); pe = []; ph.on('pageerror', lambda e: pe.append(str(e)))
    ph.goto(URL + '#crew=j' + base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')); ph.wait_for_timeout(2500)
    ph.locator('.heights-toggle').first.click(); ph.locator('[data-height-unit-btn=m]').first.click(); ph.wait_for_timeout(200)
    i = ph.locator('.seg-ht-input').first; i.click(); ph.keyboard.type('45'); ph.wait_for_timeout(200)
    R.check('phone form: type metres, feet in grey', ph.locator('[data-height-other]').first.inner_text() == '147.6 ft' and i.input_value() == '45', [ph.locator('[data-height-other]').first.inner_text(), i.input_value()])
    sv = json.loads(ph.evaluate("localStorage.getItem('wdcrew:OP-U:u')") or 'null')
    R.check('phone form: the log keeps feet', sv and sv['rpaLogs']['Drone A']['flights'][0]['segments'][0]['maxFt'] == '147.6', sv and sv['rpaLogs'])
    if os.environ.get('SHOT'): ph.locator('.heights-panel').scroll_into_view_if_needed(); ph.screenshot(path=os.environ['SHOT'].replace('.png', '-phone.png'))
    ph.locator('[data-height-unit-btn=ft]').first.click(); ph.wait_for_timeout(200)
    R.check('phone form: switch to feet', ph.locator('.seg-ht-input').first.input_value() == '147.6' and ph.locator('[data-height-other]').first.inner_text() == '45 m')
    R.check('phone form: fits the screen', ph.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), ph.evaluate('document.documentElement.scrollWidth'))
    R.check('phone form: no errors', not pe, pe[:3])
    b.close()
R.done()

# v8.16: PDF and client-link polish. PDF: no text under 8pt (footer aside), "job at a glance" strip, amber "Awaiting RPIC
# sign-off" / green "Authorised" tag, sentence-case labels, legend beside the risk matrix, one-owner risk register,
# fewer forced page breaks, SVG ticks. Client link: header with the approval tag, summary row, renamed tabs with the
# section icons, no "Section 1:" numbering, comment buttons on the right, emergency contacts as tel: links (a list on a phone).
import sys, os, re, json; sys.path.insert(0, os.path.dirname(__file__))
from harness import *
R = Run(); ensure_server()

def min_font(html):
    """Smallest font size in pt in the PDF's styles, leaving out the footer (@page margin boxes, 7.5pt by design)."""
    body = re.sub(r'@page\{.*?\}\}', '', html, flags=re.S)
    pts = [float(x) for x in re.findall(r'font-size:\s*([\d.]+)pt', body)] + [float(x) * 0.75 for x in re.findall(r'font-size:\s*([\d.]+)px', body)]
    return min(pts) if pts else None

RISKS = [{'refNo': '001', 'hazard': 'Crowd surge', 'riskDescription': 'People move under the drone', 'existingControls': 'Barriers', 'additionalControls': 'Marshals', 'initL': '4', 'initC': 'B', 'resL': '2', 'resC': 'C', 'riskOwner': 'RPIC'},
         {'refNo': '002', 'hazard': 'Wind', 'riskDescription': 'Gusts', 'existingControls': 'Limits', 'additionalControls': 'Land early', 'initL': '3', 'initC': 'C', 'resL': '1', 'resC': 'D', 'riskOwner': 'RPIC'}]
EC = {'enabled': True, 'notes': '', 'rows': [{'role': 'Ambulance / Police / Fire', 'name': 'Emergency services', 'phone': '000 / 112'}, {'role': 'Venue security', 'name': 'Jo Smith', 'phone': '0400 111 222'}]}
PLAN = {'overview': {'uid': 'uid-1', 'identifier': 'OP-2026-0816', 'operationName': 'Stadium Show', 'operationDate': '2026-11-20', 'startTime': '18:00', 'endTime': '22:00', 'rpaTypes': ['DJI Avata 2'],
                     'rpic': 'Test Pilot', 'assessor': 'Jane Smith', 'location': 'Suncorp Stadium', 'clientName': 'Big Events Pty', 'taskOverview': 'Halftime FPV'},
  'mapData': {'launches': [{'id': 1, 'x': 40, 'y': 50, 'label': 'Launch 1', 'lat': -27.4637, 'lng': 153.0359}], 'recoveries': [], 'signage': [], 'areaPolygon': [{'x': 1, 'y': 1, 'lat': -27.4630, 'lng': 153.0350}, {'x': 2, 'y': 1, 'lat': -27.4630, 'lng': 153.0370}, {'x': 2, 'y': 2, 'lat': -27.4648, 'lng': 153.0370}], 'crowdZones': [], 'exclusionZones': []},
  'approval': {'rpName': 'Test Pilot', 'crpName': 'Michael Rubio'}, 'jsa': {'operationTypes': ['VLOS'], 'airspaceClass': 'Class G', 'emergencyContacts': EC},
  'checklist': {'below400ft': True, 'vlos': True}, 'risks': RISKS, 'log': {'rpaLogs': {}}}
RPC = r"""window.__RPC = { create_plan_link: (a, T) => { (T.plan_links = T.plan_links || []).push({ id: 'L9', job_id: a.p_job_id, snapshot: a.p_snapshot, view_id: a.p_view_id, view_name: a.p_view_name, audience: a.p_audience, expires_at: '2027-01-01T00:00:00Z', revoked: false, created_at: new Date().toISOString() }); return { data: { id: 'L9', token: 'e'.repeat(64) }, error: null }; },
  plan_link_open: () => ({ data: window.__LINK, error: null }), plan_link_comment: () => ({ data: { comments: [] }, error: null }) };"""
with sync_playwright() as p:
    b = p.chromium.launch()
    pg, errs, dl = ctx_for(b, 'crp', {'jobs': [{'id': 'jobs-1', 'plan_uid': 'uid-1', 'title': 'Stadium Show', 'status': 'draft', 'start_date': '2026-11-20'}],
                                     'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Test Co'}}, 'hash': 'h0'}]}, extra=RPC)
    pg.goto(URL); pg.wait_for_timeout(4000); pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, PLAN); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg)
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Export PDF'); pg.wait_for_timeout(2500)
    std = (pg.evaluate('window.__pdfs') or [''])[-1]
    mf = min_font(std)
    R.check('PDF: no text under 8pt (footer aside)', mf is not None and mf >= 8, mf)
    R.check('PDF: footer stays small (7.5pt)', 'font:7.5pt Arial' in std)
    R.check('PDF: amber "Awaiting RPIC sign-off" tag, no red PENDING', 'data-pdf-status="pending"' in std and 'Awaiting RPIC sign-off' in std and 'PENDING' not in std and '#fef3c7' in std)
    g = re.search(r'data-pdf-glance="1"(.*?)<!--S:overview-->', std, re.S)
    R.check('PDF: job at a glance — Client, Date, Window, RPIC, Assessor in an even 5-column row', 'repeat(5,1fr)' in std and g and all(x in g.group(1) for x in ['>Client<', '>Date<', '>Window<', '>RPIC<', '>Assessor<', 'Big Events Pty', '18:00 – 22:00 (4h)', 'Jane Smith']), g and g.group(1)[:300])
    R.check('PDF: labels in sentence case, no tracked capitals', 'text-transform:uppercase' not in std and 'SECTION 1' not in std and 'Section 1' in std and '>Operation ID<' in std and '>Start date &amp; time<' in std)
    R.check('PDF: section titles in sentence case', all(x in std for x in ['Operations overview &amp; preliminary assessment', 'Job safety assessment (JSA)', 'Risk assessment register', 'Approval &amp; flight authorisation', 'Post-flight log']))
    m = re.search(r'data-risk-matrix="pdf"(.*?)data-pdf-risk-table', std, re.S)
    R.check('PDF: risk legend beside the matrix, Arial with normal letter spacing, soft tints', m and 'data-risk-legend="beside"' in m.group(1) and 'letter-spacing:normal' in m.group(0) and 'system-ui' not in m.group(0) and '#ffc9c9' in m.group(0) and '#ff0000;color' not in m.group(0) and 'Accepted by' in m.group(0) and 'Extreme<' not in m.group(0))
    R.check('PDF: one owner for every risk → no Owner column, one line under the table', 'data-pdf-risk-table="one-owner"' in std and '>Owner<' not in std and 'Owner for all risks: <b>RPIC</b>' in std)
    cl = std[std.find('<!--S:prelim-->'):std.find('<!--S:map-->')]
    R.check('PDF: checklist ticks are the SVG tick icon, not a ✓ character', 'data-pdf-tick="1"' in cl and '✓' not in cl, cl.count('data-pdf-tick'))
    jsa = std[std.find('<!--S:jsa-->'):std.find('<!--S:emergency-->')]
    ap = std[std.find('<!--S:approval-->'):std.find('<!--S:postflight-->')]
    pf = std[std.find('<!--S:postflight-->'):std.find('<!--S:amendments-->')]
    fl = std[std.find('<!--S:flightlog-->'):std.find('<!--S:attachments-->')]
    R.check('PDF: JSA, approval, post-flight and flight log no longer force a new page', all('break-before:page' not in x for x in [jsa, ap, pf, fl]) and all(x for x in [jsa, ap, pf, fl]))
    rk = std[std.find('<!--S:risks-->'):std.find('<!--S:approval-->')]; mp = std[std.find('<!--S:map-->'):std.find('<!--S:advmap-->')]
    R.check('PDF: still a page break before the map and the risk register', 'break-before:page' in rk[:200] and 'break-before:page' in mp[:300])
    R.check('PDF: rows and signature blocks never split across pages', 'tr{break-inside:avoid' in std and ap.count('break-inside:avoid') >= 3)
    R.check('PDF: amber "awaiting RPIC sign-off" banner (not red)', 'data-pdf-auth-banner="pending"' in ap and 'Flight not yet authorised — awaiting RPIC sign-off' in ap and '#fee2e2' not in ap)
    # client PDF view
    pg.click('[data-pdf-views-open]'); pg.wait_for_timeout(300); pg.click('[data-pdf-view=client]'); pg.wait_for_timeout(2500)
    cv = pg.evaluate('window.__pdfs')[-1]
    R.check('Client PDF: also nothing under 8pt, same tag', (min_font(cv) or 0) >= 8 and 'Awaiting RPIC sign-off' in cv, min_font(cv))
    # share the client link
    pg.click('[data-job-share]'); pg.wait_for_timeout(800)
    pg.click('[data-share-aud=client]'); pg.select_option('[data-share-view]', 'client'); pg.fill('[data-share-label]', 'client'); pg.click('[data-share-make]'); pg.wait_for_timeout(1500)
    snap = json.loads([c for c in pg.evaluate('window.__calls') if c.get('rpc') == 'create_plan_link'][-1]['args']['p_snapshot'])
    R.check('link data: client, window and approval for the header (all from the plan)', snap.get('client') == 'Big Events Pty' and snap.get('window') == '18:00 – 22:00 (4h)' and snap.get('approved') is False, {k: snap.get(k) for k in ['client', 'window', 'approved']})
    R.check('link data: section titles in sentence case', any(s['title'] == 'Operations overview' for s in snap['sections']) and any(s['title'] == 'Approval & flight authorisation' for s in snap['sections']))
    R.check('no page errors (CRP)', not errs, errs[:3])
    pg.context.close()
    # second plan: two owners keep the Owner column
    pg, errs, dl = ctx_for(b, 'crp', {'crp_store': [{'key': 'settings', 'data': {'companyProfile': {'name': 'Test Co'}}, 'hash': 'h0'}]})
    pg.goto(URL); pg.wait_for_timeout(4000); pg.evaluate(JS_INC, 'Save Draft'); pg.wait_for_timeout(800)
    put_plan(pg, {**PLAN, 'risks': [RISKS[0], {**RISKS[1], 'riskOwner': 'CRP'}], 'approval': {**PLAN['approval'], 'flightAuthApproved': True}}); pg.reload(); pg.wait_for_timeout(5000); open_draft(pg)
    pg.evaluate(CAPTURE_PDF); pg.evaluate(JS_INC, 'Export PDF'); pg.wait_for_timeout(2500)
    two = (pg.evaluate('window.__pdfs') or [''])[-1]
    R.check('PDF: green "Authorised" tag once signed (as before)', 'data-pdf-status="approved"' in two and '>Authorised</span>' in two and 'Awaiting RPIC sign-off' not in two)
    R.check('PDF: different owners keep the Owner column', 'data-pdf-risk-table="owners"' in two and '>Owner<' in two and 'Owner for all risks' not in two)
    pg.context.close()
    # ── the client link, desktop and phone ──
    for w, h, nm in [(1400, 950, 'desktop'), (390, 844, 'phone')]:
        for approved in [False, True]:
            sn = dict(snap, approved=approved)
            link = {'title': 'Stadium Show', 'company': 'Waking Dream FPV', 'audience': 'client', 'view_name': 'Client view', 'snapshot_at': '2026-11-05T01:00:00Z', 'can_suggest': False, 'snapshot': json.dumps(sn), 'comments': []}
            pg, errs, dl = ctx_for(b, 'anon', {}, extra=RPC + 'window.__LINK=' + json.dumps(link) + ';')
            pg.set_viewport_size({'width': w, 'height': h})
            pg.goto(URL + '#plan=' + 'e' * 64); pg.wait_for_timeout(4000)
            hd = pg.inner_text('[data-plan-head]')
            if not approved:
                R.check(nm + ': header — "Company · Client view", the title, the amber "Awaiting flight approval" tag, "Updated …"', 'Waking Dream FPV · Client view' in hd and 'Big Events Pty' in hd and pg.locator('[data-plan-status=pending]').is_visible() and 'Awaiting flight approval' in hd and 'Updated' in hd, hd)
                tabs = pg.evaluate("[...document.querySelectorAll('[data-pv-tab]')].filter(e=>e.offsetParent).map(e=>e.innerText.trim())")
                R.check(nm + ': tabs renamed: Overview & map / Safety & risk / Approval, with the section icons', tabs == ['Overview & map', 'Safety & risk', 'Approval'] and pg.locator('[data-pv-tab="1"]:visible svg[data-icon=circle-check].text-blue-600').count() == 1 and pg.locator('[data-pv-tab="2"]:visible svg[data-icon=triangle-alert].text-amber-500').count() == 1 and pg.locator('[data-pv-tab="3"]:visible svg[data-icon=file-signature].text-pink-600').count() == 1, tabs)
                R.check(nm + ': no "Section N:" numbering on the link', not re.search(r'Section \d', pg.inner_text('[data-plan-viewer]')))
                R.check(nm + ': no small tracked capitals', pg.locator('[data-plan-link-app] .uppercase, [data-plan-link-app] [class*=tracking-wide], [data-plan-link-app] [class*=tracking-wider]').count() == 0)
                cb = pg.locator('[data-pv-comment=risks]')
                box, sec = cb.bounding_box(), pg.locator('[data-pv-section=risks] > div').first.bounding_box()
                R.check(nm + ': comment button sits at the right of the section heading, with an aria-label', abs((box['x'] + box['width']) - (sec['x'] + sec['width'])) < 2 and cb.get_attribute('aria-label') == 'Comment on Risk assessment register', (box, sec))
                tels = pg.evaluate("[...document.querySelectorAll('a[href^=\"tel:\"]')].filter(e=>e.offsetParent).map(e=>e.getAttribute('href'))")
                R.check(nm + ': emergency numbers are tel: links (the first number of "000 / 112")', tels == ['tel:000', 'tel:0400111222'], tels)
                if nm == 'desktop':
                    sm = pg.inner_text('[data-pv-summary]')
                    R.check('desktop: job summary once, as an even row: Client, Date, Flying window, Location, Job ID', pg.locator('[data-pv-summary]').is_visible() and all(x in sm for x in ['Client', 'Big Events Pty', 'Date', '20/11/2026', 'Flying window', '18:00 – 22:00', 'Location', 'Suncorp Stadium', 'Job ID', 'OP-2026-0816']) and 'grid-cols-5' in pg.get_attribute('[data-pv-summary]', 'class'), sm)
                    R.check('desktop: Comments button with its label', 'Comments' in pg.inner_text('[data-plan-comments-open]') and 'Comment' in cb.inner_text())
                    R.check('desktop: contacts stay a table', pg.locator('[data-pv-contacts]').is_visible() is False and pg.locator('[data-pv-section=emergency] table').is_visible())
                else:
                    R.check('phone: status and date/window in the header; no title block or summary row below it', pg.locator('[data-plan-when]').is_visible() and '20/11/2026 · 18:00 – 22:00 (4h)' in hd and not pg.locator('[data-pv-summary]').is_visible() and pg.locator('[data-plan-viewer] h1').count() == 0, hd)
                    R.check('phone: Comments and comment buttons are icon-only, with aria-labels', pg.inner_text('[data-plan-comments-open]').strip() == '' and pg.get_attribute('[data-plan-comments-open]', 'aria-label') == 'Comments' and cb.inner_text().strip() == '')
                    li = pg.locator('[data-pv-contacts] li').nth(1)
                    R.check('phone: emergency contacts as a list — role, name, then a call button with the number', pg.locator('[data-pv-contacts]').is_visible() and li.locator('.font-bold').inner_text() == 'Venue security' and 'Jo Smith' in li.inner_text() and li.locator('a[href="tel:0400111222"]').inner_text().strip() == '0400 111 222' and not pg.locator('[data-pv-section=emergency] table').is_visible())
                    pg.click('[data-pv-comment=risks]'); pg.wait_for_timeout(300)
                    R.check('phone: the comment button still opens comments for that section', pg.locator('[data-plan-comments]').count() == 1 and pg.input_value('[data-plan-section]') == 'risks')
            else:
                R.check(nm + ': green "Approved for flight" tag once approved', pg.locator('[data-plan-status=approved]').is_visible() and 'Approved for flight' in hd, hd)
            R.check(nm + (' approved' if approved else '') + ': no page errors', not errs, errs[:3])
            pg.context.close()
    b.close()
R.done()

// v7.85: turn the planner's PDF page (the HTML that Export PDF prints) into a real PDF file, in the browser, so it can be
// attached to an email. The page is laid out in a hidden frame at A4 width, cut into A4 pages (at the forced page breaks
// and between blocks, never through a picture, map or table row) and each page is drawn into the PDF as a picture.
const MM = 96 / 25.4;                       // CSS px per mm
const PAGE = { w: 210, h: 297, ml: 14, mr: 14, mt: 16, mb: 14 };
const CONTENT_W = Math.round((PAGE.w - PAGE.ml - PAGE.mr) * MM); // 688 px
const CONTENT_H = Math.round((PAGE.h - PAGE.mt - PAGE.mb) * MM); // 1006 px

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// where each page should end (in px from the top of the body)
export function pageCuts(doc, total) {
  const top = (el) => { const r = el.getBoundingClientRect(); return r.top + doc.defaultView.scrollY; };
  const forced = [], atoms = [], cands = new Set();
  doc.body.querySelectorAll('*').forEach((el) => {
    const cs = doc.defaultView.getComputedStyle(el);
    if (cs.display === 'none' || cs.position === 'fixed') return;
    const r = el.getBoundingClientRect(); if (!r.height) return;
    const t = r.top + doc.defaultView.scrollY, b = t + r.height;
    if (cs.breakBefore === 'page' || cs.pageBreakBefore === 'always') forced.push(t);
    if (cs.display !== 'inline') cands.add(Math.round(t));
    const atom = /^(IMG|CANVAS|SVG|TR|svg)$/.test(el.tagName) || cs.breakInside === 'avoid' || cs.pageBreakInside === 'avoid' || el.classList.contains('leaflet-container');
    if (atom && r.height < CONTENT_H * 0.95) atoms.push([t, b]);
  });
  const C = [...cands].sort((a, b) => a - b), F = [...new Set(forced.map(Math.round))].sort((a, b) => a - b);
  const ok = (y) => !atoms.some(([t, b]) => t < y - 1 && b > y + 1);
  const cuts = []; let start = 0;
  while (start < total - 2 && cuts.length < 200) {
    const lim = start + CONTENT_H;
    const f = F.find((y) => y > start + 4 && y <= lim);
    let end;
    if (f != null) end = f;
    else if (lim >= total) end = total;
    else { const good = C.filter((y) => y > start + CONTENT_H * 0.35 && y <= lim && ok(y)); end = good.length ? good[good.length - 1] : lim; }
    cuts.push([start, end]); start = end;
  }
  return cuts;
}

// html: the full PDF page HTML (generatePDF({ capture: true })). Returns a Blob (application/pdf).
export async function htmlToPdfBlob(html, opts = {}) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true'); frame.setAttribute('data-pdf-frame', '1');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${CONTENT_W}px;height:${CONTENT_H}px;border:0;visibility:hidden;`;
  document.body.appendChild(frame);
  try {
    // print styles apply on paper only; show them on screen in the frame (no auto-print in the copy)
    const stop = '<script>window.print=function(){};</script><style>.pdfhdr{margin:0 0 14pt!important;border-radius:4pt;}</style>';
    const src = /<head[^>]*>/i.test(html) ? String(html).replace(/<head[^>]*>/i, (m) => m + stop) : stop + String(html);
    await new Promise((res) => { frame.onload = res; frame.srcdoc = src; setTimeout(res, 8000); });
    const doc = frame.contentDocument;
    doc.documentElement.style.background = '#fff'; doc.body.style.margin = '0'; doc.body.style.width = CONTENT_W + 'px';
    await wait(opts.settle == null ? 2500 : opts.settle); // maps and tiles
    const total = Math.ceil(doc.body.scrollHeight);
    frame.style.height = total + 'px'; await wait(200);
    const cuts = pageCuts(doc, total);
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
    const scale = opts.scale || 1.6;
    for (let i = 0; i < cuts.length; i++) {
      const [a, b] = cuts[i], h = Math.max(1, b - a);
      const canvas = await html2canvas(doc.body, { scale, useCORS: true, backgroundColor: '#ffffff', logging: false, x: 0, y: a, width: CONTENT_W, height: h,
        windowWidth: CONTENT_W, windowHeight: total, scrollX: 0, scrollY: 0 });
      if (i) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.82), 'JPEG', PAGE.ml, PAGE.mt, PAGE.w - PAGE.ml - PAGE.mr, h / MM, undefined, 'FAST');
      pdf.setFontSize(7); pdf.setTextColor(120);
      if (opts.footer) pdf.text(String(opts.footer).slice(0, 110), PAGE.ml, PAGE.h - 6);
      pdf.text(`Page ${i + 1} of ${cuts.length}`, PAGE.w - PAGE.mr, PAGE.h - 6, { align: 'right' });
    }
    return pdf.output('blob');
  } finally { frame.remove(); }
}

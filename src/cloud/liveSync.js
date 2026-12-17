// v8.2: live sync helpers. Plans are merged field by field: a change made on one device is kept, a change made on the
// other device is brought in, and only a field changed differently on both is a "clash" for the CRP to pick.
// Lists whose items all carry an id (risks, map pins, launch sites…) are merged item by item.

const IGNORE_TOP = new Set(['savedAt', 'status', 'title', '_working', '_tab', '_rk', 'completedAt', 'appVersion']);
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
export const stable = (v) => {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (isObj(v)) return '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return v === undefined ? 'null' : JSON.stringify(v);
};
const eq = (a, b) => stable(a) === stable(b);
const idList = (a) => Array.isArray(a) && a.length > 0 && a.every(x => isObj(x) && x.id != null);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// the parts of a plan that are compared (local-only bits and bookkeeping left out)
export const comparable = (p) => {
  const o = {}; Object.keys(p || {}).forEach(k => { if (!IGNORE_TOP.has(k) && k !== 'siteAttachments' && k !== 'heatStrokes') o[k] = p[k]; });
  return o;
};
export const samePlan = (a, b) => eq(comparable(a), comparable(b));

const SECTION = { overview: 'Operation details', jsa: 'JSA', risks: 'Risk register', oonp: 'OONP section', oonpMode: 'OONP on/off', oonpSections: 'OONP sections',
  mapData: 'Site map', approval: 'Authorisation', keData: 'Kinetic energy', extraKe: 'Extra KE charts', ballistic: 'Ballistic / splash area', opsMap: 'Advanced ops map', history: 'Job history',
  checklist: 'Preliminary checklist', checklistNotes: 'Preliminary checklist notes', log: 'Flight log', heatExclZones: 'Heatmap exclusions', amendments: 'Amendments', opsViewImages: 'Ops map pictures' };
const words = (k) => String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
const itemName = (it, i) => (it && (it.hazard || it.label || it.name || it.title || it.description)) ? String(it.hazard || it.label || it.name || it.title || it.description).slice(0, 40) : 'item ' + (i + 1);
// "Risk register › Low battery › controls"
export const pathLabel = (path) => path.map((p, i) => i === 0 ? (SECTION[p.k] || words(p.k)) : p.item != null ? p.item : words(p.k)).join(' › ');
export const showValue = (v) => {
  if (v === undefined || v === null || v === '') return '(blank)';
  if (v === true) return 'Yes'; if (v === false) return 'No';
  if (typeof v === 'string') return v.length > 90 ? v.slice(0, 88) + '…' : v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.length ? v.length + ' item' + (v.length === 1 ? '' : 's') + (v.every(x => typeof x === 'string') ? ': ' + v.join(', ').slice(0, 80) : '') : '(none)';
  if (isObj(v) && (v.hazard || v.label || v.name)) return itemName(v, 0);
  const s = JSON.stringify(v); return s.length > 90 ? s.slice(0, 88) + '…' : s;
};

// The wording of a "Changed …" line in the job history
export const historyEditText = (sections) => 'Changed ' + sections.slice(0, 10).join(', ') + (sections.length > 10 ? ` and ${sections.length - 10} more` : '');
// v8.9: job history from two copies: every entry from both; a line that grew on both lists everything from both, at the later time
export function mergeHistory(a, b) {
  const by = new Map();
  [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach(e => {
    if (!isObj(e)) return; const k = e.id != null ? String(e.id) : stable(e), o = by.get(k);
    if (!o) { by.set(k, clone(e)); return; }
    if (eq(o, e)) return;
    const late = Date.parse(e.at || 0) > Date.parse(o.at || 0) ? e : o, n = { ...clone(late) };
    if (o.kind === 'edit' && e.kind === 'edit') { n.sections = [...new Set([...(o.sections || []), ...(e.sections || [])])]; if (n.sections.length) n.text = historyEditText(n.sections); }
    by.set(k, n);
  });
  return [...by.values()].sort((x, y) => (Date.parse(x.at || 0) || 0) - (Date.parse(y.at || 0) || 0)).slice(-400);
}

// v8.9: what differs between the two sides of a clash, for showing next to each other.
// Returns { mine, theirs }: lists of { t: text, d: true when this bit is what differs }
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const plain = (v) => {
  if (typeof v === 'string' && ISO.test(v) && !isNaN(Date.parse(v))) return new Date(v).toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  return typeof v === 'string' && v !== '' ? v : showValue(v);
};
const leaves = (v, at = [], out = new Map()) => {
  if (Array.isArray(v)) v.forEach((x, i) => leaves(x, [...at, itemName(isObj(x) ? x : null, i)], out));
  else if (isObj(v)) Object.keys(v).forEach(k => { if (k !== 'id') leaves(v[k], [...at, words(k)], out); });
  else if (v !== undefined && v !== null && v !== '') { let k = at.join(' › '); while (out.has(k)) k += ' '; out.set(k, v); }
  return out;
};
const textDiff = (a, b) => {
  const A = a.split(/(\s+)/), B = b.split(/(\s+)/); let i = 0, j = 0;
  while (i < A.length && i < B.length && A[i] === B[i]) i++;
  while (j < A.length - i && j < B.length - i && A[A.length - 1 - j] === B[B.length - 1 - j]) j++;
  const pre = A.slice(0, i).join(''), post = j ? A.slice(A.length - j).join('') : '';
  const side = (X) => { const mid = X.slice(i, X.length - j).join('');
    return [{ t: pre.length > 60 ? '…' + pre.slice(-55) : pre }, { t: mid.trim() ? (mid.length > 500 ? mid.slice(0, 498) + '…' : mid) : '(nothing here)', d: true }, { t: post.length > 60 ? post.slice(0, 55) + '…' : post }].filter(x => x.t); };
  return { mine: side(A), theirs: side(B) };
};
export function clashDiff(mine, theirs) {
  const whole = (v) => [{ t: v === undefined ? '(removed)' : plain(v) }];
  if (typeof mine === 'string' && typeof theirs === 'string' && (mine.length > 40 || theirs.length > 40) && !ISO.test(mine)) return textDiff(mine, theirs);
  const big = (v) => v && typeof v === 'object';
  if (!big(mine) || !big(theirs)) return { mine: whole(mine), theirs: whole(theirs) };
  const list = (rows) => rows.length ? [...rows.slice(0, 8).map(t => ({ t: t.length > 200 ? t.slice(0, 198) + '…' : t, d: true, line: true })), ...(rows.length > 8 ? [{ t: `and ${rows.length - 8} more`, line: true }] : [])] : null;
  if (Array.isArray(mine) && Array.isArray(theirs) && [...mine, ...theirs].every(x => !big(x))) {
    const only = (X, Y) => list(X.filter(x => !Y.includes(x)).map(x => 'Only here: ' + plain(x))) || [{ t: `${X.length} item${X.length === 1 ? '' : 's'}, nothing extra here` }];
    return { mine: only(mine, theirs), theirs: only(theirs, mine) };
  }
  const M = leaves(mine), T = leaves(theirs), keys = [...new Set([...M.keys(), ...T.keys()])].filter(k => !eq(M.get(k), T.get(k)));
  const rows = (X) => list(keys.map(k => `${k.trim()}: ${plain(X.get(k))}`)) || whole(X === M ? mine : theirs);
  return { mine: rows(M), theirs: rows(T) };
}

// v8.9: what this tab has sent to the account (fingerprints, kept for the tab, so they survive a reload). When the account's
// copy is one of these, it's this tab's own earlier save, not another device.
const sentKey = 'wd_sent_plans';
const finger = (p) => { const s = stable(comparable(p)); let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return s.length.toString(36) + '-' + (a >>> 0).toString(36) + (b >>> 0).toString(36); };
const sentMem = {};
const sentAll = () => { try { return JSON.parse(sessionStorage.getItem(sentKey) || '{}') || {}; } catch (e) { return {}; } };
export const markSent = (uid, plan) => { const m = sentAll(), l = [...new Set([...(m[uid] || []), ...(sentMem[uid] || []), finger(plan)])].slice(-40); sentMem[uid] = l; m[uid] = l;
  try { sessionStorage.setItem(sentKey, JSON.stringify(m)); } catch (e) { /* memory copy still works */ } };
export const isOwnSave = (uid, plan) => { const l = [...(sentAll()[uid] || []), ...(sentMem[uid] || [])]; return l.length > 0 && l.includes(finger(plan)); };

// Three-way merge. base can be null (unknown): then every difference is a clash.
// Returns { merged, clashes: [{ key, path, label, mine, theirs }], theirs: [labels brought in], mine: [labels kept from here] }
export function mergePlans(base, mine, theirs) {
  const clashes = [], fromThem = new Set(), fromMe = new Set();
  const top = (path) => pathLabel(path.slice(0, 2));
  // known: false when there's no base copy (then nothing can be told apart: every difference is a clash)
  const m = (b, a, t, path, known) => {
    if (eq(a, t)) return clone(a);
    if (known) {
      if (eq(b, a)) { fromThem.add(top(path)); return clone(t); }
      if (eq(b, t)) { fromMe.add(top(path)); return clone(a); }
    }
    if (isObj(a) && isObj(t) && (!known || b == null || isObj(b))) {
      const out = {}; const bb = isObj(b) ? b : {};
      Object.keys({ ...a, ...t }).forEach(k => { const v = m(bb[k], a[k], t[k], [...path, { k }], known); if (v !== undefined) out[k] = v; });
      return out;
    }
    if (idList(a) && idList(t) && (!known || b == null || Array.isArray(b))) {
      const bm = new Map((Array.isArray(b) ? b : []).filter(isObj).map(x => [String(x.id), x])), am = new Map(a.map(x => [String(x.id), x])), tm = new Map(t.map(x => [String(x.id), x]));
      const order = [...t.map(x => String(x.id)), ...a.map(x => String(x.id)).filter(id => !tm.has(id))];
      const out = [];
      order.forEach((id, i) => {
        const bi = bm.get(id), ai = am.get(id), ti = tm.get(id), name = itemName(ai || ti || bi, i), p = [...path, { k: id, item: name }];
        if (ai && ti) { out.push(m(bi, ai, ti, p, known)); return; }
        const clash = (mineV, theirsV) => { clashes.push({ key: stable(p.map(x => x.k)), path: p, label: pathLabel(p), mine: mineV, theirs: theirsV }); out.push(clone(mineV || theirsV)); };
        if (ai) { // only here
          if (!known) { clash(ai, undefined); return; }
          if (!bi) { fromMe.add(top(path)); out.push(clone(ai)); return; } // added here
          if (eq(bi, ai)) { fromThem.add(top(path)); return; } // removed there, unchanged here
          clash(ai, undefined); return;
        }
        if (!known) { clash(undefined, ti); return; }
        if (!bi) { fromThem.add(top(path)); out.push(clone(ti)); return; } // added there
        if (eq(bi, ti)) { fromMe.add(top(path)); return; } // removed here, unchanged there
        clash(undefined, ti);
      });
      return out;
    }
    clashes.push({ key: stable(path.map(x => x.k)), path, label: pathLabel(path), mine: a, theirs: t });
    return clone(a);
  };
  const A = comparable(mine), T = comparable(theirs), B = base ? comparable(base) : null;
  const merged = {};
  Object.keys({ ...A, ...T }).forEach(k => {
    if (k === 'history') { merged.history = mergeHistory(A.history, T.history); return; } // the planner writes it, so it's never a question
    const v = m(B ? B[k] : undefined, A[k], T[k], [{ k }], !!B); if (v !== undefined) merged[k] = v; });
  // bookkeeping from mine; site attachments / heat strokes stay on this device
  ['savedAt', 'status', 'title', 'appVersion', 'siteAttachments', 'heatStrokes'].forEach(k => { if (mine && mine[k] !== undefined) merged[k] = mine[k]; });
  if (theirs && theirs.title && !merged.title) merged.title = theirs.title;
  return { merged, clashes, theirs: [...fromThem], mine: [...fromMe] };
}

// apply the CRP's picks: choices[key] = 'mine' | 'theirs'
export function applyChoices(merged, clashes, choices) {
  const out = clone(merged);
  clashes.forEach(c => {
    const v = (choices || {})[c.key] === 'theirs' ? c.theirs : c.mine;
    if (v === undefined) removeAt(out, c.path); else setAt(out, c.path, clone(v));
  });
  return out;
}
const walk = (o, path) => { let cur = o; for (let i = 0; i < path.length - 1; i++) { const k = path[i].k; cur = Array.isArray(cur) ? cur.find(x => x && String(x.id) === String(k)) : cur && cur[k]; if (cur == null) return null; } return cur; };
function setAt(o, path, v) { const par = walk(o, path), k = path[path.length - 1].k; if (!par) return;
  if (Array.isArray(par)) { const i = par.findIndex(x => x && String(x.id) === String(k)); if (i >= 0) par[i] = v; else par.push(v); } else if (v === undefined) delete par[k]; else par[k] = v; }
function removeAt(o, path) { const par = walk(o, path), k = path[path.length - 1].k; if (!par) return;
  if (Array.isArray(par)) { const i = par.findIndex(x => x && String(x.id) === String(k)); if (i >= 0) par.splice(i, 1); } else delete par[k]; }

// Plain summary of what differs between two versions (section › field), for notes and the old-signature pop-up
// blank values ('' / null / [] / {}) count as nothing, so a field the form fills in empty isn't "a change"
const prune = (v) => {
  if (Array.isArray(v)) { const o = v.map(prune).filter(x => x !== undefined); return o.length ? o : undefined; }
  if (isObj(v)) { const o = {}; Object.keys(v).forEach(k => { const x = prune(v[k]); if (x !== undefined) o[k] = x; }); return Object.keys(o).length ? o : undefined; }
  return v === '' || v === null || v === undefined ? undefined : v;
};
export function planDiffLabels(a, b) {
  const r = mergePlans(null, prune(a) || {}, prune(b) || {});
  const tops = []; r.clashes.forEach(c => { const l = pathLabel(c.path.slice(0, 2)); if (!tops.includes(l)) tops.push(l); });
  return tops;
}

// ── the version each device last agreed with the account (kept in IndexedDB, so it survives offline and restarts) ──
const mem = new Map();
let dbp = null;
const idb = () => {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try { const r = indexedDB.open('wd_sync', 1); r.onupgradeneeded = () => r.result.createObjectStore('base'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }
    catch (e) { res(null); }
  });
  return dbp;
};
export async function getBase(uid) {
  if (mem.has(uid)) return mem.get(uid);
  const d = await idb(); if (!d) return null;
  return new Promise((res) => { try { const q = d.transaction('base').objectStore('base').get(uid); q.onsuccess = () => { const v = q.result || null; if (v) mem.set(uid, v); res(v); }; q.onerror = () => res(null); } catch (e) { res(null); } });
}
export async function putBase(uid, plan) {
  if (!uid || !plan) return; const v = clone(plan); delete v.siteAttachments; delete v.heatStrokes; mem.set(uid, v);
  const d = await idb(); if (!d) return;
  try { d.transaction('base', 'readwrite').objectStore('base').put(v, uid); } catch (e) { /* memory copy still works */ }
}
export const deviceId = () => {
  try { let d = localStorage.getItem('wd_device_id'); if (!d) { d = 'dev-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); localStorage.setItem('wd_device_id', d); } return d; }
  catch (e) { return 'dev-unknown'; }
};

// 3D view of the advanced ops map (v7.9): zones raised to their ceilings, exclusion zones as red walls, flight paths
// at their planned heights (coloured by the checks), take-off / emergency landing / caution markers with labels, and
// the plan overlay as the ground. three.js is loaded from the CDN the first time someone opens this view.
import React, { useEffect, useRef, useState } from 'react';
import { makeProj, refOf, kindStyle, markerStyle, MARKER_ICONS, zoneBuffer, fmtSpeed, terrainRefPoint, exBand, fmtHt, pathColour, pathHeightTag, waypointIdx } from './geo.js';
import { elevations, satelliteCanvas, lngToX, latToY } from './terrain.js';
import { viewHfov } from './lenses.js';
// v7.27: outdoors, the ground is satellite imagery draped over the real terrain (heights relative to the take-off),
// with the site plan overlay blended on top; paths are clean lines with a start flag instead of a label on every point.

// v7.48: three.js is bundled (loaded with this view) so Google's 3D tiles can share it; it used to come from a CDN.
let threeP = null;
const loadThree = () => threeP || (threeP = import('three').catch((e) => { threeP = null; throw new Error('The 3D view couldn\'t load: ' + (e.message || e)); }));
const STATUS = { ok: 0x0f172a, warn: 0xd97706, stop: 0xdc2626 };

// v7.56: `drone` switches the view to a drone camera (previs): { lat, lng, agl, heading, tilt, hfov, aspect, lensName }.
// Moving around with the mouse, keys or the buttons moves the drone; each change is sent back through onDrone.
export default function Ops3D({ doc, checks, apiRef, camRef: camProp, buildings = true, googleKey = '', labels = true, overlay = true, drone = null, onDrone, maxAgl = 120 }) {
  const ownCam = useRef(null), camRef = camProp || ownCam; // the view survives the scene being rebuilt
  const ownApi = useRef(null), api = apiRef || ownApi;
  const dRef = useRef(null); dRef.current = { drone, onDrone, maxAgl };
  const host = useRef(null);
  const [err, setErr] = useState('');
  const [tips, setTips] = useState(true);
  // v7.58: labels switch on and off live (no rebuild, so the Google city doesn't reload)
  const labRef = useRef({ on: labels, ar: overlay, req: null }); labRef.current.on = labels; labRef.current.ar = overlay; // v7.59: ar = zones and paths shown
  useEffect(() => { if (labRef.current.req) labRef.current.req(); }, [labels, overlay]);
  useEffect(() => {
    let alive = true, cleanup = () => {};
    loadThree().then((THREE) => { if (!alive || !host.current) return; cleanup = build(THREE, host.current, doc, checks, camRef, api, buildings, googleKey, labRef.current, dRef); }).catch((e) => setErr(e.message || String(e)));
    return () => { alive = false; cleanup(); };
  }, [doc, checks, buildings, googleKey]);
  useEffect(() => { if (api.current && api.current.setDrone) api.current.setDrone(drone); }, [drone, maxAgl]);
  const nudge = (k) => api.current && api.current.nudge && api.current.nudge(k);
  const cb = 'w-9 h-9 grid place-items-center rounded-lg bg-white/95 border border-slate-300 text-slate-800 text-sm font-bold shadow hover:bg-white';
  const r0 = (v) => Math.round(Number(v) || 0);
  return (
    <div className={`absolute inset-0 ${drone ? 'bg-slate-900' : 'bg-slate-200'}`} data-ops-3d="1" data-ops-3d-drone={drone ? '1' : undefined}>
      <div ref={host} className="absolute inset-0"></div>
      {err && <div className="absolute inset-0 flex items-center justify-center text-sm text-red-700 p-6 text-center">{err}</div>}
      {!drone && <div className={`absolute top-2 left-2 bg-white/95 border border-slate-300 rounded-lg pl-3 pr-6 py-2 text-[11px] text-slate-700 max-w-[260px] ${tips ? '' : 'hidden'}`} data-ops-noprint="1" data-ops-3d-tips="1"><button type="button" onClick={() => setTips(false)} data-ops-3d-tipsclose="1" aria-label="Hide these tips" title="Hide" className="absolute top-0.5 right-1 text-slate-500 hover:text-slate-900 text-sm leading-none px-1">×</button>Drag to turn · right-drag or Shift-drag to pan · scroll or pinch to zoom. Zones rise to their height limit above their own ground.<span data-ops-3d-ground="1" className="block mt-1 text-slate-500"></span></div>}
      {drone && <>
        <div className="absolute top-2 left-2 bg-slate-950/80 text-white rounded-lg px-3 py-2 text-[11px] leading-snug max-w-[300px] font-mono" data-ops-noprint="1" data-ops-dronehud="1">
          <div className="font-sans font-bold text-[12px] text-emerald-300 truncate">{drone.lensName || 'Lens'}</div>
          <div>FOV {r0(drone.hfov)}° · {r0(drone.agl * 10) / 10} m AGL</div>
          <div>Heading {r0(drone.heading)}° · tilt {r0(drone.tilt)}°</div>
          {drone.raised > 0 && <div className="font-sans text-amber-300">Lifted {Math.round(drone.raised * 10) / 10} m to clear a roof or tree here</div>}
          {drone.fisheye && <div className="font-sans text-slate-300">Shown as a straight lens: the real fisheye bends lines near the edges.</div>}
          <div className="font-sans text-slate-400 mt-1">Drag to move · right/Shift-drag to look · scroll to fly · double-click to fly to · arrows, Q/E up/down, A/D turn</div>
          <span data-ops-3d-ground="1" className="block mt-1 font-sans text-slate-400"></span>
        </div>
        <div className="absolute top-2 right-2 flex flex-col gap-1.5" data-ops-noprint="1" data-ops-dronectl="1">
          <button type="button" className={cb} title="Face north" aria-label="Face north" data-ops-dc="north" onClick={() => nudge('north')}><svg width="18" height="22" viewBox="0 0 18 22" style={{ transform: `rotate(${-(Number(drone.heading) || 0)}deg)` }}><path d="M9 1 L16 20 L9 15 L2 20 Z" fill="#dc2626"></path></svg></button>
          <button type="button" className={cb} title="Level the camera (tilt 0°)" aria-label="Level the camera" data-ops-dc="level" onClick={() => nudge('level')}>0°</button>
          <button type="button" className={cb} title="Point straight down (−90°)" aria-label="Point straight down" data-ops-dc="nadir" onClick={() => nudge('nadir')}><i className="fa-solid fa-arrow-down"></i></button>
          <button type="button" className={cb} title="Fly forward" aria-label="Fly forward" data-ops-dc="fwd" onClick={() => nudge('fwd')}>+</button>
          <button type="button" className={cb} title="Fly back" aria-label="Fly back" data-ops-dc="back" onClick={() => nudge('back')}>−</button>
          <button type="button" className={cb} title="Climb" aria-label="Climb" data-ops-dc="up" onClick={() => nudge('up')}><i className="fa-solid fa-caret-up"></i></button>
          <button type="button" className={cb} title="Descend" aria-label="Descend" data-ops-dc="down" onClick={() => nudge('down')}><i className="fa-solid fa-caret-down"></i></button>
        </div>
      </>}
    </div>
  );
}

function label(THREE, text, { bg = 'rgba(255,255,255,0.94)', fg = '#0f172a', border = '#0f172a', size = 28 } = {}) {
  const lines = String(text).split('\n').slice(0, 4);
  const c = document.createElement('canvas'), ctx = c.getContext('2d');
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  const w = Math.min(900, Math.max(...lines.map((l) => ctx.measureText(l).width)) + 28), h = lines.length * size * 1.3 + 18;
  c.width = Math.ceil(w); c.height = Math.ceil(h);
  ctx.font = `600 ${size}px Inter, system-ui, sans-serif`;
  ctx.fillStyle = bg; ctx.strokeStyle = border; ctx.lineWidth = 3;
  ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(1.5, 1.5, c.width - 3, c.height - 3, 10); else ctx.rect(1.5, 1.5, c.width - 3, c.height - 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = fg; ctx.textBaseline = 'top';
  lines.forEach((l, i) => ctx.fillText(l, 14, 9 + i * size * 1.3));
  const tex = new THREE.CanvasTexture(c); tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  sp.userData.aspect = c.width / c.height; sp.renderOrder = 10;
  return sp;
}

function build(THREE, el, doc, checks, camRef, apiRef, showBuildings, googleKey, lab = { on: true }, dRef = { current: {} }) {
  const ref = refOf(doc) || [0, 0], prj = makeProj(doc.mode, ref);
  const P = (ll) => { const p = prj.to(ll); return { x: p.x, z: -p.y }; };
  const W = el.clientWidth || 800, H = el.clientHeight || 500;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(W, H); renderer.setClearColor(0xe2e8f0);
  el.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.75 * Math.PI)); const sun = new THREE.DirectionalLight(0xffffff, 0.6 * Math.PI); sun.position.set(60, 120, 40); scene.add(sun);
  const disposables = [];
  const keep = (o) => { disposables.push(o); return o; };
  const arList = []; const sceneAr = (o) => { o.userData.ar = 1; arList.push(o); scene.add(o); return o; };
  // v7.51: labels are smaller, can be switched off (Show › Labels), and one that would cover a more important one is
  // hidden while they overlap on screen (exclusions first, then other zones, paths, points)
  const tags = [];
  const tag = (sp, pri) => { sp.userData.pri = pri; sp.visible = !!lab.on; tags.push(sp); return sp; };
  const LBL = 0.66; // label size compared with before v7.51

  // extent
  const pts = [];
  doc.zones.forEach((z) => { if (z.shape === 'circle') { const c = P(z.c); pts.push(c, { x: c.x + z.r, z: c.z + z.r }, { x: c.x - z.r, z: c.z - z.r }); } else z.pts.forEach((q) => pts.push(P(q))); });
  doc.paths.forEach((p) => p.pts.forEach((q) => pts.push(P(q)))); doc.points.forEach((p) => pts.push(P([p.lat, p.lng])));
  if (doc.overlay) { const c = P(doc.overlay.center), hw = doc.overlay.widthM / 2; pts.push({ x: c.x - hw, z: c.z - hw }, { x: c.x + hw, z: c.z + hw }); }
  if (!pts.length) pts.push({ x: -50, z: -50 }, { x: 50, z: 50 });
  const minX = Math.min(...pts.map((p) => p.x)), maxX = Math.max(...pts.map((p) => p.x)), minZ = Math.min(...pts.map((p) => p.z)), maxZ = Math.max(...pts.map((p) => p.z));
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2, span = Math.max(20, maxX - minX, maxZ - minZ);
  const maxAlt = Math.max(5, ...doc.paths.flatMap((p) => p.pts.map((q) => Number(q[2]) || 0)), ...doc.zones.map((z) => (Number(z.ground) || 0) + (Number(z.h) || 0)).filter((x) => x < 200), ...doc.zones.filter((z) => z.kind === 'exclusion').map((z) => { const B = exBand(z); return B.hi != null ? B.hi : B.lo; }).filter((x) => x < 400));
  const lblScale = span / 22;

  // ground: the plan overlay, else a grid (outdoors this is replaced by the satellite / terrain ground once it loads)
  let flatOverlay = null;
  if (doc.overlay && doc.overlay.src) {
    const o = doc.overlay, c = P(o.center);
    const tex = keep(new THREE.TextureLoader().load(o.src)); tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace;
    const g = keep(new THREE.PlaneGeometry(o.widthM, o.widthM * (o.aspect || 1)));
    const m = keep(new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: Math.max(0.5, (o.opacity == null ? 60 : o.opacity) / 100) }));
    const mesh = new THREE.Mesh(g, m); mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = -((o.rot || 0) * Math.PI) / 180; mesh.position.set(c.x, -0.02, c.z); scene.add(mesh); flatOverlay = mesh;
  }
  const grid = new THREE.GridHelper(span * 1.6, 32, 0x94a3b8, 0xcbd5e1); grid.position.set(cx, -0.05, cz); scene.add(grid);
  let alive = true;
  const groundNote = (t) => { const n = el.parentNode && el.parentNode.querySelector('[data-ops-3d-ground]'); if (n) n.textContent = t; };
  let groundAt = null, groundMesh = null, gTiles = null;
  // v7.48: what the grey line says. While Google's 3D city is on, its status wins; if it fails, the satellite ground's
  // note plus the reason, and the OpenStreetMap buildings load instead.
  const googleOn = !!(googleKey && doc.mode !== 'plan');
  let gState = googleOn ? 'loading' : 'off', gMsg = '', baseNote = '', osmStarted = false, loadOsm = null;
  const showNote = (extra) => {
    if (gState === 'loading') return groundNote('Loading Google 3D city…');
    if (gState === 'ok') return groundNote(gTiles.note());
    groundNote((baseNote || '') + (extra ? ' ' + extra : '') + (gState === 'fail' ? ' Google 3D city didn\'t load: ' + gMsg : ''));
  };
  const bGroup = new THREE.Group(); scene.add(bGroup);
  const addBuildings = (list, gAt) => buildingMesh(THREE, bGroup, list, P, gAt, cx, cz, span * 0.8);
  if (doc.mode !== 'plan') (async () => {
    const half = span * 0.8, N = 48;
    const corner = (dx, dz) => prj.from({ x: cx + dx, y: -(cz + dz) });
    const sw = corner(-half, half), ne = corner(half, -half); // [lat, lng]
    const [sat, terr] = await Promise.all([
      satelliteCanvas([sw[0], sw[1], ne[0], ne[1]]).catch(() => null),
      (async () => { const lls = [], rp = (doc.terrain && doc.terrain.ref) || terrainRefPoint(doc); for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) lls.push(corner(-half + (2 * half * i) / N, -half + (2 * half * j) / N));
        const r = await elevations(rp ? [rp, ...lls] : lls); const ref = rp ? r.elev[0] : Math.min(...r.elev); return { h: (rp ? r.elev.slice(1) : r.elev).map((e) => e - ref), src: r.src }; })().catch(() => null),
    ]);
    if (!alive || (!sat && !terr && !(doc.overlay && doc.overlay.src))) { groundNote('Satellite and terrain need an internet connection.'); return; }
    // texture: the satellite picture (or plain), with the plan overlay blended in at its place, size and turn
    const z = sat ? sat.z : 19, x0 = sat ? sat.x0 : lngToX(sw[1], 19) * 256, y0 = sat ? sat.y0 : latToY(ne[0], 19) * 256;
    let canvas = sat && sat.canvas;
    if (!canvas) { canvas = document.createElement('canvas'); const w = lngToX(ne[1], z) * 256 - x0, h = latToY(sw[0], z) * 256 - y0; const k = Math.min(1, 2048 / Math.max(w, h)); canvas.width = Math.max(2, w * k); canvas.height = Math.max(2, h * k); const g = canvas.getContext('2d'); g.fillStyle = '#e2e8f0'; g.fillRect(0, 0, canvas.width, canvas.height); canvas._k = k; }
    const kpx = canvas._k || 1, toPx = (ll) => ({ x: (lngToX(ll[1], z) * 256 - x0) * kpx, y: (latToY(ll[0], z) * 256 - y0) * kpx });
    if (doc.overlay && doc.overlay.src) {
      try {
        const o = doc.overlay, img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = o.src; });
        const c0 = toPx(o.center), mpp = (156543.03392 * Math.cos((o.center[0] * Math.PI) / 180)) / 2 ** z / kpx;
        const wpx = o.widthM / mpp, hpx = wpx * (o.aspect || 1), g = canvas.getContext('2d');
        g.save(); g.globalAlpha = (o.opacity == null ? 60 : o.opacity) / 100; g.translate(c0.x, c0.y); g.rotate(((o.rot || 0) * Math.PI) / 180); g.drawImage(img, -wpx / 2, -hpx / 2, wpx, hpx); g.restore();
      } catch (e) { /* the overlay stays as the flat plane */ }
    }
    if (!alive) return;
    // v7.28: zone floors (and exclusion buffers) painted onto the ground picture, so they lie exactly on the terrain
    { const g = canvas.getContext('2d'), hexA = (c, a) => { const n = parseInt(String(c).replace('#', ''), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
      const outline = (z, grow) => { g.beginPath(); if (z.shape === 'circle') { const c0 = toPx(z.c), mpp = (156543.03392 * Math.cos((z.c[0] * Math.PI) / 180)) / 2 ** z0 / kpx; g.arc(c0.x, c0.y, ((Number(z.r) || 0) + grow) / mpp, 0, Math.PI * 2); } else z.pts.forEach((q, i) => { const p = toPx(q); i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y); }); g.closePath(); };
      const z0 = z, toHex = (v) => typeof v === 'number' ? '#' + v.toString(16).padStart(6, '0') : v;
      [...doc.zones].sort((a, b) => (a.kind === 'exclusion') - (b.kind === 'exclusion')).forEach((zz) => { if (zz.shape !== 'circle' && (zz.pts || []).length < 3) return; const k = kindStyle(zz, doc.settings);
        if (zz.kind === 'exclusion' && zz.shape === 'circle') { const b = zoneBuffer(zz); if (b > 0) { outline(zz, b); g.fillStyle = 'rgba(245,158,11,0.28)'; g.fill(); } }
        outline(zz, 0); g.fillStyle = hexA(toHex(k.color), zz.kind === 'exclusion' ? 0.38 : 0.3); g.fill(); g.lineWidth = Math.max(2, canvas.width / 600); g.strokeStyle = toHex(k.stroke); g.stroke(); }); }
    const tex = keep(new THREE.CanvasTexture(canvas)); tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.SRGBColorSpace;
    const pos = [], uv = [], idx = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const dx = -half + (2 * half * i) / N, dz = -half + (2 * half * j) / N, ll = corner(dx, dz), q = toPx(ll);
      pos.push(cx + dx, terr ? terr.h[j * (N + 1) + i] - 0.05 : -0.03, cz + dz); uv.push(q.x / canvas.width, 1 - q.y / canvas.height);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const geo = keep(new THREE.BufferGeometry()); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, keep(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })));
    scene.add(mesh); groundMesh = mesh; if (gState === 'ok') mesh.visible = false; grid.visible = false; if (flatOverlay) flatOverlay.visible = false;
    if (terr) { // walls, tops and markers follow the ground (bilinear on the same grid as the terrain mesh)
      const H = terr.h, gAt = (x, zz) => { const fi = ((x - cx + half) / (2 * half)) * N, fj = ((zz - cz + half) / (2 * half)) * N; if (!(fi >= 0 && fj >= 0 && fi <= N && fj <= N)) return null;
        const i0 = Math.min(N - 1, Math.floor(fi)), j0 = Math.min(N - 1, Math.floor(fj)), ti = fi - i0, tj = fj - j0, v = (i, j) => H[j * (N + 1) + i];
        return (v(i0, j0) * (1 - ti) + v(i0 + 1, j0) * ti) * (1 - tj) + (v(i0, j0 + 1) * (1 - ti) + v(i0 + 1, j0 + 1) * ti) * tj; };
      groundAt = gAt; placeOnGround(gAt); if (window.__WD_3D) window.__WD_3D.onTerrain = true;
    }
    baseNote = (sat ? 'Satellite imagery' : 'Plan overlay') + (terr ? ' on the terrain (' + terr.src + '), heights from the take-off.' : ' (flat: terrain data unavailable).');
    showNote(); req(); if (gState === 'ok') scheduleLevel();
    // v7.47: 3D buildings (OpenStreetMap footprints and heights), standing on the terrain. With Google's city on they
    // only load if Google fails.
    loadOsm = async () => {
      if (osmStarted || !showBuildings || !alive) return; osmStarted = true;
      const gAt = terr ? groundAt : null;
      const bb = [Math.min(sw[0], ne[0]), Math.min(sw[1], ne[1]), Math.max(sw[0], ne[0]), Math.max(sw[1], ne[1])];
      showNote('Loading 3D buildings (can take up to a minute)…');
      const list = await osmBuildings(bb).catch(() => null);
      if (!alive) return;
      if (!list) { showNote('Buildings need an internet connection.'); return; }
      const n = addBuildings(list, gAt);
      showNote(n + ' building' + (n === 1 ? '' : 's') + ' (OpenStreetMap; heights estimated where not recorded).');
      req();
    };
    if (gState === 'off' || gState === 'fail') loadOsm();
  })();

  // zones and markers. v7.28: on real terrain each zone's walls follow the ground along its edge (bottom on the ground,
  // top at its height limit above that ground) and its floor is painted onto the ground picture; TLZ / E-LZ / caution
  // markers sit on the ground too. Until terrain loads (or without it) they stand on a flat ground as before.
  const onGround = new THREE.Group(); scene.add(onGround);
  const zoneBot = (z) => z.kind === 'exclusion' ? exBand(z).lo : 0; // v7.47: an exclusion can start above its ground
  const zoneTops = (z) => z.kind === 'exclusion' ? (exBand(z).hi != null ? exBand(z).hi : Math.max(maxAlt * 1.3, exBand(z).lo + 10, 10)) : Math.min(Number(z.h) > 0 ? Number(z.h) : (z.kind === 'clear' ? Math.max(maxAlt * 1.3, 10) : 2), maxAlt * 2 + 10);
  const ringOf = (z) => { // the zone's edge in scene x/z, a point every few metres
    const step = Math.max(0.5, span / 90);
    if (z.shape === 'circle') { const c = P(z.c), r = Number(z.r) || 0.1, n = Math.max(48, Math.min(160, Math.ceil((2 * Math.PI * r) / step))); return { pts: Array.from({ length: n }, (_, i) => ({ x: c.x + r * Math.cos((2 * Math.PI * i) / n), z: c.z + r * Math.sin((2 * Math.PI * i) / n) })), corners: [] }; }
    const q = z.pts.map(P), out = [], corners = [];
    q.forEach((p0, i) => { const p1 = q[(i + 1) % q.length], L = Math.hypot(p1.x - p0.x, p1.z - p0.z), n = Math.max(1, Math.ceil(L / step)); corners.push(out.length); for (let k = 0; k < n; k++) out.push({ x: p0.x + ((p1.x - p0.x) * k) / n, z: p0.z + ((p1.z - p0.z) * k) / n }); });
    return { pts: out, corners };
  };
  const clearGroup = () => { [...onGround.children].forEach((o) => { onGround.remove(o); if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); };
  const placeOnGround = (gAt) => { // gAt(x, z) → ground height there, or null for the flat ground
    clearGroup();
    const G = (x, zz, dflt) => { const g = gAt ? gAt(x, zz) : null; return g == null ? dflt : g; };
    const add = (o) => { onGround.add(o); return o; };
    const addAr = (o) => { o.userData.ar = 1; arList.push(o); return add(o); }; // v7.59: zones hide with "Hide path & zones"
    const sorted = [...doc.zones].sort((a, b) => (a.kind === 'exclusion') - (b.kind === 'exclusion'));
    sorted.forEach((z) => {
      if (z.shape !== 'circle' && (z.pts || []).length < 3) return;
      const k = kindStyle(z, doc.settings), base = Number(z.ground) || 0, lo = zoneBot(z), h = zoneTops(z) - lo; // h = the wall's height, from lo
      const mat = new THREE.MeshLambertMaterial({ color: k.color, transparent: true, opacity: z.kind === 'exclusion' ? 0.32 : 0.22, depthWrite: false, side: THREE.DoubleSide });
      const line = new THREE.LineBasicMaterial({ color: k.stroke });
      const cen = z.shape === 'circle' ? P(z.c) : (() => { const q = z.pts.map(P); return { x: q.reduce((t, p) => t + p.x, 0) / q.length, z: q.reduce((t, p) => t + p.z, 0) / q.length }; })();
      let topY = base + lo + h;
      if (!gAt) { // flat: one solid block
        const geo = new THREE.ExtrudeGeometry(shapeOf(z), { depth: h, bevelEnabled: false, curveSegments: 48 }); geo.rotateX(-Math.PI / 2);
        addAr(new THREE.Mesh(geo, mat)).position.y = base + lo;
        addAr(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), line)).position.y = base + lo;
        if (z.kind === 'exclusion') { const b = zoneBuffer(z); if (b > 0 && z.shape === 'circle') { const c = P(z.c); const ring = addAr(new THREE.Mesh(new THREE.RingGeometry(z.r, z.r + b, 64), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }))); ring.rotation.x = -Math.PI / 2; ring.position.set(c.x, base + 0.03, c.z); } }
      } else { // on the terrain: walls that follow the ground, a top that follows it too (height limit above own ground)
        const { pts: R, corners } = ringOf(z), n = R.length, gy = R.map((p) => G(p.x, p.z, base) + 0.05 + lo);
        const pos = [], idx = [];
        R.forEach((p, i) => { pos.push(p.x, gy[i], p.z, p.x, gy[i] + h, p.z); });
        for (let i = 0; i < n; i++) { const j = (i + 1) % n, a0 = 2 * i, a1 = 2 * i + 1, b0 = 2 * j, b1 = 2 * j + 1; idx.push(a0, b0, a1, a1, b0, b1); }
        const tri = THREE.ShapeUtils.triangulateShape(R.map((p) => new THREE.Vector2(p.x, p.z)), []);
        tri.forEach(([u, v, w]) => idx.push(2 * u + 1, 2 * v + 1, 2 * w + 1));
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
        addAr(new THREE.Mesh(geo, mat));
        const lp = []; const seg = (a, b) => lp.push(a.x, a.y, a.z, b.x, b.y, b.z);
        for (let i = 0; i < n; i++) { const j = (i + 1) % n; seg({ x: R[i].x, y: gy[i], z: R[i].z }, { x: R[j].x, y: gy[j], z: R[j].z }); seg({ x: R[i].x, y: gy[i] + h, z: R[i].z }, { x: R[j].x, y: gy[j] + h, z: R[j].z }); }
        (corners.length ? corners : [0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4)]).forEach((i) => seg({ x: R[i].x, y: gy[i], z: R[i].z }, { x: R[i].x, y: gy[i] + h, z: R[i].z }));
        const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3)); addAr(new THREE.LineSegments(lg, line));
        topY = G(cen.x, cen.z, base) + lo + h;
      }
      // label at the zone's top
      const B = exBand(z), t = z.name + (z.kind === 'exclusion' ? (B.lo > 0 || B.hi != null ? '\n' + (B.lo > 0 ? fmtHt(B.lo, z.exUnit) : 'ground') + ' to ' + (B.hi != null ? fmtHt(B.hi, z.exUnit) : 'no limit') : '') : z.h != null && z.h !== '' ? '\n≤ ' + z.h + ' m' + (z.v != null && z.v !== '' ? ' · ' + fmtSpeed(z.v) : '') : '');
      const sp = tag(label(THREE, t, { border: k.stroke }), z.kind === 'exclusion' ? 4 : 3); { const hh = (0.03 * t.split('\n').length + 0.012) * LBL; sp.scale.set(hh * sp.userData.aspect, hh, 1); } sp.position.set(cen.x, topY + lblScale * 0.3, cen.z); addAr(sp);
    });
    // markers
    doc.points.forEach((p) => {
      const c = P([p.lat, p.lng]), g0 = G(c.x, c.z, 0);
      let mesh = null, txt = p.title || '', top = 1;
      if (p.kind === 'tlz') { const s = Number(p.size) || 5; mesh = new THREE.Mesh(new THREE.BoxGeometry(s, 0.15, s), new THREE.MeshLambertMaterial({ color: 0x0f172a })); mesh.position.set(c.x, g0 + 0.08, c.z); }
      else if (p.kind === 'elz') { const r = Number(p.size) || 4; mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.15, 40), new THREE.MeshLambertMaterial({ color: 0xea580c })); mesh.position.set(c.x, g0 + 0.08, c.z); }
      else if (p.kind === 'poi') { const h = Math.max(1.5, span / 40); mesh = new THREE.Mesh(new THREE.ConeGeometry(h * 0.45, h, 3), new THREE.MeshLambertMaterial({ color: 0xfacc15 })); mesh.position.set(c.x, g0 + h / 2, c.z); top = h; txt = '! ' + txt; }
      else if (p.kind === 'custom') { const ms = markerStyle(p), h = Math.max(1.2, span / 50); mesh = new THREE.Mesh(new THREE.CylinderGeometry(h * 0.35, h * 0.05, h, 16), new THREE.MeshLambertMaterial({ color: ms.color })); mesh.position.set(c.x, g0 + h / 2, c.z); top = h; txt = MARKER_ICONS[ms.icon].ch + ' ' + txt; }
      else { mesh = new THREE.Mesh(new THREE.SphereGeometry(rad * 2, 12, 8), new THREE.MeshLambertMaterial({ color: 0xffffff })); mesh.position.set(c.x, g0 + rad * 2, c.z); }
      add(mesh); mesh.userData.marker = p.kind;
      if (p.text) txt += '\n' + String(p.text).split('\n').slice(0, 3).join('\n');
      const sp = tag(label(THREE, txt, { size: 24, border: p.kind === 'poi' ? '#a16207' : '#0f172a' }), 1); { const hh = (0.026 * txt.split('\n').length + 0.01) * LBL; sp.scale.set(hh * sp.userData.aspect, hh, 1); } sp.position.set(c.x, g0 + top + lblScale * 0.4, c.z); add(sp);
    });
  };
  const shapeOf = (z) => {
    const s = new THREE.Shape();
    if (z.shape === 'circle') { const c = prj.to(z.c); s.absarc(c.x, c.y, Number(z.r) || 0.1, 0, Math.PI * 2, false); return s; }
    z.pts.map(prj.to).forEach((p, i) => (i ? s.lineTo(p.x, p.y) : s.moveTo(p.x, p.y))); s.closePath(); return s;
  };
  const rad = Math.max(0.12, span / 500);
  placeOnGround(null);
  if (typeof window !== 'undefined') window.__WD_3D = { group: onGround, scene, buildings: bGroup };

  // paths. v7.51: each path is a see-through tube of airspace (1, 2 or 3 m across, set per path) in its own colour, with
  // a thin solid core; a leg the checks flag is amber or red instead.
  doc.paths.forEach((path) => {
    const res = checks && checks.paths[path.id], col = new THREE.Color(pathColour(path, doc.paths));
    const R = Math.max(rad, (Number(path.w3d) || 1) / 2);
    const V = path.pts.map((q) => { const p = P(q); return new THREE.Vector3(p.x, Number(q[2]) || 0, p.z); });
    const legCol = (i) => { const st = res && res.legs[i] ? res.legs[i].status : 'ok'; return st === 'ok' ? col : new THREE.Color(STATUS[st]); };
    for (let i = 0; i < V.length - 1; i++) {
      if (V[i].distanceTo(V[i + 1]) < 0.01) continue;
      const c = legCol(i), curve = new THREE.LineCurve3(V[i], V[i + 1]);
      const core = new THREE.Mesh(keep(new THREE.TubeGeometry(curve, 1, rad * 0.7, 8, false)), keep(new THREE.MeshLambertMaterial({ color: c })));
      const air = new THREE.Mesh(keep(new THREE.TubeGeometry(curve, 1, R, 20, false)), keep(new THREE.MeshLambertMaterial({ color: c, transparent: true, opacity: 0.35, depthWrite: false })));
      core.userData.pathCore = path.id; air.userData.pathTube = path.id; air.userData.radius = R; air.renderOrder = 2; sceneAr(core); sceneAr(air);
      if (i > 0) { const j = new THREE.Mesh(keep(new THREE.SphereGeometry(R, 20, 12)), keep(new THREE.MeshLambertMaterial({ color: c, transparent: true, opacity: 0.35, depthWrite: false }))); j.position.copy(V[i]); j.renderOrder = 2; sceneAr(j); }
    }
    if (V.length) {
      [0, V.length - 1].filter((i, k, a) => a.indexOf(i) === k).forEach((i) => {
        const v = V[i], gy = path.pts[i][3] != null ? Number(path.pts[i][3]) : 0;
        const s = new THREE.Mesh(keep(new THREE.SphereGeometry(Math.max(rad * 2.6, R * 0.6), 16, 12)), keep(new THREE.MeshLambertMaterial({ color: i === 0 ? 0x16a34a : 0xffffff }))); s.position.copy(v); sceneAr(s);
        const drop = new THREE.Line(keep(new THREE.BufferGeometry().setFromPoints([v, new THREE.Vector3(v.x, gy, v.z)])), keep(new THREE.LineDashedMaterial({ color: 0x334155, dashSize: span / 120, gapSize: span / 160 }))); drop.computeLineDistances(); sceneAr(drop);
      });
      // v7.59: each waypoint numbered (1, 2, 3…) with its height
      const wps = waypointIdx(path, doc.mode);
      if (wps.length > 1 && wps.length <= 60) wps.forEach((j, k) => { if (!V[j]) return;
        const b = sceneAr(new THREE.Mesh(keep(new THREE.SphereGeometry(Math.max(rad * 1.8, R * 0.45), 14, 10)), keep(new THREE.MeshLambertMaterial({ color: 0xffffff })))); b.position.copy(V[j]);
        if (k === 0) return; const sp = tag(label(THREE, String(k + 1), { size: 24, border: '#' + col.getHexString() }), 1.5); sp.userData.ar = 1; sp.userData.wp = k + 1;
        sp.scale.set(0.024 * LBL * sp.userData.aspect, 0.024 * LBL, 1); sp.position.set(V[j].x, V[j].y + lblScale * 0.14, V[j].z); sceneAr(sp); disposables.push(sp.material.map, sp.material); });
      const t = (wps.length > 1 && wps.length <= 60 ? '1 · ' : '') + (path.name || 'Path') + pathHeightTag(path);
      const sp = tag(label(THREE, t, { size: 24, border: '#' + col.getHexString() }), 2); sp.scale.set(0.032 * LBL * sp.userData.aspect, 0.032 * LBL, 1); sp.position.set(V[0].x, V[0].y + lblScale * 0.25, V[0].z); sceneAr(sp); disposables.push(sp.material.map, sp.material);
    }
  });

  // camera + orbit
  const cam = new THREE.PerspectiveCamera(45, W / H, 0.1, span * 40);
  const target = new THREE.Vector3(cx, maxAlt / 3, cz);
  let theta = -Math.PI / 4, phi = 1.0, dist = span * 1.25;
  const saved = camRef && camRef.current;
  if (saved && isFinite(saved.dist)) { theta = saved.theta; phi = saved.phi; dist = saved.dist; target.set(saved.tx, saved.ty, saved.tz); }
  const place = () => { cam.position.set(target.x + dist * Math.sin(phi) * Math.sin(theta), target.y + dist * Math.cos(phi), target.z + dist * Math.sin(phi) * Math.cos(theta)); cam.lookAt(target); if (camRef) camRef.current = { theta, phi, dist, tx: target.x, ty: target.y, tz: target.z }; };
  place();
  const sv = new THREE.Vector3();
  const declutter = () => { // hide a label that overlaps a more important one already shown
    for (let i = arList.length - 1; i >= 0; i--) { const o = arList[i]; if (!o.parent) { arList.splice(i, 1); continue; } if (!o.isSprite) o.visible = lab.ar !== false; }
    if (window.__WD_3D) window.__WD_3D.arShown = arList.some((o) => !o.isSprite && o.visible);
    if (!lab.on) { tags.forEach((t) => { t.visible = false; }); if (window.__WD_3D) window.__WD_3D.labelsShown = 0; return; } const k2 = 1 / (2 * Math.tan((cam.fov * Math.PI) / 360)); const Wp = renderer.domElement.clientWidth || W, Hp = renderer.domElement.clientHeight || H, boxes = [];
    [...tags].filter((sp) => sp.parent).sort((a, b) => b.userData.pri - a.userData.pri).forEach((sp) => {
      if (sp.userData.ar && lab.ar === false) { sp.visible = false; return; }
      sp.getWorldPosition(sv); sv.project(cam); if (sv.z > 1) { sp.visible = false; return; }
      const h = sp.scale.y * k2 * Hp, w = sp.scale.x * k2 * Hp, x = (sv.x + 1) / 2 * Wp - w / 2, y = (1 - sv.y) / 2 * Hp - h / 2;
      const hit = boxes.some((b) => x < b.x + b.w + 4 && b.x < x + w + 4 && y < b.y + b.h + 4 && b.y < y + h + 4);
      sp.visible = !hit; if (!hit) boxes.push({ x, y, w, h });
    });
    if (window.__WD_3D) window.__WD_3D.labelsShown = tags.filter((t) => t.visible && t.parent).length;
  };
  let raf = 0, surfT = 0; const draw = () => { raf = 0; if (D && Date.now() - surfT > 400) { surfT = Date.now(); applyDrone(); } if (gTiles) { cam.updateMatrixWorld(); gTiles.tiles.update(); } cam.updateMatrixWorld(); declutter(); renderer.render(scene, cam); }; const req = () => { if (!raf) raf = requestAnimationFrame(draw); }; lab.req = req;
  const cv = renderer.domElement; cv.style.touchAction = 'none';
  let drag = null; const ptrs = new Map(); let pinch = 0;
  const down = (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey, look: e.button === 2 || e.shiftKey || e.ctrlKey }; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } };
  const move = (e) => {
    if (!drag) return; const prev = ptrs.get(e.pointerId); if (prev) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (D) return droneMove(e);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) { dist = Math.max(span * 0.05, Math.min(span * 8, dist * (pinch / d))); } pinch = d; place(); req(); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.pan) { const s = dist / 600; const right = new THREE.Vector3(Math.cos(theta), 0, -Math.sin(theta)), fwd = new THREE.Vector3(Math.sin(theta), 0, Math.cos(theta)); target.addScaledVector(right, -dx * s).addScaledVector(fwd, -dy * s); }
    else { theta -= dx * 0.008; phi = Math.max(0.08, Math.min(Math.PI / 2 - 0.02, phi - dy * 0.008)); }
    place(); req();
  };
  const up = (e) => { ptrs.delete(e.pointerId); if (!ptrs.size) drag = null; pinch = 0; };
  const wheel = (e) => { e.preventDefault(); if (D) { droneFly(e.deltaY < 0 ? 1 : -1); return; } dist = Math.max(span * 0.05, Math.min(span * 8, dist * (e.deltaY > 0 ? 1.12 : 0.89))); place(); req(); };
  const ctx = (e) => e.preventDefault();
  cv.addEventListener('dblclick', dbl); window.addEventListener('keydown', key);
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('wheel', wheel, { passive: false }); cv.addEventListener('contextmenu', ctx);
  const ro = new ResizeObserver(() => { const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return; layout(); if (D) applyDrone(); req(); });
  ro.observe(el);
  // textures load asynchronously: redraw a few times
  req(); const t1 = setTimeout(req, 300), t2 = setTimeout(req, 1200);
  // v7.48: Google's photo-realistic 3D city (Map Tiles API, the CRP's own key) instead of our satellite ground and
  // OpenStreetMap buildings. One Google tile set is kept for the whole session and moved between rebuilds, because
  // Google bills each time a tile set is started.
  // v7.51: Google's heights are above the ellipsoid, ours above the take-off. Line them up by comparing Google's surface
  // with our terrain at a grid of points over the whole area (the lower quarter, so rooftops and trees don't count),
  // again as finer tiles arrive, so zones and paths at "10 m above ground" sit 10 m above Google's ground.
  let lvT = 0; const lvRay = new THREE.Raycaster(), lvDown = new THREE.Vector3(0, -1, 0);
  const levelGoogle = () => {
    if (!alive || !gTiles || gState !== 'ok') return; const root = gTiles.root || gTiles.tiles.group; root.updateMatrixWorld(true);
    const diffs = [], N = 9;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = cx + (i / (N - 1) - 0.5) * span, zz = cz + (j / (N - 1) - 0.5) * span;
      const ours = groundAt ? groundAt(x, zz) : 0; if (ours == null) continue;
      lvRay.set(new THREE.Vector3(x, 30000, zz), lvDown); lvRay.far = 60000;
      const hit = lvRay.intersectObject(gTiles.tiles.group, true)[0]; if (hit) diffs.push(hit.point.y - ours);
    }
    if (diffs.length < 3) return;
    diffs.sort((a, b) => a - b); const off = diffs[Math.floor(diffs.length * 0.25)];
    if (Math.abs(off) > 0.05) { root.position.y -= off; root.updateMatrixWorld(true); req(); }
    if (window.__WD_3D) window.__WD_3D.googleLevel = { n: diffs.length, y: root.position.y };
  };
  const scheduleLevel = () => { if (!lvT) lvT = setTimeout(() => { lvT = 0; levelGoogle(); }, 700); };
  if (googleOn) {
    const rp = (doc.terrain && doc.terrain.ref) || terrainRefPoint(doc) || ref;
    const fail = (why) => { if (gState === 'fail' || !alive) return; gState = 'fail'; gMsg = why;
      if (gTiles) { scene.remove(gTiles.root || gTiles.tiles.group); gTiles.onChange = null; } dropGoogle(); if (groundMesh) groundMesh.visible = true;
      showNote(); if (loadOsm) loadOsm(); req(); };
    showNote();
    googleTiles(THREE, googleKey, rp, renderer, cam).then((g) => {
      if (!alive || !g) return;
      gTiles = g; const c = P(rp); g.place(c.x, c.z); scene.add(g.root || g.tiles.group);
      g.onChange = () => {
        if (g.err && !g.tiles.group.children.length) return fail(g.err);
        if (gState === 'loading' && g.tiles.group.children.length) { gState = 'ok'; if (groundMesh) groundMesh.visible = false; grid.visible = false; }
        if (gState === 'ok') { showNote(); scheduleLevel(); } req(); };
      g.onChange();
      setTimeout(() => { if (alive && gState === 'loading') fail(g.err || 'no reply from Google after 30 seconds.'); }, 30000);
    }).catch((e) => fail(String((e && e.message) || e)));
  }
  // ── v7.56: drone camera (previs). The camera sits at the drone: lat/lng, a height above the ground under it (our
  // terrain; lifted if Google's surface there, e.g. a roof, is higher), facing `heading` (0 = north) with the gimbal at
  // `tilt` (+20 up to −90 straight down), and the lens's field of view and picture shape (the canvas is boxed to it).
  const DR = Math.PI / 180;
  let D = null, raised = 0, nT = 0;
  const box = { w: W, h: H };
  function layout() {
    const w0 = el.clientWidth || W, h0 = el.clientHeight || H; let w = w0, h = h0;
    if (D) { const a = D.aspect || 16 / 9; if (w0 / h0 > a) w = Math.max(2, Math.round(h0 * a)); else h = Math.max(2, Math.round(w0 / a)); }
    box.w = w; box.h = h; renderer.setSize(w, h);
    cv.style.position = 'absolute'; cv.style.left = Math.round((w0 - w) / 2) + 'px'; cv.style.top = Math.round((h0 - h) / 2) + 'px';
    cam.aspect = w / h;
    cam.fov = D ? (2 * Math.atan(Math.tan((viewHfov(D.hfov) * DR) / 2) / cam.aspect)) / DR : 45;
    cam.near = D ? 0.3 : 0.1; cam.far = D ? Math.max(span * 40, 30000) : span * 40; cam.updateProjectionMatrix();
    if (gTiles) { try { gTiles.tiles.setResolutionFromRenderer(cam, renderer); } catch (e) {} }
  }
  const surfRay = new THREE.Raycaster(), downV = new THREE.Vector3(0, -1, 0);
  const terrainAt = (x, z) => { const g = groundAt ? groundAt(x, z) : null; return g == null ? 0 : g; };
  let sC = null; // the last surface reading, reused while the drone stays within half a metre (raycasts are slow)
  const surfaceAt = (x, z) => { // Google's surface (roofs, trees) under the drone, while Google's city shows
    if (!gTiles || gState !== 'ok') return null;
    if (sC && Math.abs(sC.x - x) < 0.5 && Math.abs(sC.z - z) < 0.5 && Date.now() - sC.t < 400) return sC.v;
    surfRay.set(new THREE.Vector3(x, 30000, z), downV); surfRay.far = 60000;
    const hit = surfRay.intersectObject(gTiles.tiles.group, true)[0]; sC = { x, z, t: Date.now(), v: hit ? hit.point.y : null }; return sC.v; };
  const r1 = (v) => Math.round(v * 10) / 10;
  const clampD = (d) => { const mx = Math.max(1, Number(dRef.current.maxAgl) || 120); let hd = r1((((Number(d.heading) || 0) % 360) + 360) % 360); if (hd >= 360) hd = 0;
    return { ...d, lat: Number(d.lat) || 0, lng: Number(d.lng) || 0, agl: r1(Math.max(0.5, Math.min(mx, Number(d.agl) || 0))), heading: hd, tilt: r1(Math.max(-90, Math.min(20, Number(d.tilt) || 0))), hfov: Number(d.hfov) || 60, aspect: Number(d.aspect) || 16 / 9 }; };
  function applyDrone() {
    if (!D) return; const p = P([D.lat, D.lng]), g = terrainAt(p.x, p.z); let y = g + D.agl;
    const s = surfaceAt(p.x, p.z), was = raised; raised = 0; if (s != null && y < s + 0.5) { raised = r1(s + 0.5 - y); y = s + 0.5; }
    cam.position.set(p.x, y, p.z); cam.rotation.order = 'YXZ'; cam.rotation.set(D.tilt * DR, -D.heading * DR, 0); cam.updateMatrixWorld();
    if (window.__WD_3D) window.__WD_3D.drone = { x: p.x, y, z: p.z, ground: g, raised, fov: cam.fov, aspect: cam.aspect, w: box.w, h: box.h, heading: D.heading, tilt: D.tilt, agl: D.agl };
    if (Math.abs(was - raised) > 0.05) notify();
  }
  function notify() { const f = dRef.current.onDrone; if (!f || nT) return; nT = requestAnimationFrame(() => { nT = 0; if (D) f({ lat: D.lat, lng: D.lng, agl: D.agl, heading: D.heading, tilt: D.tilt, raised }); }); }
  const setD = (ch) => { if (!D) return; D = clampD({ ...D, ...ch }); applyDrone(); req(); notify(); };
  const same = (a, b) => a && b && ['lat', 'lng', 'agl', 'heading', 'tilt', 'hfov', 'aspect'].every((k) => Math.abs((Number(a[k]) || 0) - (Number(b[k]) || 0)) < 1e-7);
  function setDrone(d) {
    if (!d) { if (!D) return; D = null; layout(); place(); req(); return; }
    const n = clampD(d), relayout = !D || D.hfov !== n.hfov || D.aspect !== n.aspect;
    if (D && same(D, n)) return;
    D = n; if (relayout) layout(); applyDrone(); req();
    if (!same(n, { ...d, hfov: n.hfov, aspect: n.aspect })) notify(); // clamped (e.g. above the height cap): tell the panel
  }
  const fwdV = () => ({ x: Math.sin(D.heading * DR), z: -Math.cos(D.heading * DR) }), rightV = () => ({ x: Math.cos(D.heading * DR), z: Math.sin(D.heading * DR) });
  const movedLL = (f, r) => { const p = P([D.lat, D.lng]), F = fwdV(), R = rightV(); const ll = prj.from({ x: p.x + F.x * f + R.x * r, y: -(p.z + F.z * f + R.z * r) }); return { lat: ll[0], lng: ll[1] }; };
  const stepM = () => Math.max(1, (D.agl + 2) * 0.12);
  // fly along where the camera looks (forward and down when tilted down)
  const droneFly = (dir, k = 2) => { const s = dir * stepM() * k, t = D.tilt * DR; setD({ ...movedLL(s * Math.cos(t), 0), agl: D.agl + s * Math.sin(t) }); };
  const aim = (t) => { const dx = t.x - cam.position.x, dz = t.z - cam.position.z, dy = t.y - cam.position.y;
    setD({ heading: Math.atan2(dx, -dz) / DR, tilt: Math.atan2(dy, Math.max(0.01, Math.hypot(dx, dz))) / DR }); };
  function droneMove(e) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) droneFly(Math.sign(d - pinch), Math.min(3, Math.abs(d - pinch) / 12)); pinch = d; return; }
    if (drag.look) { setD({ heading: D.heading - dx * (viewHfov(D.hfov) / box.w), tilt: D.tilt + dy * (cam.fov / box.h) }); return; }
    // move the drone so the ground follows the hand
    const down = Math.max(0.15, Math.sin(-D.tilt * DR)), far = Math.min(D.agl * 6 + 20, Math.max(2, D.agl) / down);
    const mpp = (far * 2 * Math.tan((cam.fov * DR) / 2)) / box.h;
    setD(movedLL(dy * mpp, -dx * mpp));
  }
  const pickRay = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function dbl(e) {
    if (!D) return; const r = cv.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    pickRay.setFromCamera(ndc, cam); const hit = pickRay.intersectObjects(scene.children, true).find((h) => h.object.visible && !h.object.isSprite && !h.object.isLine);
    if (!hit) return; const t = hit.point, p = P([D.lat, D.lng]);
    const ll = prj.from({ x: p.x + (t.x - p.x) * 0.5, y: -(p.z + (t.z - p.z) * 0.5) }); D = clampD({ ...D, lat: ll[0], lng: ll[1] }); applyDrone(); aim(t);
  }
  function nudge(k) {
    if (!D) return; const s = stepM() * 3;
    if (k === 'north') setD({ heading: 0 }); else if (k === 'level') setD({ tilt: 0 }); else if (k === 'nadir') setD({ tilt: -90 });
    else if (k === 'fwd') setD(movedLL(s, 0)); else if (k === 'back') setD(movedLL(-s, 0));
    else if (k === 'up') setD({ agl: D.agl + Math.max(1, s / 2) }); else if (k === 'down') setD({ agl: D.agl - Math.max(1, s / 2) });
  }
  function key(e) {
    if (!D || !el.isConnected || e.metaKey || e.ctrlKey || e.altKey) return; const t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
    const s = stepM() * (e.shiftKey ? 5 : 1), turn = e.shiftKey ? 10 : 3, k = e.key;
    const act = { ArrowUp: () => setD(movedLL(s, 0)), ArrowDown: () => setD(movedLL(-s, 0)), ArrowLeft: () => setD(movedLL(0, -s)), ArrowRight: () => setD(movedLL(0, s)),
      PageUp: () => setD({ agl: D.agl + s }), PageDown: () => setD({ agl: D.agl - s }), q: () => setD({ agl: D.agl + s }), e: () => setD({ agl: D.agl - s }),
      a: () => setD({ heading: D.heading - turn }), d: () => setD({ heading: D.heading + turn }) }[k.length === 1 ? k.toLowerCase() : k];
    if (act) { e.preventDefault(); act(); }
  }
  const googleCredit = () => { const at = []; try { gTiles.tiles.getAttributions(at); } catch (e) {} return at.filter((a) => a.type === 'string').map((a) => a.value).join(' · '); };
  // Google's terms: its logo and the data credits stay on every picture taken of its 3D city
  const stamp = (x, w, h) => {
    if (!(gTiles && gState === 'ok')) return; const txt = googleCredit(), fs = Math.max(11, Math.round(w / 95));
    x.save(); x.textBaseline = 'bottom'; x.shadowColor = 'rgba(0,0,0,0.85)'; x.shadowBlur = 3; x.fillStyle = '#ffffff';
    x.font = `700 ${Math.round(fs * 1.6)}px Arial, Helvetica, sans-serif`; x.fillText('Google', Math.round(fs * 0.7), h - Math.round(fs * 0.5));
    if (txt) { x.font = `500 ${fs}px Arial, Helvetica, sans-serif`; x.textAlign = 'right'; x.fillText(txt.slice(0, 180), w - Math.round(fs * 0.6), h - Math.round(fs * 0.55)); }
    x.restore();
  };
  layout();
  if (dRef.current.drone) setDrone(dRef.current.drone);
  // v7.12: the planner takes a picture of this view for the plan and the PDF
  if (apiRef) apiRef.current = {
    capture: (maxW = 1800, q = 0.85) => { if (D) applyDrone(); if (gTiles) { cam.updateMatrixWorld(); gTiles.tiles.update(); } renderer.render(scene, cam); const src = renderer.domElement; const k = Math.min(1, maxW / src.width);
      const c = document.createElement('canvas'); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
      const x = c.getContext('2d'); x.fillStyle = '#e2e8f0'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height); stamp(x, c.width, c.height); return c.toDataURL('image/jpeg', q); },
    attribution: () => (gTiles && gState === 'ok' ? googleCredit() : ''),
    setDrone: (d) => setDrone(d),
    nudge: (k) => nudge(k),
    aimAt: (ll, hAboveGround = 1.5) => { if (!D) return; const p = P(ll); aim(new THREE.Vector3(p.x, terrainAt(p.x, p.z) + hAboveGround, p.z)); },
    camera: () => ({ theta, phi, dist, tx: target.x, ty: target.y, tz: target.z }),
    setCamera: (cv) => { if (!cv) return; theta = cv.theta; phi = cv.phi; dist = cv.dist; target.set(cv.tx, cv.ty, cv.tz); place(); req(); },
  };
  return () => {
    clearTimeout(t1); clearTimeout(t2); if (raf) cancelAnimationFrame(raf); ro.disconnect();
    cv.removeEventListener('dblclick', dbl); window.removeEventListener('keydown', key); if (nT) cancelAnimationFrame(nT);
    cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.removeEventListener('wheel', wheel); cv.removeEventListener('contextmenu', ctx);
    if (apiRef) apiRef.current = null;
    if (lab.req === req) lab.req = null;
    if (gTiles) { scene.remove(gTiles.root || gTiles.tiles.group); try { gTiles.tiles.deleteCamera(cam); } catch (e) {} gTiles.onChange = null; }
    if (lvT) clearTimeout(lvT);
    alive = false; clearGroup(); bGroup.children.forEach((o) => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); }); disposables.forEach((d) => { try { d.dispose(); } catch (e) {} }); grid.geometry.dispose(); renderer.dispose(); if (cv.parentNode) cv.parentNode.removeChild(cv);
  };
}

// ── v7.47: 3D buildings from OpenStreetMap (free, no account). Footprints with their recorded height, else
// levels × 3 m, else 6 m. Fetched once per area and kept for the session.
const bCache = new Map();
export const osmBuildings = (bb) => {
  if (typeof window !== 'undefined' && window.__WD_BUILDINGS) return Promise.resolve(window.__WD_BUILDINGS(bb)); // tests
  const key = bb.map((v) => v.toFixed(4)).join(',');
  if (bCache.has(key)) return bCache.get(key);
  const q = '[out:json][timeout:25];(way["building"](' + bb.join(',') + ');way["building:part"](' + bb.join(',') + '););out tags geom;';
  const p = fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    .then((r) => { if (!r.ok) throw new Error('buildings ' + r.status); return r.json(); })
    .then((j) => (j.elements || []).filter((e) => e.geometry && e.geometry.length > 3).map((e) => ({ pts: e.geometry.map((g) => [g.lat, g.lon]), tags: e.tags || {} })))
    .catch((e) => { bCache.delete(key); throw e; });
  bCache.set(key, p); return p;
};
export const buildingHeight = (tags) => {
  const num = (v) => { const m = /^\s*([\d.]+)\s*(m|ft|')?/i.exec(String(v || '')); if (!m) return NaN; return /ft|'/i.test(m[2] || '') ? Number(m[1]) * 0.3048 : Number(m[1]); };
  const h = num(tags.height), lv = Number(tags['building:levels']), mh = num(tags.min_height), ml = Number(tags['building:min_level']);
  const top = isFinite(h) && h > 0 ? h : isFinite(lv) && lv > 0 ? lv * 3 + 1 : 6;
  const bot = isFinite(mh) ? mh : isFinite(ml) ? ml * 3 : 0;
  return { top, bot: Math.min(bot, top - 0.5), known: (isFinite(h) && h > 0) || (isFinite(lv) && lv > 0) };
};
function buildingMesh(THREE, group, list, P, gAt, cx, cz, half) {
  const pos = [], idx = []; let count = 0;
  list.forEach((b) => {
    let R = b.pts.map(P); if (R.length > 3 && Math.hypot(R[0].x - R[R.length - 1].x, R[0].z - R[R.length - 1].z) < 0.01) R = R.slice(0, -1);
    if (R.length < 3) return;
    const c = { x: R.reduce((t, p) => t + p.x, 0) / R.length, z: R.reduce((t, p) => t + p.z, 0) / R.length };
    if (Math.abs(c.x - cx) > half || Math.abs(c.z - cz) > half) return;
    const g = gAt ? gAt(c.x, c.z) : 0, base = g == null ? 0 : g, H = buildingHeight(b.tags), y0 = base + H.bot, y1 = base + H.top;
    const o = pos.length / 3, n = R.length;
    R.forEach((p) => pos.push(p.x, y0, p.z, p.x, y1, p.z));
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(o + 2 * i, o + 2 * j, o + 2 * i + 1, o + 2 * i + 1, o + 2 * j, o + 2 * j + 1); }
    let tri = []; try { tri = THREE.ShapeUtils.triangulateShape(R.map((p) => new THREE.Vector2(p.x, p.z)), []); } catch (e) { tri = []; }
    tri.forEach(([u, v, w]) => idx.push(o + 2 * u + 1, o + 2 * v + 1, o + 2 * w + 1));
    count++;
  });
  if (!count) return 0;
  // non-indexed copy so each face gets its own flat shading
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  const flat = geo.toNonIndexed(); flat.computeVertexNormals(); geo.dispose();
  const mesh = new THREE.Mesh(flat, new THREE.MeshLambertMaterial({ color: 0xe7e5e4, side: THREE.DoubleSide }));
  mesh.userData.buildings = count; group.add(mesh);
  return count;
}

// ── v7.48: Google Photorealistic 3D Tiles. Kept per key + place for the session (each new tile set is billed).
let gCache = null;
async function googleTiles(THREE, key, rp, renderer, cam) {
  if (typeof window !== 'undefined' && window.__WD_GOOGLE3D) return window.__WD_GOOGLE3D(THREE, key, rp, renderer, cam); // tests
  const id = key + '|' + rp[0].toFixed(4) + ',' + rp[1].toFixed(4);
  if (!gCache || gCache.id !== id) {
    if (gCache) { try { gCache.tiles.dispose(); } catch (e) {} }
    const [{ TilesRenderer }, { GoogleCloudAuthPlugin }, { GLTFExtensionsPlugin, TileCompressionPlugin, ReorientationPlugin }, { DRACOLoader }] = await Promise.all([
      import('3d-tiles-renderer/three'), import('3d-tiles-renderer/core/plugins'), import('3d-tiles-renderer/three/plugins'), import('three/examples/jsm/loaders/DRACOLoader.js')]);
    const draco = new DRACOLoader(); draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
    const tiles = new TilesRenderer();
    tiles.registerPlugin(new GoogleCloudAuthPlugin({ apiToken: key, autoRefreshToken: true }));
    tiles.registerPlugin(new GLTFExtensionsPlugin({ dracoLoader: draco }));
    tiles.registerPlugin(new TileCompressionPlugin());
    tiles.registerPlugin(new ReorientationPlugin({ lat: rp[0] * Math.PI / 180, lon: rp[1] * Math.PI / 180, height: 0, recenter: true }));
    tiles.errorTarget = 6; // a little sharper than the default for drone-height views
    const g = { id, tiles, ready: false, onChange: null, lift: null, x: 0, z: 0, err: '' };
    // Google's heights are above the ellipsoid; drop the city so the ground at the take-off point is our 0
    // Google's city comes out with east along -x and north along +z; ours has east +x and north -z, so it sits in a
    // holder turned half a circle (checked against the library's own maths: 100 m east → x -100, 100 m north → z +100).
    const root = new THREE.Group(); root.rotation.y = Math.PI; root.add(tiles.group); g.root = root;
    tiles.addEventListener('load-model', () => { g.onChange && g.onChange(); });
    tiles.addEventListener('needs-update', () => { g.onChange && g.onChange(); });
    tiles.addEventListener('load-error', (e) => { g.err = googleWhy(String((e && e.error && e.error.message) || 'a tile failed')); g.onChange && g.onChange(); });
    g.place = (x, z) => { g.x = x; g.z = z; root.position.x = x; root.position.z = z; root.updateMatrixWorld(true); };
    g.note = () => { const at = []; try { tiles.getAttributions(at); } catch (e) {} const txt = at.filter((a) => a.type === 'string').map((a) => a.value).join(' ');
      return 'Google 3D city · ' + (txt || 'Google') + ' · heights from the take-off.'; };
    gCache = g;
  }
  const g = gCache;
  g.tiles.setCamera(cam); g.tiles.setResolutionFromRenderer(cam, renderer);
  return g;
}

// plain-words reason for a Google failure
function googleWhy(m) {
  if (/\b403\b/.test(m)) return 'Google refused the key (403). Check in Google Cloud that the key allows the website planner.wakingdreamfpv.com/* and the Map Tiles API, and that billing is on. Changes can take 5 minutes.';
  if (/\b400\b/.test(m)) return 'Google says the key is not valid (400). Copy it again into Database & Settings › API integrations.';
  if (/\b429\b/.test(m)) return 'Google\'s daily limit for this key was reached (429).';
  return m;
}
// forget a failed Google tile set, so the next opening of the 3D view tries again (e.g. after fixing the key)
function dropGoogle() { if (gCache) { try { gCache.tiles.dispose(); } catch (e) {} gCache = null; } }

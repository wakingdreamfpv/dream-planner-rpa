// Dream Planner RPA — Home dashboard (v7.0; v8.19 restyle). Configurable widgets; layout and widget settings are kept on this device.
// The planner passes in everything it knows (jobs, hours, compliance, setup) plus actions; weather, daylight and Kp are fetched here.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { daylight } from './sun.js';
import Icon, { faToIcon } from '../ui/Icon.jsx';

const LS_KEY = 'wd_dash_v1';
// v8.19: line icons, each in its section's colour (flight log teal, compliance green, settings indigo, planning blue)
export const WIDGETS = {
  nextjob:    { title: 'Current job',              icon: 'briefcase',       color: 'text-violet-600', size: 'l', free: true },
  actions:    { title: 'Quick actions',            icon: 'zap',             color: 'text-violet-600', size: 'l', free: true },
  conditions: { title: 'Flying conditions',        icon: 'cloud-sun',       color: 'text-sky-600',    size: 'l', free: true },
  drafts:     { title: 'Saved drafts and plans',   icon: 'save',            color: 'text-blue-600',   size: 'm' },
  completed:  { title: 'Recently completed jobs',  icon: 'circle-check',    color: 'text-teal-600',   size: 'm' },
  pilots:     { title: 'Pilot flight hours',       icon: 'user',            color: 'text-teal-600',   size: 'm' },
  fleet:      { title: 'RPA fleet hours',          icon: 'plane',           color: 'text-indigo-600', size: 'm' },
  todo:       { title: 'Compliance to-do',         icon: 'clipboard-check', color: 'text-green-600',  size: 'm' },
  compliance: { title: 'Upcoming compliance',      icon: 'calendar-check',  color: 'text-green-600',  size: 'm' },
  setup:      { title: 'Setup completion',         icon: 'list-checks',     color: 'text-indigo-600', size: 's' },
  links:      { title: 'Quick links',              icon: 'link',            color: 'text-violet-600', size: 's', free: true },
  mylog:      { title: 'My flight log (personal)', icon: 'book',            color: 'text-teal-600',   size: 'm', free: true },
  battery:    { title: 'Battery health',           icon: 'battery',         color: 'text-indigo-600', size: 'm', off: true },
  monthly:    { title: 'Monthly activity',         icon: 'bar-chart',       color: 'text-teal-600',   size: 'm', off: true },
  notes:      { title: 'Notes',                    icon: 'note',            color: 'text-violet-600', size: 's', off: true, free: true },
  // v7.4: crew home (signed in as a pilot or observer)
  myjobs:     { title: 'My jobs',                  icon: 'briefcase',       color: 'text-violet-600', size: 'm', crewOnly: true },
  myhours:    { title: 'My flight time',           icon: 'user',            color: 'text-teal-600',   size: 'm', crewOnly: true },
  access:     { title: 'Access to company areas',  icon: 'key',             color: 'text-indigo-600', size: 'm', crewOnly: true },
  shfleet:    { title: 'Company fleet',            icon: 'plane',           color: 'text-indigo-600', size: 'm', crewOnly: true, area: 'fleet' },
  shbatt:     { title: 'Company batteries',        icon: 'battery',         color: 'text-indigo-600', size: 'm', crewOnly: true, area: 'batteries' },
  shrecords:  { title: 'Job records',              icon: 'folder-open',     color: 'text-teal-600',   size: 'm', crewOnly: true, area: 'records' },
};
const CREW_OK = ['mylog', 'conditions', 'links', 'notes'];
// v8.19: weather, go/no-go, daylight, sun direction and Kp are one "Flying conditions" card; Awaiting action lives in the Current job card
const MERGED = ['weather', 'gonogo', 'daylight', 'sunpath', 'kp'];
export const AREAS = [
  { id: 'fleet', label: 'Fleet management', sub: 'Aircraft, registrations and hours' },
  { id: 'batteries', label: 'Battery management', sub: 'Packs, cycles and lowest cell voltage' },
  { id: 'records', label: 'Job records', sub: 'Completed jobs and flight totals' },
  { id: 'planning', label: 'Flight planning', sub: 'Draft plans for the CRP to review' },
];
const ORDER = ['myjobs', 'myhours', 'access', 'shfleet', 'shbatt', 'shrecords', 'nextjob', 'actions', 'conditions', 'mylog', 'todo', 'compliance', 'drafts', 'completed', 'pilots', 'fleet', 'setup', 'links', 'battery', 'monthly', 'notes'];
// v8.5: things only the CRP can sign off go in a banner at the top, not in a card
const PRIORITY = ['plan-request', 'induction', 'obs-signed', 'rpic-signed', 'crew-log-complete'];
const DEFAULT_LINKS = [
  { label: 'OK2FLY', url: 'https://www.ok2fly.com.au/' },
  { label: 'NAIPS', url: 'https://www.airservicesaustralia.com/naips/' },
  { label: 'BoM radar', url: 'http://www.bom.gov.au/australia/radar/' },
  { label: 'myCASA', url: 'https://my.casa.gov.au/' },
  { label: 'CASA drone rules', url: 'https://www.casa.gov.au/drones' },
];
const DEFAULTS = {
  order: ORDER, hidden: Object.fromEntries(Object.entries(WIDGETS).filter(([, w]) => w.off).map(([k]) => [k, true])), size: {},
  loc: { mode: 'job', lat: null, lng: null, label: '' },
  limits: { wind: 30, gust: 38, rain: 40, vis: 5000, height: '120' },
  draftsN: 5, completedN: 5, compDays: 60, links: DEFAULT_LINKS, notes: '', v: 3,
};
const load = () => { try { const s = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if (!s) return DEFAULTS;
  // v8.5: new home layout once (Current jobs up top, compliance lower down); hidden cards stay hidden
  if ((s.v || 1) < 2) { s.order = ORDER; s.size = { ...(s.size || {}) }; delete s.size.todo; delete s.size.awaiting; s.v = 2; try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (e) {} }
  // v8.19: Current job, Quick actions and Flying conditions up top, full width, once. Flying conditions stays hidden only if all five old cards were.
  if (s.v < 3) { const h = { ...(s.hidden || {}) }; h.conditions = MERGED.every(k => h[k]); [...MERGED, 'awaiting'].forEach(k => delete h[k]);
    const sz = { ...(s.size || {}) }; ['nextjob', 'actions', 'conditions', ...MERGED, 'awaiting'].forEach(k => delete sz[k]);
    s.order = ['nextjob', 'actions', 'conditions', ...(s.order || []).filter(k => WIDGETS[k] && !['nextjob', 'actions', 'conditions'].includes(k))];
    s.hidden = h; s.size = sz; s.v = 3; try { localStorage.setItem(LS_KEY, JSON.stringify(s)); } catch (e) {} }
  const order = (s.order || []).filter(k => WIDGETS[k]);
  ORDER.forEach((k, i) => { if (order.includes(k)) return; const prev = ORDER.slice(0, i).reverse().find(x => order.includes(x)); order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, k); });
  return { ...DEFAULTS, ...s, order, limits: { ...DEFAULTS.limits, ...(s.limits || {}) }, loc: { ...DEFAULTS.loc, ...(s.loc || {}) } }; } catch (e) { return DEFAULTS; } };

const fmtHM = (sec) => { sec = Math.round(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`; };
const fmtD = (iso) => { if (!iso) return ''; const [y, m, d] = String(iso).slice(0, 10).split('-'); return d && m && y ? `${d}/${m}/${y}` : iso; };
const fmtT = (d) => d ? d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : '—';
const ago = (ms) => { if (!ms) return ''; const d = Math.floor((Date.now() - ms) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 60 ? `${d} days ago` : `${Math.round(d / 30)} months ago`; };
const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
const dirName = (deg) => deg == null ? '' : COMPASS[Math.round(deg / 22.5) % 16];
const Empty = ({ children }) => <div className="text-sm text-slate-400 py-3">{children}</div>;
const Btn = ({ children, onClick, kind = 'ghost', ...p }) => (
  <button type="button" onClick={onClick} {...p} className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg ${kind === 'primary' ? 'bg-violet-600 hover:bg-violet-700 text-white' : 'text-violet-700 hover:bg-violet-50'}`}>{children}</button>
);

// ── Weather (Open-Meteo, free, no key) ──────────────────────────────────────
function useWeather(lat, lng) {
  const [st, setSt] = useState({ loading: false, data: null, err: '' });
  useEffect(() => {
    if (lat == null || lng == null) { setSt({ loading: false, data: null, err: '' }); return; }
    const key = `wd_wx:${lat.toFixed(3)},${lng.toFixed(3)}`;
    try { const c = JSON.parse(sessionStorage.getItem(key) || 'null'); if (c && Date.now() - c.at < 15 * 60000) { setSt({ loading: false, data: c.data, err: '' }); return; } } catch (e) {}
    let dead = false; setSt(s => ({ ...s, loading: true, err: '' }));
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lng
      + '&current=temperature_2m,precipitation,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m'
      + '&hourly=temperature_2m,precipitation_probability,wind_speed_10m,wind_gusts_10m,wind_direction_10m,wind_speed_80m,wind_speed_120m,visibility,cloud_cover'
      + '&daily=sunrise,sunset,precipitation_probability_max,wind_gusts_10m_max&timezone=auto&forecast_days=3&wind_speed_unit=kmh';
    fetch(url).then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then(data => {
      if (dead) return; try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
      setSt({ loading: false, data, err: '' });
    }).catch(e => { if (!dead) setSt({ loading: false, data: null, err: e.message || 'offline' }); });
    return () => { dead = true; };
  }, [lat, lng]);
  return st;
}
// next N hours from the hourly series, starting at the current hour
const nextHours = (wx, n) => {
  if (!wx || !wx.hourly) return [];
  const h = wx.hourly, now = (wx.current && wx.current.time) ? wx.current.time.slice(0, 13) : new Date().toISOString().slice(0, 13);
  let i = h.time.findIndex(t => t.slice(0, 13) >= now); if (i < 0) i = 0;
  return h.time.slice(i, i + n).map((t, k) => ({ t, temp: h.temperature_2m[i + k], rain: h.precipitation_probability[i + k], wind: h.wind_speed_10m[i + k], gust: h.wind_gusts_10m[i + k],
    dir: h.wind_direction_10m[i + k], w80: h.wind_speed_80m[i + k], w120: h.wind_speed_120m[i + k], vis: h.visibility[i + k], cloud: h.cloud_cover[i + k] }));
};

function useKp() {
  const [st, setSt] = useState({ data: null, err: '' });
  useEffect(() => {
    try { const c = JSON.parse(sessionStorage.getItem('wd_kp') || 'null'); if (c && Date.now() - c.at < 60 * 60000) { setSt({ data: c.data, err: '' }); return; } } catch (e) {}
    let dead = false;
    fetch('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json').then(r => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then(rows => {
      const data = (rows || []).slice(1).map(r => ({ t: new Date(String(r[0]).replace(' ', 'T') + 'Z'), kp: parseFloat(r[1]), kind: r[2] })).filter(r => !isNaN(r.kp));
      if (dead) return; try { sessionStorage.setItem('wd_kp', JSON.stringify({ at: Date.now(), data })); } catch (e) {}
      setSt({ data, err: '' });
    }).catch(e => { if (!dead) setSt({ data: null, err: e.message || 'offline' }); });
    return () => { dead = true; };
  }, []);
  const data = st.data && st.data.map(r => ({ ...r, t: new Date(r.t) }));
  return { ...st, data };
}

// ── Widgets ─────────────────────────────────────────────────────────────────
// v8.19: one even row of equal tiles (icon on top, label below); 2 columns on phones
const Tile = ({ icon, color, bg, label, ...p }) => (
  <button type="button" {...p} className="wd-tile flex flex-col items-center justify-center gap-2 min-h-[88px] px-2 py-3 rounded-xl border border-slate-200 bg-white hover:border-violet-300 hover:bg-violet-50/40 text-center transition-colors">
    <span className={`w-10 h-10 rounded-lg flex items-center justify-center ${bg} ${color}`}><Icon name={icon} /></span>
    <span className="text-sm font-semibold text-slate-700 leading-tight">{label}</span>
  </button>);
function Actions({ d, a }) {
  const tiles = [
    <Tile key="new" data-dash-new="1" onClick={a.newJob} icon="plus" color="text-violet-600" bg="bg-violet-50" label="New operation" />,
    !d.free && <Tile key="log" data-dash-log="1" onClick={() => a.goTab('log')} icon="clipboard-list" color="text-teal-600" bg="bg-teal-50" label="Log flights" />,
    a.bulkLogs && <Tile key="bulk" data-dash-bulk-logs="1" title="Pick or drop a stack of radio logs (EdgeTX CSV): each flight goes onto the job flown that day"
      onClick={() => a.bulkLogs()} onDragOver={(e) => { e.preventDefault(); }} onDrop={(e) => { e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) a.bulkLogs(e.dataTransfer.files); }}
      icon="radio" color="text-teal-600" bg="bg-teal-50" label="Import radio logs" />,
    <Tile key="plan" data-dash-plan="1" onClick={() => a.goTab('preliminary')} icon="map" color="text-blue-600" bg="bg-blue-50" label="Plan & map" />,
    d.free ? <Tile key="file" data-dash-open-file="1" onClick={a.openPlanFile} icon="folder-open" color="text-indigo-600" bg="bg-indigo-50" label="Open a plan file" />
      : <Tile key="backup" data-dash-backup="1" onClick={a.exportBackup} icon="download" color="text-indigo-600" bg="bg-indigo-50" label="Export backup" />,
  ].filter(Boolean);
  return <div data-dash-actions={tiles.length} className={`grid grid-cols-2 gap-2 sm:gap-3 ${tiles.length >= 5 ? 'sm:grid-cols-5' : tiles.length === 4 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>{tiles}</div>;
}

// v8.5: Current jobs: what's coming up (soonest first), then the plans you worked on most recently, to jump back in
function JobRow({ j, a, up }) {
  const days = j.date ? Math.round((new Date(j.date + 'T00:00') - new Date(new Date().toDateString())) / 86400000) : null;
  return (
    <div className="flex items-center gap-3 py-2" data-current-job={up ? 'upcoming' : 'recent'}>
      {up ? <div className="shrink-0 w-12 text-center rounded-lg bg-violet-50 border border-violet-100 py-1">
        <div className="text-base font-bold text-violet-800 leading-none">{days == null ? '—' : days <= 0 ? 'Today' : days}</div>
        <div className="text-xs text-violet-600">{days == null || days <= 0 ? '' : days === 1 ? 'day' : 'days'}</div></div>
        : <span className="w-12 flex justify-center shrink-0 text-slate-300"><Icon name="history" /></span>}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-slate-800 truncate">{j.name}</div>
        <div className="text-xs text-slate-500 truncate">{(up ? [fmtD(j.date), j.client, j.id] : [j.date ? fmtD(j.date) : '', j.client, j.savedAt ? 'edited ' + ago(Date.parse(j.savedAt)) : '']).filter(Boolean).join(' · ')}</div>
        {(j.missing > 0 || (j.approved && !j.rpSigned && j.rpName)) && <div className="flex flex-wrap gap-1 mt-0.5">
          {j.missing > 0 && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">{j.missing} mandatory left</span>}
          {j.approved && !j.rpSigned && j.rpName && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">RPIC to sign</span>}</div>}
      </div>
      <span className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full ${j.approved ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{j.approved ? 'Approved' : 'Draft'}</span>
      <Btn onClick={() => a.openJob(j)}>Open</Btn>
    </div>);
}
// v8.19: one Current job card: the open job (status, ID, date, what's missing, Continue), what's waiting on you, then other jobs
function NextJob({ d, a }) {
  const c = d.current || {};
  const up = (d.upcoming || (d.nextJob ? [d.nextJob] : [])).filter(j => !j.current).slice(0, 3);
  const seen = new Set(up.map(j => j.key || j.id));
  const recent = (d.drafts || []).filter(j => !seen.has(j.key || j.id) && !up.some(u => u.id && u.id === j.id) && !(c.started && j.id === c.id)).slice(0, 4);
  const sub = 'text-xs font-semibold text-slate-500';
  return (
    <div data-current-jobs="1" className="space-y-4">
      {c.started ? <div data-current-open="1" className="flex flex-col md:flex-row md:items-center gap-3 md:gap-6">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span data-current-status={c.status} className={`font-semibold px-2 py-0.5 rounded-full ${c.status === 'Approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{c.status}</span>
            {c.id && <span className="font-mono text-slate-500" data-current-id="1">{c.id}</span>}
            {c.when && <span data-current-date="1">· {c.when}</span>}
          </div>
          <div className="mt-1.5 text-lg font-semibold text-slate-900 truncate" data-current-name="1">{c.name || 'Untitled job'}</div>
          {c.client && <div className="text-sm text-slate-500 truncate">{c.client}</div>}
          {c.missing > 0 ? <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span data-current-missing={c.missing} className="text-xs font-semibold px-2.5 py-1 rounded-full bg-rose-100 text-rose-700">{c.missing} mandatory item{c.missing === 1 ? '' : 's'} left</span>
            {a.showMissing && <button type="button" data-current-show-missing="1" onClick={a.showMissing} className="text-sm font-semibold text-violet-700 hover:text-violet-900 underline-offset-2 hover:underline">Show me what's missing</button>}
          </div> : <div className="mt-2 text-sm text-emerald-700 font-semibold flex items-center gap-1.5"><Icon name="check" />All mandatory items recorded</div>}
        </div>
        <button type="button" data-dash-continue="1" onClick={a.continueJob} className="shrink-0 w-full md:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-base font-semibold shadow-sm transition-colors">
          Continue current job<Icon name="arrow-right" /></button>
      </div> : <div data-current-open="0" className="flex flex-col md:flex-row md:items-center gap-3">
        <p className="flex-1 text-sm text-slate-600">No job open. Start a new operation, or open one below.</p>
        <button type="button" data-dash-start="1" onClick={a.newJob} className="shrink-0 w-full md:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-base font-semibold shadow-sm transition-colors"><Icon name="plus" />New operation</button>
      </div>}
      {!d.free && !d.crewMode && <div className="border-t border-slate-100 pt-3"><Awaiting d={d} a={a} /></div>}
      {up.length > 0 && <div className="border-t border-slate-100 pt-3"><div className={sub}>Coming up</div>
        <div className="divide-y divide-slate-100">{up.map(j => <JobRow key={'u' + (j.key || j.id)} j={j} a={a} up />)}</div></div>}
      {recent.length > 0 && <div className="border-t border-slate-100 pt-3"><div className={sub}>Recently worked on</div>
        <div className="divide-y divide-slate-100">{recent.map(j => <JobRow key={'r' + (j.key || j.id)} j={j} a={a} />)}</div></div>}
    </div>);
}

function LocationPicker({ cfg, setCfg, d, loc }) {
  const [q, setQ] = useState(''), [res, setRes] = useState([]), [msg, setMsg] = useState('');
  const gps = () => { if (!navigator.geolocation) { setMsg('Location is not available in this browser.'); return; } setMsg('Finding you…');
    navigator.geolocation.getCurrentPosition(p => { setMsg(''); setCfg({ loc: { mode: 'manual', lat: +p.coords.latitude.toFixed(4), lng: +p.coords.longitude.toFixed(4), label: 'My location' } }); },
      e => setMsg(e.code === 1 ? 'Location permission was declined. Search for a place instead.' : 'Couldn\'t get your location.'), { enableHighAccuracy: false, timeout: 12000, maximumAge: 600000 }); };
  const search = async (e) => { e.preventDefault(); if (!q.trim()) return; setMsg('Searching…');
    try { const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=' + encodeURIComponent(q.trim())).then(r => r.json()); setRes(r.results || []); setMsg(r.results && r.results.length ? '' : 'No match.'); } catch (x) { setMsg('Search failed (offline?).'); } };
  const fld = 'w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm bg-white';
  return (
    <div className="space-y-2 text-sm" data-usual-location="1">
      <div className="flex flex-col sm:flex-row gap-2">
        <form onSubmit={search} className="flex-1 flex gap-2 min-w-0" role="search">
          <label className="relative flex-1 min-w-0"><span className="sr-only">Usual location</span>
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"><Icon name="search" /></span>
            <input value={q} onChange={e => setQ(e.target.value)} data-wx-search="1" placeholder={loc ? 'Change usual location, e.g. Burleigh Heads' : 'Usual location, e.g. Burleigh Heads'} className={fld} /></label>
          <button className="px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold transition-colors">Find</button>
        </form>
        <div className="flex gap-2">
          <button type="button" data-wx-gps="1" onClick={gps} className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors"><span className="text-sky-600"><Icon name="locate" /></span>Use my location</button>
          {d.jobLoc && <button type="button" data-wx-job="1" onClick={() => setCfg({ loc: { mode: 'job', lat: null, lng: null, label: '' } })} className={`flex-1 sm:flex-none px-3 py-2 rounded-lg border text-sm font-semibold transition-colors ${cfg.loc.mode === 'job' ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>Job site</button>}
        </div>
      </div>
      {res.length > 0 && <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">{res.map(r => <button type="button" key={r.id} onClick={() => { setRes([]); setQ(''); setCfg({ loc: { mode: 'manual', lat: r.latitude, lng: r.longitude, label: [r.name, r.admin1].filter(Boolean).join(', ') } }); }} className="block w-full text-left px-3 py-2 hover:bg-slate-50 text-sm">{r.name}{r.admin1 ? ', ' + r.admin1 : ''}{r.country_code && r.country_code !== 'AU' ? ' (' + r.country_code + ')' : ''}</button>)}</div>}
      <div className="flex items-center gap-1.5 text-xs text-slate-500" data-wx-where="1">{msg ? msg : loc ? <><Icon name="map-pin" />Showing {loc.label}</> : <span data-wx-setup="1">Pick where you usually fly from. A job's launch point is used automatically when it has one.</span>}</div>
    </div>
  );
}

function Weather({ wx, loc, cfg, setCfg, d }) {
  if (!loc) return null;
  if (wx.loading && !wx.data) return <Empty>Loading weather for {loc.label}…</Empty>;
  if (wx.err && !wx.data) return <Empty>Weather unavailable ({wx.err}). Check your connection.</Empty>;
  if (!wx.data) return null;
  const c = wx.data.current || {}, hrs = nextHours(wx.data, 12), rain3 = Math.max(0, ...hrs.slice(0, 3).map(h => h.rain || 0));
  const hk = cfg.limits.height === '80' ? 'w80' : cfg.limits.height === '10' ? 'wind' : 'w120';
  const hLabel = cfg.limits.height === '80' ? '80 m' : cfg.limits.height === '10' ? '10 m' : '120 m';
  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="rounded-xl bg-sky-50 px-3 py-2"><div className="text-xs text-sky-700 font-bold">Wind</div><div className="text-lg font-bold text-slate-800" data-wx-wind="1">{Math.round(c.wind_speed_10m)} <span className="text-xs font-semibold">km/h</span></div><div className="text-xs text-slate-500"><i className="fa-solid fa-location-arrow mr-1" style={{ transform: `rotate(${(c.wind_direction_10m || 0) + 135}deg)` }}></i>from {dirName(c.wind_direction_10m)}</div></div>
        <div className="rounded-xl bg-sky-50 px-3 py-2"><div className="text-xs text-sky-700 font-bold">Gusts</div><div className="text-lg font-bold text-slate-800">{Math.round(c.wind_gusts_10m)} <span className="text-xs font-semibold">km/h</span></div><div className="text-xs text-slate-500">{hLabel}: {hrs[0] ? Math.round(hrs[0][hk]) : '—'} km/h</div></div>
        <div className="rounded-xl bg-sky-50 px-3 py-2"><div className="text-xs text-sky-700 font-bold">Rain chance</div><div className="text-lg font-bold text-slate-800" data-wx-rain="1">{rain3}<span className="text-xs font-semibold">%</span></div><div className="text-xs text-slate-500">next 3 hours</div></div>
        <div className="rounded-xl bg-sky-50 px-3 py-2"><div className="text-xs text-sky-700 font-bold">Temp · cloud</div><div className="text-lg font-bold text-slate-800">{Math.round(c.temperature_2m)}°</div><div className="text-xs text-slate-500">{c.cloud_cover}% cloud</div></div>
      </div>
      <div className="mt-3 overflow-x-auto -mx-1 px-1">
        <div className="flex gap-1 min-w-max">
          {hrs.map(h => (
            <div key={h.t} className="w-12 shrink-0 text-center rounded-lg bg-slate-50 py-1.5">
              <div className="text-xs text-slate-500">{new Date(h.t).toLocaleTimeString('en-AU', { hour: 'numeric' })}</div>
              <div className="text-xs font-bold text-slate-800">{Math.round(h.wind)}</div>
              <div className="text-xs text-slate-500">g{Math.round(h.gust)}</div>
              <div className="text-xs text-slate-400" title={`Wind at ${hLabel}`}>{Math.round(h[hk])}</div>
              <div className={`text-xs font-semibold ${h.rain >= 50 ? 'text-sky-700' : 'text-slate-400'}`}>{h.rain}%</div>
            </div>
          ))}
        </div>
        <div className="text-xs text-slate-400 mt-1">Per hour: wind · gust · wind at {hLabel} (km/h) · rain chance. Forecast from Open-Meteo; check BoM and NAIPS before flying.</div>
      </div>
    </div>
  );
}

function GoNoGo({ wx, loc, cfg, d }) {
  if (!loc || !wx.data) return null;
  const L = cfg.limits, hrs = nextHours(wx.data, 6);
  const hk = L.height === '80' ? 'w80' : L.height === '10' ? 'wind' : 'w120';
  const worst = (k) => Math.max(...hrs.map(h => h[k] || 0)), minVis = Math.min(...hrs.map(h => h.vis == null ? 99999 : h.vis));
  const grade = (v, lim, lower) => lower ? (v < lim ? 2 : v < lim * 1.6 ? 1 : 0) : (v > lim ? 2 : v > lim * 0.8 ? 1 : 0);
  const rows = [
    ['Wind at ' + (L.height === '10' ? '10 m' : L.height + ' m'), Math.round(worst(hk)) + ' km/h', grade(worst(hk), L.wind), 'limit ' + L.wind],
    ['Gusts', Math.round(worst('gust')) + ' km/h', grade(worst('gust'), L.gust), 'limit ' + L.gust],
    ['Rain chance', worst('rain') + '%', grade(worst('rain'), L.rain), 'limit ' + L.rain + '%'],
    ['Visibility', minVis >= 10000 ? '10 km+' : (minVis / 1000).toFixed(1) + ' km', grade(minVis, L.vis, true), 'min ' + (L.vis / 1000) + ' km'],
  ];
  const overall = Math.max(...rows.map(r => r[2]));
  const C = [['GO', 'bg-emerald-500', 'text-emerald-700', 'Go'], ['MARGINAL', 'bg-amber-400', 'text-amber-700', 'Marginal'], ['NO-GO', 'bg-rose-500', 'text-rose-700', 'No-go']];
  return (
    <div>
      <div className="flex items-center gap-3 mb-2"><span className={`w-4 h-4 rounded-full ${C[overall][1]}`}></span><span className={`text-xl font-bold ${C[overall][2]}`} data-gonogo-detail={C[overall][0]}>{C[overall][3]}</span><span className="text-xs text-slate-500">next 6 hours</span></div>
      <div className="space-y-1">{rows.map(r => <div key={r[0]} className="flex items-center gap-2 text-xs"><span className={`w-2 h-2 rounded-full ${C[r[2]][1]}`}></span><span className="flex-1 text-slate-600">{r[0]}</span><span className="font-semibold text-slate-800">{r[1]}</span><span className="text-slate-400 w-16 text-right">{r[3]}</span></div>)}</div>
      <div className="text-xs text-slate-400 mt-2">Advisory only, against your limits in settings ({d.limitFor || 'all aircraft'}). The RPIC makes the call.</div>
    </div>
  );
}

function Daylight({ loc, d }) {
  if (!loc) return null;
  const today = daylight(new Date(), loc.lat, loc.lng);
  const job = d.nextJob && d.nextJob.date && d.nextJob.date !== new Date().toISOString().slice(0, 10) ? { date: d.nextJob.date, ...daylight(new Date(d.nextJob.date + 'T12:00'), (d.nextJob.lat ?? loc.lat), (d.nextJob.lng ?? loc.lng)) } : null;
  const Row = ({ l, v, strong }) => <div className="flex justify-between text-xs"><span className="text-slate-500">{l}</span><span className={strong ? 'font-bold text-slate-800' : 'font-semibold text-slate-700'}>{v}</span></div>;
  return (
    <div className="space-y-1">
      <div className="text-xs font-bold text-amber-600">Today</div>
      <Row l="Nautical dawn" v={fmtT(today.nauticalDawn)} /><Row l="First light (civil)" v={fmtT(today.firstLight)} strong /><Row l="Sunrise" v={fmtT(today.sunrise)} /><Row l="Sunset" v={fmtT(today.sunset)} /><Row l="Last light (civil)" v={fmtT(today.lastLight)} strong /><Row l="Nautical dusk" v={fmtT(today.nauticalDusk)} />
      {job && <><div className="text-xs font-bold text-violet-600 pt-1.5">Next job · {fmtD(job.date)}</div><Row l="First light / sunrise" v={fmtT(job.firstLight) + ' / ' + fmtT(job.sunrise)} /><Row l="Sunset / last light" v={fmtT(job.sunset) + ' / ' + fmtT(job.lastLight)} strong /><Row l="Nautical dusk" v={fmtT(job.nauticalDusk)} /></>}
      <div className="text-xs text-slate-400 pt-1">Night (for CASA purposes) runs from end of evening civil twilight to start of morning civil twilight.</div>
    </div>
  );
}

function SunPath({ loc, d }) {
  if (!loc) return null;
  const t = daylight(new Date(), loc.lat, loc.lng);
  const job = d.nextJob && d.nextJob.date ? daylight(new Date(d.nextJob.date + 'T12:00'), (d.nextJob.lat ?? loc.lat), (d.nextJob.lng ?? loc.lng)) : null;
  const R = 46, cx = 56, cy = 56;
  const pt = (az, r = R) => [cx + r * Math.sin(az * Math.PI / 180), cy - r * Math.cos(az * Math.PI / 180)];
  const ray = (az, col) => { if (az == null) return null; const [x, y] = pt(az); return <g><line x1={cx} y1={cy} x2={x} y2={y} stroke={col} strokeWidth="3" strokeLinecap="round" /><circle cx={x} cy={y} r="5" fill={col} /></g>; };
  const brg = (az) => az == null ? '—' : Math.round(az) + '° ' + dirName(az);
  return (
    <div className="flex items-start gap-3">
      <svg width="112" height="112" viewBox="0 0 112 112" className="shrink-0" data-sunpath="1">
        <circle cx={cx} cy={cy} r={R} fill="#f8fafc" stroke="#cbd5e1" />
        {[0, 90, 180, 270].map(a => { const [x, y] = pt(a, R + 0.5); const [lx, ly] = pt(a, R - 9); return <g key={a}><line x1={x} y1={y} x2={pt(a, R - 4)[0]} y2={pt(a, R - 4)[1]} stroke="#94a3b8" /><text x={lx} y={ly + 3} textAnchor="middle" fontSize="12" fontWeight="600" fill="#64748b">{['N', 'E', 'S', 'W'][a / 90]}</text></g>; })}
        {ray(t.riseAz, '#f59e0b')}{ray(t.setAz, '#ea580c')}
        <circle cx={cx} cy={cy} r="3" fill="#334155" />
      </svg>
      <div className="text-xs space-y-1 min-w-0">
        <div><span className="inline-block w-2 h-2 rounded-full bg-amber-500 mr-1.5"></span><b>Sunrise</b> {fmtT(t.sunrise)} · {brg(t.riseAz)}</div>
        <div><span className="inline-block w-2 h-2 rounded-full bg-orange-600 mr-1.5"></span><b>Sunset</b> {fmtT(t.sunset)} · {brg(t.setAz)}</div>
        <div className="pt-1 text-slate-600"><b className="text-amber-700">Golden hour</b><br />{fmtT(t.sunrise)}–{fmtT(t.goldenMorningEnd)} and {fmtT(t.goldenEveningStart)}–{fmtT(t.sunset)}</div>
        <div className="text-slate-600"><b className="text-indigo-700">Blue hour</b> {fmtT(t.firstLight)}–{fmtT(t.sunrise)} · {fmtT(t.sunset)}–{fmtT(t.lastLight)}</div>
        {job && d.nextJob.date !== new Date().toISOString().slice(0, 10) && <div className="pt-1 text-violet-700">Next job {fmtD(d.nextJob.date)}: rise {brg(job.riseAz)}, set {brg(job.setAz)}</div>}
      </div>
    </div>
  );
}

function Kp({ kp }) {
  if (kp.err) return <Empty>Couldn't load the Kp forecast. <a className="text-violet-700 underline" href="https://www.swpc.noaa.gov/products/planetary-k-index" target="_blank" rel="noreferrer">NOAA Kp</a></Empty>;
  if (!kp.data) return <Empty>Loading…</Empty>;
  const now = Date.now();
  const cur = [...kp.data].reverse().find(r => r.t.getTime() <= now) || kp.data[0];
  const next = kp.data.filter(r => r.t.getTime() > now && r.t.getTime() < now + 24 * 3600e3);
  const max = Math.max(cur ? cur.kp : 0, ...next.map(r => r.kp));
  const col = (v) => v >= 5 ? 'text-rose-600' : v >= 4 ? 'text-amber-600' : 'text-emerald-600';
  return (
    <div>
      <div className="flex items-end gap-4">
        <div><div className={`text-3xl font-extrabold ${col(cur ? cur.kp : 0)}`} data-kp-now="1">{cur ? cur.kp.toFixed(1) : '—'}</div><div className="text-xs text-slate-500">now</div></div>
        <div><div className={`text-xl font-bold ${col(max)}`}>{max.toFixed(1)}</div><div className="text-xs text-slate-500">max next 24 h</div></div>
      </div>
      <div className="flex items-end gap-0.5 h-10 mt-2">{next.slice(0, 8).map(r => <div key={r.t.getTime()} title={r.t.toLocaleString('en-AU')} className={`flex-1 rounded-sm ${r.kp >= 5 ? 'bg-rose-400' : r.kp >= 4 ? 'bg-amber-300' : 'bg-emerald-300'}`} style={{ height: Math.max(8, r.kp / 9 * 100) + '%' }}></div>)}</div>
      <div className="text-xs text-slate-400 mt-1">Kp 5+ is a geomagnetic storm: GPS and compass can be unreliable. Source: NOAA SWPC.</div>
    </div>
  );
}

// v8.19: Flying conditions: one usual location at the top, then five even tiles; a tile opens its detail underneath
const GNG = [['GO', 'text-emerald-700', 'bg-emerald-50 text-emerald-600'], ['MARGINAL', 'text-amber-700', 'bg-amber-50 text-amber-600'], ['NO-GO', 'text-rose-700', 'bg-rose-50 text-rose-600']];
const gonogoGrade = (wx, L) => {
  const hrs = nextHours(wx, 6); if (!hrs.length) return null;
  const hk = L.height === '80' ? 'w80' : L.height === '10' ? 'wind' : 'w120';
  const worst = (k) => Math.max(...hrs.map(h => h[k] || 0)), minVis = Math.min(...hrs.map(h => h.vis == null ? 99999 : h.vis));
  const g = (v, lim, lower) => lower ? (v < lim ? 2 : v < lim * 1.6 ? 1 : 0) : (v > lim ? 2 : v > lim * 0.8 ? 1 : 0);
  return Math.max(g(worst(hk), L.wind), g(worst('gust'), L.gust), g(worst('rain'), L.rain), g(minVis, L.vis, true));
};
function Conditions({ wx, loc, cfg, setCfg, d }) {
  const kp = useKp();
  const open = cfg.condOpen || null, setOpen = (k) => setCfg({ condOpen: open === k ? null : k });
  const c = (wx.data && wx.data.current) || null, hrs = wx.data ? nextHours(wx.data, 3) : [];
  const day = loc ? daylight(new Date(), loc.lat, loc.lng) : null;
  const grade = loc && wx.data ? gonogoGrade(wx.data, cfg.limits) : null;
  const kNow = kp.data ? ([...kp.data].reverse().find(r => r.t.getTime() <= Date.now()) || kp.data[0]) : null;
  const kMax = kp.data ? Math.max(kNow ? kNow.kp : 0, ...kp.data.filter(r => r.t.getTime() > Date.now() && r.t.getTime() < Date.now() + 864e5).map(r => r.kp)) : null;
  const wait = loc ? (wx.loading ? 'Loading…' : wx.err ? 'Offline' : '—') : '—';
  const tiles = [
    { k: 'weather', icon: 'cloud-sun', col: 'bg-sky-50 text-sky-600', label: 'Weather', val: c ? <span data-wx-wind="1">{Math.round(c.wind_speed_10m)} km/h</span> : wait,
      sub: c ? `Gusts ${Math.round(c.wind_gusts_10m)} · rain ${Math.max(0, ...hrs.map(h => h.rain || 0))}%` : loc ? 'Wind and rain' : 'Needs a location' },
    { k: 'gonogo', icon: 'traffic-light', col: grade == null ? 'bg-slate-100 text-slate-500' : GNG[grade][2], label: 'Go/no-go', val: grade == null ? wait : <span className={GNG[grade][1]} data-gonogo={GNG[grade][0]}>{GNG[grade][0] === 'NO-GO' ? 'No-go' : GNG[grade][0] === 'GO' ? 'Go' : 'Marginal'}</span>,
      sub: grade == null ? (loc ? 'Next 6 hours' : 'Needs a location') : 'Next 6 hours' },
    { k: 'daylight', icon: 'sun', col: 'bg-yellow-50 text-yellow-600', label: 'Daylight', val: day ? fmtT(day.lastLight) : '—', sub: day ? `Last light · first ${fmtT(day.firstLight)}` : 'Needs a location' },
    { k: 'sunpath', icon: 'compass', col: 'bg-orange-50 text-orange-600', label: 'Sun direction', val: day && day.setAz != null ? `${Math.round(day.setAz)}° ${dirName(day.setAz)}` : '—', sub: day ? `Sunset ${fmtT(day.sunset)}` : 'Needs a location' },
    { k: 'kp', icon: 'activity', col: kNow ? (kNow.kp >= 5 ? 'bg-rose-50 text-rose-600' : kNow.kp >= 4 ? 'bg-amber-50 text-amber-600' : 'bg-fuchsia-50 text-fuchsia-600') : 'bg-fuchsia-50 text-fuchsia-600', label: 'Kp index',
      val: kNow ? kNow.kp.toFixed(1) : kp.err ? 'Offline' : 'Loading…', sub: kMax != null ? `Max ${kMax.toFixed(1)} next 24 h` : 'GPS and compass' },
  ];
  const needLoc = (k) => k !== 'kp' && !loc;
  const detail = { weather: <Weather wx={wx} loc={loc} cfg={cfg} setCfg={setCfg} d={d} />, gonogo: <GoNoGo wx={wx} loc={loc} cfg={cfg} d={{ ...d, limitFor: cfg.limitFor }} />,
    daylight: <Daylight loc={loc} d={d} />, sunpath: <SunPath loc={loc} d={d} />, kp: <Kp kp={kp} /> };
  return (
    <div className="space-y-3" data-conditions="1">
      <LocationPicker cfg={cfg} setCfg={setCfg} d={d} loc={loc} />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-3">
        {tiles.map(t => <button type="button" key={t.k} data-cond={t.k} aria-expanded={open === t.k} disabled={needLoc(t.k)} onClick={() => setOpen(t.k)}
          className={`wd-tile flex flex-col items-start gap-2 min-h-[112px] p-3 rounded-xl border text-left transition-colors disabled:cursor-default ${open === t.k ? 'border-violet-400 bg-violet-50/50' : 'border-slate-200 bg-white enabled:hover:border-violet-300'}`}>
          <span className="flex items-center gap-2 w-full"><span className={`w-8 h-8 rounded-lg flex items-center justify-center ${t.col}`}><Icon name={t.icon} /></span><span className="text-sm font-semibold text-slate-700 truncate">{t.label}</span></span>
          <span className="text-lg font-semibold text-slate-900 leading-tight">{t.val}</span>
          <span className="text-xs text-slate-500 leading-snug">{t.sub}</span>
        </button>)}
      </div>
      {open && !needLoc(open) && <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:p-4" data-cond-detail={open}>{detail[open]}</div>}
    </div>);
}

function Awaiting({ d, a }) {
  const [all, setAll] = useState(false);
  const every = (d.awaiting || []).filter(it => d.crewMode || !PRIORITY.includes(it.kind));
  const items = all ? every : every.slice(0, 4);
  if (!every.length) return <div data-awaiting="0" className="flex items-center gap-2 text-sm text-slate-500"><span className="text-emerald-500"><Icon name="check" /></span>Nothing else waiting on you.</div>;
  return <div data-awaiting={every.length}><div className="text-xs font-semibold text-slate-500">Waiting on you · {every.length}</div>
    <div className="divide-y divide-slate-100">{items.map((it, i) => (
    <div key={i} className="flex items-center gap-3 py-2" data-await={it.kind || ''}><span className={(it.color || 'text-amber-500').replace(/text-([a-z]+)-(\d+)/, 'text-$1-600')}><Icon name={faToIcon(it.icon)} /></span><div className="flex-1 min-w-0"><div className="text-sm text-slate-800 truncate">{it.label}</div>{it.sub && <div className="text-xs text-slate-500 truncate">{it.sub}</div>}</div>
      {it.act2 && <Btn onClick={it.act2} data-await-act2="1">{it.cta2 || 'No'}</Btn>}{it.act && <Btn onClick={it.act} kind={it.act2 ? 'primary' : 'ghost'} data-await-act="1">{it.cta || 'Open'}</Btn>}</div>
  ))}</div>{every.length > 4 && <button type="button" data-await-more="1" onClick={() => setAll(v => !v)} className="w-full text-left text-xs text-violet-700 font-semibold pt-2">{all ? 'Show fewer' : `Show all ${every.length}`}</button>}</div>;
}

// ── v7.4 crew home widgets ──────────────────────────────────────────────────
const ROLE = { rpic: 'RPIC', pilot: 'Pilot', observer: 'Observer' };
const STATUS = { draft: ['Draft', 'bg-amber-100 text-amber-900'], approved: ['Approved', 'bg-emerald-100 text-emerald-800'], completed: ['Completed', 'bg-slate-100 text-slate-700'], cancelled: ['Cancelled', 'bg-rose-100 text-rose-800'] };
function MyJobs({ c, a }) {
  const jobs = (c && c.jobs) || [];
  if (!c) return <Empty>Loading your jobs…</Empty>;
  if (!jobs.length) return <Empty>You're not on any jobs yet. The CRP adds you by naming you as RPIC, pilot or observer on a plan; it shows up here when they save it.</Empty>;
  return <div className="divide-y divide-slate-100">{jobs.slice(0, 12).map(j => { const st = STATUS[j.status] || STATUS.draft; return (
    <div key={j.id} className="flex items-center gap-3 py-2" data-crew-job={j.id}>
      <div className="flex-1 min-w-0"><div className="text-sm font-medium text-slate-800 truncate">{j.title || j.op_id || 'Untitled job'}</div>
        <div className="text-xs text-slate-500 truncate">{[fmtD(j.start_date), j.op_id, j.myRole ? 'You: ' + ROLE[j.myRole] : ''].filter(Boolean).join(' · ')}</div></div>
      {j.signState === 'with_crp' && <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800" data-crew-signed={j.id}>Signed · with the CRP</span>}
      {j.toSign ? <Btn kind="primary" onClick={() => a.signCloudJob(j)} data-crew-sign={j.id}><i className="fa-solid fa-pen-nib mr-1"></i>Sign</Btn> : <span className={`shrink-0 text-xs font-bold px-2 py-0.5 rounded-full ${st[1]}`}>{st[0]}</span>}
      <Btn onClick={() => a.openCloudJob(j)} data-crew-open={j.id}>{j.status === 'completed' ? 'View' : 'Open'}</Btn>
    </div>); })}</div>;
}
function MyHours({ c, a }) {
  if (!c) return <Empty>Loading…</Empty>;
  const rows = (c.hours || []).filter(h => h.seconds > 0).sort((x, y) => y.seconds - x.seconds);
  const tot = rows.reduce((t, h) => t + h.seconds, 0), fl = rows.reduce((t, h) => t + h.flights, 0);
  return <div data-crew-hours="1">
    <div className="flex items-baseline gap-2"><span className="text-2xl font-bold text-slate-800" data-crew-total>{fmtHM(tot)}</span><span className="text-sm text-slate-500">{fl} flight{fl === 1 ? '' : 's'} logged{c.company && c.company.name ? ' with ' + c.company.name : ''}</span></div>
    {rows.length > 0 ? <div className="mt-2 divide-y divide-slate-100">{rows.map(h => <div key={h.rpa_type} className="flex items-center gap-3 py-1.5 text-sm"><span className="flex-1 min-w-0 truncate text-slate-700">{h.rpa_type}</span><span className="text-slate-500 text-xs">{h.flights} fl</span><span className="font-semibold text-slate-800 w-20 text-right">{fmtHM(h.seconds)}</span></div>)}</div>
      : <p className="text-xs text-slate-500 mt-1">Time shows here once the CRP completes a job you flew.</p>}
    {c.inductionHours != null && <p className="text-xs text-slate-500 mt-2">Total hours declared at induction: {c.inductionHours}</p>}
    <div className="mt-2 flex items-center gap-2 flex-wrap">{(() => { const st = c.induction && c.induction.status; const m = { certified: ['Induction certified', 'bg-emerald-100 text-emerald-800'], awaiting_crp: ['Induction with the CRP', 'bg-sky-100 text-sky-800'], not_yet_competent: ['Induction: not yet competent', 'bg-rose-100 text-rose-800'], draft: ['Induction started', 'bg-amber-100 text-amber-900'] }[st] || (c.induction ? ['Induction not started', 'bg-slate-100 text-slate-700'] : null);
      return m ? <span data-crew-ind-status={st || 'none'} className={`text-xs font-bold px-2 py-0.5 rounded-full ${m[1]}`}>{m[0]}</span> : null; })()}
      <Btn onClick={a.openInduction} data-crew-induction="1"><i className="fa-solid fa-id-card mr-1"></i>My induction</Btn>
      <Btn onClick={() => window.dispatchEvent(new Event('wd-open-manual'))} data-crew-open-manual="1"><i className="fa-solid fa-book mr-1"></i>Ops Manual</Btn></div>
  </div>;
}
export function Access({ c, a }) {
  if (!c) return <Empty>Loading…</Empty>;
  const g = {}; (c.grants || []).forEach(x => { g[x.area] = x; });
  return <div className="divide-y divide-slate-100" data-crew-access="1">{AREAS.map(ar => { const x = g[ar.id], st = x && x.status;
    return <div key={ar.id} className="flex items-center gap-3 py-2" data-area={ar.id} data-area-status={st || 'none'}>
      <div className="flex-1 min-w-0"><div className="text-sm font-medium text-slate-800">{ar.label}</div><div className="text-xs text-slate-500 truncate">{ar.sub}</div></div>
      {st === 'granted' ? <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Granted</span>
        : st === 'requested' ? <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">Asked</span>
        : <Btn onClick={() => a.requestAccess(ar.id)} data-area-request={ar.id}>{st === 'declined' || st === 'revoked' ? 'Ask again' : 'Request'}</Btn>}
    </div>; })}
    <p className="text-xs text-slate-500 pt-2">The CRP sees your request in their Awaiting action list.</p></div>;
}
export function Shared({ c, area }) {
  const v = c && c.shared && c.shared[area];
  if (!v) return <Empty>The CRP hasn't shared this yet.</Empty>;
  const rows = Array.isArray(v.rows) ? v.rows : [];
  const when = v.at ? <p className="text-xs text-slate-400 mt-2">Updated {fmtD(v.at)}</p> : null;
  if (area === 'fleet') return <div>{rows.length ? <div className="divide-y divide-slate-100">{rows.map(f => <div key={f.name} className="flex items-center gap-3 py-1.5 text-sm"><span className="flex-1 min-w-0 truncate text-slate-700">{f.name}{f.rego ? <span className="text-xs text-slate-400"> · {f.rego}</span> : null}</span><span className="text-xs text-slate-500">{f.flights} fl</span><span className="font-semibold w-20 text-right">{fmtHM(f.sec)}</span></div>)}</div> : <Empty>No aircraft.</Empty>}{when}</div>;
  if (area === 'batteries') return <div>{rows.length ? <div className="divide-y divide-slate-100">{rows.map(b => <div key={b.name} className="flex items-center gap-3 py-1.5 text-sm"><span className="flex-1 min-w-0 truncate text-slate-700">{b.name}</span><span className="text-xs text-slate-500">{b.flights || 0} cycles</span><span className="text-xs w-20 text-right text-slate-600">{b.minCell ? b.minCell.toFixed(2) + ' V/cell' : ''}</span></div>)}</div> : <Empty>No batteries.</Empty>}{when}</div>;
  return <div>{rows.length ? <div className="divide-y divide-slate-100">{rows.slice(0, 15).map((r, i) => <div key={i} className="flex items-center gap-3 py-1.5 text-sm"><span className="flex-1 min-w-0 truncate text-slate-700">{r.name}<span className="text-xs text-slate-400"> · {fmtD(r.date)}{r.rpic ? ' · ' + r.rpic : ''}</span></span><span className="text-xs text-slate-500">{r.flights} fl</span><span className="font-semibold w-16 text-right">{fmtHM(r.sec)}</span></div>)}</div> : <Empty>No completed jobs.</Empty>}{when}</div>;
}

function JobList({ list, n, a, kind }) {
  if (!list.length) return <Empty>{kind === 'completed' ? 'No completed jobs yet.' : 'No saved drafts or plans.'}</Empty>;
  return <div className="divide-y divide-slate-100">{list.slice(0, n).map(j => (
    <div key={j.key} className="flex items-center gap-3 py-2" data-dash-job={kind}>
      <div className="flex-1 min-w-0"><div className="text-sm font-medium text-slate-800 truncate">{j.name}</div>
        <div className="text-xs text-slate-500 truncate">{kind === 'completed' ? [fmtD(j.date), j.flights + ' flight' + (j.flights === 1 ? '' : 's'), fmtHM(j.sec)].filter(Boolean).join(' · ') : [fmtD(j.date), j.client, 'saved ' + ago(Date.parse(j.savedAt))].filter(Boolean).join(' · ')}</div></div>
      {j.otherReoc && <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900" data-other-reoc-badge="1" title="Flown under another operator's ReOC">Other ReOC</span>}
      {kind !== 'completed' && <span className={`shrink-0 text-xs font-bold px-2 py-0.5 rounded-full ${j.approved ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{j.approved ? 'Approved' : 'Draft'}</span>}
      <Btn onClick={() => a.openJob(j)}>Open</Btn>
    </div>
  ))}</div>;
}

function Hours({ rows, kind, a }) {
  if (!rows.length) return <Empty>{kind === 'fleet' ? 'Add aircraft in Database & Settings › Fleet.' : 'Pilot hours come from completed flight records.'}</Empty>;
  const max = Math.max(1, ...rows.map(r => r.sec));
  return <div className="space-y-2">{rows.map(r => (
    <div key={r.name}>
      <div className="flex items-baseline gap-2 text-sm"><span className="flex-1 min-w-0 truncate text-slate-800">{r.name}</span><span className="font-bold text-slate-800">{fmtHM(r.sec)}</span></div>
      <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${kind === 'fleet' ? 'bg-indigo-500' : 'bg-violet-500'}`} style={{ width: Math.max(2, r.sec / max * 100) + '%' }}></div></div>
      <div className="flex flex-wrap gap-x-3 text-xs text-slate-500 mt-0.5">
        <span>{r.flights} flight{r.flights === 1 ? '' : 's'}</span>{r.last ? <span>last {ago(r.last)}</span> : null}
        {r.d90 != null && <span>90 days: {fmtHM(r.d90)}</span>}
        {kind === 'pilot' && r.last && Date.now() - r.last > 90 * 864e5 && <span className="text-amber-700 font-semibold">not flown in 90+ days</span>}
        {kind === 'fleet' && r.rego && <span>{r.rego}</span>}
        {kind === 'fleet' && r.regoDays != null && <span className={r.regoDays < 0 ? 'text-rose-700 font-semibold' : r.regoDays <= 30 ? 'text-amber-700 font-semibold' : ''}>rego {r.regoDays < 0 ? 'expired' : 'expires ' + fmtD(r.regoExp)}</span>}
      </div>
    </div>
  ))}</div>;
}

// v7.44: everything missing, expired or not closed out (CRP). "Ignore" hides an item on every device; ignored ones can be shown again.
const TODO_GROUPS = [['Company', 'building'], ['Aircraft', 'plane'], ['Crew', 'users'], ['Jobs', 'clipboard-list']];
function Todo({ d, a }) {
  const [showIgnored, setShowIgnored] = useState(false);
  const [more, setMore] = useState(false);
  const all = d.todo || [], open = all.filter(t => !t.ignored), ignored = all.filter(t => t.ignored);
  const full = showIgnored ? ignored : open;
  // v8.5: the 5 most pressing first (urgent ones on top); the rest behind "Show all"
  const keep = new Set([...full].sort((x, y) => (x.sev === 'red' ? 0 : 1) - (y.sev === 'red' ? 0 : 1)).slice(0, more ? full.length : 5).map(t => t.id));
  const list = full.filter(t => keep.has(t.id));
  const red = open.filter(t => t.sev === 'red').length;
  return <div data-todo="1">
    <div className="flex items-center gap-2 mb-1 text-xs">
      {open.length ? <span className="font-semibold text-slate-700" data-todo-count={open.length}>{open.length} to do{red ? <span className="text-rose-700"> · {red} urgent</span> : null}</span>
        : <span className="text-emerald-700 font-semibold inline-flex items-center gap-1"><Icon name="check" />All compliance items are sorted.</span>}
      {ignored.length > 0 && <button type="button" data-todo-show-ignored="1" onClick={() => setShowIgnored(v => !v)} className="ml-auto text-slate-500 underline">{showIgnored ? 'Back to the list' : ignored.length + ' ignored'}</button>}
    </div>
    {TODO_GROUPS.map(([g, icon]) => { const items = list.filter(t => t.group === g).sort((x, y) => (x.sev === 'red' ? 0 : 1) - (y.sev === 'red' ? 0 : 1)); if (!items.length) return null;
      return <div key={g} className="mt-2" data-todo-group={g}>
        <div className="text-xs font-semibold text-slate-500 mb-0.5 flex items-center gap-1.5"><Icon name={icon} />{g} · {items.length}</div>
        <div className="divide-y divide-slate-100">{items.map(t => (
          <div key={t.id} className="flex items-center gap-3 py-1.5" data-todo-item={t.id} data-todo-sev={t.sev}>
            <span className={t.sev === 'red' ? 'text-rose-600' : 'text-amber-500'}><Icon name={t.sev === 'red' ? 'alert-circle' : 'circle'} /></span>
            <div className="flex-1 min-w-0"><div className="text-sm text-slate-800 truncate">{t.label}</div>{t.sub && <div className="text-xs text-slate-500 truncate">{t.sub}</div>}</div>
            {!showIgnored && t.act && <Btn onClick={t.act} data-todo-go="1">{t.cta || 'Open'}</Btn>}
            {a.todoIgnore && <button type="button" data-todo-ignore={t.id} onClick={() => a.todoIgnore(t.id, !t.ignored)} className="text-xs text-slate-400 hover:text-slate-700 underline">{t.ignored ? 'Restore' : 'Ignore'}</button>}
          </div>))}</div>
      </div>; })}
    {full.length > 5 && <button type="button" data-todo-more="1" onClick={() => setMore(v => !v)} className="mt-2 text-xs text-violet-700 font-semibold">{more ? 'Show fewer' : `Show all ${full.length}`}</button>}
  </div>;
}

function Compliance({ d, cfg, a }) {
  const items = (d.compliance || []).filter(c => c.days <= cfg.compDays);
  if (!items.length) return <Empty><span className="inline-flex align-middle mr-1 text-emerald-500"><Icon name="check" /></span>Nothing due in the next {cfg.compDays} days.</Empty>;
  return <div className="divide-y divide-slate-100">{items.slice(0, 8).map((c, i) => (
    <div key={i} className="flex items-center gap-3 py-1.5" data-dash-comp="1">
      <span className={`shrink-0 w-14 text-center text-xs font-bold rounded-full px-1.5 py-0.5 ${c.days < 0 ? 'bg-rose-100 text-rose-700' : c.days <= 7 ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600'}`}>{c.days < 0 ? 'overdue' : c.days === 0 ? 'today' : c.days + ' d'}</span>
      <div className="flex-1 min-w-0"><div className="text-sm text-slate-800 truncate">{c.label}</div><div className="text-xs text-slate-500">{c.kind} · {fmtD(c.date)}</div></div>
    </div>
  ))}{items.length > 8 && <div className="pt-2"><Btn onClick={() => a.goTab('compliance')}>All {items.length} in the calendar</Btn></div>}</div>;
}

function Setup({ d }) {
  const s = d.setup; if (!s) return null;
  const pct = Math.round(100 * s.done / Math.max(1, s.total)), R = 26, C = 2 * Math.PI * R;
  return (
    <div className="flex items-center gap-4">
      <svg width="68" height="68" viewBox="0 0 68 68" className="shrink-0"><circle cx="34" cy="34" r={R} fill="none" stroke="#ede9fe" strokeWidth="8" /><circle cx="34" cy="34" r={R} fill="none" stroke="#7c3aed" strokeWidth="8" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)} transform="rotate(-90 34 34)" /><text x="34" y="39" textAnchor="middle" fontSize="15" fontWeight="800" fill="#4c1d95">{pct}%</text></svg>
      <div className="space-y-1 min-w-0">{s.items.map(it => (
        <button type="button" key={it.id} onClick={it.done ? undefined : it.go} className={`flex items-center gap-1.5 text-xs text-left ${it.done ? 'text-slate-400 line-through cursor-default' : 'text-slate-700 hover:text-violet-700'}`}><span className={it.done ? 'text-emerald-500' : 'text-slate-300'}><Icon name={it.done ? 'circle-check' : 'circle'} /></span>{it.label}</button>
      ))}</div>
    </div>
  );
}

function Links({ cfg }) {
  return <div className="grid grid-cols-2 gap-1.5">{(cfg.links || []).map((l, i) => (
    <a key={i} href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-sm px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-violet-50 hover:border-violet-200 text-slate-700 truncate"><span className="text-violet-500"><Icon name="link" /></span><span className="truncate">{l.label}</span></a>
  ))}</div>;
}

function Battery({ d }) {
  const b = d.batteries || [];
  if (!b.length) return <Empty>Battery use comes from completed flight records with packs logged.</Empty>;
  return <div className="divide-y divide-slate-100">{b.slice(0, 8).map(x => {
    const idle = x.last ? Math.floor((Date.now() - x.last) / 864e5) : null;
    return (<div key={x.name} className="flex items-center gap-3 py-1.5 text-sm"><span className="flex-1 min-w-0 truncate text-slate-800 font-mono text-xs">{x.name}</span><span className="text-xs text-slate-600">{x.flights} cycles</span>
      {x.minCell ? <span className={`text-xs ${x.minCell < 3.3 ? 'text-rose-700 font-semibold' : 'text-slate-500'}`}>min {x.minCell.toFixed(2)} V/cell</span> : null}
      {idle != null && idle > 30 && <span className="text-xs text-amber-700 font-semibold">idle {idle} d, check storage charge</span>}
      {x.flights >= 150 && <span className="text-xs text-rose-700 font-semibold">check IR / retire?</span>}</div>);
  })}</div>;
}

// ── v8.3: My flight log — your own flying, not under the ReOC or a job. Counts toward aircraft and battery time only. ──
const todayIso = () => new Date().toLocaleDateString('en-CA');
const nowHM = () => { const t = new Date(); return String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0'); };
const toSec = (v) => { const s = String(v || '').trim(); if (!s) return 0; const m = /^(\d+)\s*[:m]\s*(\d{1,2})\s*s?$/.exec(s); if (m) return (+m[1]) * 60 + (+m[2]); const n = parseFloat(s); return isFinite(n) && n > 0 ? Math.round(n * 60) : 0; };
function MyLog({ p, save }) {
  const list = (p && p.flights) || [], fleet = (p && p.fleet) || [];
  const blank = () => ({ date: todayIso(), time: nowHM(), rpa: (list[0] && list[0].rpa) || fleet[0] || '', batteries: [], dur: '', location: (list[0] && list[0].location) || '', notes: '' });
  const [f, setF] = useState(null), [err, setErr] = useState(''), [all, setAll] = useState(false);
  const packsFor = (rpa) => { const own = ((p && p.packs) || {})[rpa] || []; return own.length ? own : ((p && p.allPacks) || []); };
  // the next pack in the list after the one used last on this aircraft (cycle through the packs)
  const nextPack = (rpa, after) => { const ps = packsFor(rpa); if (!ps.length) return []; const lastUsed = after || ((list.find(x => x.rpa === rpa) || {}).batteries || [])[0]; const i = ps.indexOf(lastUsed); return [ps[(i + 1) % ps.length]]; };
  const open = () => { const b = blank(); setF({ ...b, batteries: nextPack(b.rpa) }); setErr(''); };
  const tot = list.reduce((t, x) => t + (x.sec || 0), 0), yr = String(new Date().getFullYear());
  const totYr = list.filter(x => String(x.date || '').startsWith(yr)).reduce((t, x) => t + (x.sec || 0), 0);
  const per = {}; list.forEach(x => { const o = per[x.rpa] = per[x.rpa] || { flights: 0, sec: 0 }; o.flights++; o.sec += x.sec || 0; });
  const add = (again) => {
    const sec = toSec(f.dur);
    if (!f.rpa) { setErr('Pick the aircraft.'); return; } if (!sec) { setErr('Enter how long you flew (minutes, or m:ss).'); return; }
    if (!f.date || f.date > todayIso()) { setErr('Pick the date (not in the future).'); return; }
    const rec = { id: 'pf-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: f.date, time: f.time, rpa: f.rpa, batteries: f.batteries, sec, location: f.location.trim(), notes: f.notes.trim(), pilot: (p && p.pilot) || '', at: new Date().toISOString() };
    save([rec, ...list]); setErr('');
    if (again) setF({ ...f, dur: '', notes: '', batteries: nextPack(f.rpa, f.batteries[f.batteries.length - 1]) }); else setF(null);
  };
  const del = (x) => { if (window.confirm(`Delete the ${fmtHM(x.sec)} flight on ${x.rpa} (${fmtD(x.date)}) from your personal log?`)) save(list.filter(y => y.id !== x.id)); };
  const inp = 'w-full px-2 py-1.5 border border-slate-300 rounded-lg text-sm';
  const shown = all ? list : list.slice(0, 5);
  return (
    <div className="space-y-3" data-mylog="1">
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-violet-50 py-2"><div className="text-lg font-bold text-violet-900" data-mylog-total="1">{fmtHM(tot)}</div><div className="text-xs text-violet-700">total</div></div>
        <div className="rounded-lg bg-slate-50 py-2"><div className="text-lg font-bold text-slate-800">{fmtHM(totYr)}</div><div className="text-xs text-slate-500">this year</div></div>
        <div className="rounded-lg bg-slate-50 py-2"><div className="text-lg font-bold text-slate-800" data-mylog-count="1">{list.length}</div><div className="text-xs text-slate-500">flights</div></div>
      </div>
      {Object.keys(per).length > 0 && <div className="flex flex-wrap gap-1.5">{Object.entries(per).sort((a, b) => b[1].sec - a[1].sec).map(([n, x]) => <span key={n} className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">{n}: {fmtHM(x.sec)} · {x.flights}</span>)}</div>}
      {!f ? <button type="button" data-mylog-add="1" onClick={open} className="w-full px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold"><span className="inline-flex items-center gap-1.5"><Icon name="plus" />Log a flight</span></button> : (
        <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3 space-y-2" data-mylog-form="1">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-slate-600">Date<input type="date" max={todayIso()} value={f.date} onChange={e => setF({ ...f, date: e.target.value })} className={inp} data-mylog-date="1" /></label>
            <label className="text-xs font-semibold text-slate-600">Time<input type="time" value={f.time} onChange={e => setF({ ...f, time: e.target.value })} className={inp} /></label>
            <label className="text-xs font-semibold text-slate-600 col-span-2">Aircraft
              {fleet.length ? <select value={fleet.includes(f.rpa) ? f.rpa : ''} onChange={e => setF({ ...f, rpa: e.target.value, batteries: nextPack(e.target.value) })} className={inp} data-mylog-rpa="1"><option value="">Pick…</option>{fleet.map(n => <option key={n}>{n}</option>)}</select>
                : <input value={f.rpa} onChange={e => setF({ ...f, rpa: e.target.value })} placeholder="Aircraft name" className={inp} data-mylog-rpa="1" />}</label>
          </div>
          {packsFor(f.rpa).length > 0 && <div><div className="text-xs font-semibold text-slate-600 mb-1">Battery</div><div className="flex flex-wrap gap-1">{packsFor(f.rpa).map(b => { const on = f.batteries.includes(b);
            return <button type="button" key={b} data-mylog-pack={b} onClick={() => setF({ ...f, batteries: on ? f.batteries.filter(x => x !== b) : [...f.batteries, b] })} className={`px-2 py-1 rounded-full border text-xs font-mono ${on ? 'bg-violet-600 border-violet-600 text-white' : 'bg-white border-slate-300 text-slate-700'}`}>{b}</button>; })}</div></div>}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold text-slate-600">Flight time<input value={f.dur} onChange={e => setF({ ...f, dur: e.target.value })} placeholder="mins, or 4:30" inputMode="decimal" className={inp} data-mylog-dur="1" /></label>
            <label className="text-xs font-semibold text-slate-600">Where<input value={f.location} onChange={e => setF({ ...f, location: e.target.value })} placeholder="e.g. Wellington Point" className={inp} data-mylog-where="1" /></label>
          </div>
          <input value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} placeholder="Notes (optional): practice, tuning, crash…" className={inp} data-mylog-notes="1" />
          {err && <p className="text-xs text-rose-700" data-mylog-err="1">{err}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" data-mylog-save="1" onClick={() => add(false)} className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-sm font-semibold">Save</button>
            <button type="button" data-mylog-again="1" onClick={() => add(true)} className="px-3 py-1.5 rounded-lg border border-violet-300 text-violet-800 text-sm">Save + next pack</button>
            <button type="button" onClick={() => setF(null)} className="px-2 text-sm text-slate-500">Cancel</button>
          </div>
        </div>)}
      {list.length > 0 ? <div className="divide-y divide-slate-100" data-mylog-list="1">{shown.map(x => (
        <div key={x.id} className="flex items-center gap-2 py-1.5 text-sm" data-mylog-row={x.id}>
          <span className="text-xs text-slate-500 w-20 shrink-0">{fmtD(x.date)}</span>
          <span className="flex-1 min-w-0 truncate"><b className="font-semibold text-slate-800">{x.rpa}</b>{x.batteries && x.batteries.length ? <span className="text-slate-500 font-mono text-xs"> · {x.batteries.join(', ')}</span> : ''}{x.location ? <span className="text-slate-500"> · {x.location}</span> : ''}</span>
          <span className="text-xs font-semibold text-slate-700">{fmtHM(x.sec)}</span>
          <button type="button" aria-label="Delete" data-mylog-del={x.id} onClick={() => del(x)} className="text-slate-300 hover:text-rose-600 px-1"><Icon name="x" /></button>
        </div>))}
        {list.length > 5 && <button type="button" onClick={() => setAll(!all)} className="text-xs text-violet-700 pt-1.5">{all ? 'Show fewer' : `Show all ${list.length}`}</button>}</div>
        : !f && <Empty>Your own flying, not under the ReOC or a job: practice, tuning, fun. It counts toward your aircraft and battery time, not company records.</Empty>}
      {list.length > 0 && <p className="text-xs text-slate-400">Personal flights count toward aircraft hours and battery cycles, not ReOC records or crew currency.</p>}
    </div>);
}

function Monthly({ d }) {
  const m = d.monthly || []; const max = Math.max(1, ...m.map(x => x.sec));
  if (!m.some(x => x.jobs)) return <Empty>Completed jobs per month will show here.</Empty>;
  return (
    <div>
      <div className="flex items-end gap-2 h-28">{m.map(x => (
        <div key={x.key} className="flex-1 flex flex-col items-center justify-end h-full">
          <div className="text-xs text-slate-500 mb-0.5">{x.sec ? fmtHM(x.sec) : ''}</div>
          <div className="w-full rounded-t-md bg-violet-500" style={{ height: Math.max(x.sec ? 4 : 0, x.sec / max * 80) + '%' }}></div>
        </div>
      ))}</div>
      <div className="flex gap-2 mt-1">{m.map(x => <div key={x.key} className="flex-1 text-center text-xs text-slate-500">{x.label}<div className="text-slate-400">{x.jobs} job{x.jobs === 1 ? '' : 's'} · {x.flights} fl</div></div>)}</div>
    </div>
  );
}

function Notes({ cfg, setCfg }) {
  return <textarea data-dash-notes="1" value={cfg.notes || ''} onChange={e => setCfg({ notes: e.target.value })} rows={5} placeholder="Gear to charge, client callbacks, things to check…" className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-amber-50/40 focus:outline-none focus:ring-2 focus:ring-violet-200" />;
}

// ── Per-widget settings ─────────────────────────────────────────────────────
function Settings({ id, cfg, setCfg, d }) {
  const num = (k, label, step = 1) => <label className="flex items-center justify-between gap-2 text-xs"><span className="text-slate-600">{label}</span><input type="number" step={step} value={cfg.limits[k]} onChange={e => setCfg({ limits: { ...cfg.limits, [k]: Number(e.target.value) || 0 } })} className="w-20 px-2 py-1 border border-slate-300 rounded" /></label>;
  if (id === 'conditions') return (
    <div className="space-y-1.5">
      {d.fleetLimits && d.fleetLimits.length > 0 && <div className="flex flex-wrap gap-1">{d.fleetLimits.map(f => <button type="button" key={f.name} onClick={() => setCfg({ limits: { ...cfg.limits, wind: f.wind, gust: f.gust }, limitFor: f.name })} className="px-2 py-0.5 rounded-full border border-slate-300 text-xs text-slate-600 hover:bg-violet-50">{f.name}</button>)}</div>}
      <div className="text-xs font-semibold text-slate-600">Go/no-go limits</div>
      {num('wind', 'Max sustained wind (km/h)')}{num('gust', 'Max gust (km/h)')}{num('rain', 'Max rain chance (%)')}{num('vis', 'Min visibility (m)', 500)}
      <label className="flex items-center justify-between gap-2 text-xs"><span className="text-slate-600">Check wind at</span><select value={cfg.limits.height} onChange={e => setCfg({ limits: { ...cfg.limits, height: e.target.value } })} className="px-2 py-1 border border-slate-300 rounded"><option value="10">10 m (ground)</option><option value="80">80 m</option><option value="120">120 m (≈ 400 ft)</option></select></label>
    </div>
  );
  if (id === 'drafts' || id === 'completed') { const k = id === 'drafts' ? 'draftsN' : 'completedN'; return <label className="flex items-center justify-between text-xs"><span className="text-slate-600">How many to show</span><select value={cfg[k]} onChange={e => setCfg({ [k]: Number(e.target.value) })} className="px-2 py-1 border border-slate-300 rounded">{[3, 5, 8, 12].map(n => <option key={n}>{n}</option>)}</select></label>; }
  if (id === 'compliance') return <label className="flex items-center justify-between text-xs"><span className="text-slate-600">Look ahead</span><select value={cfg.compDays} onChange={e => setCfg({ compDays: Number(e.target.value) })} className="px-2 py-1 border border-slate-300 rounded">{[14, 30, 60, 90, 120].map(n => <option key={n} value={n}>{n} days</option>)}</select></label>;
  if (id === 'links') return <LinksEditor cfg={cfg} setCfg={setCfg} />;
  return <div className="text-xs text-slate-400">No settings for this widget.</div>;
}
function LinksEditor({ cfg, setCfg }) {
  const [l, setL] = useState(''), [u, setU] = useState('');
  const links = cfg.links || [];
  return (
    <div className="space-y-1.5 text-xs">
      {links.map((x, i) => <div key={i} className="flex items-center gap-2"><span className="flex-1 truncate">{x.label}</span><button type="button" onClick={() => setCfg({ links: links.filter((_, j) => j !== i) })} className="text-rose-600">Remove</button></div>)}
      <form onSubmit={e => { e.preventDefault(); if (!l.trim() || !/^https?:\/\//.test(u.trim())) return; setCfg({ links: [...links, { label: l.trim(), url: u.trim() }] }); setL(''); setU(''); }} className="flex gap-1">
        <input value={l} onChange={e => setL(e.target.value)} placeholder="Label" className="w-24 px-2 py-1 border border-slate-300 rounded" /><input value={u} onChange={e => setU(e.target.value)} placeholder="https://…" className="flex-1 min-w-0 px-2 py-1 border border-slate-300 rounded" /><button className="px-2 rounded bg-slate-800 text-white">Add</button>
      </form>
      <button type="button" onClick={() => setCfg({ links: DEFAULT_LINKS })} className="text-slate-500 underline">Reset to defaults</button>
    </div>
  );
}

// ── Dashboard ───────────────────────────────────────────────────────────────
export default function Dashboard({ d, a }) {
  const [cfg, setCfgState] = useState(load);
  const setCfg = (patch) => setCfgState(prev => { const next = { ...prev, ...patch }; try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch (e) {} return next; });
  const [edit, setEdit] = useState(false), [gear, setGear] = useState(null), [drag, setDrag] = useState(null);
  const granted = (ar) => !!(d.crew && (d.crew.grants || []).some(x => x.area === ar && x.status === 'granted'));
  const allowed = (k) => d.crewMode ? (CREW_OK.includes(k) || (WIDGETS[k].crewOnly && (!WIDGETS[k].area || granted(WIDGETS[k].area)))) : !WIDGETS[k].crewOnly && (!d.free || WIDGETS[k].free);
  const order = (d.crewMode ? [...cfg.order.filter(k => WIDGETS[k].crewOnly), ...cfg.order.filter(k => !WIDGETS[k].crewOnly)] : cfg.order).filter(allowed);
  const shown = order.filter(k => !cfg.hidden[k]);
  const hidden = order.filter(k => cfg.hidden[k]);
  const manual = cfg.loc.lat != null ? cfg.loc : null;
  const loc = cfg.loc.mode === 'job' ? (d.jobLoc || manual) : (manual || d.jobLoc);
  const wx = useWeather(loc ? +loc.lat : null, loc ? +loc.lng : null);
  const move = (k, dir) => { const vis = shown, i = vis.indexOf(k), nb = vis[i + dir]; if (!nb) return; const o = [...cfg.order], a1 = o.indexOf(k), b1 = o.indexOf(nb); [o[a1], o[b1]] = [o[b1], o[a1]]; setCfg({ order: o }); };
  const [over, setOver] = useState(null);
  const dropOn = (target, from) => { const k = from || drag; if (!k || k === target) return; const o = cfg.order.filter(x => x !== k), ti = o.indexOf(target);
    const fromI = cfg.order.indexOf(k), toI = cfg.order.indexOf(target); o.splice(fromI < toI ? ti + 1 : ti, 0, k); setCfg({ order: o }); };
  // v8.5: drag by the card's title bar with the mouse, trackpad or a finger (the browser's own drag-and-drop didn't work in Safari)
  const startDrag = (k, e) => {
    if (!edit || e.button > 0 || (e.target.closest && e.target.closest('button'))) return;
    e.preventDefault(); setDrag(k); setOver(null); let tgt = null;
    let sc = e.currentTarget; while (sc && sc !== document.body) { const st = getComputedStyle(sc); if (/(auto|scroll)/.test(st.overflowY) && sc.scrollHeight > sc.clientHeight) break; sc = sc.parentElement; }
    if (!sc || sc === document.body) sc = window;
    const mv = (ev) => { const el = document.elementFromPoint(ev.clientX, ev.clientY); const w = el && el.closest && el.closest('[data-widget]'); tgt = w ? w.getAttribute('data-widget') : null; setOver(tgt && tgt !== k ? tgt : null);
      if (ev.clientY < 80) sc.scrollBy(0, -24); else if (ev.clientY > window.innerHeight - 80) sc.scrollBy(0, 24); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
      if (tgt && tgt !== k) dropOn(tgt, k); setDrag(null); setOver(null); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  const toTop = (k) => { setCfg({ order: [k, ...cfg.order.filter(x => x !== k)] }); };
  const span = (k) => { const s = cfg.size[k] || WIDGETS[k].size; return s === 'l' ? 'md:col-span-2 xl:col-span-12' : s === 'm' ? 'xl:col-span-6' : 'xl:col-span-4'; };
  const body = (k) => {
    switch (k) {
      case 'actions': return <Actions d={d} a={a} />;
      case 'nextjob': return <NextJob d={d} a={a} />;
      case 'conditions': return <Conditions wx={wx} loc={loc} cfg={cfg} setCfg={setCfg} d={d} />;
      case 'drafts': return <JobList list={d.drafts || []} n={cfg.draftsN} a={a} kind="drafts" />;
      case 'completed': return <JobList list={d.completed || []} n={cfg.completedN} a={a} kind="completed" />;
      case 'pilots': return <Hours rows={d.pilots || []} kind="pilot" a={a} />;
      case 'fleet': { const all = d.fleet || [], used = all.filter(f => f.sec > 0 || f.rego); const rows = used.slice(0, 8);
        return <>{rows.length ? <Hours rows={rows} kind="fleet" a={a} /> : <Empty>No logged flights or CASA registrations yet. Hours appear here from completed flight records.</Empty>}
          {used.length > 8 && <div className="text-xs text-slate-500 mt-2">+ {used.length - 8} more in Database &amp; Settings › Fleet</div>}</>; }
      case 'todo': return <Todo d={d} a={a} />;
      case 'compliance': return <Compliance d={d} cfg={cfg} a={a} />;
      case 'setup': return <Setup d={d} />;
      case 'links': return <Links cfg={cfg} />;
      case 'battery': return <Battery d={d} />;
      case 'monthly': return <Monthly d={d} />;
      case 'mylog': return <MyLog p={d.personal} save={(l) => a.savePersonal && a.savePersonal(l)} />;
      case 'notes': return <Notes cfg={cfg} setCfg={setCfg} />;
      case 'myjobs': return <MyJobs c={d.crew} a={a} />;
      case 'myhours': return <MyHours c={d.crew} a={a} />;
      case 'access': return <Access c={d.crew} a={a} />;
      case 'shfleet': return <Shared c={d.crew} area="fleet" />;
      case 'shbatt': return <Shared c={d.crew} area="batteries" />;
      case 'shrecords': return <Shared c={d.crew} area="records" />;
      default: return null;
    }
  };
  const hasSettings = (k) => ['conditions', 'drafts', 'completed', 'compliance', 'links'].includes(k);
  return (
    <div data-dashboard="1" className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="flex-1 min-w-0">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-800">{d.greeting}</h2>
          <p className="text-sm text-slate-500">{new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{d.company ? ' · ' + d.company : ''}</p>
        </div>
        <button type="button" data-dash-edit="1" onClick={() => { setEdit(e => !e); setGear(null); }} className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border ${edit ? 'bg-violet-600 text-white border-violet-600' : 'border-slate-300 text-slate-700 hover:bg-white bg-white/60'}`}>
          <Icon name={edit ? 'check' : 'sliders'} />{edit ? 'Done' : <><span className="hidden sm:inline">Edit dashboard</span><span className="sm:hidden">Edit</span></>}
        </button>
      </div>
      {d.crewMode && d.crew && (d.crew.jobs || []).some(j => j.toSign) && (
        <div className="rounded-xl border-2 border-violet-300 bg-violet-50 p-3 sm:p-4" data-to-sign="1">
          <div className="flex items-center gap-2 mb-2"><span className="text-violet-700"><Icon name="pen-line" /></span><h3 className="font-bold text-violet-900 text-sm sm:text-base flex-1">Waiting for your signature</h3></div>
          <div className="divide-y divide-violet-200">{(d.crew.jobs || []).filter(j => j.toSign).map(j => (
            <div key={j.id} className="flex items-center gap-3 py-2" data-to-sign-job={j.id}>
              <div className="flex-1 min-w-0"><div className="text-sm font-semibold text-slate-800 truncate">{j.title || j.op_id || 'Untitled job'}</div>
                <div className="text-xs text-slate-600 truncate">{[fmtD(j.start_date), j.op_id, 'You: RPIC', j.askedAt ? 'asked ' + fmtD(j.askedAt) : ''].filter(Boolean).join(' · ')}</div></div>
              <Btn kind="primary" onClick={() => a.signCloudJob(j)} data-to-sign-go={j.id}>Review &amp; sign</Btn>
            </div>))}</div>
        </div>
      )}
      {!d.crewMode && (() => { const pri = (d.awaiting || []).filter(it => PRIORITY.includes(it.kind)); if (!pri.length) return null;
        return <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 sm:p-4 shadow-sm" data-crp-priority="1">
          <div className="flex items-center gap-2 mb-1"><span className="text-amber-600"><Icon name="bell" /></span><h3 className="font-bold text-amber-950 text-sm sm:text-base flex-1">Needs your sign-off · {pri.length}</h3></div>
          <div className="divide-y divide-amber-200">{pri.map((it, i) => (
            <div key={i} className="flex flex-wrap sm:flex-nowrap items-center justify-end gap-x-3 gap-y-1.5 py-2" data-priority={it.kind} data-await={it.kind}><span className={it.color || 'text-amber-600'}><Icon name={faToIcon(it.icon)} /></span>
              <div className="flex-1 min-w-[75%] sm:min-w-0"><div className="text-sm font-semibold text-slate-900 sm:truncate">{it.label}</div>{it.sub && <div className="text-xs text-slate-600 sm:truncate">{it.sub}</div>}</div>
              {it.act2 && <Btn onClick={it.act2} data-await-act2="1">{it.cta2 || 'No'}</Btn>}
              {it.act && <Btn kind="primary" onClick={it.act} data-priority-go="1" data-await-act="1">{it.cta || 'Review'}</Btn>}</div>))}</div>
        </div>; })()}
      {edit && (
        <div className="rounded-xl border border-dashed border-violet-300 bg-violet-50/60 p-3 text-sm" data-dash-tray="1">
          <div className="text-violet-900 font-semibold mb-1.5">Customise</div>
          <p className="text-xs text-violet-800 mb-2">Drag a card by its title bar (or use the arrows) to reorder, pick S / M / L for width, hide what you don't use. Saved on this device.</p>
          {hidden.length > 0 ? <div className="flex flex-wrap gap-1.5">{hidden.map(k => <button type="button" key={k} data-dash-add={k} onClick={() => setCfg({ hidden: { ...cfg.hidden, [k]: false } })} className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-violet-200 text-xs text-violet-800 hover:bg-violet-100"><Icon name="plus" />{WIDGETS[k].title}</button>)}</div>
            : <div className="text-xs text-violet-700">All widgets are on the dashboard.</div>}
          <button type="button" onClick={() => { try { localStorage.removeItem(LS_KEY); } catch (e) {} setCfgState(DEFAULTS); }} className="mt-2 text-xs text-slate-500 underline">Reset layout</button>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-12 gap-3 sm:gap-4" style={{ gridAutoFlow: 'row dense' }}>
        {shown.map((k, idx) => {
          const W = WIDGETS[k];
          return (
            <section key={k} data-widget={k} className={`${span(k)} bg-white rounded-xl border ${drag === k ? 'border-violet-400 opacity-50' : over === k ? 'border-violet-500 ring-2 ring-violet-300' : 'border-slate-200'} shadow-sm overflow-hidden flex flex-col`}>
              <header data-dash-handle={edit ? k : undefined} onPointerDown={e => startDrag(k, e)} style={edit ? { touchAction: 'none', cursor: drag === k ? 'grabbing' : 'grab' } : undefined} className={`flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 ${edit ? 'select-none bg-violet-50/50' : ''}`}>
                {edit && <i className="fa-solid fa-grip-vertical text-slate-300 cursor-grab"></i>}
                <span className={W.color}><Icon name={W.icon} /></span>
                <h3 className="font-semibold text-slate-800 text-[15px] flex-1 min-w-0 truncate">{W.title}</h3>
                {!edit && hasSettings(k) && <button type="button" data-dash-gear={k} aria-label="Widget settings" onClick={() => setGear(gear === k ? null : k)} className={`w-8 h-8 rounded-full inline-flex items-center justify-center transition-colors ${gear === k ? 'bg-violet-100 text-violet-700' : 'text-slate-400 hover:text-slate-700'}`}><Icon name="settings" /></button>}
                {edit && <div className="flex items-center gap-0.5">
                  <button type="button" aria-label="Move to top" data-dash-top={k} disabled={idx === 0} onClick={() => toTop(k)} className="w-7 h-7 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><i className="fa-solid fa-angles-up text-xs"></i></button>
                  <button type="button" aria-label="Move up" disabled={idx === 0} onClick={() => move(k, -1)} className="w-7 h-7 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><i className="fa-solid fa-arrow-up text-xs"></i></button>
                  <button type="button" aria-label="Move down" disabled={idx === shown.length - 1} onClick={() => move(k, 1)} className="w-7 h-7 rounded text-slate-500 hover:bg-slate-100 disabled:opacity-30"><i className="fa-solid fa-arrow-down text-xs"></i></button>
                  {['s', 'm', 'l'].map(sz => <button type="button" key={sz} data-dash-size={k + ':' + sz} onClick={() => setCfg({ size: { ...cfg.size, [k]: sz } })} className={`w-6 h-6 rounded text-xs font-bold uppercase ${(cfg.size[k] || W.size) === sz ? 'bg-violet-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}>{sz}</button>)}
                  <button type="button" data-dash-hide={k} aria-label="Hide" onClick={() => setCfg({ hidden: { ...cfg.hidden, [k]: true } })} className="w-7 h-7 rounded text-slate-500 hover:bg-rose-50 hover:text-rose-600"><i className="fa-solid fa-eye-slash text-xs"></i></button>
                </div>}
              </header>
              {gear === k && !edit && <div className="px-4 py-3 bg-slate-50 border-b border-slate-100" data-dash-settings={k}><Settings id={k} cfg={cfg} setCfg={setCfg} d={d} /></div>}
              <div className="px-4 py-3 flex-1">{body(k)}</div>
            </section>
          );
        })}
      </div>
      {d.free && !d.crewMode && /^https?:$/.test(location.protocol) && <div className="text-center"><button type="button" data-dash-sample="1" onClick={() => window.dispatchEvent(new Event('wd-open-sample'))} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-violet-200 bg-white text-violet-800 font-semibold text-sm hover:bg-violet-50"><i className="fa-solid fa-map-location-dot"></i>See a sample job: Acme Corp, Suncorp Stadium</button></div>}
      {d.free && !d.crewMode && <p className="text-xs text-slate-500 text-center">Saved drafts, flight records, pilot and fleet hours, compliance and setup widgets come with an account.{/^https?:$/.test(location.protocol) && (() => { try { return localStorage.getItem('wd_edition') !== 'beta'; } catch (e) { return true; } })() && <> <button type="button" data-dash-beta="1" onClick={() => window.dispatchEvent(new Event('wd-open-beta'))} className="text-violet-700 font-semibold underline">Try them free in the beta</button> ·</>}{/^https?:$/.test(location.protocol) && <> <button type="button" data-dash-enquiry="1" onClick={() => window.dispatchEvent(new CustomEvent('wd-open-enquiry', { detail: 'free-dashboard' }))} className="text-violet-700 font-semibold underline">Get it for your company</button></>}</p>}
    </div>
  );
}

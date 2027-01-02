// v8.28: the flight log upload card. It stays on screen from the import until the account has confirmed the flights,
// and says what to do when it can't finish by itself.
import React, { useEffect, useRef, useState } from 'react';
import { addRows, onSending, onSynced, summary } from './logUpload.js';

const s = (n) => (n === 1 ? '' : 's');
const time = (ms) => new Date(ms).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });

// ctx (latest planner state): { uid, title, cloud, crew(uid), autoSave, dirty, reviewing(uid) }
export function useLogUploads(ctx, resend) {
  const [rows, setRows] = useState([]), [hidden, setHidden] = useState(false), [online, setOnline] = useState(navigator.onLine !== false);
  const ref = useRef(ctx); ref.current = ctx;
  const again = useRef(resend); again.current = resend;
  const rowsRef = useRef(rows); rowsRef.current = rows;
  useEffect(() => {
    const put = (fn) => setRows((p) => { const n = fn(p); return n.length === p.length && n.every((r, i) => r === p[i]) ? p : n; });
    const add = (e) => { const c = ref.current, d = e.detail || {}, now = Date.now();
      const list = (d.rows || [{ uid: c.uid, title: c.title, n: d.n, starts: d.starts, open: true }])
        .map(({ open, ...r }) => ({ at: d.at || now, from: now, starts: [], ...r, st: c.crew(r.uid) ? 'crew' : open ? 'open' : c.cloud ? 'wait' : 'local' }));
      setHidden(false); setRows((p) => addRows(p, list)); };
    const sending = (e) => { put((p) => onSending(p, e.detail || {}, Date.now())); };
    const synced = (e) => { const d = e.detail || {}; if (rowsRef.current.some((r) => r.st === 'sending' && r.uid === d.uid)) setHidden(false); put((p) => onSynced(p, d, Date.now())); };
    const push = () => put((p) => p.map((r) => r.st === 'crew' && r.uid === ref.current.uid ? { ...r, st: 'sending', crew: true, from: Date.now(), try: 1, error: '' } : r));
    const pushed = (e) => { const d = e.detail || {}; put((p) => p.map((r) => r.crew && r.st === 'sending' ? (d.ok ? { ...r, st: 'done', doneAt: Date.now() } : { ...r, st: 'crew', crew: false, error: d.error || 'No answer' }) : r)); };
    const off = () => setOnline(false), on = () => { setOnline(true); again.current(); };
    const ev = [['wd-log-upload', add], ['wd-job-sending', sending], ['wd-job-synced', synced], ['wd-push-flights', push], ['wd-push-result', pushed], ['offline', off], ['online', on]];
    ev.forEach(([k, h]) => window.addEventListener(k, h)); return () => ev.forEach(([k, h]) => window.removeEventListener(k, h));
  }, []);
  const view = (r) => {
    const open = r.uid === ctx.uid || !r.uid;
    if (r.st === 'open') {
      if (!ctx.cloud) return open && ctx.dirty ? 'save' : 'local';
      if (!(open && ctx.autoSave)) return open && !ctx.dirty ? 'wait' : 'save';
    }
    if (['done', 'local', 'crew'].includes(r.st)) return r.st;
    if (ctx.reviewing(r.uid)) return 'review';
    if (!online) return 'offline';
    return r.st === 'open' ? 'wait' : r.st;
  };
  return { rows: rows.map((r) => ({ ...r, view: view(r) })), hidden, hide: () => setHidden(true), clear: () => setRows([]), resend: () => {
    setRows((p) => p.map((r) => r.st === 'error' ? { ...r, st: 'wait', from: Date.now() } : r)); again.current(); } };
}

// one job's line, also used in the "Flight logs added" window
export function UploadLine({ r, saveLabel }) {
  const [now, setNow] = useState(Date.now());
  const busy = r.view === 'sending' || r.view === 'wait';
  useEffect(() => { if (!busy) return; setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [busy]);
  const secs = Math.max(0, Math.round((now - r.from) / 1000)), long = secs >= 5 ? ` ${secs} s` : '';
  const [icon, tone, text] = {
    wait: ['fa-spinner fa-spin', 'text-indigo-700', secs > 30 ? 'Still waiting to upload. It is saved on this device.' : 'Saved here. Starting the upload…'],
    sending: ['fa-spinner fa-spin', 'text-indigo-700', (r.try > 1 ? `Uploading, try ${r.try} of 3…` : 'Uploading…') + long],
    done: ['fa-circle-check', 'text-emerald-700', (r.crew ? 'Sent to the CRP' : 'Uploaded to your account') + (r.doneAt ? ' at ' + time(r.doneAt) : '')],
    error: ['fa-triangle-exclamation', 'text-red-700', 'Not uploaded. It is saved on this device.'],
    offline: ['fa-plane-slash', 'text-amber-800', 'You’re offline. It uploads when you’re back online.'],
    review: ['fa-code-merge', 'text-amber-800', 'Waiting for you to review changes from another device.'],
    save: ['fa-floppy-disk', 'text-amber-800', `Not saved yet. Press ${saveLabel || 'Save'} to keep these flights.`],
    crew: ['fa-paper-plane', 'text-amber-800', (r.error ? 'Sending didn’t work. ' : 'Not sent yet. ') + 'Finish your log, then press Log completed flight.'],
    local: ['fa-circle-check', 'text-emerald-700', 'Saved on this device'],
  }[r.view];
  return <div data-upload-line={r.view} className={`text-xs font-semibold ${tone}`}><i className={`fa-solid ${icon} mr-1.5`} aria-hidden="true"></i>{text}{r.view === 'error' && r.error ? <span className="block font-normal text-slate-500 break-words">{r.error}</span> : null}</div>;
}

export function LogUploadCard({ up, saveLabel, onSave, openUid }) {
  const [reading, setReading] = useState(false);
  useEffect(() => { const h = (e) => setReading(!!e.detail); window.addEventListener('wd-progress', h); return () => window.removeEventListener('wd-progress', h); }, []);
  const rows = up.rows; if (!rows.length || up.hidden || reading) return null;
  const st = summary(rows.map((r) => r.view)), n = rows.reduce((t, r) => t + r.n, 0), done = rows.filter((r) => r.view === 'done').length;
  const fl = `${n} flight${s(n)}`, sent = rows.every((r) => r.crew);
  const title = { error: 'Flight logs not uploaded', review: 'Flight logs waiting', offline: 'Flight logs waiting for internet', save: 'Flight logs not saved yet', crew: 'Flight logs not sent yet',
    sending: `Uploading ${fl}…`, wait: `Uploading ${fl}…`, done: sent ? `Finished: ${fl} sent` : `Finished: ${fl} uploaded`, local: `Finished: ${fl} saved` }[st];
  const busy = st === 'sending' || st === 'wait', good = st === 'done' || st === 'local';
  const bar = good ? 'bg-emerald-500' : st === 'error' ? 'bg-red-500' : busy ? 'bg-indigo-500' : 'bg-amber-500';
  const canSave = onSave && rows.some((r) => r.view === 'save' && (!r.uid || r.uid === openUid));
  const slow = rows.some((r) => r.view === 'error') || rows.some((r) => r.view === 'wait' && Date.now() - r.from > 30000);
  return (
    <div data-log-upload={st} role="status" aria-live="polite" data-allow-locked="1" className="fixed bottom-[5.5rem] md:bottom-5 left-1/2 -translate-x-1/2 z-[4400] w-[min(28rem,calc(100vw-1.5rem))] bg-white border border-slate-200 rounded-xl shadow-2xl print:hidden overflow-hidden">
      <div className="h-1.5 bg-slate-100 overflow-hidden">{busy ? <div className={`h-full w-1/3 ${bar} wd-upload-run`}></div> : <div className={`h-full w-full ${bar}`}></div>}</div>
      <div className="px-4 py-3">
        <div className="flex items-start gap-2">
          <div className="flex-1 text-sm font-semibold text-slate-900">{title}{rows.length > 1 && !good ? <span className="font-normal text-slate-500"> · {done} of {rows.length} jobs done</span> : null}</div>
          <button type="button" data-upload-close="1" aria-label="Close" onClick={good ? up.clear : up.hide} className="-mt-1 -mr-2 w-8 h-8 shrink-0 text-slate-400 hover:text-slate-700"><i className="fa-solid fa-xmark"></i></button>
        </div>
        <div className="mt-1 space-y-2 max-h-40 overflow-y-auto">
          {rows.map((r, i) => <div key={r.uid || i} data-upload-job={r.uid}><div className="text-sm text-slate-700 truncate">{r.title || 'This job'} <span className="text-slate-500">· {r.n} flight{s(r.n)}</span></div><UploadLine r={r} saveLabel={saveLabel} /></div>)}
        </div>
        {(canSave || slow) && <div className="mt-3 flex gap-2">
          {canSave && <button type="button" data-upload-save="1" onClick={onSave} className="px-3 py-2 rounded-lg bg-amber-700 hover:bg-amber-600 text-white text-sm font-semibold">{saveLabel}</button>}
          {slow && <button type="button" data-upload-retry="1" onClick={up.resend} className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold">Try again</button>}
        </div>}
      </div>
    </div>
  );
}

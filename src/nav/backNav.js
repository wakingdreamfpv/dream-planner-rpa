// v8.8: the browser's Back and Forward (and the phone back gesture) follow where you've been in the planner.
// Navigation only: it never touches job data, never undoes anything and never changes which job is open.
//
// How it works: one module compares "where the app is" (main tab, sub-tabs, number of open pop-ups) with the current
// browser history entry and adds or drops entries to match. Nothing else calls pushState. The address never changes;
// everything is in history.state, so it works for the offline file too.
//   - usePlace()     the main tab (planner.jsx)
//   - useSubTab()    a sub-tab inside a main tab
//   - <BackClose/>   inside a pop-up or full-screen panel: what Back does there (normally the same as its Close button)
// Each open pop-up has its own entry on top of its page (d = how many are open). Closing one with its own button drops
// that entry again, so Back never lands on something already closed.
import { useLayoutEffect, useRef } from 'react';

let on = false, cur = null, place = null, setTab = null;
let closers = [];              // open pop-ups, newest last
const subs = {};               // key → { tab, value, set }
let job = null;                // only to know if a remembered scroll position still makes sense
let waiting = null;            // our own history.go() on its way: { then, timer }
let hold = false;              // a Back is closing a pop-up: wait for React before comparing again
let queued = false, scrub = false;
let input = 0, pushedAt = 0;   // one entry per click / key press: later automatic moves replace it
let y = 0, leaveY = null;      // last scroll position; the one to remember for the page being left
const ys = {};
let restoring = 0, popped = false;
let showing = false;           // Back / Forward is moving the app: it puts the scroll position back itself
const JOB_TABS = ['preliminary', 'jsa', 'approval', 'log'];

let href = '';                 // the address now. Every entry shares it: one added before a #link was cleared must not bring the link back

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const write = () => { try { history.replaceState({ ...(history.state || {}), wdNav: cur }, ''); } catch (e) { /* ok */ } };
const keepAddress = () => { // after landing on another entry
  if (location.href === href) return;
  try { history.replaceState({ ...(history.state || {}), wdNav: cur }, '', href); } catch (e) { /* offline file: leave it */ }
};
// Clear a #link or ?option from the address bar once it's been used (use this, not history.replaceState)
export const setAddress = (url) => { history.replaceState(history.state, '', url); href = location.href; };
const snapshot = () => { const s = {}; Object.keys(subs).forEach(k => { if (subs[k].tab === place) s[k] = subs[k].value; }); return { tab: place, subs: s }; };
const same = (a, b) => a.tab === b.tab && Object.keys(a.subs).every(k => !(k in b.subs) || a.subs[k] === b.subs[k]);
const remember = () => { if (cur) { const v = leaveY == null ? y : leaveY; ys[cur.id] = v; cur = { ...cur, y: v }; } leaveY = null; };

const push = (at, d) => {
  const next = { id: newId(), i: cur.i + 1, at, d, y: 0, job };
  remember(); write();
  try { history.pushState({ wdNav: next }, ''); } catch (e) { return; }
  cur = next; pushedAt = input; popped = false;
};

const landed = (then) => { if (!waiting) return; clearTimeout(waiting.timer); waiting = null; popped = false; then && then(); };
const go = (n, then) => {
  waiting = { then };
  // normally lands within a few ms; if it never does (e.g. an embedded page added its own entries) carry on from here
  waiting.timer = setTimeout(() => landed(() => { cur = { ...cur, d: closers.length }; write(); check(); }), 2000);
  history.go(n);
};

const check = () => {
  if (!on || waiting || hold) return;
  const d = closers.length, at = snapshot(); href = location.href;
  if (scrub) { // a sign-in link left its one-time details in the entry before this one: clean that one too
    scrub = false;
    href = location.href.split('#')[0];
    go(-1 - cur.d, check); // keepAddress() cleans it on landing
    return;
  }
  if (d < cur.d) { go(d - cur.d, check); return; }
  if (!same(cur.at, at)) {
    if (cur.d > 0 || pushedAt === input) { leaveY = null; cur = { ...cur, at, job }; write(); }
    else push(at, 0);
  } else { leaveY = null; cur.at = at; cur.job = job; }
  while (closers.length > cur.d) { const i = cur.i; push(cur.at, cur.d + 1); if (cur.i === i) break; }
};
const changed = () => { if (!on) return; if (leaveY == null) leaveY = y; if (queued) return; queued = true; queueMicrotask(() => { queued = false; check(); }); };

// Scroll back to where the page was, once it is tall enough again (gives up as soon as the person scrolls)
const scrollBack = (to) => {
  const run = ++restoring, t0 = Date.now(), inp = input;
  const step = () => {
    if (run !== restoring || inp !== input) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (max >= to || Date.now() - t0 > 900) { window.scrollTo({ top: Math.min(to, Math.max(0, max)), behavior: 'instant' }); return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};

const show = () => { // move the app to the entry we're on
  const at = cur.at, to = cur.job !== job && JOB_TABS.includes(at.tab) ? 0 : (ys[cur.id] != null ? ys[cur.id] : cur.y || 0);
  popped = true;
  if (place !== at.tab && setTab) { showing = true; setTab(at.tab); }
  Object.keys(at.subs).forEach(k => { const s = subs[k]; if (s && s.value !== at.subs[k]) s.set(at.subs[k]); });
  scrollBack(to);
};

const leaveField = () => { // finish the field being typed in (the same as tapping somewhere else), so nothing typed is lost
  const a = document.activeElement; if (a && a !== document.body && a.blur && a.tagName !== 'IFRAME') { try { a.blur(); } catch (e) { /* ok */ } }
};

const onPop = (e) => {
  const st = e.state && e.state.wdNav;
  if (waiting) { const w = waiting; if (st) { cur = st; pushedAt = -1; keepAddress(); } landed(w.then || check); return; }
  if (!st) { // a #link was opened in this tab: a new entry. Where the link leads replaces it (no extra step Back)
    remember(); cur = { id: newId(), i: cur.i + 1, at: cur.at, d: 0, y: 0, job }; pushedAt = input; href = location.href; write(); changed(); return;
  }
  const was = cur, back = st.i < was.i; remember(); leaveField();
  cur = st; pushedAt = -1; keepAddress();
  if (back && closers.length > st.d) {
    const past = st.i < was.i - was.d; // jumped further than the page under the pop-up (long press on Back)
    hold = true; closers.slice(st.d).reverse().forEach(c => { try { c(); } catch (err) { console.warn('back: close', err); } });
    // still open after that = the person chose to stay (its own "are you sure"), and check() puts the entry back
    setTimeout(() => { hold = false; if (past && closers.length <= st.d) show(); check(); }, 80);
    return;
  }
  if (st.d > closers.length) { go(closers.length - st.d, () => { show(); check(); }); return; } // Forward to a pop-up that's closed now
  show();
};

const start = () => {
  on = true; href = location.href;
  const old = history.state && history.state.wdNav;
  cur = { id: newId(), i: old ? old.i : 0, at: snapshot(), d: 0, y: 0, job };
  pushedAt = input; y = window.scrollY;
  try { history.scrollRestoration = 'manual'; } catch (e) { /* ok */ }
  const bump = () => { input++; };
  ['click', 'keydown', 'drop', 'change'].forEach(t => window.addEventListener(t, bump, true));
  ['wheel', 'touchstart'].forEach(t => window.addEventListener(t, () => { restoring++; }, { passive: true, capture: true }));
  window.addEventListener('scroll', () => { y = window.scrollY; }, { passive: true });
  window.addEventListener('popstate', onPop);
  window.addEventListener('hashchange', (e) => { if (/[#&](access_token|refresh_token)=/.test(e.oldURL || '') && !location.hash) { scrub = true; changed(); } });
  if (old && old.d > 0) go(-old.d, () => { pushedAt = input; check(); }); else write(); // page reloaded with a pop-up open: it's closed now
};

// The main tab. `jobKey` is the job that's open: a remembered scroll position belongs to one job only.
export const usePlace = (tab, set, jobKey) => {
  useLayoutEffect(() => {
    const moved = on && place !== tab; place = tab; setTab = set; job = jobKey || null; if (!on) start(); changed();
    // v8.11: a tab opens at its top (Next, side menu, links). After changed(), which notes where the last tab was scrolled to.
    if (moved && !showing) { restoring++; try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); } }
    if (moved) showing = false;
  }, [tab, jobKey]); // eslint-disable-line
};

export const useSubTab = (key, tab, value, set) => {
  useLayoutEffect(() => {
    const first = !subs[key]; subs[key] = { tab, value, set };
    if (first && popped && cur && cur.at.tab === tab && key in cur.at.subs && cur.at.subs[key] !== value) { set(cur.at.subs[key]); return; }
    changed();
  }, [key, tab, value]); // eslint-disable-line
  useLayoutEffect(() => () => { delete subs[key]; }, [key]);
};

// Put inside a pop-up or full-screen panel. `onBack` should do what its Close button does (including any "are you sure").
export function BackClose({ onBack }) {
  const ref = useRef(onBack); ref.current = onBack;
  useLayoutEffect(() => {
    const c = () => { if (ref.current) ref.current(); };
    closers.push(c); changed();
    return () => { closers = closers.filter(x => x !== c); changed(); };
  }, []);
  return null;
}

// v8.15: the backup edge function copes with a big audit log (newest entries only, no job plans), with a pretend database.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
let bad = 0; const ok = (n, v, info = '') => { if (!v) bad++; console.log((v ? 'PASS ' : 'FAIL ') + n, v ? '' : JSON.stringify(info).slice(0, 300)); };
let T = {}, handler, pages = [];
const client = {
  from(t) { let desc = false, lo = 0, hi = 1e9;
    const api = { select() { return api; }, eq(k, v) { api._eq = [k, v]; return api; }, maybeSingle() { api._one = true; return api; },
      order(_k, o) { desc = o && o.ascending === false; return api; }, range(a, b) { lo = a; hi = b; if (t === 'audit_log') pages.push(b - a + 1); return api; },
      then(res, rej) { let L = (T[t] || []).slice(); if (api._eq) L = L.filter((r) => r[api._eq[0]] === api._eq[1]);
        if (desc) L.reverse(); let data = L.slice(lo, hi + 1); if (api._one) data = data[0] || null;
        return Promise.resolve({ data, error: null }).then(res, rej); } };
    return api; },
  auth: { getUser: async () => ({ data: { user: { id: 'u-mike' } } }) } };
globalThis.__mkClient = () => client;
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'x' }[k]) }, serve: (h) => { handler = h; } };
const src = fs.readFileSync(new URL('../supabase/functions/backup/index.ts', import.meta.url), 'utf8').replace(/^import .*jsr:.*$/m, 'const createClient: any = (globalThis as any).__mkClient;');
const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wdbk-')), 'fn.ts'); fs.writeFileSync(tmp, src); const mod = await import(pathToFileURL(tmp).href);
const download = async () => (await handler(new Request('http://x', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify({ mode: 'download' }) }))).json();

const big = { notes: 'x'.repeat(2000) };
T = { profiles: [{ id: 'u-mike', role: 'crp', active: true }], jobs: [{ id: 'j1', title: 'Bridge', plan: big }],
  audit_log: Array.from({ length: mod.AUDIT_MAX + 600 }, (_, i) => i % 2
    ? { id: i + 1, table_name: 'jobs', action: 'UPDATE', actor: 'u-mike', before: { id: 'j1', status: 'draft', plan: big }, after: { id: 'j1', status: 'approved', plan: big } }
    : { id: i + 1, table_name: 'people', action: 'UPDATE', before: { id: 'p1', plan: 'kept' }, after: { id: 'p1' } }) };
const snap = await download();
const A = snap.tables.audit_log;
ok('the backup keeps only the newest audit entries', A.length === mod.AUDIT_MAX, A.length);
ok('…oldest first, ending with the newest', A[0].id === 601 && A[A.length - 1].id === mod.AUDIT_MAX + 600, [A[0].id, A[A.length - 1].id]);
ok('…and says so', /newest/.test(snap.notes?.audit_log || ''), snap.notes);
ok('job audit entries have no plan, the rest is kept', A.filter((r) => r.table_name === 'jobs').every((r) => !('plan' in r.before) && !('plan' in r.after) && r.after.status === 'approved' && r.actor === 'u-mike'));
ok('other audit entries are untouched', A.filter((r) => r.table_name === 'people').every((r) => r.before.plan === 'kept'));
ok('audit log is read in small pages', pages.every((n) => n <= 250), pages.slice(0, 3));
ok('jobs themselves still have their full plan', snap.tables.jobs[0].plan.notes.length === 2000);
ok('backup is a sensible size', JSON.stringify(snap).length < 6e6, JSON.stringify(snap).length);
T.audit_log = T.audit_log.slice(0, 10); pages = [];
const small = await download();
ok('a small audit log is backed up whole, with no note', small.tables.audit_log.length === 10 && !small.notes, small.notes);
console.log(bad ? `${bad} failed` : 'all passed');
if (bad) process.exit(1);

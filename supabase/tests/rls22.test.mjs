// v8.21: a pilot's plan kept with a sign request (plan_snapshots): the CRP can open it, other crew can't, nobody can change it (PGlite).
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('./rls15.test.mjs', import.meta.url), 'utf8');
import { PGlite } from '@electric-sql/pglite';
const cut = src.indexOf("await db.exec(rd('0017_sign_requests.sql'))"); // same set-up as rls15, up to 0016
const body = src.slice(src.indexOf('const db ='), cut).replace(/new URL\('\.\.\/migrations\/' \+ f, import\.meta\.url\)/, 'new URL("../migrations/" + f, BASE)');
const AF = Object.getPrototypeOf(async () => {}).constructor;
const { db, mike, benU, outU, as, asAnon, tryq, rd } = await new AF('PGlite', 'readFileSync', 'BASE', body + '; return { db, mike, benU, outU, as, asAnon, tryq, rd };')(PGlite, readFileSync, import.meta.url);
let pass = 0, fail = 0; const check = (n, ok, info = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n, ok ? '' : info); };
for (const f of ['0017_sign_requests.sql', '0018_job_packs.sql', '0019_merge_people.sql', '0020_live_sync.sql']) await db.exec(rd(f));
const INS = `insert into public.plan_snapshots (plan_uid, fingerprint, plan) values ('own-1','sha256:a#full','{"overview":{"uid":"own-1"}}') on conflict (plan_uid, fingerprint) do nothing`;
const Q = `select plan, created_by from public.plan_snapshots where plan_uid = 'own-1'`;
const a = await as(benU, () => tryq(INS)); check('a pilot can keep a copy of their own plan', !a.error, a.error);
const b = await as(benU, () => tryq(INS)); check('sending the same version again is fine', !b.error, b.error);
const c = await as(mike, () => tryq(Q)); check('the CRP can read it, and sees who it came from', c.rows && c.rows.length === 1 && c.rows[0].created_by === benU, JSON.stringify(c));
const d = await as(outU, () => tryq(Q)); check('other crew cannot read it', !d.error && d.rows.length === 0, JSON.stringify(d));
const e = await asAnon(() => tryq(Q)); check('no login: nothing', !!e.error || e.rows.length === 0);
const u = await as(benU, () => tryq(`update public.plan_snapshots set plan = '{}' where plan_uid = 'own-1'`)); check('a kept copy cannot be changed', !!u.error, JSON.stringify(u));
const r = await as(benU, () => tryq(`select public.create_sign_request('own-1','crp','Chief',null,'sha256:a','Own plan','[]'::jsonb,'[]'::jsonb,null,null,null) r`)); check('a pilot can ask the CRP to sign their own plan', !r.error, r.error);
const s = await as(mike, () => tryq(`select plan_uid, created_by, created_by_name from public.sign_requests where role = 'crp'`)); check('the CRP sees the request', s.rows && s.rows.length === 1 && s.rows[0].created_by === benU, JSON.stringify(s));
console.log(`${pass} / ${pass + fail}  fails=${fail}`); process.exit(fail ? 1 : 0);

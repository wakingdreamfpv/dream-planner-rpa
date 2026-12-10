// v7.84: crew_alerts (what the crew-alert edge function has emailed) — runs twice, nobody but the service role can touch it (PGlite).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const db = new PGlite();
let pass = 0, fail = 0;
const check = (n, ok, info = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n, info); };
await db.exec(`create role anon nologin; create role authenticated nologin; grant usage on schema public to anon, authenticated;`);
const sql = readFileSync(new URL('../migrations/0016_crew_alerts.sql', import.meta.url), 'utf8');
await db.exec(sql); await db.exec(sql);
check('migration runs twice', true);
await db.exec(`insert into public.crew_alerts (key, kind) values ('brief:1', 'brief') on conflict do nothing`);
const r = await db.query(`insert into public.crew_alerts (key, kind) values ('brief:1', 'brief') on conflict do nothing returning key`);
check('the same key is only claimed once', r.rows.length === 0);
for (const role of ['anon', 'authenticated']) {
  let blocked = false; try { await db.exec(`set role ${role}; select * from public.crew_alerts;`); } catch (e) { blocked = true; } await db.exec('reset role');
  check(role + ' cannot read it', blocked);
  blocked = false; try { await db.exec(`set role ${role}; insert into public.crew_alerts (key, kind) values ('x', 'x');`); } catch (e) { blocked = true; } await db.exec('reset role');
  check(role + ' cannot add to it', blocked);
}
console.log(`${pass} / ${pass + fail}`);
if (fail) process.exit(1);

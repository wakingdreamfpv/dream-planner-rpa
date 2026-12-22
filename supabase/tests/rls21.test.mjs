// v8.15: the audit log leaves the plan out of job rows, so live-sync saves don't fill the database (PGlite).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const db = new PGlite();
let pass = 0, fail = 0;
const check = (n, ok, info = '') => { ok ? pass++ : fail++; console.log((ok ? 'PASS ' : 'FAIL ') + n, info); };
await db.exec(`
  create role anon nologin; create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid default auth.uid());
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'),1)-1] $$;
  alter table storage.objects enable row level security;
  grant usage on schema public, auth, storage to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
`);
const rd = (f) => readFileSync(new URL('../migrations/' + f, import.meta.url), 'utf8');
await db.exec(rd('0001_chunk1_auth_roles.sql').replace(/CHANGE-ME@example\.com/g, 'mike@wakingdreamfpv.com'));
await db.exec(rd('0002_chunk2_data_model.sql'));
await db.exec(rd('0003_chunk3_induction.sql'));
await db.exec(rd('0004_chunk2b_cloud_jobs.sql'));
await db.exec(rd('0005_chunk4_evlos_observer.sql'));
await db.exec(rd('0006_evlos_register_manual.sql'));
await db.exec(rd('0007_opsmap_observer.sql'));
await db.exec(rd('0008_currency_registers_digest.sql'));
await db.exec(rd('0009_records_import_backup.sql'));
await db.exec(rd('0010_comments_links_briefs.sql')); await db.exec(rd('0010_comments_links_briefs.sql'));
check('migration 0010 runs twice cleanly', true);
const newUser = async (email) => (await db.query(`insert into auth.users (email) values ($1) returning id`, [email])).rows[0].id;
const as = async (uid, fn) => { await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`); try { return await fn(); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); } };
const tryq = async (q, p) => { try { return { rows: (await db.query(q, p)).rows }; } catch (e) { return { error: e.message }; } };

const mike = await newUser('mike@wakingdreamfpv.com');
await db.query(`insert into public.invites (email, full_name, role) values ('ben@test.com','Ben Walker','pilot'),('tp2@test.com','Test Pilot 2','pilot'),('obs@test.com','Olivia Obs','observer'),('out@test.com','Outsider Pilot','pilot')`);
const benU = await newUser('ben@test.com'), obsU = await newUser('obs@test.com'), outU = await newUser('out@test.com');
await newUser('tp2@test.com');
const pid = async (u) => (await db.query(`select id from public.people where user_id=$1`, [u])).rows[0].id;
const ben = await pid(benU), obs = await pid(obsU), out = await pid(outU);
const asAnon = async (fn) => { await db.exec(`set role anon; select set_config('request.jwt.claim.sub', '', false);`); try { return await fn(); } finally { await db.exec(`reset role;`); } };
const job = (await as(mike, () => db.query(`insert into public.jobs (op_id, title, plan, status) values ('OP-1','Bridge','{"overview":{"clientName":"Secret Client Pty"}}','draft') returning id`))).rows[0].id;
await as(mike, () => db.query(`insert into public.job_crew (job_id, person_id, job_role) values ($1,$2,'rpic'),($1,$3,'observer')`, [job, ben, obs]));
for (const f of ['0011_locked_copies_versions.sql', '0012_crp_store.sql', '0013_enquiries.sql', '0014_enquiry_emails.sql', '0015_beta_feedback.sql', '0016_crew_alerts.sql', '0017_sign_requests.sql', '0018_job_packs.sql']) await db.exec(rd(f));
for (const f of ['0019_merge_people.sql', '0020_live_sync.sql']) await db.exec(rd(f));
await db.exec(rd('0021_job_events.sql')); await db.exec(rd('0021_job_events.sql'));
check('migration 0021 runs twice cleanly', true);
await db.exec(rd('0022_log_reminders.sql'));

// an old fat audit row from before the fix (whole plan copied), as on the live project
await db.query(`insert into public.audit_log (actor, table_name, row_id, action, before, after) values ($1,'jobs',$2,'UPDATE',
  '{"id":"x","title":"Bridge","status":"draft","plan":{"big":"old plan"}}', '{"id":"x","title":"Bridge","status":"approved","plan":{"big":"new plan"}}')`, [mike, job]);
const keep = await db.query(`insert into public.audit_log (table_name, row_id, action, after) values ('people','p1','INSERT','{"id":"p1","plan":"not a job"}') returning id`);
await db.exec(rd('0023_slim_audit_log.sql')); await db.exec(rd('0023_slim_audit_log.sql'));
check('migration 0023 runs twice cleanly', true);
const fat = await db.query(`select count(*)::int n from public.audit_log where table_name='jobs' and (before ? 'plan' or after ? 'plan')`);
check('old job audit rows no longer hold the plan', fat.rows[0].n === 0, fat.rows);
const old = await db.query(`select before, after from public.audit_log where table_name='jobs' and after->>'status'='approved' and after->>'id'='x'`);
check('old job audit rows keep the rest (title, status)', old.rows.length === 1 && old.rows[0].before.title === 'Bridge' && old.rows[0].before.status === 'draft' && old.rows[0].after.status === 'approved', old.rows);
const other = await db.query(`select after from public.audit_log where id=$1`, [keep.rows[0].id]);
check('other tables\' audit rows are left alone', other.rows[0].after.plan === 'not a job', other.rows);

// a save of the job now: audit row without the plan, everything else still there
const before = (await db.query(`select coalesce(max(id),0) m from public.audit_log`)).rows[0].m;
await as(mike, () => db.query(`update public.jobs set plan = '{"overview":{"clientName":"Secret Client Pty","notes":"${'x'.repeat(5000)}"}}', status='approved', title='Bridge inspection' where id=$1`, [job]));
const r = await db.query(`select * from public.audit_log where id > $1 and table_name='jobs' and row_id=$2`, [before, job]);
const row = r.rows[0] || {};
check('saving a job writes one audit row', r.rows.length === 1, r.rows.length);
check('the audit row has no plan (before or after)', row.before && row.after && !('plan' in row.before) && !('plan' in row.after), JSON.stringify(row).slice(0, 300));
check('the audit row keeps status and title, before and after', row.before?.status === 'draft' && row.after?.status === 'approved' && row.before?.title === 'Bridge' && row.after?.title === 'Bridge inspection', JSON.stringify(row).slice(0, 300));
check('the audit row keeps who and when', row.actor === mike && !!row.at && row.action === 'UPDATE', { actor: row.actor, at: row.at });
check('the audit row is small', JSON.stringify(row).length < 2000, JSON.stringify(row).length);
check('the job itself still has its full plan', (await db.query(`select plan from public.jobs where id=$1`, [job])).rows[0].plan.overview.notes.length === 5000);

// a save that changes only the plan still records who and when (the revision goes up)
const b2 = (await db.query(`select max(id) m from public.audit_log`)).rows[0].m;
await as(mike, () => db.query(`update public.jobs set plan = '{"overview":{"clientName":"Other"}}' where id=$1`, [job]));
const r2 = await db.query(`select * from public.audit_log where id > $1 and table_name='jobs'`, [b2]);
check('a plan-only save still logs who and when, without the plan', r2.rows.length === 1 && r2.rows[0].actor === mike && !('plan' in r2.rows[0].after), r2.rows.length);

// other tables still log in full
const b3 = (await db.query(`select max(id) m from public.audit_log`)).rows[0].m;
await as(mike, () => db.query(`update public.people set full_name = 'Ben W' where id=$1`, [ben]));
const r3 = await db.query(`select * from public.audit_log where id > $1 and table_name='people'`, [b3]);
check('other tables still log the whole row', r3.rows.length === 1 && r3.rows[0].after.full_name === 'Ben W', r3.rows.length);

// a deleted job: the audit row keeps the rest, not the plan
const j2 = (await as(mike, () => db.query(`insert into public.jobs (op_id, title, plan) values ('OP-2','Temp','{"a":1}') returning id`))).rows[0].id;
const ins = await db.query(`select after from public.audit_log where table_name='jobs' and row_id=$1 and action='INSERT'`, [j2]);
check('a new job\'s audit row has no plan', ins.rows.length === 1 && !('plan' in ins.rows[0].after) && ins.rows[0].after.title === 'Temp', ins.rows.length);

// after Mike's emergency fix (21/12/2026): audit log emptied and the new audit_row() already in place
await db.exec(`truncate public.audit_log;`); await db.exec(rd('0023_slim_audit_log.sql'));
check('0023 runs cleanly on an emptied audit log', (await db.query(`select count(*)::int n from public.audit_log`)).rows[0].n === 0);
await as(mike, () => db.query(`update public.jobs set status='completed' where id=$1`, [job]));
const r4 = await db.query(`select after from public.audit_log where table_name='jobs'`);
check('…and job saves after that still log without the plan', r4.rows.length === 1 && !('plan' in r4.rows[0].after) && r4.rows[0].after.status === 'completed', r4.rows.length);
console.log(`${pass} / ${pass + fail}`);
if (fail) process.exit(1);

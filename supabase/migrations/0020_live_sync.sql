-- ═══ Dream Planner RPA v8.4 · migration 0020_live_sync.sql ═══
-- Live sync: every saved job has a revision number. A device saves "on top of" the revision it last had; if another device
-- saved in between, the save is refused and the device merges the two (changes to different parts merge by themselves;
-- the same field changed on both is shown to the CRP to pick). job_heads is a small table every device listens to
-- (Supabase Realtime), so a change on one device reaches the others within seconds.
-- plan_snapshots keeps the exact plan someone was sent to sign, so the planner can say what changed since.
-- Safe to run twice.

alter table public.jobs add column if not exists rev bigint not null default 0;
alter table public.jobs add column if not exists updated_device text;

create table if not exists public.job_heads (
  plan_uid        text primary key,
  job_id          uuid not null references public.jobs(id) on delete cascade,
  rev             bigint not null default 0,
  status          text,
  updated_at      timestamptz not null default now(),
  updated_by      uuid,
  updated_name    text not null default '',
  updated_device  text
);
alter table public.job_heads enable row level security;
drop policy if exists "job heads: whoever can read the job" on public.job_heads;
create policy "job heads: whoever can read the job" on public.job_heads for select to authenticated
  using (public.is_crp() or public.job_role_of(job_id) is not null);
revoke all on public.job_heads from anon;
revoke insert, update, delete on public.job_heads from authenticated;
grant select on public.job_heads to authenticated;

-- the revision goes up by one whenever the plan or status changes (nobody sets it by hand)
create or replace function public.jobs_bump_rev() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.rev := 1;
  elsif new.plan is distinct from old.plan or new.status is distinct from old.status then new.rev := old.rev + 1;
  else new.rev := old.rev; end if;
  return new;
end $$;
drop trigger if exists jobs_bump_rev on public.jobs;
create trigger jobs_bump_rev before insert or update on public.jobs for each row execute function public.jobs_bump_rev();

create or replace function public.jobs_head_sync() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.plan_uid is null then return new; end if;
  insert into public.job_heads as h (plan_uid, job_id, rev, status, updated_at, updated_by, updated_name, updated_device)
  values (new.plan_uid, new.id, new.rev, new.status, now(), auth.uid(), coalesce((select full_name from public.profiles where id = auth.uid()), ''), new.updated_device)
  on conflict (plan_uid) do update set job_id = excluded.job_id, rev = excluded.rev, status = excluded.status, updated_at = excluded.updated_at,
    updated_by = excluded.updated_by, updated_name = excluded.updated_name, updated_device = excluded.updated_device
  where h.rev is distinct from excluded.rev or h.status is distinct from excluded.status;
  return new;
end $$;
drop trigger if exists jobs_head_sync on public.jobs;
create trigger jobs_head_sync after insert or update on public.jobs for each row execute function public.jobs_head_sync();

-- every job already in the account gets a head
insert into public.job_heads (plan_uid, job_id, rev, status, updated_at, updated_by)
  select plan_uid, id, rev, status, updated_at, updated_by from public.jobs where plan_uid is not null
  on conflict (plan_uid) do nothing;

-- save a job on top of the revision this device last had. p_base_rev null = no revision known (older planner): saved as before.
create or replace function public.save_job(p_row jsonb, p_base_rev bigint, p_device text) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare j public.jobs; uid text := p_row->>'plan_uid';
begin
  if not public.is_crp() then raise exception 'Only the CRP can save company jobs'; end if;
  if uid is null or uid = '' then raise exception 'The job has no id'; end if;
  select * into j from public.jobs where plan_uid = uid for update;
  if found then
    if p_base_rev is not null and j.rev <> p_base_rev and j.plan is distinct from (p_row->'plan') then
      return jsonb_build_object('conflict', true, 'id', j.id, 'rev', j.rev, 'plan', j.plan, 'status', j.status, 'updated_at', j.updated_at,
        'updated_device', j.updated_device, 'updated_name', coalesce((select updated_name from public.job_heads where plan_uid = uid), ''));
    end if;
    update public.jobs set op_id = p_row->>'op_id', title = coalesce(p_row->>'title', ''), status = coalesce(p_row->>'status', 'draft'),
      start_date = nullif(p_row->>'start_date', '')::date, end_date = nullif(p_row->>'end_date', '')::date, plan = coalesce(p_row->'plan', '{}'::jsonb),
      updated_by = auth.uid(), updated_at = now(), updated_device = p_device
      where id = j.id returning * into j;
  else
    insert into public.jobs (plan_uid, op_id, title, status, start_date, end_date, plan, updated_by, updated_at, updated_device)
      values (uid, p_row->>'op_id', coalesce(p_row->>'title', ''), coalesce(p_row->>'status', 'draft'), nullif(p_row->>'start_date', '')::date,
        nullif(p_row->>'end_date', '')::date, coalesce(p_row->'plan', '{}'::jsonb), auth.uid(), now(), p_device)
      returning * into j;
  end if;
  return jsonb_build_object('ok', true, 'id', j.id, 'rev', j.rev);
end $$;
revoke all on function public.save_job(jsonb, bigint, text) from public, anon;
grant execute on function public.save_job(jsonb, bigint, text) to authenticated;

-- the plan as it was sent for signing (by fingerprint)
create table if not exists public.plan_snapshots (
  plan_uid     text not null,
  fingerprint  text not null,
  plan         jsonb not null,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  primary key (plan_uid, fingerprint)
);
alter table public.plan_snapshots enable row level security;
drop policy if exists "snapshots: add own" on public.plan_snapshots;
create policy "snapshots: add own" on public.plan_snapshots for insert to authenticated with check (created_by = auth.uid());
drop policy if exists "snapshots: CRP or who sent it" on public.plan_snapshots;
create policy "snapshots: CRP or who sent it" on public.plan_snapshots for select to authenticated using (public.is_crp() or created_by = auth.uid());
revoke all on public.plan_snapshots from anon;
grant select, insert on public.plan_snapshots to authenticated;

-- listen for changes (Supabase Realtime), if this project has it
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'job_heads') then
    execute 'alter publication supabase_realtime add table public.job_heads';
  end if;
end $$;

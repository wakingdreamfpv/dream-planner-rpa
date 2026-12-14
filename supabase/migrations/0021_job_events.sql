-- ═══ Dream Planner RPA v8.6 · migration 0021_job_events.sql ═══
-- Job history: a record of what happened on each job (emails sent to crew, signatures, approvals, amendments).
-- Anyone on the job (and the CRP) can add to it and read it. Nobody can change or delete an entry.
-- Safe to run twice.

create table if not exists public.job_events (
  id          text primary key,                 -- made on the device, so the same event is never added twice
  job_id      uuid not null references public.jobs(id) on delete cascade,
  kind        text not null check (kind in ('email', 'signature', 'approval', 'amendment', 'edit', 'log', 'other')),
  text        text not null default '',
  who         text not null default '',
  by_user     uuid default auth.uid(),
  at          timestamptz not null default now(),
  meta        jsonb not null default '{}'::jsonb
);
create index if not exists job_events_job on public.job_events (job_id, at desc);
alter table public.job_events enable row level security;
drop policy if exists "job events: CRP or crew on the job read" on public.job_events;
create policy "job events: CRP or crew on the job read" on public.job_events for select to authenticated
  using (public.is_crp() or public.job_role_of(job_id) is not null);
drop policy if exists "job events: CRP or crew on the job add" on public.job_events;
create policy "job events: CRP or crew on the job add" on public.job_events for insert to authenticated
  with check (by_user = auth.uid() and (public.is_crp() or public.job_role_of(job_id) is not null));
revoke all on public.job_events from anon;
revoke update, delete on public.job_events from authenticated;
grant select, insert on public.job_events to authenticated;

-- ═══ Dream Planner RPA v7.84 · migration 0016_crew_alerts.sql ═══
-- Paste into: Supabase › SQL Editor › New query › Run. Safe to run again.
-- The "crew-alert" edge function emails the CRP when someone sets a password, does an EVLOS observer sign-off, or signs
-- on for a job as an observer. This list records what has already been emailed, so nothing is emailed twice. Only the
-- edge function (service role) uses it: nobody can read or change it from the planner.
create table if not exists public.crew_alerts (
  key         text primary key,                 -- e.g. 'signoff:<id>', 'brief:<id>', 'password:<user id>:<10-minute slot>'
  kind        text not null,
  created_at  timestamptz not null default now()
);
alter table public.crew_alerts enable row level security;
revoke all on public.crew_alerts from anon, authenticated;

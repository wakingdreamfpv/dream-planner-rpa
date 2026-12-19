-- ═══ Dream Planner RPA v8.12 · migration 0022_log_reminders.sql ═══
-- Paste into: Supabase › SQL Editor › New query › Run. Safe to run again. Builds on 0001–0021.
-- Flight log reminders: the "log-reminder" edge function emails a pilot who hasn't logged their flights 7 days after a
-- job. This list records who has been emailed for which job, so nobody is emailed twice about the same job.
-- Deploy the log-reminder function first, then run this.
create table if not exists public.log_reminders (
  job_id     uuid not null references public.jobs(id) on delete cascade,
  person_id  uuid not null references public.people(id) on delete cascade,
  sent_to    text not null default '',
  sent_at    timestamptz not null default now(),
  primary key (job_id, person_id)
);
alter table public.log_reminders enable row level security;
revoke all on public.log_reminders from anon, authenticated;   -- only the edge function uses it

-- ── Daily at 9am Brisbane time (23:00 UTC). Needs pg_cron and pg_net, as for the digest and job packs.
do $$ begin
  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
  exception when others then raise notice 'pg_cron / pg_net not available: schedule log-reminder daily from Integrations › Cron instead'; return;
  end;
  begin
    perform cron.unschedule('wd-log-reminder');
  exception when others then null;
  end;
  perform cron.schedule('wd-log-reminder', '0 23 * * *',
    $cron$ select net.http_post(url := 'https://jirvugtgclgdbysrfjsc.supabase.co/functions/v1/log-reminder',
             headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"mode":"cron"}'::jsonb) $cron$);
exception when others then raise notice 'Could not schedule log-reminder: %', sqlerrm;
end $$;

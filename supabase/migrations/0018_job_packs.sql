-- ═══ Dream Planner RPA v7.86 · migration 0018_job_packs.sql ═══
-- Paste into: Supabase › SQL Editor › New query › Run. Safe to run again. Builds on 0001–0017.
-- Crew job pack: when the CRP saves an approved plan to the cloud, the planner makes the PDF (WHS inspector view) and
-- keeps it here. The "job-pack" edge function emails it, with a short summary of the job, to everyone on the job at
-- 9am (Brisbane time) the day before. A job approved after that goes 12 hours before it starts (or straight away if
-- that has passed). If the plan is amended and re-approved after the email went, the new version goes out as an update.
create table if not exists public.job_packs (
  job_id        uuid primary key references public.jobs(id) on delete cascade,
  pdf_path      text,
  approved_key  text not null,          -- the approval it was made for (approvedAt); a new approval = a new pack
  ready_at      timestamptz not null default now(),
  sent_key      text,                   -- the approval last emailed
  sent_at       timestamptz,
  sent_to       jsonb
);
alter table public.job_packs enable row level security;
drop policy if exists "job packs: CRP reads" on public.job_packs;
create policy "job packs: CRP reads" on public.job_packs for select to authenticated using (public.is_crp());
revoke all on public.job_packs from anon, authenticated;
grant select on public.job_packs to authenticated;

-- the CRP's planner records the pack after saving an approved plan (the PDF must be in the CRP's own folder)
create or replace function public.set_job_pack(p_job_id uuid, p_path text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_crp() then raise exception 'Only the CRP can do this'; end if;
  if coalesce(p_key, '') = '' then raise exception 'No approval'; end if;
  if p_path is not null and p_path not like auth.uid()::text || '/%' then raise exception 'Not your file'; end if;
  insert into public.job_packs (job_id, pdf_path, approved_key, ready_at) values (p_job_id, p_path, p_key, now())
  on conflict (job_id) do update set pdf_path = excluded.pdf_path,
    ready_at = case when public.job_packs.approved_key = excluded.approved_key then public.job_packs.ready_at else now() end,
    approved_key = excluded.approved_key;
end $$;
revoke execute on function public.set_job_pack(uuid, text, text) from public, anon;
grant execute on function public.set_job_pack(uuid, text, text) to authenticated;

-- ── Hourly check (at 5 past) by the job-pack function. Needs pg_cron and pg_net, as for the digest.
do $$ begin
  begin
    create extension if not exists pg_cron;
    create extension if not exists pg_net;
  exception when others then raise notice 'pg_cron / pg_net not available: schedule job-pack hourly from Integrations › Cron instead'; return;
  end;
  begin
    perform cron.unschedule('wd-job-pack');
  exception when others then null;
  end;
  perform cron.schedule('wd-job-pack', '5 * * * *',
    $cron$ select net.http_post(url := 'https://jirvugtgclgdbysrfjsc.supabase.co/functions/v1/job-pack',
             headers := '{"Content-Type":"application/json"}'::jsonb, body := '{"mode":"cron"}'::jsonb) $cron$);
exception when others then raise notice 'Could not schedule job-pack: %', sqlerrm;
end $$;

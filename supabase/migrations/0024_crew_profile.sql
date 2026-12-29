-- ═══ Dream Planner RPA v8.25 · migration 0024_crew_profile.sql ═══
-- Paste into: Supabase › SQL Editor › New query › Run. Safe to run again. Builds on 0001–0023.
-- Crew profiles: (1) sign-offs the CRP has asked a crew member to do (e.g. a pilot going for OONP), (2) a list of the
-- emails sent to them from their profile, and (3) one history per person, put together from what is already recorded
-- (invites, sign requests, reminders, job packs, digests, job history, signatures, sign-offs and flight logs).

-- ── 1. Sign-offs asked for ───────────────────────────────────────────────────────────────────────
create table if not exists public.training_requests (
  id                uuid primary key default gen_random_uuid(),
  person_id         uuid not null references public.people(id) on delete cascade,
  items             text[] not null,               -- 'evlos', 'oonp', 'night', 'induction', 'type:DJI Avata 2'
  note              text,
  requested_by      uuid default auth.uid() references auth.users(id) on delete set null,
  requested_by_name text,
  created_at        timestamptz not null default now(),
  emailed_at        timestamptz,
  cancelled_at      timestamptz
);
create index if not exists training_requests_person on public.training_requests (person_id, created_at desc);
alter table public.training_requests enable row level security;
drop policy if exists "training: own or CRP reads" on public.training_requests;
create policy "training: own or CRP reads" on public.training_requests for select to authenticated
  using (public.is_crp() or person_id = public.my_person_id());
revoke all on public.training_requests from anon, authenticated;
grant select on public.training_requests to authenticated;   -- written only by the functions below

create or replace function public.create_training_request(p_person uuid, p_items text[], p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_items text[]; pe public.people;
begin
  if not public.is_crp() then raise exception 'Only the CRP can ask for a sign-off'; end if;
  select * into pe from public.people where id = p_person;
  if pe.id is null then raise exception 'Crew record not found'; end if;
  if pe.user_id is null then raise exception '% has no login yet. Invite them first.', pe.full_name; end if;
  select array_agg(distinct x) into v_items from unnest(p_items) x
   where x in ('induction', 'evlos', 'oonp', 'night') or (x like 'type:%' and length(x) between 6 and 120);
  if v_items is null then raise exception 'Pick at least one sign-off'; end if;
  -- one open request per person: a new one takes the place of the last
  update public.training_requests set cancelled_at = now() where person_id = p_person and cancelled_at is null;
  insert into public.training_requests (person_id, items, note, requested_by_name)
    values (p_person, v_items, left(nullif(btrim(p_note), ''), 500), (select coalesce(nullif(full_name, ''), email) from public.profiles where id = auth.uid()))
    returning training_requests.id into v_id;
  return v_id;
end $$;

create or replace function public.cancel_training_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_crp() then raise exception 'Only the CRP can cancel this'; end if;
  update public.training_requests set cancelled_at = coalesce(cancelled_at, now()) where id = p_id;
end $$;
revoke all on function public.create_training_request(uuid, text[], text), public.cancel_training_request(uuid) from public, anon;
grant execute on function public.create_training_request(uuid, text[], text), public.cancel_training_request(uuid) to authenticated;

-- ── 2. Emails sent to someone from their profile (password reset, sign-in link, training link…). Added to, never changed. ──
create table if not exists public.crew_events (
  id         uuid primary key default gen_random_uuid(),
  person_id  uuid not null references public.people(id) on delete cascade,
  kind       text not null default 'email' check (kind in ('email', 'note')),
  text       text not null,
  who        text not null default '',
  by_user    uuid default auth.uid(),
  at         timestamptz not null default now()
);
create index if not exists crew_events_person on public.crew_events (person_id, at desc);
alter table public.crew_events enable row level security;
drop policy if exists "crew events: CRP reads" on public.crew_events;
create policy "crew events: CRP reads" on public.crew_events for select to authenticated using (public.is_crp());
drop policy if exists "crew events: CRP adds" on public.crew_events;
create policy "crew events: CRP adds" on public.crew_events for insert to authenticated with check (public.is_crp() and by_user = auth.uid());
revoke all on public.crew_events from anon, authenticated;
grant select, insert on public.crew_events to authenticated;

-- ── 3. One person's history (CRP only). Reads what is already there; changes nothing. ────────────────────────────────
create or replace function public.crew_history(p_person uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pe public.people; ids uuid[]; em text; nm text; uj jsonb; inv public.invites; items jsonb;
begin
  if not public.is_crp() then raise exception 'Only the CRP can see this'; end if;
  select * into pe from public.people where id = p_person;
  if pe.id is null then raise exception 'Crew record not found'; end if;
  select array_agg(id) into ids from public.people where id = p_person or merged_into = p_person;
  em := lower(coalesce(pe.email, '')); nm := lower(btrim(coalesce(pe.full_name, '')));
  if pe.user_id is not null then select to_jsonb(u) into uj from auth.users u where u.id = pe.user_id; end if;
  if em <> '' then select * into inv from public.invites where email = em; end if;

  with ev as (
    select inv.invited_at as at, 'email' as kind, 'Invited to the planner as ' || case inv.role when 'crp' then 'CRP' when 'observer' then 'EVLOS spotter' else 'pilot' end as text, null::text as job, null::uuid as job_id
      where inv.email is not null
    union all
    select r.emailed_at, 'email', 'Asked to sign as ' || case r.role when 'crp' then 'CRP' when 'rpic' then 'RPIC' else 'spotter' end, r.title, r.job_id
      from public.sign_requests r where r.emailed_at is not null and (r.person_id = any(ids) or (em <> '' and r.email = em))
    union all
    select r.signed_at, 'signature', 'Signed from the email as ' || case r.role when 'crp' then 'CRP' when 'rpic' then 'RPIC' else 'spotter' end, r.title, r.job_id
      from public.sign_requests r where r.signed_at is not null and (r.person_id = any(ids) or (em <> '' and r.email = em))
    union all
    select l.sent_at, 'email', 'Reminder to log their flights', j.title, l.job_id
      from public.log_reminders l join public.jobs j on j.id = l.job_id where l.person_id = any(ids)
    union all
    select p.sent_at, 'email', 'Job pack', j.title, p.job_id
      from public.job_packs p join public.jobs j on j.id = p.job_id
     where p.sent_at is not null and em <> '' and p.sent_to is not null and strpos(lower(p.sent_to::text), '"' || em || '"') > 0
    union all
    select n.sent_at, 'email', case when n.kind like '%digest%' then 'Compliance summary' when n.kind like '%expir%' then 'Expiry reminder' else 'Planner notification' end, null, null
      from public.notification_log n where pe.user_id is not null and n.user_id = pe.user_id
    union all
    select e.at, e.kind, e.text, null, null from public.crew_events e where e.person_id = any(ids)
    union all
    select t.emailed_at, 'email', 'Asked to get signed off for ' || (select string_agg(case when x like 'type:%' then substr(x, 6) when x = 'induction' then 'induction' when x = 'night' then 'night' else upper(x) end, ', ') from unnest(t.items) x), null, null
      from public.training_requests t where t.emailed_at is not null and t.person_id = any(ids)
    union all
    -- the job's own history: entries that name them (emails), or that they did (signatures). Skips what is already listed above.
    select e.at, e.kind, e.text, j.title, e.job_id
      from public.job_events e join public.jobs j on j.id = e.job_id
     where e.id not like 'log-reminder:%'
       and ((e.kind = 'email' and ((em <> '' and strpos(lower(e.text), em) > 0) or (strpos(nm, ' ') > 0 and strpos(lower(e.text), nm) > 0)))
         or (e.kind = 'signature' and strpos(nm, ' ') > 0 and (lower(btrim(e.who)) = nm or strpos(lower(e.text), nm) > 0)))
       and not exists (select 1 from public.sign_requests r where r.job_id = e.job_id and (r.person_id = any(ids) or (em <> '' and r.email = em))
             and abs(extract(epoch from (case when e.kind = 'email' then r.emailed_at else r.signed_at end) - e.at)) < 600)
    union all
    select s.signed_at, 'signature', case s.kind when 'brief' then 'Signed on to the job (briefed, fit for duty)' else 'Signed the post-flight check' end, j.title, s.job_id
      from public.job_signatures s join public.jobs j on j.id = s.job_id
     where s.person_id = any(ids) and s.via is distinct from 'email'
    union all
    select s.person_signed_at, 'signature', case s.type when 'evlos_observer' then 'Signed their EVLOS spotter training' else 'Signed their pilot induction' end, null, null
      from public.signoff_records s where s.person_signed_at is not null and s.supersedes is null and s.person_id = any(ids)
    union all
    select s.crp_signed_at, 'signoff', case when s.status = 'certified' then 'You certified their ' else 'You recorded not yet competent: ' end || case s.type when 'evlos_observer' then 'EVLOS spotter training' else 'pilot sign-off' end, null, null
      from public.signoff_records s where s.crp_signed_at is not null and s.supersedes is null and s.person_id = any(ids)
    union all
    select min(f.created_at), 'log', 'Sent flight log (' || count(*) || case when count(*) = 1 then ' flight)' else ' flights)' end, j.title, f.job_id
      from public.job_flights f join public.jobs j on j.id = f.job_id
     where f.person_id = any(ids) and coalesce(f.flight->>'kind', '') = '' group by f.job_id, j.title
    union all
    select f.created_at, case f.flight->>'kind' when 'rpic_signature' then 'signature' else 'log' end,
           case f.flight->>'kind' when 'rpic_signature' then 'Signed as RPIC (own login)' else 'Marked their flight log finished' end, j.title, f.job_id
      from public.job_flights f join public.jobs j on j.id = f.job_id
     where f.person_id = any(ids) and f.flight->>'kind' in ('rpic_signature', 'log_complete')
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', at, 'kind', kind, 'text', text, 'job', job, 'job_id', job_id) order by at desc), '[]'::jsonb)
    into items from (select * from ev where at is not null order by at desc limit 400) z;

  return jsonb_build_object('items', items,
    'login', jsonb_build_object('invited_at', inv.invited_at, 'created_at', uj->>'created_at', 'last_sign_in_at', uj->>'last_sign_in_at', 'record_at', pe.created_at));
end $$;
revoke all on function public.crew_history(uuid) from public, anon;
grant execute on function public.crew_history(uuid) to authenticated;

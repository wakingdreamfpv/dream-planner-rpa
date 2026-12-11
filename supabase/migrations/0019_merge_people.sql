-- ═══ Dream Planner RPA v8.2 · migration 0019_merge_people.sql ═══
-- Merge a duplicate crew record into the person to keep (e.g. "Samuel David Perez" into "Samuel Perez").
-- The duplicate must not have its own login. Their jobs, currency checks, hours, flight counts, experience, access
-- and crew-logged flights move to the kept person. Signed sign-off records, locked copies and signatures are NOT changed:
-- they stay on the old record, which is switched off and marked as merged into the kept person.
-- Safe to run twice.

alter table public.people add column if not exists merged_into uuid references public.people(id) on delete set null;

create or replace function public.merge_people(p_keep uuid, p_drop uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.people; d public.people; n_jobs int := 0; n_certs int := 0;
begin
  if not public.is_crp() then raise exception 'Only the CRP can merge crew records'; end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then raise exception 'Pick two different people'; end if;
  select * into k from public.people where id = p_keep;
  select * into d from public.people where id = p_drop;
  if k.id is null or d.id is null then raise exception 'Crew record not found'; end if;
  if d.user_id is not null then raise exception '% has their own login, so merge the other way round', d.full_name; end if;
  if d.role = 'crp' then raise exception 'The CRP record can''t be merged away'; end if;
  if k.merged_into is not null then raise exception '% was already merged into someone else', k.full_name; end if;

  -- jobs they're on
  insert into public.job_crew (job_id, person_id, job_role, added_at)
    select job_id, p_keep, job_role, added_at from public.job_crew where person_id = p_drop
    on conflict (job_id, person_id) do nothing;
  get diagnostics n_jobs = row_count;
  delete from public.job_crew where person_id = p_drop;
  -- currency checks, flight counts, experience, hours, access, flights they logged
  update public.certifications set person_id = p_keep where person_id = p_drop;
  get diagnostics n_certs = row_count;
  insert into public.flight_counts (person_id, competency, flight_date, job_id, flight_ref, created_at)
    select p_keep, competency, flight_date, job_id, flight_ref, created_at from public.flight_counts where person_id = p_drop
    on conflict do nothing;
  delete from public.flight_counts where person_id = p_drop;
  insert into public.experience (person_id, rpa_type, hours, updated_at)
    select p_keep, rpa_type, hours, updated_at from public.experience where person_id = p_drop
    on conflict (person_id, rpa_type) do update set hours = greatest(public.experience.hours, excluded.hours);
  delete from public.experience where person_id = p_drop;
  delete from public.pilot_hours where person_id = p_drop;   -- worked out again from the flight records under the kept name
  insert into public.access_grants (person_id, area, status, note, requested_at, decided_at, decided_by)
    select p_keep, area, status, note, requested_at, decided_at, decided_by from public.access_grants where person_id = p_drop
    on conflict (person_id, area) do nothing;
  delete from public.access_grants where person_id = p_drop;
  update public.job_flights set person_id = p_keep where person_id = p_drop;

  -- details the kept record doesn't have yet
  update public.people set
    phone = coalesce(nullif(k.phone, ''), d.phone), arn = coalesce(nullif(k.arn, ''), d.arn), repl_no = coalesce(nullif(k.repl_no, ''), d.repl_no),
    address = coalesce(nullif(k.address, ''), d.address), nok_name = coalesce(nullif(k.nok_name, ''), d.nok_name),
    nok_relationship = coalesce(nullif(k.nok_relationship, ''), d.nok_relationship), nok_phone = coalesce(nullif(k.nok_phone, ''), d.nok_phone),
    total_hours = greatest(coalesce(k.total_hours, 0), coalesce(d.total_hours, 0)),
    date_last_engaged = greatest(k.date_last_engaged, d.date_last_engaged)
  where id = p_keep;
  update public.people set active = false, merged_into = p_keep,
    notes = trim(coalesce(notes, '') || ' Merged into ' || k.full_name || ' on ' || to_char(now() at time zone 'Australia/Brisbane', 'DD Mon YYYY') || '.')
  where id = p_drop;
  return jsonb_build_object('ok', true, 'jobs', n_jobs, 'checks', n_certs, 'keep', k.full_name, 'drop', d.full_name);
end $$;
revoke all on function public.merge_people(uuid, uuid) from public, anon;
grant execute on function public.merge_people(uuid, uuid) to authenticated;

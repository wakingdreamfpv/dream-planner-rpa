-- ═══ Dream Planner RPA v8.15 · migration 0023_slim_audit_log.sql ═══
-- Paste into: Supabase › SQL Editor › New query › Run. Safe to run again. Builds on 0001–0022.
-- Keeps the audit log small. Before this, every save of a job copied the whole plan into audit_log twice (before and
-- after). Live sync saves often, so audit_log grew past 1 GB and the free project went read-only (sign-in broke).
-- Now job audit rows keep everything except the plan: who, when, status, title, dates, revision. Locked and signed
-- plans are still kept whole (record_versions, plan_snapshots). Harmless if the emergency fix was already run by hand.
-- audit_log is not record_versions: locked records and kept copies are not touched here.

-- 1. From now on: job audit rows leave out the plan
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare b jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
        a jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
        rid text := coalesce(a->>'id', b->>'id', concat_ws('/', coalesce(a,b)->>'job_id', coalesce(a,b)->>'person_id'));
begin
  if tg_op = 'UPDATE' and b - 'updated_at' = a - 'updated_at' then return new; end if;   -- nothing really changed
  if tg_table_name = 'jobs' then b := b - 'plan'; a := a - 'plan'; end if;              -- the plan is too big to copy on every save
  insert into public.audit_log (actor, table_name, row_id, action, before, after)
  values (auth.uid(), tg_table_name, rid, tg_op, b, a);
  return coalesce(new, old);
end $$;

-- 2. Rows already there: take the plan out of old job audit rows (nothing to do if already slim)
update public.audit_log
   set before = before - 'plan', after = after - 'plan'
 where table_name = 'jobs' and (before ? 'plan' or after ? 'plan');

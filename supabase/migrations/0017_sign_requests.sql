-- ═══ Dream Planner RPA v7.85 · migration 0017_sign_requests.sql ═══
-- Paste into: Supabase › SQL Editor › New query › Run. Safe to run again. Builds on 0001–0016.
-- Email signing. The CRP or a pilot emails the plan (PDF attached) to the CRP, the RPIC or an observer. The email link
-- opens a page with the plan summary (and what changed, if they signed before) and one "Accept and sign" button.
-- No login: the link itself is the key. Only its hash is kept, it works once, for 7 days, and only for the plan version
-- it was sent for (the planner checks the version before it adds the signature).
-- A CRP signature can only be asked of an active CRP account's email address. An observer signing on needs a current
-- EVLOS observer sign-off, exactly as on the observer job link.

create table if not exists public.sign_requests (
  id            uuid primary key default gen_random_uuid(),
  token_hash    text not null unique,
  plan_uid      text not null,                  -- the planner's job uid (works for jobs not in the cloud too)
  job_id        uuid references public.jobs(id) on delete set null,
  role          text not null check (role in ('crp', 'rpic', 'observer')),
  name          text not null,
  email         text not null,
  person_id     uuid references public.people(id) on delete set null,
  fingerprint   text not null,                  -- the plan version they're asked to sign
  title         text,
  summary       jsonb not null default '[]'::jsonb,  -- [[label, value], …] shown on the sign page and in the email
  changes       jsonb not null default '[]'::jsonb,  -- what changed since they last signed (re-sign requests)
  note          text,
  declaration   text,                           -- what they agree to by signing
  pdf_path      text,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_by_name text,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '7 days',
  emailed_at    timestamptz,
  opened_at     timestamptz,
  signed_at     timestamptz,
  signature     jsonb,
  signed_emailed_at timestamptz,
  revoked       boolean not null default false
);
alter table public.sign_requests add column if not exists declaration text;
create index if not exists sign_requests_uid on public.sign_requests (plan_uid);
alter table public.sign_requests enable row level security;
drop policy if exists "sign requests: sender or CRP reads" on public.sign_requests;
create policy "sign requests: sender or CRP reads" on public.sign_requests for select to authenticated using (created_by = auth.uid() or public.is_crp());
revoke all on public.sign_requests from anon, authenticated;
grant select on public.sign_requests to authenticated;

-- the PDF that goes with the email (private; the edge function attaches it). Each sender has their own folder.
insert into storage.buckets (id, name, public) values ('plan-pdfs', 'plan-pdfs', false) on conflict (id) do nothing;
drop policy if exists "plan-pdfs: own folder or CRP reads" on storage.objects;
create policy "plan-pdfs: own folder or CRP reads" on storage.objects for select to authenticated
  using (bucket_id = 'plan-pdfs' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_crp()));
drop policy if exists "plan-pdfs: upload to own folder" on storage.objects;
create policy "plan-pdfs: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'plan-pdfs' and (storage.foldername(name))[1] = auth.uid()::text);

-- make a request (signed-in CRP or crew). The token is returned once; only its hash is kept.
create or replace function public.create_sign_request(p_plan_uid text, p_role text, p_name text, p_email text, p_fingerprint text,
  p_title text, p_summary jsonb, p_changes jsonb, p_note text, p_pdf_path text, p_declaration text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); e text := lower(btrim(coalesce(p_email, '')));
  me public.profiles; jid uuid; pid uuid; rid uuid; n int;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or not me.active then raise exception 'Sign in first'; end if;
  if p_role not in ('crp', 'rpic', 'observer') then raise exception 'Unknown role'; end if;
  if coalesce(btrim(p_plan_uid), '') = '' or coalesce(btrim(p_fingerprint), '') = '' then raise exception 'Save the job first'; end if;
  select id into jid from public.jobs where plan_uid = p_plan_uid limit 1;
  -- crew can only send plans for jobs they're on (or their own plans that aren't company jobs)
  if not public.is_crp() and jid is not null and public.job_role_of(jid) is null then raise exception 'You are not on this job'; end if;
  if p_role = 'crp' then
    if e = '' then select lower(email) into e from public.profiles where role = 'crp' and active order by created_at limit 1; end if;
    if not exists (select 1 from public.profiles where lower(email) = e and role = 'crp' and active) then raise exception 'That email is not a CRP login'; end if;
  end if;
  if e !~ '^\S+@\S+\.\S+$' then raise exception 'Enter a valid email for %', coalesce(nullif(btrim(p_name), ''), 'them'); end if;
  if p_role = 'observer' and jid is null then raise exception 'Observers sign on to company jobs only: save the job to the cloud first'; end if;
  select count(*) into n from public.sign_requests where created_by = auth.uid() and created_at > now() - interval '1 hour';
  if n >= 40 then raise exception 'Too many sign requests in the last hour. Try again later.'; end if;
  select id into pid from public.people where email = e limit 1;
  if pid is null and p_role = 'observer' then pid := public.observer_lookup(p_name, null); end if;
  -- an earlier request to the same person for the same job and role stops working
  update public.sign_requests set revoked = true where plan_uid = p_plan_uid and role = p_role and email = e and signed_at is null and not revoked;
  insert into public.sign_requests (token_hash, plan_uid, job_id, role, name, email, person_id, fingerprint, title, summary, changes, note, declaration, pdf_path, created_by_name)
    values (public.wd_hash(t), p_plan_uid, jid, p_role, left(coalesce(nullif(btrim(p_name), ''), e), 120), e, pid, p_fingerprint, left(p_title, 200),
            coalesce(p_summary, '[]'::jsonb), coalesce(p_changes, '[]'::jsonb), left(p_note, 1000),
            case when p_role = 'observer' then 'I have been briefed for this job, I am fit for duty, and I will follow the Remote Pilot''s lawful directions.' else left(p_declaration, 2000) end,
            case when p_pdf_path like auth.uid()::text || '/%' then p_pdf_path else null end, coalesce(me.full_name, me.email))
    returning id into rid;
  return jsonb_build_object('id', rid, 'token', t);
end $$;

-- the sign page (no login)
create or replace function public.sign_request_open(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.sign_requests; co jsonb; cur jsonb;
begin
  select * into r from public.sign_requests where token_hash = public.wd_hash(p_token);
  if r.id is null then return jsonb_build_object('error', 'This link is not valid.'); end if;
  select data into co from public.shared_data where area = 'company';
  if r.role = 'observer' and r.person_id is not null then cur := public.observer_current(r.person_id); end if;
  if r.opened_at is null and r.signed_at is null then update public.sign_requests set opened_at = now() where id = r.id; end if;
  return jsonb_build_object('role', r.role, 'name', r.name, 'title', r.title, 'summary', r.summary, 'changes', r.changes, 'note', r.note, 'declaration', r.declaration,
    'from', r.created_by_name, 'company', coalesce(co->>'name', ''), 'pdf', r.pdf_path is not null,
    'signed_at', r.signed_at, 'expired', r.expires_at < now(), 'revoked', r.revoked,
    'observer_current', case when r.role = 'observer' then coalesce((cur->>'current')::boolean, false) end);
end $$;

-- one button: accept and sign (no login)
create or replace function public.sign_request_sign(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.sign_requests; sig jsonb;
begin
  select * into r from public.sign_requests where token_hash = public.wd_hash(p_token) for update;
  if r.id is null then raise exception 'This link is not valid.'; end if;
  if r.signed_at is not null then return jsonb_build_object('ok', true, 'already', true, 'signed_at', r.signed_at); end if;
  if r.revoked then raise exception 'A newer version of this plan was sent to you. Use the link in the latest email.'; end if;
  if r.expires_at < now() then raise exception 'This link has expired. Ask for the plan to be sent again.'; end if;
  sig := jsonb_build_object('method', 'email', 'typed', r.name, 'name', r.name, 'email', r.email, 'at', now(), 'fingerprint', r.fingerprint, 'declaration', r.declaration);
  if r.role = 'observer' then
    if r.person_id is null or not coalesce((public.observer_current(r.person_id)->>'current')::boolean, false) then
      raise exception 'You need a current EVLOS observer sign-off first. Ask the CRP for the observer link.'; end if;
    delete from public.job_signatures where job_id = r.job_id and person_id = r.person_id and kind = 'brief';
    insert into public.job_signatures (job_id, person_id, name, role, kind, declaration, signature, via)
      values (r.job_id, r.person_id, (select full_name from public.people where id = r.person_id), 'observer', 'brief',
              'I have been briefed for this job, I am fit for duty, and I will follow the Remote Pilot''s lawful directions.',
              jsonb_build_object('typed', r.name, 'method', 'email'), 'email');
  end if;
  update public.sign_requests set signed_at = now(), signature = sig where id = r.id;
  return jsonb_build_object('ok', true, 'signed_at', now());
end $$;

-- the planner marks a signature as added to the plan (sender or CRP), so it isn't offered again
alter table public.sign_requests add column if not exists applied_at timestamptz;
create or replace function public.sign_request_applied(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.sign_requests set applied_at = coalesce(applied_at, now()) where id = p_id and (created_by = auth.uid() or public.is_crp())
$$;

revoke execute on function public.create_sign_request(text, text, text, text, text, text, jsonb, jsonb, text, text, text) from public, anon;
grant execute on function public.create_sign_request(text, text, text, text, text, text, jsonb, jsonb, text, text, text) to authenticated;
grant execute on function public.sign_request_open(text), public.sign_request_sign(text) to anon, authenticated;
revoke execute on function public.sign_request_applied(uuid) from public, anon;
grant execute on function public.sign_request_applied(uuid) to authenticated;

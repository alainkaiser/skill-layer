create schema skill_layer_private;
create function skill_layer_private.request_user_id() returns uuid
language sql stable set search_path = pg_catalog as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;
revoke all on function skill_layer_private.request_user_id() from public, anon, authenticated, service_role;
grant usage on schema skill_layer_private to skill_layer_writer;
grant execute on function skill_layer_private.request_user_id() to skill_layer_writer;

alter policy library_writer_read on public.libraries
  using (owner_id = skill_layer_private.request_user_id());
alter policy library_writer_insert on public.libraries
  with check (owner_id = skill_layer_private.request_user_id());
alter policy library_writer_update on public.libraries
  using (owner_id = skill_layer_private.request_user_id())
  with check (owner_id = skill_layer_private.request_user_id());

grant create on schema public to skill_layer_writer;
grant skill_layer_writer to postgres with inherit false, set true;
set local role skill_layer_writer;
create or replace function public.save_library(p_expected_owner uuid, p_expected_revision bigint, p_document jsonb, p_noop boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare actor uuid := skill_layer_private.request_user_id(); current_document jsonb; updated jsonb;
begin
  if actor is null or actor is distinct from p_expected_owner then
    raise exception 'Account changed. Sign in again.' using errcode = '42501';
  end if;
  if p_expected_revision is null or p_expected_revision < 0 or p_expected_revision > 9007199254740991
    or p_noop is null or not public.library_valid_document(p_document)
    or (p_document->>'revision')::numeric <> p_expected_revision then
    raise exception 'Invalid library document.' using errcode = '22023';
  end if;
  insert into public.libraries(owner_id, document)
    values (actor, '{"version":1,"revision":0,"skills":[],"collections":[]}'::jsonb)
    on conflict (owner_id) do nothing;
  select document into strict current_document from public.libraries where owner_id = actor for update;
  if (current_document->>'revision')::numeric <> p_expected_revision then
    raise exception 'Library changed in another session. Reload before trying again.' using errcode = 'P0001';
  end if;
  if p_noop then
    if current_document <> p_document then raise exception 'Invalid no-op.' using errcode = '22023'; end if;
    return current_document;
  end if;
  if p_expected_revision = 9007199254740991 then
    raise exception 'Library revision limit reached.' using errcode = 'P0001';
  end if;
  updated := jsonb_set(p_document, '{revision}', to_jsonb(p_expected_revision + 1));
  if not public.library_valid_document(updated) then
    raise exception 'Library exceeds the size limit.' using errcode = '22023';
  end if;
  update public.libraries set document = updated where owner_id = actor;
  return updated;
end $$;
reset role;
revoke create on schema public from skill_layer_writer;
revoke skill_layer_writer from postgres granted by postgres;

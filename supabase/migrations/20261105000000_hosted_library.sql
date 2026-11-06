-- Library validation is repeated here because authenticated clients can call the RPC directly.
create role skill_layer_writer nologin noinherit nobypassrls;
grant usage on schema public, auth to skill_layer_writer;
do $$ begin
  if not has_function_privilege('skill_layer_writer', 'auth.uid()', 'execute') then
    raise exception 'skill_layer_writer requires execute on auth.uid()';
  end if;
end $$;

create table public.libraries (
  owner_id uuid primary key references auth.users(id),
  document jsonb not null
);
alter table public.libraries enable row level security;
revoke all on public.libraries from public, anon, authenticated;
grant select on public.libraries to authenticated;
grant select, insert, update on public.libraries to skill_layer_writer;
create policy library_read_own on public.libraries for select to authenticated
  using (owner_id = auth.uid());
create policy library_writer_read on public.libraries for select to skill_layer_writer
  using (owner_id = auth.uid());
create policy library_writer_insert on public.libraries for insert to skill_layer_writer
  with check (owner_id = auth.uid());
create policy library_writer_update on public.libraries for update to skill_layer_writer
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- PostgreSQL stores Unicode scalar values. JavaScript counts UTF-16 code units.
create function public.library_valid_text(v jsonb, max_units integer, empty_ok boolean, identifier boolean)
returns boolean language plpgsql immutable set search_path = pg_catalog as $$
declare
  s text; c integer; units integer := 0; first_cp integer; last_cp integer;
  nonspace boolean := false; i integer;
begin
  if jsonb_typeof(v) is distinct from 'string' then return false; end if;
  s := v #>> '{}';
  for i in 1..char_length(s) loop
    c := ascii(substr(s, i, 1));
    if i = 1 then first_cp := c; end if;
    last_cp := c;
    units := units + case when c > 65535 then 2 else 1 end;
    if (c between 0 and 31 or c between 127 and 159 or c = 173
      or c between 1536 and 1541 or c in (1564,1757,1807,2274,6158,65279,69821,69837,917505)
      or c between 2192 and 2193 or c between 8203 and 8207
      or c between 8234 and 8238 or c between 8288 and 8292
      or c between 8294 and 8303 or c between 65529 and 65531
      or c between 78896 and 78911 or c between 113824 and 113827
      or c between 119155 and 119162 or c between 917536 and 917631)
      and (identifier or c not in (9,10,13)) then return false; end if;
    if not (c in (9,10,11,12,13,32,160,5760,8232,8233,8239,8287,12288,65279)
      or c between 8192 and 8202) then nonspace := true; end if;
  end loop;
  if units > max_units or (not empty_ok and not nonspace) then return false; end if;
  if identifier and (first_cp in (9,10,11,12,13,32,160,5760,8232,8233,8239,8287,12288,65279)
      or first_cp between 8192 and 8202
      or last_cp in (9,10,11,12,13,32,160,5760,8232,8233,8239,8287,12288,65279)
      or last_cp between 8192 and 8202) then return false; end if;
  return true;
end $$;

-- Compact JSON byte count matches the existing JSON.stringify(document) plus newline limit.
create function public.library_compact_json(v jsonb) returns text
language plpgsql immutable set search_path = pg_catalog as $$
declare result text;
begin
  case jsonb_typeof(v)
    when 'object' then
      select '{' || coalesce(string_agg(to_jsonb(key)::text || ':' || public.library_compact_json(value), ','), '') || '}'
        into result from jsonb_each(v);
    when 'array' then
      select '[' || coalesce(string_agg(public.library_compact_json(value), ',' order by ord), '') || ']'
        into result from jsonb_array_elements(v) with ordinality as items(value, ord);
    else result := v::text;
  end case;
  return result;
end $$;

create function public.library_valid_document(v jsonb) returns boolean
language plpgsql immutable set search_path = pg_catalog as $$
declare item jsonb; member jsonb; collection_ids text[] := '{}'; skill_ids text[] := '{}'; members text[]; id text;
begin
  if jsonb_typeof(v) is distinct from 'object'
    or (select count(*) from jsonb_object_keys(v)) <> 4
    or not (v ?& array['version','revision','skills','collections'])
    or v->'version' <> '1'::jsonb or jsonb_typeof(v->'revision') is distinct from 'number'
    or (v->>'revision')::numeric < 0 or (v->>'revision')::numeric > 9007199254740991
    or trunc((v->>'revision')::numeric) <> (v->>'revision')::numeric
    or jsonb_typeof(v->'skills') is distinct from 'array'
    or jsonb_typeof(v->'collections') is distinct from 'array' then return false; end if;
  if jsonb_array_length(v->'skills') > 1000 or jsonb_array_length(v->'collections') > 1000
    or octet_length(public.library_compact_json(jsonb_set(jsonb_set(v, '{version}', '1'::jsonb), '{revision}', to_jsonb((v->>'revision')::bigint)))) + 1 > 1048576 then return false; end if;
  for item in select value from jsonb_array_elements(v->'collections') loop
    if jsonb_typeof(item) is distinct from 'object'
      or (select count(*) from jsonb_object_keys(item)) <> 2
      or not (item ?& array['id','name'])
      or not public.library_valid_text(item->'id', 200, false, true)
      or not public.library_valid_text(item->'name', 200, false, false) then return false; end if;
    id := item->>'id';
    if id = any(collection_ids) then return false; end if;
    collection_ids := array_append(collection_ids, id);
  end loop;
  for item in select value from jsonb_array_elements(v->'skills') loop
    if jsonb_typeof(item) is distinct from 'object'
      or (select count(*) from jsonb_object_keys(item)) <> 6
      or not (item ?& array['id','name','title','description','source','collections'])
      or not public.library_valid_text(item->'id', 200, false, true)
      or not public.library_valid_text(item->'name', 256, false, true)
      or left(item->>'name', 1) = '-' or item->>'name' = '*'
      or not public.library_valid_text(item->'title', 256, false, false)
      or not public.library_valid_text(item->'description', 8192, true, false)
      or not public.library_valid_text(item->'source', 4096, false, true)
      or jsonb_typeof(item->'collections') is distinct from 'array' then return false; end if;
    id := item->>'id';
    if id = any(skill_ids) or jsonb_array_length(item->'collections') > 1000 then return false; end if;
    skill_ids := array_append(skill_ids, id); members := '{}';
    for member in select value from jsonb_array_elements(item->'collections') loop
      if not public.library_valid_text(member, 200, false, true) then return false; end if;
      id := member #>> '{}';
      if id = any(members) or not (id = any(collection_ids)) then return false; end if;
      members := array_append(members, id);
    end loop;
  end loop;
  return true;
end $$;

create function public.save_library(p_expected_owner uuid, p_expected_revision bigint, p_document jsonb, p_noop boolean default false)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare actor uuid := auth.uid(); current_document jsonb; updated jsonb;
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

revoke all on function public.library_valid_text(jsonb, integer, boolean, boolean) from public, anon, authenticated;
revoke all on function public.library_compact_json(jsonb) from public, anon, authenticated;
revoke all on function public.library_valid_document(jsonb) from public, anon, authenticated;
grant execute on function public.library_valid_text(jsonb, integer, boolean, boolean) to skill_layer_writer;
grant execute on function public.library_compact_json(jsonb) to skill_layer_writer;
grant execute on function public.library_valid_document(jsonb) to skill_layer_writer;
revoke all on function public.save_library(uuid, bigint, jsonb, boolean) from public, anon;
grant execute on function public.save_library(uuid, bigint, jsonb, boolean) to authenticated;
grant create on schema public to skill_layer_writer;
grant skill_layer_writer to postgres with inherit false, set true;
alter function public.save_library(uuid, bigint, jsonb, boolean) owner to skill_layer_writer;
revoke create on schema public from skill_layer_writer;
revoke skill_layer_writer from postgres granted by postgres;

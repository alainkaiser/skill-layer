-- library_compact_json recurses once per nesting level, so a deeply nested document sent
-- straight to save_library could exhaust server memory. Bound size and depth first.
create or replace function public.library_valid_document(v jsonb) returns boolean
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
  if jsonb_array_length(v->'skills') > 1000 or jsonb_array_length(v->'collections') > 1000 then return false; end if;
  -- A valid document is at most 4 levels deep, and its jsonb text is at most twice its compact size.
  if octet_length(v::text) > 2097152 then return false; end if;
  if jsonb_path_exists(v, 'strict $.**{5 to last}') then return false; end if;
  if octet_length(public.library_compact_json(jsonb_set(jsonb_set(v, '{version}', '1'::jsonb), '{revision}', to_jsonb((v->>'revision')::bigint)))) + 1 > 1048576 then return false; end if;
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

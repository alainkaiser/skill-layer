-- Run as the migration owner in a disposable Supabase project. Every fixture rolls back.
begin;
create function pg_temp.assert_true(result boolean, label text) returns void language plpgsql as $$
begin if result is distinct from true then raise exception 'Assertion failed: %', label; end if; end $$;

select pg_temp.assert_true(public.library_valid_document('{"version":1,"revision":0,"skills":[],"collections":[]}'::jsonb), 'empty document');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":0,"skills":[],"collections":[],"extra":1}'::jsonb), 'unknown field');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":"0","skills":[],"collections":[]}'::jsonb), 'revision type');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":9007199254740992,"skills":[],"collections":[]}'::jsonb), 'unsafe revision');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":0,"skills":[],"collections":[{"id":"a","name":"x"},{"id":"a","name":"y"}]}'::jsonb), 'duplicate IDs');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":0,"skills":[{"id":"a","name":"n","title":"t","description":"","source":"s","collections":["missing"]}],"collections":[]}'::jsonb), 'unknown membership');
select pg_temp.assert_true(public.library_valid_text(to_jsonb(repeat('😀',100)), 200, false, true), 'UTF-16 at limit');
select pg_temp.assert_true(not public.library_valid_text(to_jsonb(repeat('😀',101)), 200, false, true), 'UTF-16 over limit');
select pg_temp.assert_true(not public.library_valid_text(to_jsonb('a' || chr(8203)), 200, false, false), 'format control');
select pg_temp.assert_true(not public.library_valid_text(to_jsonb(' a'::text), 200, false, true), 'identifier whitespace');
select pg_temp.assert_true(public.library_valid_text(to_jsonb(E'a\nb'::text), 200, false, false), 'allowed text newline');
select pg_temp.assert_true(not public.library_valid_text(to_jsonb(E'a\nb'::text), 200, false, true), 'identifier newline');
select pg_temp.assert_true(not public.library_valid_document(jsonb_build_object('version',1,'revision',0,'skills',jsonb_build_array(jsonb_build_object('id','a','name','n','title','t','description',repeat('x',8192),'source','s','collections','[]'::jsonb)),'collections', (select jsonb_agg(jsonb_build_object('id',i::text,'name',repeat('a',200))) from generate_series(1,1001) i))), 'entry limit');
set local statement_timeout = '1s';
select pg_temp.assert_true(not public.library_valid_document(('{"version":1,"revision":0,"skills":[],"collections":[' || repeat('[', 600) || repeat('"' || repeat('x', 1022) || '",', 1024) || '1' || repeat(']', 600) || ']}')::jsonb), 'deep nesting rejected before recursion');
set local statement_timeout = 0;
select pg_temp.assert_true(public.library_valid_document('{"version":1,"revision":0,"skills":[{"id":"s","name":"n","title":"t","description":"","source":"s","collections":["c"]}],"collections":[{"id":"c","name":"C"}]}'::jsonb), 'skill in a collection');
select pg_temp.assert_true(public.library_valid_document('{"version":1,"revision":0,"skills":[{"id":"s","name":"n","title":"t","description":"","source":"s","collections":["c"]},{"id":"u","name":"m","title":"t","description":"","source":"s","collections":["c"]}],"collections":[{"id":"c","name":"C"}]}'::jsonb), 'two skills in one collection');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":0,"skills":[{"id":"s","name":"n","title":"t","description":"","source":"s","collections":["c","c"]}],"collections":[{"id":"c","name":"C"}]}'::jsonb), 'duplicate membership');
select pg_temp.assert_true(not public.library_valid_document('{"version":1,"revision":0,"skills":[{"id":"s","name":"n","title":"t","description":"","source":"s","collections":[5]}],"collections":[{"id":"5","name":"C"}]}'::jsonb), 'non-string membership');
set local statement_timeout = '3s';
select pg_temp.assert_true(public.library_valid_document(jsonb_build_object('version', 1, 'revision', 0,
  'collections', (select jsonb_agg(jsonb_build_object('id', i::text, 'name', 'C' || i)) from generate_series(0, 999) i),
  'skills', (select jsonb_agg(jsonb_build_object('id', 's' || j, 'name', 'skill-' || j, 'title', 'S' || j, 'description', '', 'source', 'o/r/s' || j,
    'collections', (select jsonb_agg(to_jsonb(i::text)) from generate_series(0, 999) i))) from generate_series(1, 170) j))), '1 MiB library with 170,000 memberships');
set local statement_timeout = 0;

select pg_temp.assert_true(not has_function_privilege('anon', 'public.save_library(uuid,bigint,jsonb,boolean)', 'execute'), 'anonymous RPC execution denied');
select pg_temp.assert_true(has_function_privilege('authenticated', 'public.save_library(uuid,bigint,jsonb,boolean)', 'execute'), 'authenticated RPC execution allowed');
select pg_temp.assert_true(not has_schema_privilege('skill_layer_writer', 'auth', 'usage'), 'writer needs no managed Auth schema access');
select pg_temp.assert_true(not has_function_privilege('authenticated', 'skill_layer_private.request_user_id()', 'execute'), 'private identity helper is not an authenticated RPC');
select pg_temp.assert_true(not has_function_privilege('anon', 'skill_layer_private.request_user_id()', 'execute'), 'private identity helper is not an anonymous RPC');
select pg_temp.assert_true(not (select rolbypassrls or rolcanlogin from pg_roles where rolname = 'skill_layer_writer'), 'writer cannot log in or bypass RLS');
select pg_temp.assert_true(not pg_has_role('skill_layer_writer', 'authenticated', 'member'), 'writer does not inherit authenticated privileges');

insert into auth.users(id, aud, role, email, created_at, updated_at)
values ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','skill-layer-fixture-a@example.invalid',now(),now()),
       ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','skill-layer-fixture-b@example.invalid',now(),now());
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select pg_temp.assert_true((public.save_library('10000000-0000-4000-8000-000000000001',0,'{"version":1,"revision":0,"skills":[],"collections":[]}',false)->>'revision')::int = 1, 'first save');
select pg_temp.assert_true((public.save_library('10000000-0000-4000-8000-000000000001',1,'{"version":1,"revision":1,"skills":[],"collections":[]}',true)->>'revision')::int = 1, 'verified no-op');
do $$ begin
  begin perform public.save_library('10000000-0000-4000-8000-000000000001',0,'{"version":1,"revision":0,"skills":[],"collections":[]}',true); raise exception 'stale no-op accepted' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
  begin perform public.save_library('10000000-0000-4000-8000-000000000001',0,'{"version":1,"revision":0,"skills":[],"collections":[]}',false); raise exception 'stale write accepted' using errcode = 'XX000'; exception when sqlstate 'P0001' then null; end;
  begin perform public.save_library('10000000-0000-4000-8000-000000000001',1,'{"version":1,"revision":1,"skills":[],"collections":[{"id":"x","name":"x"}]}',true); raise exception 'invalid no-op accepted' using errcode = 'XX000'; exception when invalid_parameter_value then null; end;
  begin perform public.save_library('10000000-0000-4000-8000-000000000002',1,'{"version":1,"revision":1,"skills":[],"collections":[]}',false); raise exception 'foreign owner accepted'; exception when insufficient_privilege then null; end;
  begin update public.libraries set document = '{}'::jsonb; raise exception 'direct write accepted'; exception when insufficient_privilege then null; end;
  begin perform public.save_library('10000000-0000-4000-8000-000000000001',1,'{"version":1,"revision":1,"skills":[],"collections":[],"x":1}',false); raise exception 'invalid document accepted'; exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
select pg_temp.assert_true((select count(*) from public.libraries) = 0, 'cross-account read');
select pg_temp.assert_true((public.save_library('10000000-0000-4000-8000-000000000002',0,'{"version":1,"revision":0,"skills":[],"collections":[]}',false)->>'revision')::int = 1, 'second account');
reset role;
delete from auth.users where id = '10000000-0000-4000-8000-000000000002';
select pg_temp.assert_true(not exists (select 1 from public.libraries where owner_id = '10000000-0000-4000-8000-000000000002'), 'deleting an account removes its library');
set local role anon;
do $$ begin
  begin perform public.save_library('10000000-0000-4000-8000-000000000001',0,'{"version":1,"revision":0,"skills":[],"collections":[]}',false); raise exception 'anonymous RPC accepted'; exception when insufficient_privilege then null; end;
end $$;
rollback;

-- Wrapping the identity lookups in a subquery evaluates them once per statement
-- instead of once per row (Supabase performance advisor: auth_rls_initplan).
alter policy library_read_own on public.libraries
  using (owner_id = (select auth.uid()));
alter policy library_writer_read on public.libraries
  using (owner_id = (select skill_layer_private.request_user_id()));
alter policy library_writer_insert on public.libraries
  with check (owner_id = (select skill_layer_private.request_user_id()));
alter policy library_writer_update on public.libraries
  using (owner_id = (select skill_layer_private.request_user_id()))
  with check (owner_id = (select skill_layer_private.request_user_id()));

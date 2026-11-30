-- Deleting an Auth user also deletes that account's library, so account removal is not blocked.
alter table public.libraries
  drop constraint libraries_owner_id_fkey,
  add constraint libraries_owner_id_fkey
    foreign key (owner_id) references auth.users(id) on delete cascade;

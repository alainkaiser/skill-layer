-- substr(s, i, 1) walks the string from its start for every character, so validating a long
-- description took seconds. Split the string into characters once instead.
create or replace function public.library_valid_text(v jsonb, max_units integer, empty_ok boolean, identifier boolean)
returns boolean language plpgsql immutable set search_path = pg_catalog as $$
declare
  s text; c integer; units integer := 0; first_cp integer; last_cp integer;
  nonspace boolean := false; i integer := 0; ch text;
begin
  if jsonb_typeof(v) is distinct from 'string' then return false; end if;
  s := v #>> '{}';
  foreach ch in array string_to_array(s, null) loop
    i := i + 1;
    c := ascii(ch);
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

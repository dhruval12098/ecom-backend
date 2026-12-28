-- Rows were once copied in with their own numbers, so many number counters stayed behind the highest number in use.
-- The next new row (category, coupon, contact message ...) then failed with "duplicate key".
-- Moves each counter up to the highest number in its table. Never moves one back, changes no rows, safe to repeat.
do $$
declare r record; top bigint; now_at bigint;
begin
  for r in
    select c.relname as tab, a.attname as col, s.relname as seq
    from pg_class s
    join pg_depend d on d.objid = s.oid and d.classid = 'pg_class'::regclass and d.deptype in ('a', 'i')
    join pg_class c on c.oid = d.refobjid
    join pg_attribute a on a.attrelid = c.oid and a.attnum = d.refobjsubid
    where s.relkind = 'S' and c.relnamespace = 'public'::regnamespace
  loop
    execute format('select max(%I) from public.%I', r.col, r.tab) into top;
    execute format('select case when is_called then last_value else 0 end from public.%I', r.seq) into now_at;
    if top > now_at then perform setval(format('public.%I', r.seq)::regclass, top); end if;
  end loop;
end $$;

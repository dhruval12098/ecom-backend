-- Limits on repeated requests, and two kinds of admin login: owner and staff.
begin;

create table if not exists public.rate_limits (
  key text primary key,
  hits integer not null,
  resets_at timestamptz not null
);
create index if not exists rate_limits_resets_at_idx on public.rate_limits (resets_at);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant all on public.rate_limits to service_role;

-- Counts one request. Returns 0 when it is allowed, otherwise the seconds to wait.
create or replace function public.count_request(p_key text, p_limit integer, p_seconds integer)
returns integer language sql set search_path = public as $$
  insert into rate_limits as r (key, hits, resets_at) values (p_key, 1, now() + make_interval(secs => p_seconds))
  on conflict (key) do update set
    hits = case when r.resets_at <= now() then 1 else r.hits + 1 end,
    resets_at = case when r.resets_at <= now() then excluded.resets_at else r.resets_at end
  returning case when hits <= p_limit then 0 else greatest(1, ceil(extract(epoch from resets_at - now()))::integer) end;
$$;
revoke all on function public.count_request(text, integer, integer) from public, anon, authenticated;
grant execute on function public.count_request(text, integer, integer) to service_role;

-- Logins that exist today keep full access. New ones are staff unless the owner chooses otherwise.
alter table public.admins add column if not exists role text not null default 'owner';
alter table public.admins alter column role set default 'staff';
alter table public.admins drop constraint if exists admins_role_check;
alter table public.admins add constraint admins_role_check check (role in ('owner', 'staff'));
-- Raised when a password or role changes, which ends every older session of that login.
alter table public.admins add column if not exists session_version integer not null default 1;

create or replace function public.keep_one_owner()
returns trigger language plpgsql set search_path = public as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    -- One change at a time, so two owners cannot remove each other at the same moment.
    perform pg_advisory_xact_lock(hashtext('admins.owner'));
    if not exists (select 1 from admins where role = 'owner' and id <> old.id) then
      raise exception 'The shop needs at least one owner' using errcode = 'P0001';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function public.keep_one_owner() from public, anon, authenticated;
drop trigger if exists keep_one_owner on public.admins;
create trigger keep_one_owner before update or delete on public.admins for each row execute function public.keep_one_owner();

commit;

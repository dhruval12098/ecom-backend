-- The orders page and the dashboard read only what they show, so they stay fast with thousands of orders.
begin;

-- One page of the order list, newest first, with the number of orders that match.
create or replace function public.admin_orders(p_search text, p_status text, p_cash_only boolean, p_limit integer, p_offset integer)
returns jsonb language sql stable set search_path = public as $$
  with matching as (
    select o.*, p.status as payment_status, p.method as payment_method
    from orders o
    left join lateral (select status, method from payments where order_id = o.id order by id limit 1) p on true
    where (p_status is null or lower(o.status) = lower(p_status))
      and (not coalesce(p_cash_only, false) or lower(p.method) = 'cod' or lower(p.method) like '%cash%')
      and (p_search is null
        or strpos(lower(coalesce(o.order_number, o.id::text)), lower(p_search)) > 0
        or strpos(lower(o.customer_name), lower(p_search)) > 0)
  ), page as (
    select * from matching order by created_at desc, id desc limit greatest(p_limit, 1) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'orders', coalesce((select jsonb_agg(to_jsonb(page) order by created_at desc, id desc) from page), '[]'::jsonb))
$$;

-- The dashboard: the orders of the shown period in a few columns, and the products that brought in the most.
create or replace function public.dashboard_overview(p_since timestamptz)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object(
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', created_at, 'total_amount', total_amount,
        'customer', coalesce(customer_id::text, nullif(customer_email, ''), nullif(customer_phone, ''), customer_name)) order by created_at)
      from orders where created_at >= p_since), '[]'::jsonb),
    'best_sellers', coalesce((
      select jsonb_agg(to_jsonb(b) order by b.revenue desc, b.name) from (
        select coalesce(nullif(product_name, ''), 'Unknown') as name, sum(quantity) as sales, sum(total_price) as revenue
        from order_items group by 1 order by 3 desc, 1 limit 5) b), '[]'::jsonb))
$$;

revoke all on function public.admin_orders(text, text, boolean, integer, integer), public.dashboard_overview(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_orders(text, text, boolean, integer, integer), public.dashboard_overview(timestamptz) to service_role;

commit;

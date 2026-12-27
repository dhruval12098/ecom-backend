-- One request for the whole inventory page, and indexes for the lists that grow with every order.
begin;

-- Stock already leaves the product when an order is placed. "reserved" is what is promised in open orders but not delivered yet.
create or replace function public.stock_overview()
returns jsonb language sql stable set search_path = public as $$
  with promised as (
    select i.product_id, sum(i.quantity) as quantity
    from order_items i join orders o on o.id = i.order_id
    where o.reserved and lower(o.status) not in ('delivered', 'cancelled') and i.product_type = 'normal'
    group by i.product_id
  ), choices as (
    select product_id, jsonb_agg(jsonb_build_object('id', id, 'name', name, 'price', price, 'stock_quantity', stock_quantity) order by sort_order, id) as list
    from product_variants group by product_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'price', p.price, 'stock_quantity', p.stock_quantity, 'low_stock_level', p.low_stock_level,
    'reserved', coalesce(r.quantity, 0), 'variants', coalesce(c.list, '[]'::jsonb)) order by p.id), '[]'::jsonb)
  from products p left join promised r on r.product_id = p.id left join choices c on c.product_id = p.id
$$;
revoke all on function public.stock_overview() from public, anon, authenticated;
grant execute on function public.stock_overview() to service_role;

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_customer_id_idx on public.orders (customer_id);
create index if not exists order_items_product_id_idx on public.order_items (product_id);
create index if not exists order_status_history_order_id_idx on public.order_status_history (order_id);
create index if not exists products_subcategory_id_idx on public.products (subcategory_id);
create index if not exists special_products_category_id_idx on public.special_products (category_id);
create index if not exists support_messages_ticket_id_idx on public.support_messages (ticket_id);
create index if not exists support_tickets_user_id_idx on public.support_tickets (user_id);

commit;

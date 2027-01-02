-- Orders are never erased, the stock clean-up sees every old order, and impossible numbers are refused by the database too.
begin;

-- A finished order can be put away. It stays complete, with its payment and history, for the bookkeeping.
alter table public.orders
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by text;
drop function if exists public.delete_cod_order(bigint);

-- As before, plus: orders that were put away are only shown when asked for.
drop function if exists public.admin_orders(text, text, boolean, integer, integer);
create or replace function public.admin_orders(
  p_search text, p_status text, p_cash_only boolean, p_limit integer, p_offset integer, p_archived boolean default false
) returns jsonb language sql stable set search_path = public as $$
  with matching as (
    select o.*, p.status as payment_status, p.method as payment_method
    from orders o
    left join lateral (select status, method from payments where order_id = o.id order by id limit 1) p on true
    where (p_status is null or lower(o.status) = lower(p_status))
      and (o.archived_at is not null) = coalesce(p_archived, false)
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

-- Card orders whose payment page is closed. Searches all pending orders, however many there are.
-- In a changing order, so a few orders that the bank keeps waiting never hide the others.
create or replace function public.unpaid_card_order_ids(p_closed_before timestamptz, p_placed_before timestamptz, p_limit integer)
returns jsonb language sql volatile set search_path = public as $$
  select coalesce(jsonb_agg(due.id), '[]'::jsonb) from (select o.id from orders o join payments p on p.order_id = o.id
  where lower(o.status) = 'pending' and o.created_at <= p_placed_before
    and lower(p.status) in ('pending', 'failed', 'expired') and lower(p.method) like 'worldline%'
    and (p.checkout_expires_at is null or p.checkout_expires_at <= p_closed_before)
  group by o.id order by random() limit p_limit) due
$$;
create index if not exists orders_open_idx on public.orders (created_at) where lower(status) = 'pending';

-- Cash orders that nobody confirmed. Off (null) until the shop chooses a number of hours.
alter table public.store_settings add column if not exists cash_order_hours integer check (cash_order_hours between 1 and 720);
create or replace function public.cancel_old_cash_orders(p_limit integer default 50)
returns integer language plpgsql set search_path = public as $$
declare
  hours integer;
  item record;
  cancelled integer := 0;
begin
  select cash_order_hours into hours from store_settings where id = 1;
  if hours is null then return 0; end if;
  for item in
    select o.id from orders o
    where lower(o.status) = 'pending' and o.created_at < now() - make_interval(hours => hours)
      and exists (select 1 from payments p where p.order_id = o.id and lower(p.method) = 'cod' and lower(p.status) = 'pending')
    order by o.id limit p_limit for update skip locked
  loop
    perform set_order_status(item.id, 'Cancelled', 'This order was not confirmed in time.');
    cancelled := cancelled + 1;
  end loop;
  return cancelled;
end $$;

-- One web address belongs to one product.
create unique index if not exists products_slug_key on public.products (slug);

-- A meal category or subcategory with meals in it cannot be deleted. Its meals used to stay behind, hidden but for sale.
alter table public.special_products drop constraint special_products_category_id_fkey;
alter table public.special_products add constraint special_products_category_id_fkey
  foreign key (category_id) references public.special_categories (id) on delete restrict;
alter table public.special_products drop constraint special_products_subcategory_id_fkey;
alter table public.special_products add constraint special_products_subcategory_id_fkey
  foreign key (subcategory_id) references public.special_subcategories (id) on delete restrict;

-- "not valid": rows that are already there are not checked now, every new or changed row is.
alter table public.products add constraint products_price_check check (price >= 0) not valid;
alter table public.product_variants add constraint product_variants_price_check check (price >= 0) not valid;
alter table public.special_products add constraint special_products_price_check check (price >= 0) not valid;
alter table public.coupons add constraint coupons_value_check
  check (discount_value > 0 and (discount_type <> 'percentage' or discount_value <= 100)) not valid;
alter table public.delivery_zones add constraint delivery_zones_amounts_check
  check (coalesce(delivery_fee, 0) >= 0 and coalesce(conditional, 0) >= 0 and coalesce(min_order_amount, 0) >= 0) not valid;
alter table public.shipping_rates add constraint shipping_rates_price_check check (price >= 0) not valid;

-- As before, plus the VAT rate: a product that was deleted before the list of rates existed gets the one with its old percentage.
create or replace function public.restore_deleted_product(p_id bigint)
returns bigint language plpgsql set search_path = public as $$
declare
  kept deleted_products;
  item jsonb;
begin
  select * into kept from deleted_products where id = p_id for update;
  if not found then raise exception 'This product is no longer in the bin' using errcode = 'P0001'; end if;
  item := kept.content -> 'product';
  item := item || jsonb_build_object('vat_rate_id', (
    select id from vat_rates where id = (item ->> 'vat_rate_id')::bigint or (item ->> 'vat_rate_id' is null and not item ? 'vat_rate_id' and percentage = (item ->> 'tax_percent')::numeric)
  ));

  if kept.kind = 'special' then
    if not exists (select 1 from special_categories where id = (item ->> 'category_id')::bigint) then item := item || '{"category_id": null}'; end if;
    if not exists (select 1 from special_subcategories where id = (item ->> 'subcategory_id')::bigint) then item := item || '{"subcategory_id": null}'; end if;
    insert into special_products overriding system value select * from jsonb_populate_record(null::special_products, item);
  else
    if not exists (select 1 from subcategories where id = (item ->> 'subcategory_id')::integer) then
      raise exception 'The subcategory of this product no longer exists' using errcode = 'P0001';
    end if;
    -- The main size is filled in after the sizes are back.
    insert into products overriding system value select * from jsonb_populate_record(null::products, item || '{"main_variant_id": null}');
    insert into product_variants overriding system value select * from jsonb_populate_recordset(null::product_variants, kept.content -> 'variants');
    insert into product_images overriding system value select * from jsonb_populate_recordset(null::product_images, kept.content -> 'images');
    insert into product_reviews overriding system value
      select (jsonb_populate_record(null::product_reviews, r || case when exists (select 1 from customers c where c.id = (r ->> 'customer_id')::bigint)
        then '{}'::jsonb else '{"customer_id": null}'::jsonb end)).*
      from jsonb_array_elements(kept.content -> 'reviews') r where exists (select 1 from order_items i where i.id = (r ->> 'order_item_id')::bigint);
    insert into scheduled_pricing overriding system value select * from jsonb_populate_recordset(null::scheduled_pricing, kept.content -> 'prices');
    update products set main_variant_id = (item ->> 'main_variant_id')::bigint where id = (item ->> 'id')::integer and item ->> 'main_variant_id' is not null;
  end if;
  delete from deleted_products where id = p_id;
  return (item ->> 'id')::bigint;
exception when unique_violation then
  raise exception 'There is already a product with this name in the same place' using errcode = 'P0001';
end $$;

do $$
declare
  item record;
begin
  for item in
    select oid::regprocedure as signature from pg_proc
    where pronamespace = 'public'::regnamespace and proname in ('admin_orders', 'unpaid_card_order_ids', 'cancel_old_cash_orders', 'restore_deleted_product')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', item.signature);
    execute format('grant execute on function %s to service_role', item.signature);
  end loop;
end $$;

commit;

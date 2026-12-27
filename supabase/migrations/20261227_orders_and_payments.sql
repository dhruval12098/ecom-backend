-- Orders, stock, coupons and payments change together or not at all.
-- Rule: an order that is not cancelled holds its stock and its coupon use ("reserved").
begin;

alter table public.orders
  add column if not exists request_id uuid,
  add column if not exists reserved boolean not null default false,
  add column if not exists coupon_id bigint references public.coupons (id) on delete set null;
create unique index if not exists orders_request_id_idx on public.orders (request_id);

alter table public.order_items
  add column if not exists product_type text not null default 'normal';
alter table public.order_items drop constraint if exists order_items_product_type_check;
alter table public.order_items add constraint order_items_product_type_check
  check (product_type in ('normal', 'special'));

alter table public.payments
  add column if not exists checkout_url text,
  add column if not exists checkout_expires_at timestamptz,
  add column if not exists refunded_amount numeric(10,2) not null default 0,
  add column if not exists refund_started_at timestamptz;
create index if not exists payments_order_id_idx on public.payments (order_id);

alter table public.email_jobs drop constraint if exists email_jobs_job_type_check;
alter table public.email_jobs add constraint email_jobs_job_type_check check (job_type in
  ('status_update', 'order_confirmation', 'order_cancellation', 'owner_new_order', 'owner', 'payment_failed', 'order_refund'));

-- Older orders took stock when they were confirmed.
update public.orders o set reserved = true
where not o.reserved
  and lower(o.status) not in ('cancelled', 'refunded')
  and exists (select 1 from public.order_status_history h where h.order_id = o.id and lower(h.status) = 'confirmed');
update public.orders o set coupon_id = c.id
from public.coupons c
where o.coupon_id is null and o.coupon_code is not null and lower(c.code) = lower(o.coupon_code);

-- Takes (p_direction = -1) or gives back (1) the stock of an order.
-- p_strict stops with an error when there is not enough; otherwise stock stops at 0.
create or replace function public.move_order_stock(p_order_id bigint, p_direction integer, p_strict boolean)
returns void language plpgsql set search_path = public as $$
declare
  item record;
  left_over integer;
begin
  -- A fixed order of rows, so two orders can never wait for each other.
  for item in
    select i.product_id, i.product_name, v.id as variant_id, sum(i.quantity)::integer as quantity
    from order_items i
    left join product_variants v on v.id = i.variant_id and v.stock_quantity is not null
    where i.order_id = p_order_id and i.product_type = 'normal'
    group by i.product_id, i.product_name, v.id
    order by i.product_id, v.id nulls first
  loop
    if item.variant_id is not null then
      update product_variants set stock_quantity = greatest(stock_quantity + p_direction * item.quantity, case when p_strict then -1 else 0 end)
      where id = item.variant_id returning stock_quantity into left_over;
    else
      update products set
        stock_quantity = greatest(coalesce(stock_quantity, 0) + p_direction * item.quantity, case when p_strict then -1 else 0 end),
        -- A product the shop switched off by hand stays off.
        in_stock = coalesce(stock_quantity, 0) + p_direction * item.quantity > 0
          and (coalesce(stock_quantity, 0) <= 0 or in_stock is not false)
      where id = item.product_id returning stock_quantity into left_over;
    end if;
    if p_strict and (left_over is null or left_over < 0) then
      raise exception 'Not enough stock for %', item.product_name using errcode = 'P0001', hint = 'stock';
    end if;
  end loop;
end $$;

create or replace function public.queue_order_email(p_order_id bigint, p_type text, p_payload jsonb default '{}')
returns jsonb language sql set search_path = public as $$
  insert into email_jobs (order_id, job_type, payload) values (p_order_id, p_type, p_payload)
  returning jsonb_build_object('type', job_type, 'queued', true, 'job_id', id);
$$;

-- Prices in p_order and p_items were worked out by the backend, never by the browser.
create or replace function public.create_order(p_order jsonb, p_items jsonb, p_payment_method text)
returns jsonb language plpgsql set search_path = public as $$
declare
  o orders;
  number_text text;
  new_code text;
begin
  o := jsonb_populate_record(null::orders, p_order);

  if o.coupon_id is not null then
    update coupons set used_count = used_count + 1
    where id = o.coupon_id and status = 'active' and expiry_date > now()
      and (usage_limit is null or used_count < usage_limit);
    if not found then
      raise exception 'Coupon usage limit reached' using errcode = 'P0001', hint = 'coupon';
    end if;
  end if;

  loop
    number_text := (10000000 + floor(random() * 90000000))::bigint::text;
    new_code := 'ORD-' || to_char(now() at time zone 'Europe/Brussels', 'YYYYMMDD') || '-' || right(number_text, 6);
    exit when not exists (select 1 from orders where order_number = number_text or order_code = new_code);
  end loop;

  insert into orders (
    order_number, order_code, request_id, customer_id, customer_name, customer_email, customer_phone,
    address_street, address_house, address_apartment, address_city, address_region, address_postal_code, address_country,
    subtotal, shipping_fee, tax_amount, discount_amount, total_amount, status, coupon_code, coupon_id, reserved
  ) values (
    number_text, new_code, o.request_id, o.customer_id, o.customer_name, o.customer_email, o.customer_phone,
    o.address_street, o.address_house, o.address_apartment, o.address_city, o.address_region, o.address_postal_code, o.address_country,
    o.subtotal, o.shipping_fee, o.tax_amount, o.discount_amount, o.total_amount, 'Pending', o.coupon_code, o.coupon_id, true
  ) returning * into o;

  insert into order_items (order_id, product_id, variant_id, product_type, product_name, variant_name, unit_price, quantity, total_price)
  select o.id, i.product_id, i.variant_id, i.product_type, i.product_name, i.variant_name, i.unit_price, i.quantity, i.total_price
  from jsonb_populate_recordset(null::order_items, p_items) i;

  perform move_order_stock(o.id, -1, true);

  insert into payments (order_id, method, status, amount) values (o.id, p_payment_method, 'Pending', o.total_amount);
  insert into order_status_history (order_id, status, note) values (o.id, o.status, 'Order created');
  perform queue_order_email(o.id, 'status_update', '{"status": "Pending", "note": "Order has received, currently in pending status."}');
  perform queue_order_email(o.id, 'owner');

  return jsonb_build_object(
    'order', to_jsonb(o),
    'items', (select jsonb_agg(to_jsonb(i) order by i.id) from order_items i where i.order_id = o.id),
    'payment', (select to_jsonb(p) from payments p where p.order_id = o.id)
  );
end $$;

-- The only way an order changes status.
create or replace function public.set_order_status(
  p_order_id bigint, p_status text, p_note text default '', p_strict boolean default true, p_notify boolean default true
) returns jsonb language plpgsql set search_path = public as $$
declare
  o orders;
  before text;
  after text := lower(trim(p_status));
  emails jsonb := '[]';
begin
  select * into o from orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0001', hint = 'missing';
  end if;
  before := lower(trim(o.status));

  if after in ('cancelled', 'refunded') then
    if o.reserved then
      -- Goods that already left the shop do not return to the shelf by themselves.
      if before not in ('out for delivery', 'delivered') then
        perform move_order_stock(o.id, 1, false);
      end if;
      update coupons set used_count = greatest(used_count - 1, 0) where id = o.coupon_id;
      o.reserved := false;
    end if;
  elsif not o.reserved then
    perform move_order_stock(o.id, -1, p_strict);
    -- An older order that was never confirmed already counted its coupon.
    if before in ('cancelled', 'refunded') then
      update coupons set used_count = used_count + 1 where id = o.coupon_id;
    end if;
    o.reserved := true;
  end if;

  update orders set status = trim(p_status), reserved = o.reserved where id = o.id returning * into o;
  insert into order_status_history (order_id, status, note)
  values (o.id, o.status, coalesce(nullif(p_note, ''), 'Status updated'));

  -- An unpaid payment follows its order, so a late card payment cannot reopen an order the shop cancelled.
  if after in ('cancelled', 'refunded') then
    update payments set status = 'cancelled' where order_id = o.id and lower(status) = 'pending';
  elsif before in ('cancelled', 'refunded') then
    update payments set status = 'Pending' where order_id = o.id and status = 'cancelled';
  end if;

  if p_notify and after <> before then
    emails := emails || queue_order_email(o.id, 'status_update', jsonb_build_object('status', o.status, 'note', coalesce(p_note, '')));
    if after = 'confirmed' then
      emails := emails || queue_order_email(o.id, 'order_confirmation', '{"includeInvoicePdf": true}');
    elsif after = 'cancelled' then
      emails := emails || queue_order_email(o.id, 'order_cancellation');
    end if;
  end if;
  return to_jsonb(o) || jsonb_build_object('email_delivery', emails);
end $$;

-- Saves what the payment company says now. Safe to call many times and at the same moment.
-- p_result: pending, failed, expired, paid, partially_refunded, refund_pending, refunded, refund_failed, review
create or replace function public.apply_payment_result(p_order_id bigint, p_result text, p_details jsonb default '{}')
returns jsonb language plpgsql set search_path = public as $$
declare
  o orders;
  p payments;
  was text;
  order_was text;
  money_in constant text[] := array['paid', 'partially_refunded', 'refund_started', 'refund_pending', 'refunded'];
  new_id text := p_details ->> 'worldline_payment_id';
  remark text;
begin
  select * into o from orders where id = p_order_id for update;
  select * into p from payments where order_id = p_order_id order by id limit 1 for update;
  if o.id is null or p.id is null then
    raise exception 'Order not found' using errcode = 'P0001', hint = 'missing';
  end if;
  was := lower(p.status);
  order_was := lower(trim(o.status));

  -- A second card payment for one order: keep the first, tell the shop about the second.
  if was = any (money_in) and p_result in ('paid', 'review') and new_id is not null
     and p.worldline_payment_id is not null and new_id <> p.worldline_payment_id then
    remark := 'A second payment (' || new_id || ') was received for this order. Refund it in the Worldline portal.';
  elsif p_result = 'review' and was <> 'review' and not was = any (money_in) then
    remark := 'Payment ' || coalesce(new_id, '') || ' does not match this order (amount, currency or reference). Check it in the Worldline portal.';
  elsif p_result = 'refund_failed' and was in ('refund_started', 'refund_pending') then
    remark := 'The bank refused the refund. The customer has not been paid back.';
  elsif p_result = 'paid' and not was = any (money_in) and order_was in ('cancelled', 'refunded') and was not in ('failed', 'expired') then
    remark := 'A payment arrived after this order was cancelled. Refund it or reopen the order.';
  end if;
  if remark is not null and not exists (select 1 from order_status_history h where h.order_id = o.id and h.note = remark) then
    insert into order_status_history (order_id, status, note) values (o.id, o.status, remark);
  end if;
  if remark like 'A second payment%' then
    return jsonb_build_object('status', p.status, 'order_status', o.status);
  end if;

  -- Money that arrived is never undone by an old or late message.
  if was = any (money_in) and (
    p_result in ('pending', 'failed', 'expired', 'review')
    or (p_result = 'paid' and was <> 'paid')
    or (p_result = 'refund_failed' and was not in ('refund_started', 'refund_pending'))
    or (was = 'refunded' and p_result <> 'refunded')
    or (was in ('refund_started', 'refund_pending') and p_result = 'partially_refunded'
      and (p_details ->> 'refunded_amount')::numeric is not distinct from p.refunded_amount)
  ) then
    return jsonb_build_object('status', p.status, 'order_status', o.status);
  end if;
  if p_result = 'refund_failed' then
    p_result := case when p.refunded_amount > 0 then 'partially_refunded' else 'paid' end;
  end if;
  -- "Declined" stays visible until a new attempt starts.
  if (p_result = 'pending' and was in ('failed', 'expired', 'review'))
    or (p_result in ('pending', 'failed', 'expired') and was = 'cancelled') then
    return jsonb_build_object('status', p.status, 'order_status', o.status);
  end if;

  update payments set
    status = p_result,
    method = coalesce(p_details ->> 'method', method),
    worldline_payment_id = coalesce(new_id, worldline_payment_id),
    payment_brand = coalesce(p_details ->> 'payment_brand', payment_brand),
    payment_method_type = coalesce(p_details ->> 'payment_method_type', payment_method_type),
    payment_product_id = coalesce((p_details ->> 'payment_product_id')::integer, payment_product_id),
    refunded_amount = coalesce((p_details ->> 'refunded_amount')::numeric, refunded_amount)
  where id = p.id;

  if p_result = 'paid' and not was = any (money_in) then
    if order_was = 'pending' or (order_was = 'cancelled' and was in ('failed', 'expired')) then
      perform set_order_status(o.id, 'confirmed', 'Worldline payment confirmed', false);
      if order_was = 'cancelled' then
        insert into order_status_history (order_id, status, note)
        values (o.id, 'confirmed', 'The customer paid after a failed attempt. Please check the stock for this order.');
      end if;
    end if;
  elsif p_result in ('failed', 'expired') and order_was = 'pending' then
    perform set_order_status(o.id, 'cancelled',
      case p_result when 'failed' then 'Worldline payment failed/cancelled' else 'Pending payment expired' end);
    if p_result = 'failed' then perform queue_order_email(o.id, 'payment_failed'); end if;
  elsif p_result in ('refund_pending', 'refunded') then
    if order_was not in ('cancelled', 'refunded') then
      perform set_order_status(o.id, 'cancelled', 'Worldline refund processed');
    end if;
    if was not in ('refund_pending', 'refunded') then perform queue_order_email(o.id, 'order_refund'); end if;
  elsif p_result = 'partially_refunded' and (p_details ->> 'refunded_amount')::numeric is distinct from p.refunded_amount then
    insert into order_status_history (order_id, status, note)
    values (o.id, o.status, 'Partly refunded: ' || (p_details ->> 'refunded_amount'));
  end if;

  return (select jsonb_build_object('status', p_result, 'order_status', x.status) from orders x where x.id = o.id);
end $$;

-- Lets one refund start per order. Returns null when a refund is already running or done.
create or replace function public.start_refund(p_order_id bigint)
returns jsonb language sql set search_path = public as $$
  update payments set status = 'refund_started', refund_started_at = now()
  where id = (select id from payments where order_id = p_order_id order by id limit 1)
    and (lower(status) in ('paid', 'partially_refunded')
      or (status = 'refund_started' and refund_started_at < now() - interval '2 minutes'))
  returning to_jsonb(payments);
$$;

create or replace function public.delete_cod_order(p_order_id bigint)
returns void language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from orders where id = p_order_id for update) then
    raise exception 'Order not found' using errcode = 'P0001', hint = 'missing';
  end if;
  if not exists (select 1 from payments where order_id = p_order_id and (lower(method) = 'cod' or lower(method) like '%cash%')) then
    raise exception 'Only COD orders can be deleted' using errcode = 'P0001';
  end if;
  -- A finished sale keeps its stock and coupon use; an open order gives them back.
  if exists (select 1 from orders where id = p_order_id and reserved and lower(status) not in ('out for delivery', 'delivered')) then
    perform set_order_status(p_order_id, 'cancelled', 'Order deleted', true, false);
  end if;
  delete from orders where id = p_order_id;
end $$;

do $$
declare
  item record;
begin
  for item in
    select oid::regprocedure as signature from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in ('move_order_stock', 'queue_order_email', 'create_order', 'set_order_status', 'apply_payment_result', 'start_refund', 'delete_cod_order')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', item.signature);
    execute format('grant execute on function %s to service_role', item.signature);
  end loop;
end $$;

commit;

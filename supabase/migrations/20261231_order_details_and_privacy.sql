-- The checkout asked for these details but never saved them. Also: a customer can delete their account.
begin;

alter table public.orders
  add column if not exists delivery_notes text,
  add column if not exists company_name text,
  add column if not exists vat_number text,
  add column if not exists marketing_consent boolean not null default false;

-- The same as before, with the four columns added.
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
    subtotal, shipping_fee, tax_amount, discount_amount, total_amount, status, coupon_code, coupon_id, reserved,
    delivery_notes, company_name, vat_number, marketing_consent
  ) values (
    number_text, new_code, o.request_id, o.customer_id, o.customer_name, o.customer_email, o.customer_phone,
    o.address_street, o.address_house, o.address_apartment, o.address_city, o.address_region, o.address_postal_code, o.address_country,
    o.subtotal, o.shipping_fee, o.tax_amount, o.discount_amount, o.total_amount, 'Pending', o.coupon_code, o.coupon_id, true,
    o.delivery_notes, o.company_name, o.vat_number, coalesce(o.marketing_consent, false)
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

-- Orders and invoices stay, because the law asks a shop to keep them for years. Everything else goes.
create or replace function public.forget_customer(p_customer_id bigint)
returns void language plpgsql set search_path = public as $$
declare
  c customers;
begin
  select * into c from customers where id = p_customer_id for update;
  if not found then
    return;
  end if;
  update product_reviews set reviewer_name = 'Former customer', reviewer_email = null where customer_id = c.id;
  delete from support_tickets
  where user_id = c.auth_user_id or lower(coalesce(user_email, guest_email)) = lower(c.email);
  delete from contact_messages where lower(email) = lower(c.email);
  delete from guest_order_otps where lower(email) = lower(c.email);
  update orders set marketing_consent = false where customer_id = c.id;
  delete from customers where id = c.id; -- also removes the saved addresses
end $$;
revoke all on function public.forget_customer(bigint) from public, anon, authenticated;
grant execute on function public.forget_customer(bigint) to service_role;

commit;

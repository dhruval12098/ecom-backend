// Everything a visitor and an admin can see in the practice shop. Made up; no real customer data.
const bcrypt = require('bcrypt');
const shop = require('../helpers/shop');

const { db } = shop;
const picture = (name) => `${process.env.FILES_URL}/storage/v1/object/public/ecommerce/demo/${name}.webp`;
const passwordHash = bcrypt.hashSync('Practice-12345', 4);

const update = (table, set, where = 'true') => `update ${table} set ${set} where ${where};`;

// Rows with fixed numbers do not move the counters, so a new row would get a number that is taken.
const MOVE_COUNTERS = `do $$ declare c record; begin
  for c in select table_name t, column_name n from information_schema.columns
    where table_schema = 'public' and (is_identity = 'YES' or column_default like 'nextval%') loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), greatest((select max(%I) from %I), 1000))', c.t, c.n, c.n, c.t);
  end loop; end $$`;

const fill = async () => {
  await shop.fill();
  await db.seed('admins', [
    { email: 'owner@shop.test', role: 'owner', password_hash: passwordHash },
    { email: 'staff@shop.test', role: 'staff', password_hash: passwordHash }
  ]);
  await shop.sql([
    update('store_settings', `store_name = 'Practice Shop', store_email = 'shop@shop.test', support_email = 'help@shop.test', phone = '+32 9 000 00 00',
      address = 'Test Street 1, 9000 Gent', currency_code = 'EUR', smtp_host = 'mail.shop.test', smtp_port = 465, smtp_email = 'shop@shop.test', smtp_password = 'x'`),
    update('categories', `image_url = '${picture('category')}', description = 'About ' || name`),
    update('subcategories', `image_url = '${picture('subcategory')}'`),
    update('products', `image_url = '${picture('product')}', description = 'About ' || name, status = coalesce(status, 'active')`),
    update('products', "original_price = 12, discount_percentage = '17%'", 'id = 1')
  ].join('\n'));
  // Enough products to need scrolling, searching and paging.
  await db.seed('products', Array.from({ length: 30 }, (_, i) => ({
    id: 100 + i, subcategory_id: 1, name: `Lentils ${String(i + 1).padStart(2, '0')}`, slug: `lentils-${i + 1}`, price: 2 + i / 10,
    stock_quantity: 50, in_stock: true, image_url: picture('lentils'), description: 'Dry lentils', weight: '500 g', sku: `L-${i + 1}`, status: 'active'
  })));
  await db.seed('product_images', [{ product_id: 1, image_url: picture('rice-2'), sort_order: 1 }, { product_id: 1, image_url: picture('rice-3'), sort_order: 2 }]);
  await db.seed('hero_slides', [{ image_url: picture('hero-1'), mobile_image_url: picture('hero-1m'), button_link: '/food' }, { image_url: picture('hero-2') }]);
  await db.seed('trends', [{ title: 'Diwali', description: 'Lights', image_url: picture('trend'), link_url: '/food', sort_order: 1 }]);
  await db.seed('announcement_bar', [{ message: 'Free delivery from 25 euro', is_active: true }]);
  await db.seed('homepage_section_defs', [
    { section_key: 'top_seller', title: 'Top Sellers', type: 'products', sort_order: 1, is_active: true },
    { section_key: 'party', title: 'Party time', subtitle: 'For big days', type: 'banner', card_size: 'wide', image_url: picture('party'), link_url: '/food', cta_label: 'Shop now', sort_order: 2, is_active: true }
  ]);
  await db.seed('homepage_sections', [{ section_key: 'top_seller', product_id: 1, sort_order: 1 }, { section_key: 'top_seller', product_id: 3, sort_order: 2 }]);
  await db.seed('special_categories', [{ id: 1, name: 'Meals', slug: 'meals', description: 'Fresh meals', image_url: picture('meals'), status: 'active', pickup_address: 'Test Street 1' }]);
  await db.seed('special_subcategories', [{ id: 1, category_id: 1, name: 'Lunch', slug: 'lunch', image_url: picture('lunch'), status: 'active' }]);
  await db.seed('special_category_labels', [{ id: 1, category_id: 1, name: 'Hot', color: '#dc2626' }]);
  await shop.sql(update('special_products', `category_id = 1, subcategory_id = 1, label_id = 1, description = 'Rice, dal and more', image_url = '${picture('thali')}'`));
  await db.seed('faqs', [{ question: 'When do you deliver?', answer: 'Every weekday.', sort_order: 1 }, { question: 'Hidden question?', answer: 'Not shown.', is_published: false }]);
  await db.seed('docs_pages', ['terms-and-conditions', 'privacy-policy', 'returns', 'shipping-delivery-policy'].map((slug) => ({ slug, title: slug.replace(/-/g, ' '), content: `Text about ${slug}.` })));
  await db.seed('about_us_story', { description: 'Our story in short.', image_url: picture('story') });
  await db.seed('founders', { name: 'Asha', role: 'Founder', bio: 'Loves spices.', image_url: picture('asha'), sort_order: 1 });
  await db.seed('leadership_team', { name: 'Ben', title: 'Manager', description: 'Runs the shop.', image_url: picture('ben'), sort_order: 1 });
  await db.seed('contact_info', { visit_store_lines: ['Test Street 1', '9000 Gent'], phone_lines: ['+32 9 000 00 00'], email_lines: ['help@shop.test'], hours_lines: ['Mon-Fri 9-18'] });
  await db.seed('contact_messages', { name: 'Kim', email: 'kim@mail.test', phone: '+321', subject: 'Opening hours', message: 'Are you open on Sunday?' });
  await db.seed('support_tickets', { guest_name: 'Kim', guest_email: 'kim@mail.test', subject: 'Late order', message: 'Where is it?', category: 'order', priority: 'medium', status: 'open' });
  await db.seed('scheduled_pricing', { product_id: 3, normal_price: 4, scheduled_price: 3, discount_percent: 25, start_at: '2020-01-01', end_at: '2099-01-01', product_type: 'normal', status: 'active' });
  await db.seed('shipping_rates', { name: 'Standard', type: 'flat', price: 5, active: true });
  await db.seed('customers', { full_name: 'Kim Buyer', email: 'kim@mail.test', phone: '+3211111111' });

  await shop.sql(MOVE_COUNTERS);
  // Orders are only made below, so their addresses stay /orders/1, 2 and 3.
  await shop.sql("select setval(pg_get_serial_sequence('orders', 'id'), 1, false)");
  const cash = { payment: { method: 'cod' } };
  await shop.place({ ...cash, customer_name: 'Kim Buyer', customer_email: 'kim@mail.test' });
  const confirmed = await shop.place({ ...cash, customer_name: 'Lee Second', customer_email: 'lee@mail.test' });
  await shop.setStatus(confirmed, 'Confirmed');
  const paid = await shop.place({ customer_name: 'Card Payer', customer_email: 'card@mail.test' });
  await shop.pay(paid);
  await db.seed('product_reviews', { order_id: paid.id, order_item_id: paid.items[0].id, product_id: 1, rating: 5, review_text: 'Lovely rice', reviewer_name: 'Card Payer', reviewer_email: 'card@mail.test', is_published: true });
  await shop.sql('delete from rate_limits; delete from admin_activity; delete from problems;');
};

module.exports = fill;

// What each admin form sends, and where each value must be saved.
//   required / optional: { nameInRequest: [columnInDatabase, value] }
const parents = {
  category: ['categories', { id: 1, name: 'Spices', slug: 'spices' }],
  subcategory: ['subcategories', { id: 1, category_id: 1, name: 'Whole', slug: 'whole' }],
  product: ['products', { id: 1, subcategory_id: 1, name: 'Rice', slug: 'rice', price: 5 }],
  specialCategory: ['special_categories', { id: 1, name: 'Meals', slug: 'meals' }],
  specialSubcategory: ['special_subcategories', { id: 1, category_id: 1, name: 'Lunch', slug: 'lunch' }],
  vatRate: ['vat_rates', { id: 1, name: 'Food', percentage: 6, is_default: true }],
  label: ['special_category_labels', { id: 1, category_id: 1, name: 'Hot' }]
};
const PRODUCT_PARENTS = ['category', 'subcategory', 'product'];
const image = 'https://images.test/a.jpg';

const forms = [
  {
    name: 'category', url: '/api/categories', table: 'categories',
    required: { name: ['name', 'Tea'] },
    optional: { description: ['description', 'Loose tea'], imageUrl: ['image_url', image], sortOrder: ['sort_order', 3], status: ['status', 'inactive'] },
    notNumbers: ['sortOrder'], invalid: { status: 'maybe' }
  },
  {
    name: 'subcategory', url: '/api/subcategories', table: 'subcategories', parents: ['category'],
    required: { categoryId: ['category_id', 1], name: ['name', 'Green tea'] },
    optional: { imageUrl: ['image_url', image], sortOrder: ['sort_order', 3] },
    notNumbers: ['categoryId', 'sortOrder'], invalid: { categoryId: 999 }
  },
  {
    name: 'product', url: '/api/products', table: 'products', parents: ['category', 'subcategory', 'vatRate'],
    required: { subcategoryId: ['subcategory_id', 1], name: ['name', 'Tea'], slug: ['slug', 'tea'], price: ['price', 4.5] },
    optional: {
      description: ['description', 'Nice'], originalPrice: ['original_price', 6], imageUrl: ['image_url', image],
      discountPercentage: ['discount_percentage', '10%'], discountColor: ['discount_color', 'red'], inStock: ['in_stock', false],
      stockQuantity: ['stock_quantity', 7], sku: ['sku', 'T-1'], vatRateId: ['vat_rate_id', 1],
      shippingMethod: ['shipping_method', 'standard'], status: ['status', 'draft'], weight: ['weight', '1kg'], origin: ['origin', 'India']
    },
    notNumbers: ['subcategoryId', 'price', 'originalPrice', 'stockQuantity', 'vatRateId'], invalid: { subcategoryId: 999, vatRateId: 999, price: -1, stockQuantity: -3 }
  },
  {
    name: 'product variant', url: '/api/products/1/variants', updateUrl: (id) => `/api/products/variants/${id}`, table: 'product_variants', parents: PRODUCT_PARENTS,
    required: { name: ['name', '1 kg'], price: ['price', 4.5] },
    optional: { sku: ['sku', 'V-1'] },
    notNumbers: ['price']
  },
  {
    name: 'special category', url: '/api/special-categories', table: 'special_categories',
    required: { name: ['name', 'Sweets'] },
    optional: { description: ['description', 'Fresh'], image_url: ['image_url', image], pickup_only: ['pickup_only', false], pickup_address: ['pickup_address', 'Street 1'], status: ['status', 'inactive'] },
    invalid: { status: 'maybe' }
  },
  {
    name: 'special subcategory', url: '/api/special-subcategories', table: 'special_subcategories', parents: ['specialCategory'],
    required: { categoryId: ['category_id', 1], name: ['name', 'Dinner'] },
    optional: { description: ['description', 'Fresh'], imageUrl: ['image_url', image], status: ['status', 'inactive'] },
    notNumbers: ['categoryId'], invalid: { categoryId: 999, status: 'maybe' }
  },
  {
    name: 'special label', url: '/api/special-category-labels', table: 'special_category_labels', parents: ['specialCategory'],
    required: { categoryId: ['category_id', 1], name: ['name', 'New'] },
    optional: { color: ['color', 'green'], is_active: ['is_active', false] },
    notNumbers: ['categoryId'], invalid: { categoryId: 999 }
  },
  {
    name: 'special product', url: '/api/special-products', table: 'special_products', parents: ['specialCategory', 'specialSubcategory', 'label', 'vatRate'],
    required: { categoryId: ['category_id', 1], name: ['name', 'Thali'], price: ['price', 12.5] },
    optional: {
      subcategoryId: ['subcategory_id', 1], description: ['description', 'Fresh'], originalPrice: ['original_price', 15],
      discountPercentage: ['discount_percentage', '10%'], discountColor: ['discount_color', 'red'], labelId: ['label_id', 1],
      imageUrl: ['image_url', image], preorder_only: ['preorder_only', false], order_start_date: ['order_start_date', '2027-01-04'],
      order_end_date: ['order_end_date', '2027-01-05'], pickup_day: ['pickup_day', 'Friday'], order_before_day: ['order_before_day', 'Thursday'],
      pickup_time: ['pickup_time', '18:00'], cutoff_time: ['cutoff_time', '10:00:00'], bulk_order_limit: ['bulk_order_limit', 20],
      sort_order: ['sort_order', 2], status: ['status', 'inactive'], vatRateId: ['vat_rate_id', 1]
    },
    notNumbers: ['categoryId', 'price', 'originalPrice', 'bulk_order_limit'], invalid: { categoryId: 999, vatRateId: 999, price: -5, status: 'maybe', order_start_date: 'soon' }
  },
  {
    name: 'coupon', url: '/api/coupons', table: 'coupons',
    required: { code: ['code', 'SAVE10'], discountType: ['discount_type', 'percentage'], discountValue: ['discount_value', 10], expiryDate: ['expiry_date', '2027-01-01T00:00:00+00:00'] },
    optional: { usageLimit: ['usage_limit', 5], status: ['status', 'inactive'] },
    notNumbers: ['discountValue', 'usageLimit'], invalid: { discountValue: 500, usageLimit: 0, discountType: 'free', status: 'maybe', expiryDate: 'soon' }
  },
  {
    name: 'scheduled price', url: '/api/scheduled-pricing', table: 'scheduled_pricing', parents: PRODUCT_PARENTS,
    required: { productId: ['product_id', 1], normalPrice: ['normal_price', 5], scheduledPrice: ['scheduled_price', 4], startAt: ['start_at', '2027-01-01T00:00:00+00:00'], endAt: ['end_at', '2027-02-01T00:00:00+00:00'] },
    optional: { discountPercent: ['discount_percent', 20], notes: ['notes', 'New year'] },
    notNumbers: ['productId', 'normalPrice', 'scheduledPrice'], invalid: { productId: 999, scheduledPrice: -1, endAt: '2026-01-01T00:00:00Z' }
  },
  {
    name: 'delivery zone', url: '/api/delivery-zones', table: 'delivery_zones',
    required: {},
    optional: { country: ['country', 'belgium'], city: ['city', 'Gent'], postal_code: ['postal_code', '9000'], phase_label: ['phase_label', 'One'], conditional: ['conditional', 30], min_order_amount: ['min_order_amount', 20], delivery_fee: ['delivery_fee', 4.5], active: ['active', false] },
    invalid: { delivery_fee: -10, conditional: -1, min_order_amount: -1 }
  },
  {
    name: 'shipping rate', url: '/api/shipping-rates', table: 'shipping_rates',
    required: { name: ['name', 'Standard'], type: ['type', 'flat'], price: ['price', 5] },
    optional: { min_order: ['min_order', 10], max_order: ['max_order', 100], zone: ['zone', 'Gent'], estimated_days: ['estimated_days', '1-2'], active: ['active', false] },
    notNumbers: ['price', 'min_order', 'max_order']
  },
  {
    name: 'FAQ', url: '/api/faqs', table: 'faqs',
    required: { question: ['question', 'When?'], answer: ['answer', 'Today'] },
    optional: { is_published: ['is_published', false], sort_order: ['sort_order', 2] },
    notNumbers: ['sort_order']
  },
  {
    name: 'founder', url: '/api/founders', table: 'founders',
    required: { name: ['name', 'Asha'], role: ['role', 'Owner'], bio: ['bio', 'Hello'] },
    optional: { imageUrl: ['image_url', image], sortOrder: ['sort_order', 2] }, notNumbers: ['sortOrder']
  },
  {
    name: 'leader', url: '/api/leadership', table: 'leadership_team',
    required: { name: ['name', 'Asha'], title: ['title', 'Manager'], description: ['description', 'Hello'] },
    optional: { imageUrl: ['image_url', image], sortOrder: ['sort_order', 2] }, notNumbers: ['sortOrder']
  },
  {
    name: 'hero slide', url: '/api/hero-slides', table: 'hero_slides',
    required: { imageUrl: ['image_url', image] },
    optional: { mobileImageUrl: ['mobile_image_url', image], buttonLink: ['button_link', '/spices'] }
  },
  {
    name: 'trend', url: '/api/trends', table: 'trends',
    required: { title: ['title', 'Diwali'] },
    optional: { description: ['description', 'Lights'], imageUrl: ['image_url', image], linkUrl: ['link_url', '/special'], sortOrder: ['sort_order', 2] },
    notNumbers: ['sortOrder']
  }
];

module.exports = { forms, parents };

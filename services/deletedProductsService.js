const { createAdminClient } = require('../supabase/config/supabaseClient');

// "Still in use": newer Postgres versions have their own number for it.
const STILL_USED = ['23503', '23001'];

const check = ({ data, error }) => {
  if (error) throw Object.assign(new Error(error.message), { status: error.code === 'P0001' ? 409 : 500 });
  return data;
};

/** Deletes a category or subcategory, unless it still has products. */
const deleteWithoutProducts = async (table, id, content = 'products') => {
  const { error } = await createAdminClient().from(table).delete().eq('id', id);
  if (STILL_USED.includes(error?.code)) {
    throw Object.assign(new Error(`There are still ${content} in it. Move or delete those ${content} first, nothing was deleted.`), { status: 409 });
  }
  if (error) throw new Error(`Database error: ${error.message}`);
};

class DeletedProductsService {
  static async list() {
    const rows = check(await createAdminClient().from('deleted_products').select('*')
      .order('deleted_at', { ascending: false }).limit(1000));
    return rows.map(({ content, ...item }) => ({
      ...item,
      // Every picture that is needed when it is put back.
      pictures: [content.product, ...(content.images ?? []), ...(content.variants ?? []), ...(content.reviews ?? [])]
        .map((part) => part.image_url).filter(Boolean)
    }));
  }

  static async restore(id) {
    return check(await createAdminClient().rpc('restore_deleted_product', { p_id: id }));
  }
}

module.exports = { DeletedProductsService, deleteWithoutProducts };

const { createClient } = require('@supabase/supabase-js');
const { fetchRows } = require('../../utils/fetchRows');

let adminClient = null;

// Full access to the database, for the server only. One client is shared by all requests.
const createAdminClient = () => {
  adminClient ||= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: fetchRows }
  });
  return adminClient;
};

module.exports = { createAdminClient };

// A real Postgres in memory with the same tables and rules as the live database.
const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const MIGRATIONS = path.join(__dirname, '../../supabase/migrations');

const openDatabase = async () => {
  const pg = new PGlite();
  // Supabase provides these roles and the login table itself.
  await pg.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users (id uuid primary key);
  `);
  for (const file of fs.readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql')).sort()) {
    try {
      await pg.exec(fs.readFileSync(path.join(MIGRATIONS, file), 'utf8'));
      // The baseline clears this setting, and later migrations use plain table names.
      await pg.exec('set search_path = public; set row_security = on;');
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${error.message}`);
    }
  }
  return pg;
};

module.exports = { openDatabase };

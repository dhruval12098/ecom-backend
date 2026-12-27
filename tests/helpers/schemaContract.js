// Describes every field and rule in a database, in a stable order.
const FIELDS = `
  select table_name || '.' || column_name as name,
    case when data_type = 'ARRAY' then udt_name else data_type end
      || case when is_nullable = 'NO' then ', required' else ', can be empty' end
      || case when is_identity = 'YES' or column_default like 'nextval(%' then ', automatic number'
              when column_default is not null then ', default ' || column_default else '' end as rule
  from information_schema.columns where table_schema = 'public' order by table_name, column_name`;

const RULES = `
  select conrelid::regclass::text || ': ' || conname as name, pg_get_constraintdef(oid) as rule
  from pg_constraint where connamespace = 'public'::regnamespace and contype <> 'n'
  union all
  select tablename || ': ' || indexname, indexdef from pg_indexes
  where schemaname = 'public' and indexdef like 'CREATE UNIQUE%'
    and indexname not in (select conname from pg_constraint)
  order by 1`;

const readContract = async (pg) => {
  const read = async (sql) => Object.fromEntries((await pg.query(sql)).rows.map((row) => [row.name, row.rule]));
  return { fields: await read(FIELDS), rules: await read(RULES) };
};

module.exports = { readContract };

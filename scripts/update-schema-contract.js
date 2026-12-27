// Run "npm run schema:update" after adding a migration, then review the changed lines before committing.
const fs = require('fs');
const path = require('path');
const { openDatabase } = require('../tests/helpers/postgres');
const { readContract } = require('../tests/helpers/schemaContract');

(async () => {
  const contract = await readContract(await openDatabase());
  fs.writeFileSync(path.join(__dirname, '../tests/schema-contract.json'), `${JSON.stringify(contract, null, 2)}\n`);
  console.log(`Saved ${Object.keys(contract.fields).length} fields and ${Object.keys(contract.rules).length} rules`);
})();

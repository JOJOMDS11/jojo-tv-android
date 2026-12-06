'use strict';
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'commands', 'torre.js'), 'utf8');
const pattern = /INSERT INTO tower_relic_inventory[\s\S]{0,400}?(?:`|')/g;
let total = 0;
for (const match of source.matchAll(pattern)) {
    total += 1;
    if (!/RETURNING\s+relic_id/i.test(match[0])) {
        console.error('INSERT em tower_relic_inventory sem RETURNING relic_id (o wrapper acrescentaria RETURNING id e a coluna não existe).');
        process.exit(1);
    }
}
if (total < 3) {
    console.error(`Esperava ao menos 3 INSERTs em tower_relic_inventory, encontrei ${total}.`);
    process.exit(1);
}
console.log(`RELIC_INSERT_RETURNING_OK: ${total} INSERTs em tower_relic_inventory usam RETURNING relic_id.`);

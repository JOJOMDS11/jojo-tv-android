// Script para gerar código de carta PRIME
const { createPrimeCardCode } = require('../src/database/models/codigo');

(async () => {
    const code = await createPrimeCardCode({ valor: 0 });
    console.log('Código PRIME para teste:', code);
})();
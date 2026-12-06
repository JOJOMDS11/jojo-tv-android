// Script para criar código de carta PRIME na database MySQL
const mysql = require('mysql2/promise');
const { v4: uuidv4 } = require('uuid');

async function criarCodigoPrime(valor = 29.99) {
    const code = uuidv4().toUpperCase();
    const connection = await mysql.createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: 'jojopix',
        port: process.env.DB_PORT || 3306
    });
    await connection.execute(
        'INSERT INTO prime_card_codes (code, valor) VALUES (?, ?)',
        [code, valor]
    );
    await connection.end();
    console.log(`Código PRIME gerado: ${code} (R$ ${valor})`);
    return code;
}

// Para rodar: node scripts/criarCodigoPrime.js
if (require.main === module) {
    const valor = process.argv[2] ? parseFloat(process.argv[2]) : 29.99;
    criarCodigoPrime(valor).catch(console.error);
}

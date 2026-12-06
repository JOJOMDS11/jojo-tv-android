// Script para inserir código Prime Purple manualmente no banco de dados
const { query } = require('../src/database/connection');

const code = 'cd86d78e-8de7-479e-8cdf-b04b4ceed833'; // Código gerado
const valor = 0; // Valor pode ser ajustado conforme necessário
const tipo = 'PRIME_CARD_PURPLE'; // Tipo específico para Prime Purple

(async () => {
    try {
        const dbPix = process.env.DB_NAME_PIX || process.env.DB_NAME || 'jojodreamteam';
        const table = `\`${dbPix}\`.\`prime_card_codes\``;
        const sql = `INSERT INTO ${table} (code, valor, tipo, usado) VALUES (?, ?, ?, 0)`;
        await query(sql, [code, valor, tipo]);
        console.log('✅ Código Prime Purple inserido com sucesso:', code);
    } catch (err) {
        console.error('❌ Erro ao inserir código:', err);
    }
})();

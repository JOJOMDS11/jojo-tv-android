// Model para códigos de carta PRIME
const { v4: uuidv4 } = require('uuid');
const codes = [];

async function createPrimeCardCode({ valor }) {
    const code = uuidv4();
    codes.push({ code, valor, tipo: 'PRIME_CARD', usado: false });
    // Aqui você pode salvar no banco real
    return code;
}

const { query } = require('../connection');

async function usePrimeCardCode(code, discordId) {
    try {
        const table = 'prime_card_codes';
        
        // Buscar código - query simples sem COLLATE
        const selectSql = `SELECT * FROM ${table} WHERE code = ? AND usado = FALSE`;
        const rows = await query(selectSql, [code]);
        
        if (!rows.length) return false;
        
        const codeData = rows[0];
        
        // Atualizar código como usado - query simples
        const updateSql = `UPDATE ${table} SET usado = TRUE, usado_por_discord_id = ?, usado_em = NOW() WHERE code = ?`;
        await query(updateSql, [discordId, code]);
        
        // Retornar dados do código (incluindo template_id, posição e raridade)
        return {
            usado: true,
            template_id: codeData.template_id || null,
            posicao: codeData.posicao || null,
            raridade: codeData.raridade || 'Prime'
        };
    } catch (error) {
        console.error('Erro em usePrimeCardCode:', error);
        throw error;
    }
}

module.exports = {
    createPrimeCardCode,
    usePrimeCardCode,
    codes // para debug
};

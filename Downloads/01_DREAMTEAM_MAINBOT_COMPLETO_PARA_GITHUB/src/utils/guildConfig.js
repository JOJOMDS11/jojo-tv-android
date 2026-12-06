const { query } = require('../database/connection');

let tabelaPronta = null;

function garantirTabela() {
    if (!tabelaPronta) {
        tabelaPronta = query(
            `CREATE TABLE IF NOT EXISTS guild_config (
                guild_id TEXT NOT NULL,
                chave TEXT NOT NULL,
                valor TEXT,
                updated_at TIMESTAMP DEFAULT NOW(),
                PRIMARY KEY (guild_id, chave)
            )`
        ).then(() => true).catch(err => {
            tabelaPronta = null;
            console.error('❌ [guildConfig] Erro ao criar tabela guild_config:', err.message);
            return false;
        });
    }
    return tabelaPronta;
}

async function getConfig(guildId, chave) {
    if (!guildId || !(await garantirTabela())) return null;
    const rows = await query('SELECT valor FROM guild_config WHERE guild_id = ? AND chave = ?', [guildId, chave]);
    return rows && rows[0] ? rows[0].valor : null;
}

async function setConfig(guildId, chave, valor) {
    await garantirTabela();
    if (valor === null || typeof valor === 'undefined') {
        await query('DELETE FROM guild_config WHERE guild_id = ? AND chave = ?', [guildId, chave]);
        return;
    }
    await query(
        `INSERT INTO guild_config (guild_id, chave, valor, updated_at) VALUES (?, ?, ?, NOW())
         ON CONFLICT (guild_id, chave) DO UPDATE SET valor = EXCLUDED.valor, updated_at = NOW()
         RETURNING guild_id`,
        [guildId, chave, String(valor)]
    );
}

module.exports = { getConfig, setConfig };

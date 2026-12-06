const { query } = require('./connection');

const autoSetupDatabase = async () => {
    const statements = [
        `
        CREATE TABLE IF NOT EXISTS player_transactions (
            id SERIAL PRIMARY KEY,
            discord_user_id VARCHAR(64) NOT NULL,
            discord_username VARCHAR(255),
            transaction_type VARCHAR(50) NOT NULL,
            item_type VARCHAR(50) NOT NULL DEFAULT 'general',
            item_name VARCHAR(255),
            amount INTEGER NOT NULL DEFAULT 0,
            balance_before INTEGER,
            balance_after INTEGER,
            metadata JSONB DEFAULT '{}'::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        `,
        `ALTER TABLE player_transactions ADD COLUMN IF NOT EXISTS item_type VARCHAR(50)`,
        `UPDATE player_transactions SET item_type = 'general' WHERE item_type IS NULL`,
        `ALTER TABLE player_transactions ALTER COLUMN item_type SET DEFAULT 'general'`,
        `ALTER TABLE player_transactions ALTER COLUMN item_type SET NOT NULL`,
        `CREATE INDEX IF NOT EXISTS idx_player_transactions_user_created_at ON player_transactions (discord_user_id, created_at DESC)`,
        `CREATE INDEX IF NOT EXISTS idx_player_transactions_type ON player_transactions (transaction_type)`,
        `ALTER TABLE teams ADD COLUMN IF NOT EXISTS estilo_jogo VARCHAR(30)`
    ];

    for (const sql of statements) {
        await query(sql);
    }

    return true;
};

module.exports = { autoSetupDatabase };

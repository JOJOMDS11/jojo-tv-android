/**
 * Script para criar tabela player_bordas automaticamente
 * Execute: node scripts/setup-player-bordas.js
 */

require('dotenv').config();
const mysql = require('mysql2/promise');

async function setupPlayerBordas() {
    let connection;
    
    try {
        console.log('🔌 Conectando ao banco de dados...');
        
        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: process.env.DB_PORT || 3306
        });

        console.log('✅ Conectado ao banco!');
        console.log('📊 Criando tabela player_bordas...');

        // Criar tabela player_bordas
        await connection.execute(`
            CREATE TABLE IF NOT EXISTS player_bordas (
                id INT AUTO_INCREMENT PRIMARY KEY,
                discord_id VARCHAR(255) NOT NULL,
                cor1 VARCHAR(7) NOT NULL,
                cor2 VARCHAR(7) DEFAULT NULL,
                codigo_resgate VARCHAR(50) UNIQUE NOT NULL,
                resgatada BOOLEAN DEFAULT TRUE,
                data_resgate TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_discord_id (discord_id),
                INDEX idx_codigo (codigo_resgate)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        `);

        console.log('✅ Tabela player_bordas criada!');
        console.log('🔧 Adicionando coluna borda_id em user_cards...');

        // Verificar se coluna borda_id já existe
        const [columns] = await connection.execute(`
            SELECT COLUMN_NAME 
            FROM INFORMATION_SCHEMA.COLUMNS 
            WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'user_cards' AND COLUMN_NAME = 'borda_id'
        `, [process.env.DB_NAME]);

        if (columns.length === 0) {
            await connection.execute(`
                ALTER TABLE user_cards 
                ADD COLUMN borda_id INT DEFAULT NULL,
                ADD FOREIGN KEY (borda_id) REFERENCES player_bordas(id) ON DELETE SET NULL
            `);
            console.log('✅ Coluna borda_id adicionada em user_cards!');
        } else {
            console.log('ℹ️ Coluna borda_id já existe em user_cards');
        }

        console.log('\n🎉 SETUP COMPLETO!');
        console.log('📝 Próximos passos:');
        console.log('   1. Deploy do bot atualizado');
        console.log('   2. Testar /resgatarborda com código BORDA-43AB1092-A');
        console.log('   3. Usar /equiparborda para equipar em uma carta');
        console.log('   4. Usar /meutime para ver bordas coloridas!\n');

    } catch (error) {
        console.error('❌ Erro ao criar tabela:', error);
        process.exit(1);
    } finally {
        if (connection) {
            await connection.end();
            console.log('🔌 Conexão fechada');
        }
    }
}

setupPlayerBordas();

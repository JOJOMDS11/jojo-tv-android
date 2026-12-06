/**
 * Script para executar migração de patrocínio e bordas
 * Adiciona colunas necessárias e cria tabela player_bordas
 */

const mysql = require('mysql2/promise');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

async function runMigration() {
    let connection;
    
    try {
        console.log('🔄 Conectando ao banco de dados...');
        
        connection = await mysql.createConnection({
            host: process.env.DB_HOST,
            user: process.env.DB_USER,
            password: process.env.DB_PASSWORD,
            database: process.env.DB_NAME,
            port: process.env.DB_PORT || 3306,
            multipleStatements: true
        });
        
        console.log('✅ Conectado ao banco de dados!');
        
        // Ler arquivo SQL
        const sqlFile = path.join(__dirname, '..', 'add-patrocinio-bordas-migration.sql');
        const sql = fs.readFileSync(sqlFile, 'utf8');
        
        console.log('🔄 Executando migração...');
        
        // Executar SQL
        await connection.query(sql);
        
        console.log('✅ Migração executada com sucesso!');
        
        // Verificar estrutura
        const [columns] = await connection.query(`
            SHOW COLUMNS FROM players WHERE Field IN ('patrocinio_id', 'purple_coins_earned', 'win_streak')
        `);
        
        console.log('\n📋 Colunas adicionadas na tabela players:');
        columns.forEach(col => {
            console.log(`  - ${col.Field} (${col.Type})`);
        });
        
        const [tables] = await connection.query(`
            SHOW TABLES LIKE 'player_bordas'
        `);
        
        if (tables.length > 0) {
            console.log('\n✅ Tabela player_bordas criada com sucesso!');
            
            const [bordaCols] = await connection.query(`SHOW COLUMNS FROM player_bordas`);
            console.log('📋 Colunas da tabela player_bordas:');
            bordaCols.forEach(col => {
                console.log(`  - ${col.Field} (${col.Type})`);
            });
        }
        
        const [cardCols] = await connection.query(`
            SHOW COLUMNS FROM user_cards WHERE Field = 'borda_id'
        `);
        
        if (cardCols.length > 0) {
            console.log('\n✅ Coluna borda_id adicionada em user_cards!');
        }
        
    } catch (error) {
        console.error('❌ Erro na migração:', error.message);
        console.error(error);
        process.exit(1);
    } finally {
        if (connection) {
            await connection.end();
            console.log('\n🔌 Conexão fechada.');
        }
    }
}

runMigration();

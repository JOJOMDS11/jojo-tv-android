/**
 * PostgreSQL Connection Helper
 * Compatível com código MySQL existente
 */

const { Pool } = require('pg');
require('dotenv').config();

let pool = null;

// Configurar pool PostgreSQL
const configurePool = () => {
    if (pool) {
        return pool;
    }

    const config = {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT || 5432,
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        ssl: process.env.DB_SSL === 'false' ? false : {
            rejectUnauthorized: false,
            requestCert: true,
            require: true
        },
        max: 10, // Pool size
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000, // Aumentado de 2s para 10s
    };

    console.log('🔄 Configurando PostgreSQL pool...');
    console.log(`📍 Host: ${config.host}:${config.port}`);
    console.log(`🗄️ Database: ${config.database}`);
    console.log(`👤 User: ${config.user}`);

    pool = new Pool(config);

    // Event handlers
    pool.on('connect', () => {
        console.log('✅ PostgreSQL: Nova conexão estabelecida');
    });

    pool.on('error', (err) => {
        console.error('❌ PostgreSQL: Erro inesperado:', err);
    });

    return pool;
};

/**
 * Query helper compatível com MySQL2
 * Converte ? para $1, $2, etc (PostgreSQL)
 */
const query = async (text, params = []) => {
    const pgPool = configurePool();
    
    // Converter placeholders MySQL (?) para PostgreSQL ($1, $2, etc)
    let paramIndex = 1;
    const pgText = text.replace(/\?/g, () => `$${paramIndex++}`);
    
    try {
        const result = await pgPool.query(pgText, params);
        // Retornar rows para compatibilidade com MySQL2
        return result.rows;
    } catch (error) {
        console.error('❌ Query error:', error);
        console.error('Query:', pgText);
        console.error('Params:', params);
        throw error;
    }
};

/**
 * Execute helper (alias para query)
 */
const execute = query;

/**
 * Get connection from pool
 */
const getConnection = async () => {
    const pgPool = configurePool();
    const client = await pgPool.connect();
    
    // Wrapper para compatibilidade
    return {
        query: async (text, params) => {
            let paramIndex = 1;
            const pgText = text.replace(/\?/g, () => `$${paramIndex++}`);
            const result = await client.query(pgText, params);
            return result.rows;
        },
        execute: async (text, params) => {
            let paramIndex = 1;
            const pgText = text.replace(/\?/g, () => `$${paramIndex++}`);
            const result = await client.query(pgText, params);
            return [result.rows];
        },
        release: () => client.release(),
        beginTransaction: () => client.query('BEGIN'),
        commit: () => client.query('COMMIT'),
        rollback: () => client.query('ROLLBACK')
    };
};

/**
 * Test connection
 */
const testConnection = async () => {
    try {
        const pgPool = configurePool();
        const result = await pgPool.query('SELECT NOW() as now');
        console.log('✅ PostgreSQL: Conexão testada com sucesso!');
        console.log('🕐 Server time:', result.rows[0].now);
        return true;
    } catch (error) {
        console.error('❌ PostgreSQL: Erro ao testar conexão:', error);
        return false;
    }
};

module.exports = {
    query,
    execute,
    getConnection,
    testConnection,
    pool: () => configurePool()
};

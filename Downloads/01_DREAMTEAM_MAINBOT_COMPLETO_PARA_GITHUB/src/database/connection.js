const { Pool, types } = require('pg');

types.setTypeParser(20, (value) => parseInt(value, 10));

const CAMEL_COLUMNS = ['saidaDeBola'];
const CAMEL_MAP = new Map(CAMEL_COLUMNS.map((name) => [name.toLowerCase(), name]));

let pool = null;
let isConnected = false;

const buildConfig = () => {
    const url = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL;
    const sslDisabled = String(process.env.DB_SSL || '').toLowerCase() === 'false';
    const base = {
        max: parseInt(process.env.DB_POOL_MAX || '10', 10),
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000
    };

    if (url) {
        return {
            ...base,
            connectionString: url,
            ssl: sslDisabled ? false : { rejectUnauthorized: false }
        };
    }

    return {
        ...base,
        host: process.env.DB_HOST,
        port: parseInt(process.env.DB_PORT || '5432', 10),
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        database: process.env.DB_NAME || 'postgres',
        ssl: sslDisabled ? false : { rejectUnauthorized: false }
    };
};

const convertPlaceholders = (sql) => {
    let out = '';
    let index = 0;
    let quote = null;
    for (let i = 0; i < sql.length; i++) {
        const ch = sql[i];
        if (quote) {
            out += ch;
            if (ch === quote) {
                if (sql[i + 1] === quote) {
                    out += sql[++i];
                } else {
                    quote = null;
                }
            }
            continue;
        }
        if (ch === "'" || ch === '"') {
            quote = ch;
            out += ch;
            continue;
        }
        if (ch === '?') {
            index += 1;
            out += `$${index}`;
            continue;
        }
        out += ch;
    }
    return out;
};

const translate = (original) => {
    let sql = String(original).trim().replace(/;+\s*$/, '');

    const showColumns = sql.match(/^SHOW\s+COLUMNS\s+FROM\s+`?(\w+)`?$/i);
    if (showColumns) {
        return {
            sql: `SELECT column_name AS "Field" FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = '${showColumns[1].toLowerCase()}' ORDER BY ordinal_position`,
            kind: 'select'
        };
    }

    sql = sql.replace(/`/g, '');
    sql = sql.replace(/\bRAND\s*\(\s*\)/gi, 'RANDOM()');
    sql = sql.replace(/\bLIKE\b/gi, 'ILIKE');

    let kind = 'other';
    if (/^\s*(SELECT|WITH|SHOW)\b/i.test(sql)) {
        kind = 'select';
    } else if (/^\s*INSERT\b/i.test(sql)) {
        kind = 'insert';
        if (/^\s*INSERT\s+IGNORE\b/i.test(sql)) {
            sql = sql.replace(/^\s*INSERT\s+IGNORE\b/i, 'INSERT');
            if (!/ON\s+CONFLICT/i.test(sql)) {
                sql += ' ON CONFLICT DO NOTHING';
            }
        }
        if (!/\bRETURNING\b/i.test(sql)) {
            sql += ' RETURNING id';
        }
    } else if (/^\s*(UPDATE|DELETE)\b/i.test(sql)) {
        kind = 'modify';
    }

    return { sql: convertPlaceholders(sql), kind };
};

const remapRow = (row) => {
    let changed = null;
    for (const key of Object.keys(row)) {
        const camel = CAMEL_MAP.get(key);
        if (camel && camel !== key) {
            if (!changed) changed = { ...row };
            changed[camel] = row[key];
            delete changed[key];
        }
    }
    return changed || row;
};

const run = async (executor, text, params = []) => {
    const { sql, kind } = translate(text);
    const result = await executor.query(sql, params);

    if (kind === 'select') {
        const rows = result.rows.map(remapRow);
        return { value: rows, fields: result.fields };
    }

    if (kind === 'insert') {
        const first = result.rows && result.rows[0];
        return {
            value: {
                insertId: first && first.id !== undefined ? Number(first.id) : 0,
                affectedRows: result.rowCount,
                rowCount: result.rowCount
            },
            fields: undefined
        };
    }

    return {
        value: {
            insertId: 0,
            affectedRows: result.rowCount || 0,
            rowCount: result.rowCount || 0,
            rows: result.rows || [] // preserves RETURNING values on UPDATE/DELETE
        },
        fields: undefined
    };
};

const ensurePool = () => {
    if (!pool) {
        pool = new Pool(buildConfig());
        pool.on('error', (error) => {
            console.error('Erro inesperado no pool Postgres:', error.message);
        });
    }
    return pool;
};

const poolFacade = {
    execute: async (text, params) => {
        const { value, fields } = await run(ensurePool(), text, params);
        return [value, fields];
    },
    query: async (text, params) => {
        const { value, fields } = await run(ensurePool(), text, params);
        return [value, fields];
    },
    getConnection: async () => {
        const client = await ensurePool().connect();
        const wrap = async (text, params) => {
            const { value, fields } = await run(client, text, params);
            return [value, fields];
        };
        return {
            query: wrap,
            execute: wrap,
            beginTransaction: () => client.query('BEGIN'),
            commit: () => client.query('COMMIT'),
            rollback: () => client.query('ROLLBACK'),
            release: () => client.release()
        };
    },
    end: async () => {
        if (pool) {
            await pool.end();
            pool = null;
        }
    }
};

const connectDB = async () => {
    try {
        const result = await ensurePool().query('SELECT NOW() AS now');
        console.log('Database connected successfully (Postgres)');
        console.log('Database time:', result.rows[0].now);
        isConnected = true;
    } catch (error) {
        isConnected = false;
        console.error('Database connection error:', error.message);
        throw error;
    }
};

const query = async (text, params) => {
    if (!isConnected) {
        throw new Error('Database não conectado');
    }
    try {
        const { value } = await run(ensurePool(), text, params);
        return value;
    } catch (error) {
        console.error('Query error:', error.message, '|', String(text).slice(0, 120));
        throw error;
    }
};

const createTables = async () => {};

const isDatabaseConnected = () => isConnected;

module.exports = {
    connectDB,
    query,
    createTables,
    pool: poolFacade,
    getConnection: poolFacade.getConnection,
    isDatabaseConnected
};

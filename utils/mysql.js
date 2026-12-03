const mysql = require('mysql2/promise');
const fs = require('fs').promises;
const path = require('path');
const runtimeMetrics = require('./runtimeMetrics');

let pool = null;
const SLOW_QUERY_MS = parseInt(process.env.MYSQL_SLOW_QUERY_MS || '1000', 10);

function getMysqlConfig() {
    return {
        host: process.env.MYSQL_HOST || '127.0.0.1',
        port: parseInt(process.env.MYSQL_PORT || '3306', 10),
        user: process.env.MYSQL_USER || 'root',
        password: process.env.MYSQL_PASSWORD || '',
        database: process.env.MYSQL_DATABASE || 'ptaszunio',
        waitForConnections: true,
        connectionLimit: parseInt(process.env.MYSQL_CONNECTION_LIMIT || '10', 10),
        queueLimit: 0,
        charset: 'utf8mb4',
        multipleStatements: false,
        enableKeepAlive: true,
    };
}

async function initPool() {
    if (pool) return pool;
    pool = mysql.createPool(getMysqlConfig());
    return pool;
}

async function query(sql, params = []) {
    const startedAt = Date.now();
    try {
        const p = await initPool();
        const [rows] = await p.query(sql, params);
        recordQueryMetric('query', sql, params, startedAt);
        return rows;
    } catch (error) {
        recordQueryMetric('query', sql, params, startedAt, error);
        throw error;
    }
}

async function queryOne(sql, params = []) {
    const rows = await query(sql, params);
    return rows && rows.length > 0 ? rows[0] : null;
}

async function execute(sql, params = []) {
    const startedAt = Date.now();
    try {
        const p = await initPool();
        const [result] = await p.execute(sql, params);
        recordQueryMetric('execute', sql, params, startedAt);
        return result;
    } catch (error) {
        recordQueryMetric('execute', sql, params, startedAt, error);
        throw error;
    }
}

function recordQueryMetric(type, sql, params, startedAt, error = null) {
    const durationMs = Date.now() - startedAt;
    const condensedSql = String(sql || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const paramCount = Array.isArray(params) ? params.length : 0;
    const slow = durationMs >= SLOW_QUERY_MS;

    runtimeMetrics.recordDbQuery({
        type,
        sql: condensedSql,
        durationMs,
        paramCount,
        slow,
        error: error ? (error.message || String(error)) : null,
    });

    if (slow && global.Ptaszunio?.logger?.warn) {
        global.Ptaszunio.logger.warn('[DB] Wolne zapytanie', {
            type,
            durationMs,
            paramCount,
            sql: condensedSql,
            error: error ? (error.message || String(error)) : null,
        });
    }
}

function prepare(sql) {
    return {
        get: async (...params) => queryOne(sql, params),
        all: async (...params) => query(sql, params),
        run: async (...params) => execute(sql, params),
    };
}

async function exec(sql) {
    return query(sql);
}

async function tableExists(tableName) {
    const rows = await query(
        'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
        [tableName],
    );
    return rows && rows.length > 0;
}

async function ensureColumns(tableName, columns = []) {
    if (!columns.length) return;
    const hasTable = await tableExists(tableName);
    if (!hasTable) return;

    const rows = await query(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?',
        [tableName],
    );
    const existing = new Set(
        rows
            .map((row) => row.COLUMN_NAME || row.column_name)
            .filter(Boolean)
            .map((name) => name.toLowerCase()),
    );

    for (const column of columns) {
        const columnName = column?.name;
        const definition = column?.definition;
        if (!columnName || !definition) continue;
        if (existing.has(columnName.toLowerCase())) continue;
        await execute(`ALTER TABLE \`${tableName}\` ADD COLUMN \`${columnName}\` ${definition}`);
    }
}

async function closePool() {
    if (!pool) return;
    await pool.end();
    pool = null;
}

function splitSqlStatements(sql) {
    return sql
        .split(/;\s*\n/)
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0);
}

async function runMigrationsFromFile(filePath) {
    const absPath = path.resolve(filePath);
    const sql = await fs.readFile(absPath, 'utf8');
    const statements = splitSqlStatements(sql);

    for (const statement of statements) {
        try {
            await execute(statement);
        } catch (error) {
            if (error && (error.code === 'ER_DUP_KEYNAME' || error.errno === 1061)) {
                continue;
            }
            throw error;
        }
    }
}

module.exports = {
    initPool,
    query,
    queryOne,
    execute,
    prepare,
    exec,
    ensureColumns,
    closePool,
    runMigrationsFromFile,
    getMysqlConfig,
};

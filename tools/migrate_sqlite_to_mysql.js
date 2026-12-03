const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '../.env') });

const db = require('../utils/mysql');

function parseArgs(argv) {
    const args = { sqlite: 'database.db', truncate: false };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--sqlite' && argv[i + 1]) {
            args.sqlite = argv[i + 1];
            i += 1;
        } else if (arg === '--truncate') {
            args.truncate = true;
        }
    }
    return args;
}

async function listMysqlTables() {
    const rows = await db.query(
        'SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE()'
    );
    return new Set(rows.map((row) => row.table_name || row.TABLE_NAME).filter(Boolean));
}

async function listMysqlColumns(tableName) {
    const rows = await db.query(
        'SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ?',
        [tableName]
    );
    return new Set(
        rows
            .map((row) => row.column_name || row.COLUMN_NAME)
            .filter(Boolean)
            .map((name) => name.toLowerCase())
    );
}

function listSqliteTables(sqlite) {
    return sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
        .all()
        .map((row) => row.name)
        .filter(Boolean);
}

function listSqliteColumns(sqlite, tableName) {
    return sqlite
        .prepare(`PRAGMA table_info(${tableName})`)
        .all()
        .map((row) => row.name)
        .filter(Boolean);
}

async function migrateTable(sqlite, tableName, truncate) {
    const mysqlColumns = await listMysqlColumns(tableName);
    const sqliteColumns = listSqliteColumns(sqlite, tableName);
    const columns = sqliteColumns.filter((col) => mysqlColumns.has(col.toLowerCase()));

    if (columns.length === 0) {
        console.log(`[SKIP] ${tableName}: no matching columns`);
        return;
    }

    if (truncate) {
        await db.execute(`TRUNCATE TABLE \`${tableName}\``);
    }

    const countRow = sqlite
        .prepare(`SELECT COUNT(*) as count FROM ${tableName}`)
        .get();
    const total = countRow?.count || 0;
    if (total === 0) {
        console.log(`[OK] ${tableName}: 0 rows`);
        return;
    }

    const batchSize = 200;
    const selectSql = `SELECT ${columns.join(', ')} FROM ${tableName} LIMIT ? OFFSET ?`;
    const selectStmt = sqlite.prepare(selectSql);

    for (let offset = 0; offset < total; offset += batchSize) {
        const rows = selectStmt.all(batchSize, offset);
        if (!rows.length) break;

        const placeholders = rows
            .map(() => `(${columns.map(() => '?').join(', ')})`)
            .join(', ');
        const insertSql = `INSERT IGNORE INTO \`${tableName}\` (${columns
            .map((col) => `\`${col}\``)
            .join(', ')}) VALUES ${placeholders}`;
        const values = [];
        for (const row of rows) {
            for (const col of columns) {
                values.push(row[col]);
            }
        }

        await db.execute(insertSql, values);
    }

    console.log(`[OK] ${tableName}: migrated ${total} rows`);
}

async function run() {
    const args = parseArgs(process.argv.slice(2));
    const sqlitePath = path.resolve(process.cwd(), args.sqlite);

    const config = {
        host: process.env.MYSQL_HOST || '127.0.0.1',
        port: process.env.MYSQL_PORT || 3306,
        user: process.env.MYSQL_USER || 'root',
        password: process.env.MYSQL_PASSWORD || '',
        database: process.env.MYSQL_DATABASE || 'ptaszunio',
    };

    console.log('[INFO] MySQL config:');
    console.log(`  Host: ${config.host}`);
    console.log(`  Port: ${config.port}`);
    console.log(`  User: ${config.user}`);
    console.log(`  Database: ${config.database}`);
    console.log();

    if (!fs.existsSync(sqlitePath)) {
        console.error(`[ERROR] SQLite file not found: ${sqlitePath}`);
        process.exit(1);
    }

    let Database;
    try {
        Database = require('better-sqlite3');
    } catch (error) {
        console.error('[ERROR] Missing dependency: better-sqlite3');
        console.error('Install it with: npm install better-sqlite3');
        process.exit(1);
    }

    const sqlite = new Database(sqlitePath, { readonly: true });

    try {
        console.log('[INFO] Initializing MySQL pool...');
        await db.initPool();
        console.log('[OK] MySQL pool initialized');
        
        await db.execute('SET FOREIGN_KEY_CHECKS = 0');

        const mysqlTables = await listMysqlTables();
        const sqliteTables = listSqliteTables(sqlite);
        const tables = sqliteTables.filter((name) => mysqlTables.has(name));

        if (tables.length === 0) {
            console.log('[INFO] No matching tables found between SQLite and MySQL.');
            return;
        }

        console.log(`[INFO] Tables to migrate: ${tables.join(', ')}`);
        console.log();
        for (const tableName of tables) {
            await migrateTable(sqlite, tableName, args.truncate);
        }

        console.log('[DONE] Migration finished.');
    } finally {
        try {
            await db.execute('SET FOREIGN_KEY_CHECKS = 1');
        } catch {}
        try {
            sqlite.close();
        } catch {}
        await db.closePool();
    }
}

run().catch((error) => {
    console.error('[FATAL] Migration failed:', error);
    process.exit(1);
});

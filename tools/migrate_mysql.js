const path = require('path');
const db = require('../utils/mysql');

async function run() {
    try {
        await db.initPool();
        await db.runMigrationsFromFile(path.join(__dirname, '../migrations/mysql_schema.sql'));
        console.log('[MYSQL] Migration completed');
        await db.closePool();
    } catch (error) {
        console.error('[MYSQL] Migration failed:', error);
        process.exitCode = 1;
    }
}

run();

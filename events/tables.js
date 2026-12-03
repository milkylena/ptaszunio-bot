const path = require('path');
const db = require('../utils/mysql');
let chalk;

module.exports = async (bot) => {
    try {
        chalk = (await import('chalk')).default;
    } catch (e) {
        if (typeof bot.logger !== 'undefined') {
            bot.logger.error("Failed to load 'chalk' in tables.js. Colors disabled.", e);
        } else {
            console.error("Failed to load 'chalk' in tables.js.", e);
        }
        chalk = (text) => text;
    }

    await db.initPool();
    bot.db = db;

    bot.once('clientReady', async () => {
        if (bot.logger) {
            bot.logger.debug('[DB] Running MySQL migrations...');
        }

        try {
            await db.runMigrationsFromFile(path.join(__dirname, '../migrations/mysql_schema.sql'));
            await db.ensureColumns('guilds', [
                { name: 'logsChannel', definition: 'VARCHAR(64)' },
                { name: 'autoVoiceChannel', definition: 'VARCHAR(64)' },
                { name: 'autoVoiceName', definition: 'VARCHAR(255)' },
                { name: 'auto_link_download_enabled', definition: 'TINYINT(1) DEFAULT 0' }
            ]);
            await db.ensureColumns('adsCheck', [
                { name: 'createdAt', definition: 'BIGINT DEFAULT 0' },
                { name: 'status', definition: "VARCHAR(16) DEFAULT 'pending'" },
                { name: 'suspicionScore', definition: 'INT DEFAULT 0' },
                { name: 'wyslana', definition: 'TINYINT(1) DEFAULT 0' }
            ]);
            await db.ensureColumns('adsCheck_bot', [
                { name: 'createdAt', definition: 'BIGINT DEFAULT 0' },
                { name: 'status', definition: "VARCHAR(16) DEFAULT 'pending'" },
                { name: 'suspicionScore', definition: 'INT DEFAULT 0' },
                { name: 'wyslana', definition: 'TINYINT(1) DEFAULT 0' }
            ]);
            await db.ensureColumns('ads', [
                { name: 'tags', definition: 'TEXT' }
            ]);
            const adCategoryRow = await db.queryOne('SELECT name FROM ad_categories LIMIT 1');
            if (!adCategoryRow) {
                await db.execute(
                    "INSERT INTO ad_categories (name, display_name, description, isActive) VALUES ('serwery', 'Serwery', 'Reklamy serwerow Discord', 1)"
                );
                await db.execute(
                    "INSERT INTO ad_categories (name, display_name, description, isActive) VALUES ('boty', 'Boty', 'Reklamy botow Discord', 1)"
                );
            }
            if (bot.logger) {
                bot.logger.debug('[DB] MySQL schema ready');
            }
        } catch (error) {
            if (bot.logger) {
                bot.logger.error('[DB] MySQL migration failed:', error);
            } else {
                console.error('[DB] MySQL migration failed:', error);
            }
        }
    });
};

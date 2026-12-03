const db = require('./mysql');

async function initializeTable() {
    try {
        const schema = `
            CREATE TABLE IF NOT EXISTS custom_short_links (
                id INT AUTO_INCREMENT PRIMARY KEY,
                guildId VARCHAR(64) NOT NULL,
                userId VARCHAR(64) NOT NULL,
                slug VARCHAR(64) NOT NULL UNIQUE,
                target_url TEXT NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                clicks INT DEFAULT 0,
                is_active TINYINT(1) DEFAULT 1,
                
                INDEX idx_guild (guildId),
                INDEX idx_user (userId),
                INDEX idx_slug (slug),
                INDEX idx_created (created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        `;

        await db.query(schema);
        return true;
    } catch (error) {
        console.error('[CustomLinks] Failed to initialize table:', error.message);
        return false;
    }
}

async function getGuildLinks(guildId) {
    try {
        const links = await db.query(
            'SELECT id, slug, target_url, created_at, clicks, is_active FROM custom_short_links WHERE guildId = ? ORDER BY created_at DESC',
            [guildId]
        );
        return links || [];
    } catch (error) {
        console.error('[CustomLinks] Error fetching guild links:', error);
        return [];
    }
}

async function getLinkBySlug(slug) {
    try {
        const link = await db.queryOne(
            'SELECT id, guildId, userId, slug, target_url, clicks, is_active FROM custom_short_links WHERE slug = ? AND is_active = 1',
            [slug]
        );
        return link || null;
    } catch (error) {
        console.error('[CustomLinks] Error fetching link by slug:', error);
        return null;
    }
}

async function createLink(guildId, userId, slug, targetUrl) {
    try {
        await db.query(
            'INSERT INTO custom_short_links (guildId, userId, slug, target_url) VALUES (?, ?, ?, ?)',
            [guildId, userId, slug, targetUrl]
        );
        return true;
    } catch (error) {
        console.error('[CustomLinks] Error creating link:', error);
        return false;
    }
}

async function deleteLink(linkId) {
    try {
        await db.query('DELETE FROM custom_short_links WHERE id = ?', [linkId]);
        return true;
    } catch (error) {
        console.error('[CustomLinks] Error deleting link:', error);
        return false;
    }
}

async function incrementClicks(slug) {
    try {
        await db.query('UPDATE custom_short_links SET clicks = clicks + 1 WHERE slug = ?', [slug]);
        return true;
    } catch (error) {
        console.error('[CustomLinks] Error incrementing clicks:', error);
        return false;
    }
}

module.exports = {
    initializeTable,
    getGuildLinks,
    getLinkBySlug,
    createLink,
    deleteLink,
    incrementClicks
};

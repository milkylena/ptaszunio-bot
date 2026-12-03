const db = require('../../../utils/mysql');

module.exports = (app, bot) => {
    const cache = new Map();
    const ttlMs = parseInt(process.env.IP_BLOCK_CACHE_TTL_MS || '30000', 10);
    let blockedIPsTableChecked = false;
    let blockedIPsTableExists = true;

    async function ensureBlockedIPsTable() {
        if (blockedIPsTableChecked) return blockedIPsTableExists;
        blockedIPsTableChecked = true;
        try {
            const row = await db.queryOne(
                'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
                ['blocked_ips'],
            );
            blockedIPsTableExists = !!row;
        } catch {
            blockedIPsTableExists = false;
        }
        return blockedIPsTableExists;
    }

    async function isIPBlocked(ipAddress) {
        if (!ipAddress) return false;
        const hasTable = await ensureBlockedIPsTable();
        if (!hasTable) return false;

        const cached = cache.get(ipAddress);
        const now = Date.now();
        if (cached && now - cached.timestamp < ttlMs) return cached.blocked;

        const row = await db.queryOne('SELECT blocked FROM blocked_ips WHERE ipAddress = ? LIMIT 1', [ipAddress]);
        const blocked = row?.blocked === 1;
        cache.set(ipAddress, { blocked, timestamp: now });
        return blocked;
    }

    app.use(async (req, res, next) => {
        try {
            const clientIP =
                req.ip ||
                req.connection.remoteAddress ||
                req.socket.remoteAddress ||
                (req.connection.socket ? req.connection.socket.remoteAddress : null) ||
                req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
                req.headers['x-real-ip'] ||
                'unknown';

            const blocked = await isIPBlocked(clientIP);
            if (blocked) {
                return res.status(403).render('404', {
                    error: 'Twój adres IP jest zablokowany na stronie Ptaszunio.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            req.clientIP = clientIP;
            next();
        } catch (error) {
            bot.logger?.error('[IP_BLOCK_GUARD] Error checking IP block:', error);
            req.clientIP = req.ip || 'unknown';
            next();
        }
    });
};

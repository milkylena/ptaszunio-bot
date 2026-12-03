const db = require('../../../utils/mysql');

module.exports = (app, bot) => {
    const cache = new Map();
    const ttlMs = parseInt(process.env.BAN_CACHE_TTL_MS || '120000', 10);
    let bansTableChecked = false;
    let bansTableExists = true;

    async function ensureBansTable() {
        if (bansTableChecked) return bansTableExists;
        bansTableChecked = true;
        try {
            const row = await db.queryOne(
                'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
                ['bans'],
            );
            bansTableExists = !!row;
        } catch {
            bansTableExists = false;
        }
        return bansTableExists;
    }

    async function isBanned(userId) {
        if (!userId) return false;
        const hasTable = await ensureBansTable();
        if (!hasTable) return false;
        const cached = cache.get(userId);
        const now = Date.now();
        if (cached && now - cached.timestamp < ttlMs) return cached.banned;

        const row = await db.queryOne('SELECT banned, reason FROM bans WHERE userId = ? LIMIT 1', [userId]);
        const banned = row?.banned === 1;
        cache.set(userId, { banned, reason: row?.reason || null, timestamp: now });
        return banned;
    }

    app.use(async (req, res, next) => {
        try {
            if (!req.isAuthenticated || !req.isAuthenticated() || !req.user?.id) {
                return next();
            }
            const banned = await isBanned(req.user.id);
            if (!banned) return next();

            req.logout(() => {
                return res.status(403).render('banned', {
                    error: 'Twoje konto jest zablokowane na stronie Ptaszunio.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            });
        } catch (e) {
            return next();
        }
    });
};

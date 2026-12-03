const db = require('../../../utils/mysql');

const CACHE_DURATION = 5 * 60 * 1000;
const memoryCache = new Map();
const ALERT_CACHE_DURATION = 60 * 1000;
const ALERT_CACHE_KEY = 'site_alerts';
const SUPPORT_CACHE_DURATION = 2 * 60 * 1000;
const SUPPORT_TABLE_KEY = 'support_table_exists';

module.exports = (app, bot, config) => {
    app.use(async (req, res, next) => {
        if (req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
            return next();
        }

        res.locals.user = req.user;
        res.locals.isAdmin = req.user && config.adminIDs && config.adminIDs.includes(req.user.id);
        res.locals.success_msg = req.flash('success_msg');
        res.locals.error_msg = req.flash('error_msg');
        res.locals.formData = req.flash('formData')[0] || {};

        if (req.user) {
            const cacheKey = `userVotes_${req.user.id}`;
            const cached = memoryCache.get(cacheKey);
            if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
                res.locals.userVotes = cached.data;
            } else {
                let recentUserVotes = [];
                try {
                    recentUserVotes = await db.query(
                        'SELECT itemId, type, lastVoted FROM user_votes_cooldown WHERE userId = ?',
                        [req.user.id],
                    );
                } catch (error) {
                    console.error('[WEB] Failed to load user votes:', error.message);
                }
                const userVotesMap = new Map();
                const currentTime = Date.now();
                const COOLDOWN_DURATION = 3 * 60 * 60 * 1000;
                recentUserVotes.forEach((vote) => {
                    if (currentTime - vote.lastVoted < COOLDOWN_DURATION) {
                        userVotesMap.set(`${vote.type}-${vote.itemId}`, vote.lastVoted + COOLDOWN_DURATION);
                    }
                });
                res.locals.userVotes = userVotesMap;
                memoryCache.set(cacheKey, { data: userVotesMap, timestamp: Date.now() });
            }
        } else {
            res.locals.userVotes = new Map();
        }

        if (req.user) {
            const supportCacheKey = `support_user_${req.user.id}`;
            const cachedSupport = memoryCache.get(supportCacheKey);
            if (cachedSupport && Date.now() - cachedSupport.timestamp < SUPPORT_CACHE_DURATION) {
                res.locals.isSupportUser = cachedSupport.data;
            } else {
                try {
                    let hasTable = memoryCache.get(SUPPORT_TABLE_KEY);
                    if (!hasTable || Date.now() - hasTable.timestamp > SUPPORT_CACHE_DURATION) {
                        const row = await db.queryOne(
                            'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
                            ['support_users'],
                        );
                        hasTable = { data: !!row, timestamp: Date.now() };
                        memoryCache.set(SUPPORT_TABLE_KEY, hasTable);
                    }

                    let isSupportUser = false;
                    if (hasTable.data) {
                        const supportRow = await db.queryOne(
                            'SELECT userId FROM support_users WHERE userId = ? AND isActive = 1',
                            [req.user.id],
                        );
                        isSupportUser = !!supportRow;
                    }
                    res.locals.isSupportUser = isSupportUser;
                    memoryCache.set(supportCacheKey, { data: isSupportUser, timestamp: Date.now() });
                } catch {
                    res.locals.isSupportUser = false;
                }
            }
        } else {
            res.locals.isSupportUser = false;
        }

        if (req.user && !req.user.avatarURL) {
            try {
                const defaultAvatarIndex =
                    req.user.discriminator === '0'
                        ? (BigInt(req.user.id) >> 22n) % 6n
                        : parseInt(req.user.discriminator) % 5;
                req.user.avatarURL = req.user.avatar
                    ? `https://cdn.discordapp.com/avatars/${req.user.id}/${req.user.avatar}.${req.user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`
                    : `https://cdn.discordapp.com/embed/avatars/${defaultAvatarIndex}.png?size=128`;
            } catch {}
        }

        const alertsCached = memoryCache.get(ALERT_CACHE_KEY);
        if (alertsCached && Date.now() - alertsCached.timestamp < ALERT_CACHE_DURATION) {
            res.locals.siteAlerts = alertsCached.data;
        } else {
            try {
                const alerts = await db.query(
                    'SELECT alertId, content, color, timestamp FROM alerts ORDER BY timestamp DESC LIMIT 3',
                );
                const normalized = (alerts || []).map((row) => ({
                    id: row.alertId,
                    content: row.content,
                    color: row.color || '#8b5cf6',
                    timestamp: row.timestamp || null,
                }));
                res.locals.siteAlerts = normalized;
                memoryCache.set(ALERT_CACHE_KEY, { data: normalized, timestamp: Date.now() });
            } catch {
                res.locals.siteAlerts = [];
            }
        }

        next();
    });
};

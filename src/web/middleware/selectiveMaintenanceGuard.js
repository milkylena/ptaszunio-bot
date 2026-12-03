const {
    getSelectiveMaintenanceMatch,
    isOwnerUser,
} = require('../services/maintenanceMode');

module.exports = (app, bot) => {
    app.use(async (req, res, next) => {
        try {
            const path = req.path || '/';
            const isDashboardPath =
                /^\/dashboard\/\d{17,20}(?:\/|$)/.test(path) || /^\/api\/dashboard\/\d{17,20}(?:\/|$)/.test(path);

            if (!isDashboardPath) return next();
            if (path.startsWith('/admin')) return next();

            const match = await getSelectiveMaintenanceMatch({
                path,
                isOwner: isOwnerUser(bot, req.user?.id),
            });

            if (!match) return next();

            const reason = match.settings.reason || 'Wybrany element jest chwilowo w konserwacji.';
            const wantsJson =
                req.xhr ||
                req.headers.accept?.includes('application/json') ||
                path.startsWith('/api/');

            if (wantsJson) {
                return res.status(503).json({
                    success: false,
                    maintenance: true,
                    selective: true,
                    type: match.type,
                    key: match.key,
                    reason,
                });
            }

            return res.status(503).render('maintenance', {
                favicon: bot.user?.displayAvatarURL?.({ size: 128, extension: 'png' }) || '/favicon.ico',
                scope: 'dashboard',
                reason,
                updatedAt: match.settings.updatedAt || null,
            });
        } catch (error) {
            console.error('[WEB][SELECTIVE_MAINTENANCE] Middleware error:', error);
            return next();
        }
    });
};

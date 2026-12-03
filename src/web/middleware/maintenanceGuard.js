const { getState, isOwnerUser } = require('../services/maintenanceMode');

function shouldBypass(req) {
    const path = req.path || '/';

    if (
        path.startsWith('/admin') ||
        path.startsWith('/api') ||
        path.startsWith('/login') ||
        path.startsWith('/logout') ||
        path.startsWith('/auth') ||
        path.startsWith('/health') ||
        path.startsWith('/js-required') ||
        path.startsWith('/socket.io')
    ) {
        return true;
    }

    return false;
}

module.exports = (app, bot) => {
    app.use(async (req, res, next) => {
        try {
            if (shouldBypass(req)) return next();
            const scope = req.path.startsWith('/dashboard') ? 'dashboard' : 'site';
            const maintenance = await getState(scope);
            if (!maintenance.enabled) return next();
            if (maintenance.bypassOwners !== false && isOwnerUser(bot, req.user?.id)) return next();

            const wantsJson =
                req.xhr ||
                req.headers.accept?.includes('application/json') ||
                req.path.startsWith('/api/');

            if (wantsJson) {
                return res.status(503).json({
                    success: false,
                    maintenance: true,
                    reason: maintenance.reason || 'Prace serwisowe.',
                });
            }

            return res.status(503).render('maintenance', {
                favicon: bot.user?.displayAvatarURL?.({ size: 128, extension: 'png' }) || '/favicon.ico',
                scope,
                reason: maintenance.reason || 'Prace serwisowe.',
                updatedAt: maintenance.updatedAt || null,
            });
        } catch (error) {
            console.error('[WEB][MAINTENANCE] Middleware error:', error);
            return next();
        }
    });
};

const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

module.exports = (bot) => {
    router.get('/top', async (req, res) => {
        try {
            const limit = 20;
            const rows = await db.query(
                `SELECT serverId, SUM(viewCount) as views, SUM(clickCount) as clicks
         FROM server_statistics
         WHERE YEAR(date) = YEAR(CURDATE()) AND MONTH(date) = MONTH(CURDATE())
         GROUP BY serverId
         ORDER BY views DESC
         LIMIT ?`,
                [limit],
            );

            const items = (rows || []).map((row) => {
                const guild = bot.guilds.cache.get(row.serverId);
                return {
                    id: row.serverId,
                    name: guild?.name || 'Nieznany serwer',
                    icon: guild?.iconURL({ dynamic: true, size: 128 }) || null,
                    memberCount: guild?.memberCount || 0,
                    views: row.views || 0,
                    clicks: row.clicks || 0,
                };
            });

            res.render('top', {
                pageTitle: 'Top Serwery - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                items,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading top page:', error);
            return res.status(500).render('404', {
                error: 'Błąd przy ładowaniu rankingu serwerów',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

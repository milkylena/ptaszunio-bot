const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

function getClientIp(req) {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded && typeof forwarded === 'string') {
        return forwarded.split(',')[0].trim();
    }
    return req.ip || null;
}

module.exports = (bot) => {
    router.get('/out/server/:id', async (req, res) => {
        const guildId = req.params.id;

        try {
            const guildData = await db.queryOne('SELECT invite FROM guilds WHERE guildId = ?', [guildId]);
            const invite = guildData?.invite || null;

            try {
                await db.execute(
                    'INSERT INTO view_logs (serverId, userId, ipAddress, country, userAgent, referer, viewedAt, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [
                        guildId,
                        req.user?.id || null,
                        getClientIp(req),
                        req.headers['cf-ipcountry'] ||
                            req.headers['x-vercel-ip-country'] ||
                            req.headers['x-country'] ||
                            null,
                        req.headers['user-agent'] || null,
                        req.get('referer') || null,
                        Date.now(),
                        'click',
                    ],
                );

                await db.execute(
                    'INSERT INTO server_statistics (serverId, date, clickCount) VALUES (?, CURDATE(), 1) ON DUPLICATE KEY UPDATE clickCount = clickCount + 1',
                    [guildId],
                );
            } catch (logError) {
                console.error('[WEB_ERROR] Error logging server click:', logError);
            }

            if (invite) {
                return res.redirect(invite);
            }
            return res.redirect(`/server/${guildId}?error=${encodeURIComponent('Brak aktywnego linku zaproszenia')}`);
        } catch (error) {
            console.error('[WEB_ERROR] Error resolving invite:', error);
            return res.redirect(
                `/server/${guildId}?error=${encodeURIComponent('Nie udało się przekierować do zaproszenia')}`,
            );
        }
    });

    return router;
};

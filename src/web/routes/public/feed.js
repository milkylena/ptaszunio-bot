const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

module.exports = (bot) => {
    router.get('/feed', async (req, res) => {
        try {
            const limit = 30;
            const rows = await db.query(
                "SELECT id, short_description, tags, createdAt FROM ads WHERE category = 'serwery' ORDER BY createdAt DESC LIMIT ?",
                [limit],
            );

            const items = (rows || []).map((row) => {
                const guild = bot.guilds.cache.get(row.id);
                return {
                    id: row.id,
                    name: guild?.name || 'Nieznany serwer',
                    icon: guild?.iconURL({ dynamic: true, size: 128 }) || null,
                    memberCount: guild?.memberCount || 0,
                    short_description: row.short_description || 'Brak opisu',
                    tags: row.tags
                        ? row.tags
                              .split(',')
                              .map((t) => t.trim())
                              .filter(Boolean)
                        : [],
                    createdAt: row.createdAt || 0,
                };
            });

            res.render('feed', {
                pageTitle: 'Nowe Serwery - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                items,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading feed page:', error);
            return res.status(500).render('404', {
                error: 'Błąd przy ładowaniu aktywności',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

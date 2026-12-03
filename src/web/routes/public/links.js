module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();
    const db = require('../../../../utils/mysql');

    router.get('/:link', async (req, res) => {
        try {
            const customLink = req.params.link;

            async function fetchUserData(userId) {
                try {
                    const user = await bot.users.fetch(userId);
                    return {
                        username: user.username,
                        avatar: user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                    };
                } catch (error) {
                    return {
                        username: `Nieznany Użytkownik (${userId})`,
                        avatar: 'https://cdn.discordapp.com/embed/avatars/0.png',
                    };
                }
            }

            if (customLink.includes('.')) {
                return res.status(404).render('404', {
                    pageTitle: '404 - Ptaszunio',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const linkData = await db.queryOne('SELECT guildId FROM links WHERE link = ?', [customLink]);

            if (!linkData) {
                return res.status(404).render('404', {
                    pageTitle: '404 - Ptaszunio',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const guildId = linkData.guildId;

            const serverAd = await db.queryOne("SELECT * FROM ads WHERE id = ? AND category = 'serwery'", [guildId]);

            if (serverAd) {
                try {
                    await db.execute('UPDATE ads SET clicks = clicks + 1 WHERE id = ?', [guildId]);
                } catch (e) {
                }

                return res.redirect(`/server/${guildId}`);
            }

            const botAd = await db.queryOne('SELECT * FROM ads_bot WHERE clientId = ?', [guildId]);

            if (botAd) {
                try {
                    await db.execute('UPDATE ads_bot SET clicks = clicks + 1 WHERE clientId = ?', [guildId]);
                } catch (e) {
                }

                return res.redirect(`/bot/${guildId}`);
            }

            res.status(404).render('404', {
                pageTitle: '404 - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd przy obsłudze linku:', error);
            res.status(500).render('404', {
                pageTitle: 'Błąd - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

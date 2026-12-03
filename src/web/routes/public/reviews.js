const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

const CACHE_DURATION = 5 * 60 * 1000;
const cache = new Map();

module.exports = (bot) => {
    router.get('/reviews', async (req, res) => {
        try {
            const cacheKey = 'reviews_data_v5';
            const cached = cache.get(cacheKey);

            if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
                return res.render('reviews', {
                    ...cached.data,
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                    user: req.user,
                    isAdmin: res.locals.isAdmin,
                    REVIEWS_CHANNEL_ID: process.env.REVIEWS_CHANNEL_ID || 'default-channel-id',
                });
            }

            let reviews = [];
            try {
                reviews = await db.query(
                    'SELECT reviewId, userId, guildId, reviewContent AS reviewContent, timestamp FROM user_reviews ORDER BY timestamp DESC LIMIT 20',
                );

                reviews = await Promise.all(
                    reviews.map(async (review) => {
                        let userData = { username: 'Nieznany Użytkownik', avatarURL: '/default-avatar.png' };
                        let guildData = { guildName: null, guildIconURL: null };

                        try {
                            const user = await bot.users.fetch(review.userId);
                            userData = {
                                username: user.tag || user.username,
                                avatarURL: user.displayAvatarURL({ dynamic: true, size: 64, format: 'png' }),
                            };
                        } catch (error) {
                            console.warn(
                                `[WEB_WARNING] Nie można pobrać danych użytkownika ${review.userId}:`,
                                error.message,
                            );
                        }

                        if (review.guildId) {
                            try {
                                const guild = await bot.guilds.fetch(review.guildId);
                                guildData = {
                                    guildName: guild.name,
                                    guildIconURL:
                                        guild.iconURL({ dynamic: true, size: 32, format: 'png' }) ||
                                        '/default-avatar.png',
                                };
                            } catch (error) {
                                console.warn(
                                    `[WEB_WARNING] Nie można pobra�� danych gildii ${review.guildId}:`,
                                    error.message,
                                );
                            }
                        }

                        return {
                            reviewId: review.reviewId,
                            userId: review.userId,
                            guildId: review.guildId,
                            reviewContent: review.reviewContent || 'Brak treści recenzji',
                            timestamp: review.timestamp,
                            userName: userData.username,
                            userAvatarURL: userData.avatarURL,
                            guildName: guildData.guildName,
                            guildIconURL: guildData.guildIconURL,
                        };
                    }),
                );
            } catch (error) {
                console.error('[WEB_ERROR] Błąd podczas pobierania recenzji dla strony /reviews:', error.stack);
                reviews = [];
            }

            const data = {
                pageTitle: 'Recenzje Użytkowników',
                reviews,
                botClientId: bot.user.id,
                botAvatarURL: bot.user.displayAvatarURL({ dynamic: true, size: 512 }),
                REVIEWS_CHANNEL_ID: process.env.REVIEWS_CHANNEL_ID || 'default-channel-id',
            };

            cache.set(cacheKey, { data, timestamp: Date.now() });

            res.render('reviews', {
                ...data,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                isAdmin: res.locals.isAdmin,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /reviews route:', error.stack);
            res.status(500).render('404', {
                error: 'Błąd podczas ładowania recenzji.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/login');
    }
    return next();
}

async function isBotAdmin(userId) {
    const ids = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    return ids.includes(userId);
}

module.exports = (bot) => {
    router.get('/add-server-ad', ensureAuthenticated, async (req, res) => {
        try {
            const userId = req.user.id;
            const userGuilds = [];

            for (const [guildId, guild] of bot.guilds.cache) {
                if (guild.ownerId === userId) {
                    const existingAd = await db.queryOne("SELECT id FROM ads WHERE id = ? AND category = 'serwery'", [
                        guildId,
                    ]);

                    if (!existingAd) {
                        const isPremium = await db.queryOne(
                            'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                            [guildId, Date.now()],
                        );
                        userGuilds.push({
                            id: guildId,
                            name: guild.name,
                            icon: guild.iconURL({ dynamic: true, size: 128 }),
                            memberCount: guild.memberCount,
                            isPremium: !!isPremium,
                            hasAd: false,
                        });
                    }
                }
            }

            if (userGuilds.length === 0) {
                return res.render('add_server_ad', {
                    pageTitle: 'Dodaj reklamę serwera - Ptaszunio',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                    user: req.user,
                    userGuilds: [],
                    categories: [
                        'Gaming',
                        'Społeczność',
                        'Muzyka',
                        'Technologia',
                        'Edukacja',
                        'Rozrywka',
                        'Sport',
                        'Anime/Manga',
                        'Roleplaying',
                        'Wirtual',
                        'Inne',
                    ],
                    message:
                        'Nie masz serwerów dostępnych do dodania reklamy. Wszystkie Twoje serwery mają już reklamy lub nie jesteś właścicielem.',
                    error: null,
                });
            }

            res.render('add_server_ad', {
                pageTitle: 'Dodaj reklamę serwera - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                userGuilds,
                categories: [
                    'Gaming',
                    'Społeczność',
                    'Muzyka',
                    'Technologia',
                    'Edukacja',
                    'Rozrywka',
                    'Sport',
                    'Anime/Manga',
                    'Roleplaying',
                    'Wirtual',
                    'Inne',
                ],
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading add-server-ad page:', error);
            return res.status(500).render('404', {
                error: 'Błąd przy ładowaniu strony',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/add-server-ad', ensureAuthenticated, async (req, res) => {
        try {
            const userId = req.user.id;
            const { guildId, short_description, content, tags, color, image, customLink } = req.body;

            if (!guildId || typeof guildId !== 'string') {
                return res.redirect(`/add-server-ad?error=${encodeURIComponent('Brak wybranego serwera')}`);
            }

            const guild = bot.guilds.cache.get(guildId);
            if (!guild || guild.ownerId !== userId) {
                return res.redirect(
                    `/add-server-ad?error=${encodeURIComponent('Nie jesteś właścicielem tego serwera')}`,
                );
            }

            const existingAd = await db.queryOne("SELECT id FROM ads WHERE id = ? AND category = 'serwery'", [guildId]);
            if (existingAd) {
                return res.redirect(
                    `/add-server-ad?error=${encodeURIComponent('Ten serwer ma już reklamę. Edytuj ją zamiast tworzyć nową.')}`,
                );
            }

            if (!short_description || short_description.trim().length < 10 || short_description.length > 132) {
                return res.redirect(`/add-server-ad?error=${encodeURIComponent('Krótki opis musi mieć 10-132 znaki')}`);
            }

            if (!content || content.trim().length < 30 || content.length > 1000) {
                return res.redirect(
                    `/add-server-ad?error=${encodeURIComponent('Długi opis musi mieć 30-1000 znaków')}`,
                );
            }

            if (!tags || tags.length === 0) {
                return res.redirect(
                    `/add-server-ad?error=${encodeURIComponent('Wybierz co najmniej jedną kategorię')}`,
                );
            }

            let selectedTags = typeof tags === 'string' ? [tags] : Array.isArray(tags) ? tags : [];
            selectedTags = selectedTags.filter(Boolean);

            if (selectedTags.length === 0) {
                return res.redirect(
                    `/add-server-ad?error=${encodeURIComponent('Wybierz co najmniej jedną kategorię')}`,
                );
            }

            const validCategories = [
                'Gaming',
                'Społeczność',
                'Muzyka',
                'Technologia',
                'Edukacja',
                'Rozrywka',
                'Sport',
                'Anime/Manga',
                'Roleplaying',
                'Wirtual',
                'Inne',
            ];

            for (const tag of selectedTags) {
                if (!validCategories.includes(tag)) {
                    return res.redirect(
                        `/add-server-ad?error=${encodeURIComponent('Nieprawidłowa kategoria: ' + tag)}`,
                    );
                }
            }

            let finalColor = null;
            let finalImage = null;
            let finalCustomLink = null;

            const isPremium = await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [guildId, Date.now()],
            );

            if (isPremium) {
                if (color && typeof color === 'string') {
                    const cleanColor = color.trim().startsWith('#') ? color.trim() : '#' + color.trim();
                    if (/^#[0-9A-Fa-f]{6}$/.test(cleanColor)) {
                        finalColor = cleanColor;
                    }
                }

                if (image && typeof image === 'string') {
                    image = image.trim();
                    if (image) {
                        try {
                            new URL(image);
                            finalImage = image;
                        } catch {
                        }
                    }
                }

                if (customLink && typeof customLink === 'string') {
                    customLink = customLink.trim();
                    if (customLink) {
                        try {
                            new URL(customLink);
                            finalCustomLink = customLink;
                        } catch {
                        }
                    }
                }
            }

            const blacklistedPhrases = ['@everyone', '@here', '<@&', 'phishing', 'malware', 'scam'];
            for (const phrase of blacklistedPhrases) {
                if (content.includes(phrase) || short_description.includes(phrase)) {
                    return res.redirect(
                        `/add-server-ad?error=${encodeURIComponent('Reklama zawiera zakazane elementy')}`,
                    );
                }
            }

            await db.execute(
                'INSERT INTO ads (id, content, userId, category, image, color, customLink, short_description, tags, createdAt, total_votes, wyslana) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)',
                [
                    guildId,
                    content,
                    userId,
                    'serwery',
                    finalImage,
                    finalColor,
                    finalCustomLink,
                    short_description,
                    selectedTags.join(','),
                    Date.now(),
                ],
            );

            return res.redirect(
                `/server/${guildId}?message=${encodeURIComponent('Reklama serwera została pomyślnie dodana!')}`,
            );
        } catch (error) {
            console.error('[WEB_ERROR] Error adding server ad:', error);
            return res.redirect(`/add-server-ad?error=${encodeURIComponent('Błąd przy dodawaniu reklamy')}`);
        }
    });

    return router;
};

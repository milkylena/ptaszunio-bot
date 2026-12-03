const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { marked } = require('marked');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/login');
    }
    return next();
}

function getOwnerSet(bot) {
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    return new Set([...envOwners, ...configOwners]);
}

async function isBotAdmin(userId, bot) {
    const ownerSet = getOwnerSet(bot);
    return ownerSet.has(userId);
}

function normalizeUrl(value) {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://${trimmed}`;
}

const PREDEFINED_CATEGORIES = [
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

module.exports = (bot) => {
    router.get('/server/:id/edit', ensureAuthenticated, async (req, res) => {
        try {
            const guildId = req.params.id;
            const userId = req.user.id;

            const guild = bot.guilds.cache.get(guildId);
            if (!guild) {
                return res.status(404).render('404', {
                    error: 'Serwer nie znaleziony lub bot nie jest na tym serwerze.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const isOwner = guild.ownerId === userId;
            const isAdmin = await isBotAdmin(userId, bot);

            if (!isOwner && !isAdmin) {
                return res.status(403).render('404', {
                    error: 'Tylko właściciel serwera może edytować tę reklamę.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const adData = await db.queryOne("SELECT * FROM ads WHERE id = ? AND category = 'serwery'", [guildId]);
            if (!adData) {
                return res.status(404).render('404', {
                    error: 'Reklama tego serwera nie została jeszcze utworzona.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const currentTags = adData.tags
                ? adData.tags
                      .split(',')
                      .map((t) => t.trim())
                      .filter(Boolean)
                : [];
            const isPremium = !!(await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [guildId, Date.now()],
            ));

            res.render('edit_server', {
                guildId,
                guild,
                adData,
                currentTags,
                categories: PREDEFINED_CATEGORIES,
                isPremium,
                user: req.user,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading edit server page:', error.stack);
            res.status(500).render('404', {
                error: 'Wystąpił błąd podczas ładowania strony edycji.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/server/:id/edit', ensureAuthenticated, async (req, res) => {
        try {
            const guildId = req.params.id;
            const userId = req.user.id;

            const guild = bot.guilds.cache.get(guildId);
            if (!guild) {
                return res.redirect(`/server/${guildId}/edit?error=${encodeURIComponent('Serwer nie znaleziony.')}`);
            }

            const isOwner = guild.ownerId === userId;
            const isAdmin = await isBotAdmin(userId, bot);

            if (!isOwner && !isAdmin) {
                return res.redirect(`/server/${guildId}/edit?error=${encodeURIComponent('Brak uprawnień.')}`);
            }

            const adData = await db.queryOne("SELECT * FROM ads WHERE id = ? AND category = 'serwery'", [guildId]);
            if (!adData) {
                return res.redirect(`/server/${guildId}/edit?error=${encodeURIComponent('Reklama nie istnieje.')}`);
            }

            const { short_description, content, tags, color, image, customLink } = req.body;

            if (!short_description || short_description.trim().length < 10) {
                return res.redirect(
                    `/server/${guildId}/edit?error=${encodeURIComponent('Krótki opis musi mieć minimum 10 znaków.')}`,
                );
            }

            if (!content || content.trim().length < 30) {
                return res.redirect(
                    `/server/${guildId}/edit?error=${encodeURIComponent('Długi opis musi mieć minimum 30 znaków.')}`,
                );
            }

            const shortDesc = short_description.trim().slice(0, 132);
            const longDesc = content.trim().slice(0, 1000);

            let selectedTags = [];
            if (Array.isArray(tags)) {
                selectedTags = tags.filter((t) => PREDEFINED_CATEGORIES.includes(t));
            } else if (typeof tags === 'string' && tags.trim()) {
                selectedTags = [tags].filter((t) => PREDEFINED_CATEGORIES.includes(t));
            }

            if (selectedTags.length === 0) {
                return res.redirect(
                    `/server/${guildId}/edit?error=${encodeURIComponent('Wybierz co najmniej jedną kategorię.')}`,
                );
            }

            const tagsString = selectedTags.join(',');

            const isPremium = !!(await db.queryOne('SELECT 1 FROM premium WHERE guildId = ?', [guildId]));

            let updateFields = {
                short_description: shortDesc,
                content: longDesc,
                tags: tagsString,
            };

            if (isPremium) {
                if (color && /^#?[0-9A-Fa-f]{6}$/.test(color.trim())) {
                    const cleanColor = color.trim().startsWith('#') ? color.trim().slice(1) : color.trim();
                    updateFields.color = cleanColor;
                }

                if (image && image.trim()) {
                    try {
                        const normalizedImage = normalizeUrl(image);
                        if (normalizedImage) {
                            new URL(normalizedImage);
                            updateFields.image = normalizedImage;
                        }
                    } catch {}
                }

                if (customLink && customLink.trim()) {
                    try {
                        const normalizedLink = normalizeUrl(customLink);
                        if (normalizedLink) {
                            new URL(normalizedLink);
                            updateFields.customLink = normalizedLink;
                        }
                    } catch {}
                }
            }

            const fieldNames = Object.keys(updateFields);
            const fieldValues = Object.values(updateFields);
            const setClause = fieldNames.map((f) => `${f} = ?`).join(', ');

            await db.execute(`UPDATE ads SET ${setClause} WHERE id = ?`, [...fieldValues, guildId]);

            const changes = fieldNames
                .map((field) => ({
                    field,
                    oldValue: adData?.[field] ?? null,
                    newValue: updateFields[field] ?? null,
                }))
                .filter((change) => String(change.oldValue ?? '') !== String(change.newValue ?? ''));

            if (changes.length > 0) {
                const now = Date.now();
                for (const change of changes) {
                    await db.execute(
                        'INSERT INTO ad_changes_history (adId, userId, field, oldValue, newValue, changedAt) VALUES (?, ?, ?, ?, ?, ?)',
                        [guildId, userId, change.field, change.oldValue, change.newValue, now],
                    );
                }
            }

            return res.redirect(
                `/server/${guildId}?message=${encodeURIComponent('Reklama zaktualizowana pomyślnie!')}`,
            );
        } catch (error) {
            console.error('[WEB_ERROR] Error updating server ad:', error.stack);
            return res.redirect(
                `/server/${req.params.id}/edit?error=${encodeURIComponent('Błąd aktualizacji reklamy.')}`,
            );
        }
    });

    return router;
};

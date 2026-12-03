const express = require('express');
const db = require('../../../../utils/mysql');
const { enrichBotAdRecord, getOwnerIds, isVerifier } = require('../../services/botAds');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        return res.redirect('/login');
    }
    return next();
}

function ensureOwner(bot) {
    const ownerIds = getOwnerIds(bot);

    return (req, res, next) => {
        if (!req.user || !ownerIds.has(req.user.id)) {
            return res.status(403).render('403', {
                error: 'Brak dostępu do panelu reklam.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
        return next();
    };
}

function ensureBotVerifier(bot) {
    return async (req, res, next) => {
        if (!req.user || !(await isVerifier(bot, req.user.id))) {
            return res.status(403).render('403', {
                error: 'Brak dostępu do kolejki weryfikacji botów.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
        return next();
    };
}

async function getPendingBots(bot) {
    const pendingRows = await db.query('SELECT * FROM adsCheck_bot WHERE status = ? ORDER BY createdAt ASC', ['pending']);

    return Promise.all(
        (pendingRows || []).map(async (row) => {
            const enriched = await enrichBotAdRecord(
                {
                    ...row,
                    userId: row.user || null,
                    id: row.clientId,
                    clientId: row.clientId,
                },
                bot,
            );

            let submitter = null;
            if (row.user) {
                submitter = bot.users.cache.get(row.user) || (await bot.users.fetch(row.user).catch(() => null));
            }

            return {
                ...row,
                ...enriched,
                submitterId: row.user || null,
                submitterName: submitter?.username || 'Nieznany użytkownik',
                submitterAvatar:
                    submitter?.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }) ||
                    'https://cdn.discordapp.com/embed/avatars/0.png',
                createdAtLabel: row.createdAt ? new Date(row.createdAt).toLocaleString('pl-PL') : 'Brak danych',
            };
        }),
    );
}

module.exports = (bot) => {
    const router = express.Router();
    const requireOwner = ensureOwner(bot);
    const requireVerifier = ensureBotVerifier(bot);

    router.get('/admin/bot-verification', ensureAuthenticated, requireVerifier, async (req, res) => {
        try {
            const pendingBots = await getPendingBots(bot);
            return res.render('admin/bot_verification', {
                pageTitle: 'Weryfikacja botów - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                pendingBots,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error rendering bot verification queue:', error);
            return res.status(500).render('404', {
                error: 'Nie udało się załadować kolejki weryfikacji botów.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/admin/bot-verification/:clientId/approve', ensureAuthenticated, requireVerifier, async (req, res) => {
        try {
            const clientId = String(req.params.clientId || '').trim();
            if (!/^\d{17,22}$/.test(clientId)) {
                return res.redirect('/admin/bot-verification?error=' + encodeURIComponent('Nieprawidłowe ID bota.'));
            }

            const pendingBot = await db.queryOne('SELECT * FROM adsCheck_bot WHERE clientId = ? AND status = ?', [
                clientId,
                'pending',
            ]);
            if (!pendingBot) {
                return res.redirect('/admin/bot-verification?error=' + encodeURIComponent('Nie znaleziono oczekującego zgłoszenia.'));
            }

            const existingBot = await db.queryOne('SELECT clientId FROM ads_bot WHERE clientId = ?', [clientId]);
            if (!existingBot) {
                await db.execute(
                    'INSERT INTO ads_bot (userId, id, clientId, content, wyslana, color, image, customLink, invite, total_votes, last_voted_timestamp, short_description, tags, last_sent, nsfw) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 0, ?, ?, 0, 0)',
                    [
                        pendingBot.user || null,
                        clientId,
                        clientId,
                        pendingBot.content || '',
                        pendingBot.color || null,
                        pendingBot.image || null,
                        pendingBot.customLink || null,
                        pendingBot.invite || null,
                        pendingBot.short_description || null,
                        pendingBot.tags || null,
                    ],
                );
            }

            await db.execute('DELETE FROM adsCheck_bot WHERE clientId = ?', [clientId]);
            return res.redirect(
                `/bot/${clientId}?message=${encodeURIComponent('Bot został zaakceptowany i trafił do katalogu.')}`,
            );
        } catch (error) {
            console.error('[WEB_ERROR] Error approving pending bot:', error);
            return res.redirect('/admin/bot-verification?error=' + encodeURIComponent('Nie udało się zaakceptować bota.'));
        }
    });

    router.post('/admin/bot-verification/:clientId/reject', ensureAuthenticated, requireVerifier, async (req, res) => {
        try {
            const clientId = String(req.params.clientId || '').trim();
            if (!/^\d{17,22}$/.test(clientId)) {
                return res.redirect('/admin/bot-verification?error=' + encodeURIComponent('Nieprawidłowe ID bota.'));
            }

            await db.execute('DELETE FROM adsCheck_bot WHERE clientId = ?', [clientId]);
            return res.redirect('/admin/bot-verification?message=' + encodeURIComponent('Zgłoszenie bota zostało odrzucone.'));
        } catch (error) {
            console.error('[WEB_ERROR] Error rejecting pending bot:', error);
            return res.redirect('/admin/bot-verification?error=' + encodeURIComponent('Nie udało się odrzucić zgłoszenia.'));
        }
    });

    router.get('/admin/ads', ensureAuthenticated, requireOwner, (req, res, next) => next());

    return router;
};

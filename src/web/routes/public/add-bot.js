const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { buildBotInvite, enrichBotAdRecord, fetchDiscordBotIdentity } = require('../../services/botAds');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        if (req.session) req.session.returnTo = req.originalUrl;
        return res.redirect('/login');
    }
    return next();
}

function isValidUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        new URL(url);
        return true;
    } catch {
        return false;
    }
}

module.exports = (bot) => {
    router.get('/api/add-bot/preview/:clientId', ensureAuthenticated, async (req, res) => {
        try {
            const clientId = String(req.params.clientId || '').trim();
            if (!/^\d{17,22}$/.test(clientId)) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowe ID bota.' });
            }

            const identity = await fetchDiscordBotIdentity(bot, clientId);
            if (!identity || !identity.bot) {
                return res.status(404).json({ success: false, error: 'Nie znaleziono bota o takim ID.' });
            }

            const existingAd = await db.queryOne('SELECT clientId FROM ads_bot WHERE clientId = ?', [clientId]);
            const pendingAd = await db.queryOne('SELECT clientId FROM adsCheck_bot WHERE clientId = ?', [clientId]);
            const enrichedBot = await enrichBotAdRecord({ clientId }, bot);

            return res.json({
                success: true,
                bot: {
                    id: enrichedBot.clientId,
                    name: enrichedBot.name,
                    icon: enrichedBot.icon,
                    createdAt: enrichedBot.createdAt,
                    invite: buildBotInvite(clientId, null),
                    activeServers: enrichedBot.activeServers,
                    serverCountSource: enrichedBot.serverCountSource,
                    verified: enrichedBot.verified,
                    exists: !!existingAd,
                    pending: !!pendingAd,
                },
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error generating add-bot preview:', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać danych bota.' });
        }
    });

    router.get('/add-bot', ensureAuthenticated, async (req, res) => {
        try {
            return res.render('add_bot', {
                pageTitle: 'Dodaj reklamę bota - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading add-bot page:', error);
            return res.status(500).render('404', {
                error: 'Błąd przy ładowaniu strony',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

const ALLOWED_BOT_TAGS = ['Moderacja', 'Muzyka', 'Zabawa', 'Ekonomia', 'Statystyki', 'Gry', 'Narzędzia', 'Poziomy', 'Wielofunkcyjny', 'Social', 'Weryfikacja', 'Tickety', 'NSFW'];

    router.post('/add-bot', ensureAuthenticated, async (req, res) => {
        try {
            const userId = req.user.id;
            let { clientId, short_description, content, invite, color, image, customLink } = req.body;
            let rawTags = req.body.tags;

            clientId = String(clientId || '').trim();
            short_description = String(short_description || '').trim();
            content = String(content || '').trim();
            invite = String(invite || '').trim();
            color = String(color || '').trim();
            image = String(image || '').trim();
            customLink = String(customLink || '').trim();

            const submittedTags = Array.isArray(rawTags)
                ? rawTags
                : String(rawTags || '').split(',').map((t) => t.trim()).filter(Boolean);
            const finalTags = submittedTags
                .map((t) => String(t).trim())
                .filter((t) => ALLOWED_BOT_TAGS.includes(t))
                .slice(0, 5);
            const finalTagsStr = finalTags.length > 0 ? finalTags.join(',') : null;

            if (!/^\d{17,22}$/.test(clientId)) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Nieprawidłowe ID bota')}`);
            }

            if (short_description.length < 10 || short_description.length > 132) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Krótki opis musi mieć 10-132 znaki')}`);
            }

            if (content.length < 30 || content.length > 1000) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Długi opis musi mieć 30-1000 znaków')}`);
            }

            const blacklistedPhrases = ['@everyone', '@here', '<@&', 'phishing', 'malware', 'scam'];
            for (const phrase of blacklistedPhrases) {
                if (content.includes(phrase) || short_description.includes(phrase)) {
                    return res.redirect(`/add-bot?error=${encodeURIComponent('Reklama zawiera zakazane elementy')}`);
                }
            }

            const existingAd = await db.queryOne('SELECT clientId FROM ads_bot WHERE clientId = ?', [clientId]);
            const pendingAd = await db.queryOne('SELECT clientId FROM adsCheck_bot WHERE clientId = ?', [clientId]);
            if (existingAd) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Ten bot ma już reklamę')}`);
            }
            if (pendingAd) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Ten bot jest już w trakcie weryfikacji')}`);
            }

            const botUser = await fetchDiscordBotIdentity(bot, clientId);
            if (!botUser || !botUser.bot) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Nie znaleziono bota o takim ID')}`);
            }

            if (!invite) {
                invite = buildBotInvite(clientId, null);
            }
            if (!isValidUrl(invite)) {
                return res.redirect(`/add-bot?error=${encodeURIComponent('Link zaproszenia jest nieprawidłowy')}`);
            }

            let finalColor = null;
            if (color) {
                const normalizedColor = color.startsWith('#') ? color : `#${color}`;
                if (/^#[0-9A-Fa-f]{6}$/.test(normalizedColor)) finalColor = normalizedColor;
            }

            const finalImage = image && isValidUrl(image) ? image : null;
            const finalCustomLink = customLink && isValidUrl(customLink) ? customLink : null;

            await db.execute(
                'INSERT INTO adsCheck_bot (guildId, clientId, content, user, image, color, invite, customLink, short_description, tags, createdAt, status, suspicionScore, wyslana) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)',
                [clientId, clientId, content, userId, finalImage, finalColor, invite, finalCustomLink, short_description, finalTagsStr, Date.now(), 'pending'],
            );

            return res.redirect(`/bot/${clientId}?message=${encodeURIComponent('Bot został zgłoszony i czeka na weryfikację.')}`);
        } catch (error) {
            console.error('[WEB_ERROR] Error adding bot ad:', error);
            return res.redirect(`/add-bot?error=${encodeURIComponent('Błąd przy dodawaniu reklamy bota')}`);
        }
    });

    return router;
};

const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { marked } = require('marked');
const {
    enrichBotAdRecord,
    generateBotStatsApiKey,
    getBotStatsIntegration,
    isVerifier,
    saveOwnerBotStats,
    verifyBotStatsApiKey,
} = require('../../services/botAds');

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

function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

async function isBotAdmin(userId) {
    const ids = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    return ids.includes(userId);
}

async function getBotRecord(botId) {
    const approvedBotData = await db.queryOne('SELECT * FROM ads_bot WHERE clientId = ?', [botId]);
    const pendingBotData = approvedBotData ? null : await db.queryOne('SELECT * FROM adsCheck_bot WHERE clientId = ?', [botId]);
    return approvedBotData || pendingBotData || null;
}

function getBotOwnerId(botData) {
    return String(botData?.userId || botData?.user || '').trim() || null;
}

function isBotOwner(req, botData) {
    return !!req.user?.id && req.user.id === getBotOwnerId(botData);
}

function extractApiKey(req) {
    const headerKey = String(req.headers['x-api-key'] || '').trim();
    if (headerKey) return headerKey;

    const authHeader = String(req.headers.authorization || '').trim();
    if (/^Bearer\s+/i.test(authHeader)) {
        return authHeader.replace(/^Bearer\s+/i, '').trim();
    }

    return String(req.body?.apiKey || '').trim() || null;
}

function normalizeNonNegativeNumber(value) {
    if (value === null || typeof value === 'undefined' || value === '') return null;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.floor(parsed);
}

async function enrichBotAd(adData, bot) {
    const enriched = await enrichBotAdRecord(adData, bot);
    const premium = await db.queryOne(
        'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
        [adData.clientId, Date.now()],
    );

    enriched.isPremium = !!premium;
    enriched.customColor = adData?.color || null;
    enriched.customImage = adData?.image || null;
    enriched.customLink = adData?.customLink || null;
    enriched.customFooter = adData?.customFooter || null;

    try {
        enriched.content = marked.parse(adData.content || enriched.content);
    } catch {
        enriched.content = adData.content || enriched.content;
    }

    return enriched;
}

module.exports = (bot) => {
    router.post('/api/bots/:id/stats', async (req, res) => {
        try {
            const botId = String(req.params.id || '').trim();
            if (!/^\d{17,22}$/.test(botId)) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowe ID bota.' });
            }

            const apiKey = extractApiKey(req);
            if (!apiKey) {
                return res.status(401).json({ success: false, error: 'Brak klucza API.' });
            }

            const integration = await verifyBotStatsApiKey(botId, apiKey);
            if (!integration) {
                return res.status(403).json({ success: false, error: 'Nieprawidłowy klucz API.' });
            }

            const guildCount = normalizeNonNegativeNumber(req.body?.guildCount);
            const shardCount = normalizeNonNegativeNumber(req.body?.shardCount);
            const userCount = normalizeNonNegativeNumber(req.body?.userCount);

            if (guildCount === null) {
                return res.status(400).json({ success: false, error: 'Pole guildCount jest wymagane i musi być liczbą >= 0.' });
            }

            const savedStats = await saveOwnerBotStats({
                clientId: botId,
                guildCount,
                shardCount,
                userCount,
            });

            return res.json({
                success: true,
                clientId: botId,
                stats: {
                    guildCount: savedStats?.guildCount ?? guildCount,
                    shardCount: savedStats?.shardCount ?? shardCount,
                    userCount: savedStats?.userCount ?? userCount,
                    lastReportedAt: savedStats?.lastReportedAt || Date.now(),
                    source: 'owner-api',
                },
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error ingesting bot stats:', error);
            return res.status(500).json({ success: false, error: 'Nie udało się zapisać statystyk bota.' });
        }
    });

    router.post('/bot/:id/api-key/regenerate', ensureAuthenticated, async (req, res) => {
        try {
            const botId = String(req.params.id || '').trim();
            const botData = await getBotRecord(botId);

            if (!botData) {
                return res.status(404).render('404', {
                    error: 'Bot nie znaleziony.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            if (!isBotOwner(req, botData) && !(await isBotAdmin(req.user.id))) {
                return res.status(403).render('404', {
                    error: 'Nie możesz zarządzać kluczem API tego bota.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const ownerId = getBotOwnerId(botData) || req.user.id;
            const apiKey = await generateBotStatsApiKey({ clientId: botId, userId: ownerId });

            if (req.session) {
                req.session.generatedBotApiKeys = req.session.generatedBotApiKeys || {};
                req.session.generatedBotApiKeys[botId] = apiKey;
            }

            return res.redirect(
                `/bot/${botId}?message=${encodeURIComponent('Nowy klucz API został wygenerowany. Skopiuj go teraz, bo później nie będzie już widoczny.')}`,
            );
        } catch (error) {
            console.error('[WEB_ERROR] Error generating bot stats API key:', error);
            return res.redirect(`/bot/${req.params.id}?error=${encodeURIComponent('Nie udało się wygenerować klucza API.')}`);
        }
    });

    router.get('/bot/:id', async (req, res) => {
        try {
            const botId = req.params.id;
            const approvedBotData = await db.queryOne('SELECT * FROM ads_bot WHERE clientId = ?', [botId]);
            const pendingBotData = approvedBotData
                ? null
                : await db.queryOne('SELECT * FROM adsCheck_bot WHERE clientId = ?', [botId]);
            const botData = approvedBotData || pendingBotData;
            if (!botData) {
                return res.status(404).render('404', {
                    error: 'Bot nie znaleziony.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const verificationStatus = approvedBotData ? 'approved' : 'pending';
            const enrichedBotData = await enrichBotAd(
                {
                    ...botData,
                    userId: botData.userId || botData.user || null,
                    id: botData.id || botData.guildId || botId,
                    clientId: botData.clientId || botId,
                },
                bot,
            );
            const finalBackground = isValidUrl(enrichedBotData.customImage)
                ? enrichedBotData.customImage
                : isValidUrl(botData?.image)
                  ? botData.image
                  : 'https://via.placeholder.com/1500x500/3b82f6/ffffff?text=Background';

            const name = enrichedBotData.name || 'Nieznany Bot';
            const icon = enrichedBotData.icon || 'https://via.placeholder.com/128/4a5568/ffffff?text=BOT';
            const content = enrichedBotData.content || 'Brak opisu.';
            const inviteLink = enrichedBotData.invite || '#';
            const isPremium = verificationStatus === 'approved' && !!enrichedBotData.isPremium;

            let pageColor = enrichedBotData.customColor || null;
            if (pageColor) {
                if (typeof pageColor === 'number') {
                    pageColor = `#${pageColor.toString(16).padStart(6, '0')}`;
                } else if (typeof pageColor === 'string' && !pageColor.startsWith('#')) {
                    pageColor = `#${pageColor}`;
                }
            }

            let ownerAvatar = null;
            let ownerName = 'Nieznany';
            if (botData.userId || botData.user) {
                try {
                    const adOwnerId = botData.userId || botData.user;
                    const adOwner = bot.users.cache.get(adOwnerId) || (await bot.users.fetch(adOwnerId));
                    if (adOwner) {
                        ownerAvatar = adOwner.displayAvatarURL({ dynamic: true, size: 64, format: 'png' });
                        ownerName = adOwner.username;
                    }
                } catch {
                }
            }

            const reviews =
                verificationStatus === 'approved'
                    ? await db.query('SELECT * FROM reviews WHERE itemId = ? AND itemType = ? ORDER BY createdAt DESC', [
                          botId,
                          'bot',
                      ])
                    : [];

            for (const review of reviews) {
                review.replies = JSON.parse(review.replies || '[]');
                review.comment = escapeHtml(review.comment);
                review.replies.forEach((reply) => {
                    reply.comment = escapeHtml(reply.comment);
                });

                try {
                    const user = await bot.users.fetch(review.userId);
                    review.userAvatar = user.displayAvatarURL({ dynamic: true, size: 64, format: 'png' });
                } catch {
                    review.userAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
                }

                review.badges = [];

                try {
                    const botUser = await bot.users.fetch(botId);
                    if (botUser && botUser.bot) {
                        const application = await bot.application.fetch();
                        if (application.owner && application.owner.id === review.userId) {
                            review.badges.push('developer');
                        } else if (application.team) {
                            const teamMember = application.team.members.get(review.userId);
                            if (teamMember) {
                                review.badges.push('developer');
                            }
                        }
                    }
                } catch {}

                const supportCheck = await db.queryOne(
                    'SELECT * FROM support_users WHERE userId = ? AND isActive = 1',
                    [review.userId],
                );
                if (supportCheck) {
                    review.badges.push('support');
                }
            }

            const userVotes = new Map();
            if (req.user && verificationStatus === 'approved') {
                const votes = await db.query('SELECT * FROM user_votes_cooldown WHERE userId = ?', [req.user.id]);
                votes.forEach((vote) => userVotes.set(`${vote.type}-${vote.itemId}`, vote.lastVoted));
            }

            const canVerifyBot = req.user ? await isVerifier(bot, req.user.id) : false;
            const isOwner = isBotOwner(req, botData);
            const ownerStatsIntegration = await getBotStatsIntegration(botId);
            let generatedBotApiKey = null;
            if (req.session?.generatedBotApiKeys?.[botId]) {
                generatedBotApiKey = req.session.generatedBotApiKeys[botId];
                delete req.session.generatedBotApiKeys[botId];
            }

            res.render('bot_details', {
                botId,
                name,
                user: req.user,
                botStatsEndpoint: `/api/bots/${botId}/stats`,
                serverCountSource: enrichedBotData.serverCountSource || 'unknown',
                activeServers: enrichedBotData.activeServers,
                verificationStatus,
                canVerifyBot,
                verifiedBotProfile: !!enrichedBotData.verified,
                isBotOwner: isOwner,
                botStatsApiKeyExists: !!ownerStatsIntegration?.apiKeyHash,
                ownerStats: enrichedBotData.ownerSubmittedStats,
                generatedBotApiKey,
                userVotes,
                item: {
                    id: botId,
                    name,
                    description: content,
                    inviteUrl: inviteLink,
                    premium: isPremium,
                    total_votes: verificationStatus === 'approved' ? botData.total_votes || 0 : 0,
                },
                isBotAdmin: req.user ? await isBotAdmin(req.user.id) : false,
                reviews,
                icon,
                content,
                invite: inviteLink,
                background: finalBackground,
                isPremium,
                customColor: pageColor,
                customFooter: enrichedBotData.customFooter || null,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                message: req.query.message || null,
                error: req.query.error || null,
                ownerAvatar,
                ownerName,
                features: botData.features ? botData.features.split(',').map((f) => f.trim()) : [],
                commands: botData.commands ? botData.commands.split(',').map((c) => c.trim()) : [],
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error fetching bot details:', error.stack || error);
            res.status(500).render('404', {
                error: 'Wystąpił błąd podczas ładowania bota.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

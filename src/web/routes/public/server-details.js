const instance = require('../../../../config/instance');
const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { marked } = require('marked');

function isValidUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        new URL(url);
        return true;
    } catch {
        return false;
    }
}

function normalizeUrlCandidate(value) {
    if (!value || typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (isValidUrl(trimmed)) return trimmed;
    if (!/^https?:\/\//i.test(trimmed)) {
        const withScheme = `https://${trimmed}`;
        return isValidUrl(withScheme) ? withScheme : null;
    }
    return null;
}

function normalizeReplyUserId(reply) {
    if (!reply || typeof reply !== 'object') return null;

    const candidates = [
        reply.userId,
        reply.authorId,
        reply.user_id,
        reply.author_id,
        reply.discordId,
        reply.id,
        reply.user?.id,
        reply.author?.id,
    ];

    for (const candidate of candidates) {
        if (candidate === null || candidate === undefined) continue;
        const value = String(candidate).trim();
        if (/^\d{16,22}$/.test(value)) {
            return value;
        }
    }

    return null;
}

function normalizeReplyUserName(reply) {
    if (!reply || typeof reply !== 'object') return null;
    const candidates = [
        reply.userName,
        reply.username,
        reply.authorName,
        reply.user_name,
        reply.author_name,
        reply.user?.username,
        reply.author?.username,
    ];

    for (const candidate of candidates) {
        if (!candidate) continue;
        const value = String(candidate).trim();
        if (value) return value;
    }

    return null;
}

function getReplyAvatarFromPayload(reply, replyUserId) {
    if (!reply || typeof reply !== 'object') return null;

    const directCandidates = [
        reply.userAvatar,
        reply.avatar,
        reply.avatarUrl,
        reply.avatarURL,
        reply.authorAvatar,
        reply.user?.avatar,
        reply.user?.avatarUrl,
        reply.user?.avatarURL,
        reply.author?.avatar,
        reply.author?.avatarUrl,
        reply.author?.avatarURL,
    ];

    for (const candidate of directCandidates) {
        if (!candidate) continue;
        const normalizedUrl = normalizeUrlCandidate(String(candidate));
        if (normalizedUrl) return normalizedUrl;
    }

    if (!replyUserId) return null;

    const hashCandidates = [reply.avatarHash, reply.userAvatarHash, reply.user?.avatar, reply.author?.avatar];

    for (const candidate of hashCandidates) {
        if (!candidate || typeof candidate !== 'string') continue;
        const hash = candidate.trim();
        if (!hash) continue;
        const ext = hash.startsWith('a_') ? 'gif' : 'png';
        return `https://cdn.discordapp.com/avatars/${replyUserId}/${hash}.${ext}?size=128`;
    }

    return null;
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

function stripHtml(text) {
    if (!text) return '';
    return text.replace(/<[^>]*>/g, '');
}

function normalizeWhitespace(text) {
    return (text || '').replace(/\s+/g, ' ').trim();
}

function truncateText(text, maxLength) {
    const trimmed = normalizeWhitespace(text);
    if (trimmed.length <= maxLength) return trimmed;
    return `${trimmed.slice(0, maxLength - 1).trimEnd()}…`;
}

function replaceAdVariablesInText(content, guild) {
    if (!content || !guild) return content;
    return content
        .replace(/{{server}}/gi, guild.name)
        .replace(/{{server\.id}}/gi, guild.id)
        .replace(/{{server\.members}}/gi, guild.memberCount?.toString() || '0')
        .replace(/{{server\.boosts}}/gi, guild.premiumSubscriptionCount?.toString() || '0')
        .replace(/{{server\.icon}}/gi, guild.iconURL({ dynamic: true }) || '')
        .replace(/{{server\.createdAt}}/gi, guild.createdAt?.toLocaleDateString('pl-PL') || '');
}

async function isBotAdmin(userId) {
    const ids = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    return ids.includes(userId);
}

async function enrichServerAd(adData, bot) {
    const enriched = {
        ...adData,
        name: adData?.name || 'Brak nazwy serwera',
        icon: adData?.icon || 'https://via.placeholder.com/128/4a5568/ffffff?text=S',
        content: adData?.content || 'Brak opisu.',
        invite: adData?.invite || '#',
        memberCount: 'N/A',
        onlineMembers: 'N/A',
        boostCount: 'N/A',
        total_votes: adData?.total_votes || 0,
        isPremium: false,
        customColor: adData?.color || null,
        customImage: adData?.image || null,
        customLink: adData?.customLink || null,
        customFooter: adData?.customFooter || null,
    };

    if (!adData?.id) return enriched;

    const premium = await db.queryOne(
        'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
        [adData.id, Date.now()],
    );
    enriched.isPremium = !!premium;

    const guild = bot.guilds.cache.get(adData.id);
    const dbGuildData = await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [adData.id]);

    enriched.name = guild?.name || dbGuildData?.name || enriched.name;
    enriched.icon = guild?.iconURL({ dynamic: true, size: 128 }) || dbGuildData?.icon || enriched.icon;

    let currentContent = adData.content || dbGuildData?.desc || enriched.content;
    if (enriched.isPremium && guild) {
        currentContent = replaceAdVariablesInText(currentContent, guild);
    }

    try {
        enriched.content = marked.parse(currentContent || '');
    } catch {
        enriched.content = currentContent;
    }

    enriched.invite = adData.invite || dbGuildData?.invite || enriched.invite;

    if (guild) {
        enriched.memberCount = guild.memberCount || 0;
        enriched.boostCount = guild.premiumSubscriptionCount || 0;
        try {
            const widget = await fetch(`https://discord.com/api/guilds/${guild.id}/widget.json`);
            if (widget.ok) {
                const data = await widget.json();
                enriched.onlineMembers = data?.presence_count || 0;
            }
        } catch {
        }
    } else {
        enriched.memberCount = dbGuildData?.members || enriched.memberCount;
        enriched.onlineMembers = dbGuildData?.onlineUsers || enriched.onlineMembers;
        enriched.boostCount = dbGuildData?.boosts || enriched.boostCount;
    }

    return enriched;
}

module.exports = (bot) => {
    router.get('/server/:id', async (req, res) => {
        try {
            const guildId = req.params.id;
            const guild = bot.guilds.cache.get(guildId) || null;
            const adData = await db.queryOne("SELECT * FROM ads WHERE id = ? AND category = 'serwery'", [guildId]);
            const guildBotConfigData = await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [guildId]);

            if (!adData && !guild) {
                return res.status(404).render('404', {
                    error: 'Serwer nie znaleziony.',
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            let enrichedAdData = adData ? await enrichServerAd(adData, bot) : null;
            if (!enrichedAdData && guild) {
                enrichedAdData = {
                    id: guildId,
                    name: guild.name,
                    icon:
                        guild.iconURL({ dynamic: true, size: 128 }) ||
                        'https://via.placeholder.com/128/4a5568/ffffff?text=S',
                    content: 'Ten serwer nie ma jeszcze skonfigurowanej reklamy na naszej stronie.',
                    invite: '#',
                    memberCount: guild.memberCount || 0,
                    onlineMembers: 0,
                    boostCount: guild.premiumSubscriptionCount || 0,
                    total_votes: 0,
                    isPremium: false,
                    customColor: null,
                    customImage: null,
                    customLink: null,
                    customFooter: null,
                };
            }

            let guildBanner = null;
            try {
                guildBanner =
                    guild?.bannerURL?.({ size: 1024, format: 'png' }) ||
                    guild?.splashURL?.({ size: 1024, format: 'png' });
            } catch {}

            const customBanner =
                normalizeUrlCandidate(enrichedAdData?.customImage) || normalizeUrlCandidate(adData?.image);

            const finalBackground = customBanner
                ? customBanner
                : isValidUrl(guildBanner)
                  ? guildBanner
                  : isValidUrl(guildBotConfigData?.background)
                    ? guildBotConfigData.background
                    : isValidUrl(adData?.background)
                      ? adData.background
                      : 'https://via.placeholder.com/1500x500/3b82f6/ffffff?text=Background';

            const namee = enrichedAdData?.name || guild?.name || 'Nieznany Serwer';
            const icon = enrichedAdData?.icon || 'https://via.placeholder.com/128/4a5568/ffffff?text=SERWER';
            const content = enrichedAdData?.content || 'Brak opisu.';
            const inviteLink = enrichedAdData?.invite || '#';
            const memberCount = enrichedAdData?.memberCount || 0;
            const onlineUsers = enrichedAdData?.onlineMembers || 0;
            const boostCount = enrichedAdData?.boostCount || 0;
            const botsCount = guild
                ? guild.members.cache.filter((m) => m.user.bot).size
                : guildBotConfigData?.bots || 'N/A';
            const createdAt = guild?.createdAt
                ? guild.createdAt.toLocaleDateString('pl-PL')
                : guildBotConfigData?.createdAt || 'Brak danych';
            const isPremium = !!enrichedAdData?.isPremium;

            let pageColor = enrichedAdData?.customColor || null;
            if (pageColor) {
                if (typeof pageColor === 'number') {
                    pageColor = `#${pageColor.toString(16).padStart(6, '0')}`;
                } else if (typeof pageColor === 'string' && !pageColor.startsWith('#')) {
                    pageColor = `#${pageColor}`;
                }
            }

            let ownerAvatar = null;
            let ownerName = 'Nieznany';
            let ownerId = guild?.ownerId || null;
            let emojis = [];
            let tags = [];

            if (adData?.tags) {
                tags = adData.tags
                    .split(',')
                    .map((tag) => tag.trim())
                    .filter(Boolean);
            }

            if (guild) {
                try {
                    const owner = await bot.users.fetch(guild.ownerId);
                    ownerAvatar = owner.displayAvatarURL({ dynamic: true, size: 64, format: 'png' });
                    ownerName = owner.username;
                } catch {}

                emojis = guild.emojis.cache.map((emoji) => ({
                    id: emoji.id,
                    name: emoji.name,
                    url: emoji.imageURL({ size: 64 }),
                }));

                if (tags.length === 0) {
                    const guildTags = await db.queryOne('SELECT tags FROM ads WHERE id = ?', [guildId]);
                    if (guildTags?.tags) {
                        tags = guildTags.tags
                            .split(',')
                            .map((tag) => tag.trim())
                            .filter(Boolean);
                    }
                }
            }

            let similarServers = [];
            try {
                let rows = [];
                if (tags.length > 0) {
                    const likeClause = tags.map(() => 'tags LIKE ?').join(' OR ');
                    const params = [guildId, ...tags.map((tag) => `%${tag}%`)];
                    rows = await db.query(
                        `SELECT id, tags FROM ads WHERE category = 'serwery' AND id != ? AND (${likeClause}) LIMIT 6`,
                        params,
                    );
                } else {
                    rows = await db.query(
                        "SELECT id, tags FROM ads WHERE category = 'serwery' AND id != ? ORDER BY total_votes DESC LIMIT 6",
                        [guildId],
                    );
                }

                similarServers = (rows || []).map((row) => {
                    const similarGuild = bot.guilds.cache.get(row.id);
                    return {
                        id: row.id,
                        name: similarGuild?.name || 'Nieznany serwer',
                        icon: similarGuild?.iconURL({ dynamic: true, size: 128 }) || null,
                        memberCount: similarGuild?.memberCount || 0,
                        tags: row.tags
                            ? row.tags
                                  .split(',')
                                  .map((tag) => tag.trim())
                                  .filter(Boolean)
                            : [],
                    };
                });
            } catch (error) {
                console.error('[WEB_ERROR] Error loading similar servers:', error);
            }

            const reviews = await db.query(
                'SELECT * FROM reviews WHERE itemId = ? AND itemType = ? ORDER BY createdAt DESC',
                [guildId, 'serwer'],
            );

            for (const review of reviews) {
                review.replies = JSON.parse(review.replies || '[]');
                review.comment = escapeHtml(review.comment);
                for (const reply of review.replies) {
                    reply.comment = escapeHtml(reply.comment);

                    const replyUserId = normalizeReplyUserId(reply);
                    const replyUserName = normalizeReplyUserName(reply);
                    const payloadAvatar = getReplyAvatarFromPayload(reply, replyUserId);

                    reply.userId = replyUserId;
                    reply.userName = replyUserName || 'Nieznany użytkownik';

                    if (payloadAvatar) {
                        reply.userAvatar = payloadAvatar;
                    } else if (replyUserId) {
                        try {
                            const replyUser = await bot.users.fetch(replyUserId);
                            reply.userAvatar = replyUser.displayAvatarURL({ dynamic: true, size: 48, format: 'png' });
                            if (!replyUserName) {
                                reply.userName = replyUser.username;
                            }
                        } catch {
                            reply.userAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
                        }
                    } else {
                        reply.userAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
                    }

                    reply.badges = [];
                    if (guild && replyUserId && guild.ownerId === replyUserId) {
                        reply.badges.push('owner');
                    }
                    if (replyUserId) {
                        const replySupportCheck = await db.queryOne(
                            'SELECT * FROM support_users WHERE userId = ? AND isActive = 1',
                            [replyUserId],
                        );
                        if (replySupportCheck) {
                            reply.badges.push('support');
                        }
                    }
                }

                try {
                    const user = await bot.users.fetch(review.userId);
                    review.userAvatar = user.displayAvatarURL({ dynamic: true, size: 64, format: 'png' });
                } catch {
                    review.userAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
                }

                review.badges = [];

                if (guild && guild.ownerId === review.userId) {
                    review.badges.push('owner');
                }

                const supportCheck = await db.queryOne(
                    'SELECT * FROM support_users WHERE userId = ? AND isActive = 1',
                    [review.userId],
                );
                if (supportCheck) {
                    review.badges.push('support');
                }
            }

            const seoUrl = `${instance.siteUrl}/server/${guildId}`;
            const seoTitle = `${namee} - Serwer Discord | Ptaszunio`;
            const baseDescription = stripHtml(content) || `Serwer Discord ${namee} - ${memberCount} członków.`;
            let seoDescription = `${baseDescription}`;
            if (tags.length > 0) {
                seoDescription += ` Tagi: ${tags.slice(0, 5).join(', ')}.`;
            }
            if (memberCount !== 'N/A') {
                seoDescription += ` ${memberCount} członków, ${onlineUsers} online, ${boostCount} boostów.`;
            }
            if (ownerName && ownerName !== 'Nieznany') {
                seoDescription += ` Właściciel: ${ownerName}.`;
            }
            seoDescription = truncateText(seoDescription, 160);
            const seoImage = isValidUrl(finalBackground)
                ? finalBackground
                : isValidUrl(icon)
                  ? icon
                  : bot.user.displayAvatarURL({ dynamic: true, size: 256, format: 'png' });

            const userVotes = new Map();
            if (req.user) {
                const votes = await db.query('SELECT * FROM user_votes_cooldown WHERE userId = ?', [req.user.id]);
                votes.forEach((vote) => userVotes.set(`${vote.type}-${vote.itemId}`, vote.lastVoted));
            }

            const isOwner = req.user && guild ? guild.ownerId === req.user.id : false;

            try {
                const forwarded = req.headers['x-forwarded-for'];
                const ipAddress =
                    forwarded && typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : req.ip || null;
                const country =
                    req.headers['cf-ipcountry'] ||
                    req.headers['x-vercel-ip-country'] ||
                    req.headers['x-country'] ||
                    null;

                await db.execute(
                    'INSERT INTO view_logs (serverId, userId, ipAddress, country, userAgent, referer, viewedAt, action) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                    [
                        guildId,
                        req.user?.id || null,
                        ipAddress,
                        country,
                        req.headers['user-agent'] || null,
                        req.get('referer') || null,
                        Date.now(),
                        'view',
                    ],
                );

                await db.execute(
                    'INSERT INTO server_statistics (serverId, date, viewCount) VALUES (?, CURDATE(), 1) ON DUPLICATE KEY UPDATE viewCount = viewCount + 1',
                    [guildId],
                );
            } catch (logError) {
                console.error('[WEB_ERROR] Error logging server view:', logError);
            }

            res.render('server_details', {
                guildId,
                namee,
                user: req.user,
                userVotes,
                isOwner,
                item: {
                    id: guildId,
                    namee,
                    description: content,
                    inviteUrl: inviteLink,
                    memberCount,
                    onlineCount: onlineUsers,
                    boostCount,
                    botCount: botsCount,
                    createdAt,
                    premium: isPremium,
                    total_votes: enrichedAdData?.total_votes || 0,
                },
                isBotAdmin: req.user ? await isBotAdmin(req.user.id) : false,
                reviews,
                icon,
                content,
                invite: inviteLink,
                memberCount,
                onlineUsers,
                boostCount,
                botsCount,
                createdAt,
                background: finalBackground,
                isPremium,
                customColor: pageColor,
                customFooter: enrichedAdData?.customFooter || null,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                ownerAvatar,
                ownerName,
                ownerId,
                emojis,
                tags,
                similarServers,
                seoTitle,
                seoDescription,
                seoImage,
                seoUrl,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error fetching server details:', error.stack || error);
            res.status(500).render('404', {
                error: 'Wystąpił błąd podczas ładowania serwera.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

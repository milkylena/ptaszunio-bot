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

function isValidImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        const urlObj = new URL(url);
        return (
            (urlObj.protocol === 'http:' || urlObj.protocol === 'https:') &&
            /\.(jpeg|jpg|gif|png|webp)$/i.test(urlObj.pathname)
        );
    } catch {
        return false;
    }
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

function parseCreatedAtMs(value) {
    if (!value) return 0;
    if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
    const asNumber = Number(value);
    if (!Number.isNaN(asNumber) && asNumber > 0) {
        return asNumber > 1e12 ? asNumber : asNumber * 1000;
    }
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
}

function normalizeText(value) {
    return String(value || '')
        .toLocaleLowerCase('pl-PL')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
}

async function enrichAd(ad, category, bot) {
    let enriched = {
        ...ad,
        category,
        isPremium: false,
        name: ad.name || (category === 'serwery' ? 'Brak nazwy serwera' : 'Brak nazwy bota'),
        icon: ad.icon || 'https://via.placeholder.com/128/1a1a22/e0e0e0?text=?',
        content: ad.content || 'Brak opisu.',
        contentHtml: ad.content || 'Brak opisu.',
        short_descriptionHtml: ad.short_description || 'Brak krótkiego opisu.',
        invite: ad.invite || '#',
        memberCount: 0,
        onlineMembers: 'N/A',
        boostCount: 'N/A',
        total_votes: ad.total_votes || 0,
        createdAt: ad.createdAt || 0,
        activeServers: 'N/A',
        serverCountSource: 'unknown',
        bannerUrl: null,
        tags: [],
        show_stats: ad.show_stats || 0,
        customColor: ad.color,
        customImage: ad.image,
        customLink: ad.customLink,
    };

    try {
        const premiumCheckId = category === 'serwery' ? ad.id : ad.clientId;
        if (premiumCheckId) {
            const premium = await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [premiumCheckId, Date.now()],
            );
            enriched.isPremium = !!premium;
        }

        if (category === 'serwery') {
            const guildIdToFetch = ad.id;
            const guild = guildIdToFetch ? bot.guilds.cache.get(guildIdToFetch) : null;
            const dbGuildData = guildIdToFetch
                ? await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [guildIdToFetch])
                : null;

            enriched.name = guild?.name || dbGuildData?.name || ad.name || 'Brak nazwy serwera';
            enriched.icon =
                guild?.iconURL({ dynamic: true, size: 128 }) ||
                dbGuildData?.icon ||
                ad.icon ||
                'https://via.placeholder.com/128/4a5568/ffffff?text=S';

            let currentContent = ad.content || dbGuildData?.desc || 'Brak opisu.';
            if (enriched.isPremium && guild) currentContent = replaceAdVariablesInText(currentContent, guild);
            try {
                enriched.content = marked.parse(currentContent || '');
            } catch {
                enriched.content = currentContent;
            }

            try {
                enriched.invite = ad.invite || dbGuildData?.invite || '#';
            } catch {
                enriched.invite = '#';
            }

            if (guild) {
                enriched.memberCount = guild.memberCount || 0;
                try {
                    const banner = guild.bannerURL?.({ size: 1024, format: 'png' });
                    const splash = guild.splashURL?.({ size: 1024, format: 'png' });
                    if (banner) enriched.background = banner;
                    else if (splash) enriched.background = splash;
                } catch {}
                enriched.boostCount = guild.premiumSubscriptionCount || 0;
            }

            if (ad.tags && typeof ad.tags === 'string') {
                enriched.tags = ad.tags
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean);
            } else if (Array.isArray(ad.tags)) {
                enriched.tags = ad.tags;
            }
        } else if (category === 'boty') {
            const botClientId = ad.clientId;
            if (botClientId) {
                try {
                    let userDiscord =
                        bot.users.cache.get(botClientId) || (await bot.users.fetch(botClientId, { force: true }));
                    enriched.name = userDiscord?.username || ad.name || botClientId || 'Brak nazwy bota';
                    enriched.icon =
                        userDiscord?.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }) ||
                        ad.icon ||
                        'https://via.placeholder.com/128/8b5cf6/ffffff?text=B';
                    enriched.createdAt = userDiscord?.createdAt
                        ? userDiscord.createdAt.toLocaleDateString('pl-PL')
                        : ad.createdAt || 'Brak danych';
                } catch {
                    enriched.name = ad.name || botClientId || 'Brak nazwy bota (błąd API Discord)';
                    enriched.icon = ad.icon || 'https://via.placeholder.com/128/8b5cf6/ffffff?text=B';
                }
            }

            let currentContentBot = ad.content || 'Brak opisu.';
            try {
                enriched.content = marked.parse(currentContentBot || '');
            } catch {
                enriched.content = currentContentBot;
            }

            enriched.invite =
                ad.invite ||
                (botClientId
                    ? `https://discord.com/oauth2/authorize?client_id=${botClientId}&permissions=0&scope=bot%20applications.commands`
                    : '#');

            if (ad.tags && typeof ad.tags === 'string') {
                enriched.tags = ad.tags.split(',').map((t) => t.trim()).filter(Boolean);
            } else if (Array.isArray(ad.tags)) {
                enriched.tags = ad.tags;
            } else {
                enriched.tags = [];
            }
        }
    } catch {}

    if (enriched.isPremium && enriched.customImage && isValidImageUrl(enriched.customImage)) {
        enriched.bannerUrl = enriched.customImage;
    }

    return enriched;
}

module.exports = (bot) => {
    router.get('/catalog', async (req, res) => {
        try {
            const {
                search = '',
                category = 'all',
                sort = 'votes',
                page = 1,
                subCategory = '',
                tags = '',
                tagMode = 'or',
            } = req.query;
            const pageNum = parseInt(page) || 1;
            const limit = 12;
            const offset = (pageNum - 1) * limit;

            let ads = [];
            let totalCount = 0;
            const selectedTags = Array.isArray(tags)
                ? tags.flatMap((v) => String(v || '').split(','))
                : String(tags || '').split(',');
            let normalizedTags = selectedTags.map((t) => String(t || '').trim()).filter(Boolean);
            if (normalizedTags.length === 0 && subCategory)
                normalizedTags = [String(subCategory || '').trim()].filter(Boolean);
            const normalizedTagMode = String(tagMode || '').toLowerCase() === 'and' ? 'and' : 'or';

            if (category === 'all') {
                const serverQuery = `SELECT *, 'serwery' as table_type FROM ads WHERE category = 'serwery' ${search ? `AND (content LIKE ? OR short_description LIKE ?)` : ''}`;
                const botQuery = `SELECT *, 'boty' as table_type FROM ads_bot WHERE 1=1 ${search ? `AND (content LIKE ? OR short_description LIKE ?)` : ''}`;
                const serverParams = search ? [`%${search}%`, `%${search}%`] : [];
                const botParams = search ? [`%${search}%`, `%${search}%`] : [];
                const servers = await db.query(serverQuery, serverParams);
                const bots = await db.query(botQuery, botParams);
                ads = [...servers, ...bots];

                if (sort === 'favorites' && req.user?.id) {
                    const favRows = await db.query('SELECT serverId FROM favorites WHERE userId = ?', [req.user.id]);
                    const favoriteSet = new Set((favRows || []).map((row) => row.serverId));
                    ads.sort((a, b) => {
                        const aId = a.table_type === 'serwery' ? a.id : null;
                        const bId = b.table_type === 'serwery' ? b.id : null;
                        const aFav = aId && favoriteSet.has(aId) ? 1 : 0;
                        const bFav = bId && favoriteSet.has(bId) ? 1 : 0;
                        if (aFav !== bFav) return bFav - aFav;
                        return (b.total_votes || 0) - (a.total_votes || 0);
                    });
                } else if (sort === 'votes') {
                    ads.sort((a, b) => (b.total_votes || 0) - (a.total_votes || 0));
                } else if (sort === 'members') {
                    ads.sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
                } else if (sort === 'premium_votes') {
                    const premiumRows = await db.query(
                        'SELECT guildId FROM premium WHERE (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                        [Date.now()],
                    );
                    const premiumSet = new Set(premiumRows.map((row) => row.guildId));
                    ads.sort((a, b) => {
                        const aId = a.id || a.clientId;
                        const bId = b.id || b.clientId;
                        const aPrem = premiumSet.has(aId) ? 1 : 0;
                        const bPrem = premiumSet.has(bId) ? 1 : 0;
                        if (aPrem !== bPrem) return bPrem - aPrem;
                        return (b.total_votes || 0) - (a.total_votes || 0);
                    });
                } else {
                    ads.sort((a, b) => (b.total_votes || 0) - (a.total_votes || 0));
                }

                totalCount = ads.length;
                ads = ads.slice(offset, offset + limit);
            } else if (category === 'serwery') {
                const params = [];
                let where = "WHERE category = 'serwery'";
                if (normalizedTags.length > 0) {
                    const parts = normalizedTags.map(() => 'tags LIKE ?');
                    where += ` AND (${parts.join(normalizedTagMode === 'and' ? ' AND ' : ' OR ')})`;
                    normalizedTags.forEach((t) => params.push(`%${t}%`));
                }
                const allMatchingRows = await db.query(`SELECT * FROM ads ${where}`, params);

                const favoriteSet = new Set();
                if (req.user?.id) {
                    const favRows = await db.query('SELECT serverId FROM favorites WHERE userId = ?', [req.user.id]);
                    (favRows || []).forEach((row) => favoriteSet.add(String(row.serverId || '')));
                }

                let enrichedServers = await Promise.all(
                    (allMatchingRows || []).map(async (row) => enrichAd(row, 'serwery', bot)),
                );

                if (search) {
                    const needle = normalizeText(search);
                    enrichedServers = enrichedServers.filter((item) => {
                        const haystack = [
                            item.name,
                            item.short_description,
                            item.content,
                            Array.isArray(item.tags) ? item.tags.join(' ') : item.tags,
                        ]
                            .map(normalizeText)
                            .join(' ');
                        return haystack.includes(needle);
                    });
                }

                enrichedServers.sort((a, b) => {
                    if (sort === 'favorites' && req.user?.id) {
                        const aFav = favoriteSet.has(String(a.id || '')) ? 1 : 0;
                        const bFav = favoriteSet.has(String(b.id || '')) ? 1 : 0;
                        if (aFav !== bFav) return bFav - aFav;
                        return Number(b.total_votes || 0) - Number(a.total_votes || 0);
                    }

                    if (sort === 'members') {
                        return Number(b.memberCount || 0) - Number(a.memberCount || 0);
                    }

                    if (sort === 'alphabetical') {
                        return String(a.name || '').localeCompare(String(b.name || ''), 'pl', {
                            sensitivity: 'base',
                        });
                    }

                    if (sort === 'newest') {
                        return parseCreatedAtMs(b.createdAt) - parseCreatedAtMs(a.createdAt);
                    }

                    return Number(b.total_votes || 0) - Number(a.total_votes || 0);
                });

                totalCount = enrichedServers.length;
                ads = enrichedServers.slice(offset, offset + limit).map((item) => ({
                    ...item,
                    __alreadyEnriched: true,
                }));
            } else if (category === 'boty') {
                const params = [];
                let where = 'WHERE 1=1';
                if (search) {
                    where += ' AND (content LIKE ? OR short_description LIKE ?)';
                    params.push(`%${search}%`, `%${search}%`);
                }
                if (normalizedTags.length > 0) {
                    const parts = normalizedTags.map(() => 'tags LIKE ?');
                    where += ` AND (${parts.join(normalizedTagMode === 'and' ? ' AND ' : ' OR ')})`;
                    normalizedTags.forEach((t) => params.push(`%${t}%`));
                }
                const countRow = await db.queryOne(`SELECT COUNT(*) as count FROM ads_bot ${where}`, params);
                totalCount = countRow?.count || 0;
                let orderBy = 'ORDER BY total_votes DESC';
                if (sort === 'newest') orderBy = 'ORDER BY clientId DESC';
                ads = await db.query(`SELECT * FROM ads_bot ${where} ${orderBy} LIMIT ? OFFSET ?`, [
                    ...params,
                    limit,
                    offset,
                ]);
            } else {
                totalCount = 0;
                ads = [];
            }

            ads = await Promise.all(
                ads.map(async (ad) => {
                    if (ad.__alreadyEnriched) {
                        const { __alreadyEnriched, ...rest } = ad;
                        return rest;
                    }
                    const tableType = ad.table_type || (ad.category === 'serwery' ? 'serwery' : 'boty');
                    const enriched = await enrichAd(ad, tableType, bot);
                    if (tableType === 'serwery' && enriched.id) {
                        if (enriched.image && isValidUrl(enriched.image)) {
                            enriched.background = enriched.image;
                        } else {
                            try {
                                const guild = bot.guilds.cache.get(enriched.id);
                                if (guild) {
                                    const banner = guild.bannerURL?.({ size: 1024, format: 'png' });
                                    const splash = guild.splashURL?.({ size: 1024, format: 'png' });
                                    if (banner) enriched.background = banner;
                                    else if (splash) enriched.background = splash;
                                }
                            } catch {}
                        }
                    }
                    return enriched;
                }),
            );

            const serverIdsOnPage = ads.filter((ad) => ad.category === 'serwery' && ad.id).map((ad) => ad.id);

            if (serverIdsOnPage.length > 0) {
                try {
                    const placeholders = serverIdsOnPage.map(() => '?').join(',');
                    const favoriteStats = await db.query(
                        `SELECT serverId, COUNT(*) as favoritesCount
             FROM favorites
             WHERE serverId IN (${placeholders})
             GROUP BY serverId`,
                        serverIdsOnPage,
                    );

                    const reviewStats = await db.query(
                        `SELECT itemId, COUNT(*) as reviewsCount, AVG(rating) as avgRating
             FROM reviews
             WHERE itemId IN (${placeholders})
             GROUP BY itemId`,
                        serverIdsOnPage,
                    );

                    const favoriteMap = new Map(
                        (favoriteStats || []).map((row) => [row.serverId, Number(row.favoritesCount || 0)]),
                    );
                    const reviewMap = new Map(
                        (reviewStats || []).map((row) => [
                            row.itemId,
                            {
                                reviewsCount: Number(row.reviewsCount || 0),
                                avgRating: Number(row.avgRating || 0),
                            },
                        ]),
                    );

                    ads = ads.map((ad) => {
                        if (ad.category !== 'serwery') return ad;
                        const favoritesCount = favoriteMap.get(ad.id) || 0;
                        const review = reviewMap.get(ad.id) || { reviewsCount: 0, avgRating: 0 };
                        return {
                            ...ad,
                            favoritesCount,
                            reviewsCount: review.reviewsCount,
                            avgRating: review.avgRating,
                        };
                    });
                } catch {
                    ads = ads.map((ad) =>
                        ad.category === 'serwery'
                            ? {
                                  ...ad,
                                  favoritesCount: ad.favoritesCount || 0,
                                  reviewsCount: ad.reviewsCount || 0,
                                  avgRating: ad.avgRating || 0,
                              }
                            : ad,
                    );
                }
            }

            const serverCategoriesRaw = await db.query(
                "SELECT tags FROM ads WHERE category = 'serwery' AND tags IS NOT NULL",
            );
            const categoryCountMap = new Map();
            serverCategoriesRaw.forEach((row) => {
                if (!row.tags) return;
                const tags = row.tags
                    .split(',')
                    .map((t) => t.trim())
                    .filter((t) => t.length > 0);

                const uniqueTagsInRow = new Set(tags);
                uniqueTagsInRow.forEach((tag) => {
                    categoryCountMap.set(tag, (categoryCountMap.get(tag) || 0) + 1);
                });
            });

            const serverCategoriesWithCount = [...categoryCountMap.entries()]
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' }));

            const uniqueCategories = serverCategoriesWithCount.map((c) => c.name);

            const botCategoriesRaw = await db.query('SELECT tags FROM ads_bot WHERE tags IS NOT NULL AND tags != \'\'');
            const botCategoryCountMap = new Map();
            botCategoriesRaw.forEach((row) => {
                if (!row.tags) return;
                const tags = row.tags.split(',').map((t) => t.trim()).filter((t) => t.length > 0);
                const uniqueTagsInRow = new Set(tags);
                uniqueTagsInRow.forEach((tag) => {
                    botCategoryCountMap.set(tag, (botCategoryCountMap.get(tag) || 0) + 1);
                });
            });
            const botCategoriesWithCount = [...botCategoryCountMap.entries()]
                .map(([name, count]) => ({ name, count }))
                .sort((a, b) => b.count - a.count);

            const premiumServersRaw = await db.query(`
        SELECT ads.* FROM ads
        JOIN premium ON ads.id = premium.guildId
        WHERE ads.category = 'serwery'
        ORDER BY ads.total_votes DESC
      `);
            const premiumServers = await Promise.all(premiumServersRaw.map((ad) => enrichAd(ad, 'serwery', bot)));

            let sidebarNewServers = [];
            let weeklyTopServers = [];
            let trendingTags = [];
            let recentVotedServers = [];
            let growingTags = [];
            let featuredNewActiveServers = [];
            let latestServers = [];

            try {
                const sidebarRows = await db.query(
                    "SELECT * FROM ads WHERE category = 'serwery' ORDER BY createdAt DESC LIMIT 8",
                );
                sidebarNewServers = await Promise.all(
                    (sidebarRows || []).map(async (row) => {
                        const enriched = await enrichAd(row, 'serwery', bot);
                        return {
                            id: row.id,
                            name: enriched.name || 'Nieznany serwer',
                            icon: enriched.icon || null,
                            short_description: row.short_description || 'Brak opisu',
                        };
                    }),
                );
            } catch {}

            try {
                const monthlyTopRows = await db.query(
                    `SELECT serverId, SUM(viewCount) as views, SUM(clickCount) as clicks
           FROM server_statistics
           WHERE YEAR(date) = YEAR(CURDATE()) AND MONTH(date) = MONTH(CURDATE())
           GROUP BY serverId
           ORDER BY views DESC
           LIMIT 8`,
                );

                weeklyTopServers = (monthlyTopRows || []).map((row) => {
                    const guild = bot.guilds.cache.get(row.serverId);
                    return {
                        id: row.serverId,
                        name: guild?.name || 'Nieznany serwer',
                        icon: guild?.iconURL({ dynamic: true, size: 64 }) || null,
                        memberCount: Number(guild?.memberCount || 0),
                        views: Number(row.views || 0),
                        clicks: Number(row.clicks || 0),
                    };
                });
            } catch {}

            trendingTags = (serverCategoriesWithCount || [])
                .slice()
                .sort((a, b) => (b.count || 0) - (a.count || 0))
                .slice(0, 12);

            try {
                const recentVotes = await db.query(
                    "SELECT itemId, type, lastVoted FROM user_votes_cooldown WHERE type IN ('serwer', 'server') ORDER BY lastVoted DESC LIMIT 20",
                );

                const usedIds = new Set();
                const uniqueVotes = [];
                for (const vote of recentVotes || []) {
                    if (!vote?.itemId || usedIds.has(vote.itemId)) continue;
                    usedIds.add(vote.itemId);
                    uniqueVotes.push(vote);
                    if (uniqueVotes.length >= 8) break;
                }

                recentVotedServers = await Promise.all(
                    uniqueVotes.map(async (vote) => {
                        const adRow = await db.queryOne("SELECT * FROM ads WHERE id = ? AND category = 'serwery'", [
                            vote.itemId,
                        ]);
                        const enriched = adRow ? await enrichAd(adRow, 'serwery', bot) : null;
                        return {
                            id: vote.itemId,
                            name: enriched?.name || adRow?.name || 'Nieznany serwer',
                            icon: enriched?.icon || adRow?.icon || null,
                            memberCount: Number(enriched?.memberCount || 0),
                            lastVoted: Number(vote.lastVoted || 0),
                        };
                    }),
                );
            } catch {}

            try {
                const now = Date.now();
                const weekMs = 7 * 24 * 60 * 60 * 1000;
                const currentStart = now - weekMs;
                const prevStart = now - 2 * weekMs;

                const currentVotes = await db.query(
                    "SELECT v.itemId, a.tags FROM user_votes_cooldown v JOIN ads a ON a.id = v.itemId WHERE v.type IN ('serwer', 'server') AND v.lastVoted >= ? AND a.category = 'serwery' AND a.tags IS NOT NULL AND a.tags != ''",
                    [currentStart],
                );

                const previousVotes = await db.query(
                    "SELECT v.itemId, a.tags FROM user_votes_cooldown v JOIN ads a ON a.id = v.itemId WHERE v.type IN ('serwer', 'server') AND v.lastVoted >= ? AND v.lastVoted < ? AND a.category = 'serwery' AND a.tags IS NOT NULL AND a.tags != ''",
                    [prevStart, currentStart],
                );

                const currentMap = new Map();
                const prevMap = new Map();

                const countTags = (rows, targetMap) => {
                    for (const row of rows || []) {
                        const uniqueTags = new Set(
                            String(row.tags || '')
                                .split(',')
                                .map((t) => t.trim())
                                .filter(Boolean),
                        );
                        uniqueTags.forEach((tag) => targetMap.set(tag, (targetMap.get(tag) || 0) + 1));
                    }
                };

                countTags(currentVotes, currentMap);
                countTags(previousVotes, prevMap);

                growingTags = [...currentMap.entries()]
                    .map(([name, current]) => {
                        const previous = prevMap.get(name) || 0;
                        return { name, current, growth: current - previous };
                    })
                    .sort((a, b) => {
                        if (b.growth !== a.growth) return b.growth - a.growth;
                        return b.current - a.current;
                    })
                    .slice(0, 8);
            } catch {}

            try {
                const featuredRows = await db.query(
                    "SELECT * FROM ads WHERE category = 'serwery' ORDER BY createdAt DESC LIMIT 24",
                );
                const now = Date.now();
                const weekMs = 7 * 24 * 60 * 60 * 1000;
                const recentRows = (featuredRows || []).filter((row) => {
                    const ts = parseCreatedAtMs(row.createdAt);
                    return ts > 0 && now - ts <= weekMs;
                });

                recentRows.sort((a, b) => Number(b.total_votes || 0) - Number(a.total_votes || 0));
                featuredNewActiveServers = await Promise.all(
                    recentRows.slice(0, 8).map(async (row) => {
                        const enriched = await enrichAd(row, 'serwery', bot);
                        return {
                            id: row.id,
                            name: enriched.name || 'Nieznany serwer',
                            views7: Number(row.total_votes || 0),
                        };
                    }),
                );
            } catch {}

            try {
                const latestRows = await db.query(
                    "SELECT id, short_description, tags, createdAt, total_votes FROM ads WHERE category = 'serwery' ORDER BY createdAt DESC LIMIT 12",
                );
                latestServers = (latestRows || []).map((row) => {
                    const guild = bot.guilds.cache.get(row.id);
                    return {
                        id: row.id,
                        name: guild?.name || 'Nieznany serwer',
                        icon: guild?.iconURL({ dynamic: true, size: 128 }) || null,
                        memberCount: Number(guild?.memberCount || 0),
                        short_description: row.short_description || 'Brak opisu',
                        tags: row.tags
                            ? row.tags
                                  .split(',')
                                  .map((t) => t.trim())
                                  .filter(Boolean)
                            : [],
                        createdAt: parseCreatedAtMs(row.createdAt),
                        total_votes: Number(row.total_votes || 0),
                    };
                });
            } catch {}

            const totalPages = Math.ceil((totalCount || 0) / limit) || 1;

            const serverCountRow = await db.queryOne("SELECT COUNT(*) as count FROM ads WHERE category = 'serwery'");
            const botCountRow = await db.queryOne('SELECT COUNT(*) as count FROM ads_bot');
            const serverCount = serverCountRow?.count || 0;
            const botCount = botCountRow?.count || 0;
            const totalEntries = serverCount + botCount;

            return res.render('catalog', {
                ads,
                search,
                category,
                sort,
                activeSort: sort || 'votes',
                page: pageNum,
                totalPages,
                subCategory,
                selectedTags: normalizedTags,
                tagMode: normalizedTagMode,
                totalResults: totalCount,
                serverCategories: uniqueCategories,
                serverCategoriesWithCount,
                botCategoriesWithCount,
                featuredNewActiveServers,
                latestServers,
                sidebarNewServers,
                weeklyTopServers,
                trendingTags,
                recentVotedServers,
                growingTags,
                premiumServers,
                serverCount,
                botCount,
                totalEntries,
                user: req.user || res.locals.user || null,
                req,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in /catalog route:', error.stack);
            return res.status(500).render('404', {
                error: 'Wystąpił błąd podczas ładowania katalogu.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

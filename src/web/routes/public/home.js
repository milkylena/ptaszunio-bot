const instance = require('../../../../config/instance');
const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

const {
    isValidUrl,
    isValidImageUrl,
    fetchTeamMembers,
    enrichAd,
    getGrowthChartData,
    getHourlyActivityData,
} = require('../../services/shared');
const { collectShardStats, fetchGuildSummaries } = require('../../../../utils/sharding');

const CACHE_DURATION = 5 * 60 * 1000;
const cache = new Map();

module.exports = (bot) => {
    router.get('/', async (req, res) => {
        try {
            const cacheKey = 'index_data_v10';
            const cached = cache.get(cacheKey);
            if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
                const topVotersRaw = await db.query(`
                    SELECT user_id, COUNT(*) as votes_count, MAX(voted_at) as last_vote
                    FROM user_votes
                    GROUP BY user_id
                    ORDER BY votes_count DESC, last_vote DESC
                    LIMIT 6
                `);
                topVoters = await Promise.all(topVotersRaw.map(async (v) => {
                    let user = null;
                    try {
                        user = await bot.users.fetch(v.user_id);
                    } catch {}
                    const lastVote = await db.queryOne(
                        'SELECT vote_type, target_id, voted_at FROM user_votes WHERE user_id = ? ORDER BY voted_at DESC LIMIT 1',
                        [v.user_id]
                    );
                    let votedName = null;
                    let votedLink = null;
                    if (lastVote && lastVote.vote_type === 'serwer') {
                        try {
                            const guild = await bot.guilds.fetch(lastVote.target_id);
                            votedName = guild?.name || lastVote.target_id;
                        } catch {
                            votedName = lastVote.target_id;
                        }
                        votedLink = `/server/${lastVote.target_id}`;
                    } else if (lastVote && lastVote.vote_type === 'bot') {
                        try {
                            const botUser = await bot.users.fetch(lastVote.target_id);
                            votedName = botUser?.username || lastVote.target_id;
                        } catch {
                            votedName = lastVote.target_id;
                        }
                        votedLink = `/bot/${lastVote.target_id}`;
                    }
                    return {
                        userId: v.user_id,
                        username: user?.username || `User_${String(v.user_id).slice(0, 6)}`,
                        avatar: user?.displayAvatarURL ? user.displayAvatarURL({ size: 64 }) : null,
                        votesCount: v.votes_count,
                        lastVote: lastVote || null,
                        votedName,
                        votedLink
                    };
                }));
                return res.render('index', {
                    ...cached.data,
                    topVoters,
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                    botClientId: bot.user.id,
                    botAvatarURL: bot.user.displayAvatarURL({ dynamic: true, size: 512 }),
                    teamMembers: cached.data.teamMembers,
                });
            }

            const topVotersRaw = await db.query(`
                SELECT user_id, COUNT(*) as votes_count, MAX(voted_at) as last_vote
                FROM user_votes
                GROUP BY user_id
                ORDER BY votes_count DESC, last_vote DESC
                LIMIT 6
            `);
            topVoters = await Promise.all(topVotersRaw.map(async (v) => {
                let user = null;
                try {
                    user = await bot.users.fetch(v.user_id);
                } catch {}
                const lastVote = await db.queryOne(
                    'SELECT vote_type, target_id, voted_at FROM user_votes WHERE user_id = ? ORDER BY voted_at DESC LIMIT 1',
                    [v.user_id]
                );
                let votedName = null;
                let votedLink = null;
                if (lastVote && lastVote.vote_type === 'serwer') {
                    try {
                        const guild = await bot.guilds.fetch(lastVote.target_id);
                        votedName = guild?.name || lastVote.target_id;
                    } catch {
                        votedName = lastVote.target_id;
                    }
                    votedLink = `/server/${lastVote.target_id}`;
                } else if (lastVote && lastVote.vote_type === 'bot') {
                    try {
                        const botUser = await bot.users.fetch(lastVote.target_id);
                        votedName = botUser?.username || lastVote.target_id;
                    } catch {
                        votedName = lastVote.target_id;
                    }
                    votedLink = `/bot/${lastVote.target_id}`;
                }
                return {
                    userId: v.user_id,
                    username: user?.username || `User_${String(v.user_id).slice(0, 6)}`,
                    avatar: user?.displayAvatarURL ? user.displayAvatarURL({ size: 64 }) : null,
                    votesCount: v.votes_count,
                    lastVote: lastVote || null,
                    votedName,
                    votedLink
                };
            }));
            const totalVotesServersRow = await db.queryOne('SELECT SUM(total_votes) as total FROM ads');
            const totalVotesBotsRow = await db.queryOne('SELECT SUM(total_votes) as total FROM ads_bot');
            const totalAdsServersRow = await db.queryOne(
                "SELECT COUNT(*) as count FROM ads WHERE category = 'serwery'",
            );
            const totalAdsBotsRow = await db.queryOne('SELECT COUNT(*) as count FROM ads_bot');
            const activeTodayRow = await db.queryOne(
                'SELECT COUNT(DISTINCT userId) as count FROM user_votes_cooldown WHERE lastVoted > ?',
                [Date.now() - 24 * 60 * 60 * 1000],
            );
            const activeVoters30dRow = await db.queryOne(
                'SELECT COUNT(DISTINCT userId) as count FROM user_votes_cooldown WHERE lastVoted > ?',
                [Date.now() - 30 * 24 * 60 * 60 * 1000],
            );
            const premiumServersRow = await db.queryOne('SELECT COUNT(DISTINCT guildId) as count FROM premium');

            const shardStats = await collectShardStats(bot);

            const stats = {
                totalGuilds: shardStats.guildCount,
                totalUsers: shardStats.userCount,
                totalVotes: (totalVotesServersRow?.total || 0) + (totalVotesBotsRow?.total || 0),
                totalAds: (totalAdsServersRow?.count || 0) + (totalAdsBotsRow?.count || 0),
                activeToday: activeTodayRow?.count || 0,
                activeVoters30d: activeVoters30dRow?.count || 0,
                premiumServers: premiumServersRow?.count || 0,
            };

            const growthData = await getGrowthChartData(bot, 7);
            const hourlyActivity = await getHourlyActivityData(bot);
            const teamMembers = await fetchTeamMembers(bot);

            let servers = await db.query(
                "SELECT *, short_description FROM ads WHERE category = 'serwery' ORDER BY RAND() LIMIT 3",
            );
            let botsList = await db.query('SELECT *, short_description FROM ads_bot ORDER BY RAND() LIMIT 3');

            let topServersRaw = await db.query(
                "SELECT * FROM ads WHERE category = 'serwery' ORDER BY total_votes DESC LIMIT 9",
            );
            let topBotsRaw = await db.query('SELECT * FROM ads_bot ORDER BY total_votes DESC LIMIT 3');

            const topGuilds = await Promise.all(
                topServersRaw.slice(0, 8).map(async (ad) => {
                    const enrichedAd = await enrichAd(ad, 'serwery', bot);
                    return {
                        name: enrichedAd.name,
                        icon: enrichedAd.icon,
                        memberCount: enrichedAd.memberCount,
                        invite: enrichedAd.invite,
                        total_votes: enrichedAd.total_votes || 0,
                    };
                }),
            );

            const recentlyVotedEntries = await db.query(
                'SELECT userId, itemId, type, lastVoted FROM user_votes_cooldown ORDER BY lastVoted DESC LIMIT 6',
            );
            const recentlyVotedItems = [];
            const seenItems = new Set();
            for (const entry of recentlyVotedEntries) {
                const itemKey = `${entry.type}-${entry.itemId}`;
                if (seenItems.has(itemKey)) continue;
                let adData;
                let category;
                if (entry.type === 'serwer') {
                    adData = await db.queryOne(
                        "SELECT *, short_description FROM ads WHERE id = ? AND category = 'serwery'",
                        [entry.itemId],
                    );
                    category = 'serwery';
                } else if (entry.type === 'bot') {
                    adData = await db.queryOne('SELECT *, short_description FROM ads_bot WHERE clientId = ?', [
                        entry.itemId,
                    ]);
                    category = 'boty';
                }
                if (adData) {
                    recentlyVotedItems.push(await enrichAd(adData, category, bot));
                    seenItems.add(itemKey);
                    if (recentlyVotedItems.length >= 3) break;
                }
            }

            servers = await Promise.all(servers.map((ad) => enrichAd(ad, 'serwery', bot)));
            botsList = await Promise.all(botsList.map((ad) => enrichAd(ad, 'boty', bot)));
            const topServers = await Promise.all(topServersRaw.map((ad) => enrichAd(ad, 'serwery', bot)));
            const topBots = await Promise.all(topBotsRaw.map((ad) => enrichAd(ad, 'boty', bot)));

            const newServersRaw = await db.query(
                "SELECT id, short_description, tags, createdAt FROM ads WHERE category = 'serwery' ORDER BY createdAt DESC LIMIT 10",
            );

            const topViewedRaw = await db.query(
                `SELECT serverId, SUM(viewCount) as views, SUM(clickCount) as clicks
         FROM server_statistics
         WHERE YEAR(date) = YEAR(CURDATE()) AND MONTH(date) = MONTH(CURDATE())
         GROUP BY serverId
         ORDER BY views DESC
         LIMIT 10`,
            );

            const summaryIds = [
                ...new Set([
                    ...(newServersRaw || []).map((row) => row.id),
                    ...(topViewedRaw || []).map((row) => row.serverId),
                ]),
            ];
            const guildSummaries = await fetchGuildSummaries(bot, summaryIds);

            const newServers = (newServersRaw || []).map((row) => {
                const guild = guildSummaries.get(row.id);
                return {
                    id: row.id,
                    name: guild?.name || 'Nieznany serwer',
                    icon: guild?.icon || null,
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

            const topViewedServers = (topViewedRaw || []).map((row) => {
                const guild = guildSummaries.get(row.serverId);
                return {
                    id: row.serverId,
                    name: guild?.name || 'Nieznany serwer',
                    icon: guild?.icon || null,
                    memberCount: guild?.memberCount || 0,
                    views: row.views || 0,
                    clicks: row.clicks || 0,
                };
            });

            const allCatalogRaw = await db.query(
                "SELECT id, short_description, tags, total_votes FROM ads WHERE category = 'serwery' ORDER BY total_votes DESC",
            );
            const allCatalogServers = (allCatalogRaw || [])
                .map((row) => {
                    const guild = bot.guilds.cache.get(row.id);
                    if (!guild) return null;
                    return {
                        id: row.id,
                        name: guild.name,
                        icon: guild.iconURL({ size: 64, dynamic: true }),
                        memberCount: guild.memberCount || 0,
                        short_description: row.short_description || 'Społeczność Ptaszunio',
                        tags: row.tags
                            ? row.tags
                                  .split(',')
                                  .map((t) => t.trim())
                                  .filter(Boolean)
                            : [],
                    };
                })
                .filter(Boolean);

            const serverCountRow = await db.queryOne("SELECT COUNT(*) as count FROM ads WHERE category = 'serwery'");
            const botCountRow = await db.queryOne('SELECT COUNT(*) as count FROM ads_bot');
            const serverCount = serverCountRow?.count || 0;
            const botCount = botCountRow?.count || 0;
            const totalEntries = serverCount + botCount;

            const partnershipsRow = await db.queryOne('SELECT COUNT(*) as count FROM partnerships');
            const proposalsRow = await db.queryOne('SELECT COUNT(*) as count FROM proposals');
            const activeGuildsRow = await db.queryOne(
                "SELECT COUNT(DISTINCT itemId) as count FROM user_votes_cooldown WHERE type = 'serwer' AND lastVoted > ?",
                [Date.now() - 24 * 60 * 60 * 1000],
            );
            const additionalStats = {
                partnerships: partnershipsRow?.count || 0,
                proposals: proposalsRow?.count || 0,
                activeGuildsLast24h: activeGuildsRow?.count || 0,
                avgVotesPerServer: stats.totalAds > 0 ? Math.round(stats.totalVotes / stats.totalAds) : 0,
            };

            const topLevelsRaw = await db.query(
                'SELECT userId, level, exp FROM user_levels ORDER BY level DESC, exp DESC LIMIT 6',
            );
            const topLevelUsers = await Promise.all(
                topLevelsRaw.map(async (v) => {
                    try {
                        const user = await bot.users.fetch(v.userId);
                        return {
                            userId: user.id,
                            username: user.username,
                            avatar: user.displayAvatarURL({ size: 64 }),
                            level: v.level || 0,
                            exp: v.exp || 0,
                        };
                    } catch {
                        return {
                            userId: v.userId,
                            username: `User_${String(v.userId).slice(0, 6)}`,
                            avatar: null,
                            level: v.level || 0,
                            exp: v.exp || 0,
                        };
                    }
                }),
            );

            const randomUsersCacheKey = 'index_random_users_v2';
            let randomUsers = null;
            const cachedRandom = cache.get(randomUsersCacheKey);
            if (cachedRandom && Date.now() - cachedRandom.timestamp < CACHE_DURATION) {
                randomUsers = cachedRandom.data;
            } else {
                const randomUsersRaw = await db.query(
                    'SELECT userId, level, exp FROM user_levels ORDER BY RAND() LIMIT 200',
                );
                const results = [];
                for (const v of randomUsersRaw) {
                    const user = bot.users.cache.get(v.userId);
                    if (!user) continue;
                    results.push({
                        userId: v.userId,
                        username: user.username,
                        avatar: user.displayAvatarURL({ size: 64 }),
                        level: v.level || 0,
                        exp: v.exp || 0,
                    });
                }
                randomUsers = results;
                cache.set(randomUsersCacheKey, { data: randomUsers, timestamp: Date.now() });
            }

            const tagRows = await db.query(
                "SELECT tags FROM ads WHERE category = 'serwery' AND tags IS NOT NULL AND tags != ''",
            );
            const tagCounts = new Map();
            for (const row of tagRows || []) {
                const tags = String(row.tags || '')
                    .split(',')
                    .map((tag) => tag.trim())
                    .filter(Boolean);

                for (const tag of tags) {
                    tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
                }
            }

            const featuredCategories = Array.from(tagCounts.entries())
                .sort((a, b) => {
                    if (b[1] !== a[1]) return b[1] - a[1];
                    return a[0].localeCompare(b[0], 'pl');
                })
                .slice(0, 8)
                .map(([name, count]) => ({
                    name,
                    count,
                    href: `/catalog?category=serwery&subCategory=${encodeURIComponent(name)}`,
                }));

            const changelogRows = await db.query(
                `SELECT id, version, title, description, releaseDate, category, iconEmoji, isHighlighted
         FROM changelogs
         WHERE isPublished = 1
         ORDER BY releaseDate DESC
         LIMIT 3`,
            );
            const changelogHighlights = await Promise.all(
                (changelogRows || []).map(async (log) => {
                    const entries = await db.query(
                        `SELECT type, text, icon
             FROM changelog_entries
             WHERE changelogId = ?
             ORDER BY position ASC
             LIMIT 2`,
                        [log.id],
                    );

                    return {
                        ...log,
                        entries,
                        releaseDateFormatted: formatDate(log.releaseDate),
                    };
                }),
            );

            const data = {
                servers,
                bots: botsList,
                serverCount,
                botCount,
                totalEntries,
                recentlyVotedItems,
                topServers,
                topBots,
                newServers,
                topViewedServers,
                allCatalogServers,
                topGuilds,
                teamMembers,
                botClientId: bot.user.id,
                botAvatarURL: bot.user.displayAvatarURL({ dynamic: true, size: 512 }),
                stats: { ...stats, ...additionalStats },
                growthData: JSON.stringify(growthData),
                hourlyActivity: JSON.stringify(hourlyActivity),
                topLevelUsers,
                randomUsers,
                featuredCategories,
                changelogHighlights,
                lastUpdated: new Date().toISOString(),
                REVIEWS_CHANNEL_ID: instance.reviewsChannelId,
                systemInfo: {
                    uptime: Math.floor(process.uptime()),
                    nodeVersion: process.version,
                    platform: process.platform,
                    memory: {
                        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
                        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
                    },
                },
            };

            cache.set(cacheKey, {
                data: {
                    ...data,
                    chartData: undefined,
                    growthData: undefined,
                    hourlyActivity: undefined,
                },
                timestamp: Date.now(),
            });

            return res.render('index', {
                ...data,
                topVoters,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        } catch (error) {
            console.error('[WEB_ERROR] Critical error in / route:', error.stack);
            try {
                return res.status(500).render('404', {
                    error: 'Błąd serwera. Spróbuj za chwilę.',
                    errorDetails: process.env.NODE_ENV === 'development' ? error.message : undefined,
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                    botClientId: bot.user.id,
                    botAvatarURL: bot.user.displayAvatarURL({ dynamic: true, size: 512 }),
                    stats: {
                        totalGuilds: 'Błąd',
                        totalUsers: 'Błąd',
                        totalVotes: 'Błąd',
                        activeToday: 'Błąd',
                    },
                });
            } catch (renderError) {
                console.error('[WEB_ERROR] Error page render failed:', renderError);
                return res
                    .status(500)
                    .send(
                        `<!DOCTYPE html><html><head><title>Ptaszunio - Błąd</title></head><body><h1>⚠️ Błąd serwera</h1><p>Wystąpił błąd podczas ładowania strony. Prosimy spróbować za chwilę.</p></body></html>`,
                    );
            }
        }
    });

    return router;
};

function formatDate(timestamp) {
    if (!timestamp) return '';

    return new Date(timestamp).toLocaleDateString('pl-PL', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    });
}

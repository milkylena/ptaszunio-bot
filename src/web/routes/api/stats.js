const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { collectShardStats, fetchGuildSummaries } = require('../../../../utils/sharding');

module.exports = (bot, logger = console) => {
    router.get('/api/stats/bot-overview', async (req, res) => {
        try {
            const shardStats = await collectShardStats(bot);
            const premiumRow = await db.queryOne('SELECT COUNT(DISTINCT guildId) as count FROM premium');
            const adsRow = await db.queryOne('SELECT COUNT(DISTINCT id) as count FROM ads');
            const usersRow = await db.queryOne('SELECT COUNT(DISTINCT userId) as count FROM user_levels');
            const activeRow = await db.queryOne(
                'SELECT COUNT(DISTINCT userId) as count FROM user_votes_cooldown WHERE lastVoted > ?',
                [Date.now() - 24 * 60 * 60 * 1000],
            );
            const totalVotesRow = await db.queryOne('SELECT SUM(total_votes) as total FROM ads');
            const votesTodayRow = await db.queryOne(
                'SELECT COUNT(*) as count FROM user_votes_cooldown WHERE lastVoted > ?',
                [Date.now() - 24 * 60 * 60 * 1000],
            );
            const votesWeekRow = await db.queryOne(
                'SELECT COUNT(*) as count FROM user_votes_cooldown WHERE lastVoted > ?',
                [Date.now() - 7 * 24 * 60 * 60 * 1000],
            );
            const adsServersRow = await db.queryOne("SELECT COUNT(*) as count FROM ads WHERE category = 'serwery'");
            const adsBotsRow = await db.queryOne('SELECT COUNT(*) as count FROM ads_bot');
            const pendingServersRow = await db.queryOne('SELECT COUNT(*) as count FROM adsCheck');
            const pendingBotsRow = await db.queryOne('SELECT COUNT(*) as count FROM adsCheck_bot');
            const commandsRow = await db.queryOne('SELECT SUM(usage_count) as total FROM command_usage');
            const partnershipsRow = await db.queryOne('SELECT COUNT(*) as count FROM partnerships');
            const proposalsRow = await db.queryOne('SELECT COUNT(*) as count FROM proposals');
            const reviewsRow = await db.queryOne('SELECT COUNT(*) as count FROM reviews');

            const stats = {
                timestamp: Date.now(),
                guilds: {
                    total: shardStats.guildCount,
                    premium: premiumRow?.count || 0,
                    withAds: adsRow?.count || 0,
                },
                users: {
                    total: shardStats.userCount,
                    registered: usersRow?.count || 0,
                    activeToday: activeRow?.count || 0,
                },
                votes: {
                    total: totalVotesRow?.total || 0,
                    today: votesTodayRow?.count || 0,
                    thisWeek: votesWeekRow?.count || 0,
                },
                ads: {
                    servers: adsServersRow?.count || 0,
                    bots: adsBotsRow?.count || 0,
                    pending: (pendingServersRow?.count || 0) + (pendingBotsRow?.count || 0),
                },
                engagement: {
                    commandsUsed: commandsRow?.total || 0,
                    partnerships: partnershipsRow?.count || 0,
                    proposals: proposalsRow?.count || 0,
                    reviews: reviewsRow?.count || 0,
                },
                shards: {
                    total: shardStats.shardCount,
                    active: shardStats.shardIds,
                },
            };
            res.json({ success: true, data: stats });
        } catch (error) {
            logger.error('[STATS_ERROR] Bot overview:', error);
            res.status(500).json({ success: false, error: 'Błąd pobierania statystyk' });
        }
    });

    router.get('/api/stats/activity-history', async (req, res) => {
        try {
            const days = parseInt(req.query.days) || 30;
            const history = [];
            const now = Date.now();
            for (let i = days - 1; i >= 0; i--) {
                const date = new Date(now - i * 24 * 60 * 60 * 1000);
                const dateStr = date.toISOString().split('T')[0];
                const startOfDay = new Date(dateStr).getTime();
                const endOfDay = startOfDay + 24 * 60 * 60 * 1000;
                const votesRow = await db.queryOne(
                    'SELECT COUNT(*) as count FROM user_votes_cooldown WHERE lastVoted BETWEEN ? AND ?',
                    [startOfDay, endOfDay],
                );
                const newGuildsRow = await db.queryOne(
                    'SELECT COUNT(*) as count FROM guild_join_log WHERE joined_at BETWEEN ? AND ? AND joined_via_bot = 1',
                    [startOfDay, endOfDay],
                );
                const newUsersRow = await db.queryOne(
                    'SELECT COUNT(DISTINCT userId) as count FROM user_levels WHERE termsAcceptedAt BETWEEN ? AND ?',
                    [startOfDay, endOfDay],
                );
                const newAdsServersRow = await db.queryOne(
                    'SELECT COUNT(*) as count FROM ads WHERE wyslana BETWEEN ? AND ?',
                    [startOfDay, endOfDay],
                );
                const newAdsBotsRow = await db.queryOne(
                    'SELECT COUNT(*) as count FROM ads_bot WHERE wyslana BETWEEN ? AND ?',
                    [startOfDay, endOfDay],
                );
                const votes = votesRow?.count || 0;
                const newGuilds = newGuildsRow?.count || 0;
                const newUsers = newUsersRow?.count || 0;
                const newAds = (newAdsServersRow?.count || 0) + (newAdsBotsRow?.count || 0);
                history.push({
                    date: dateStr,
                    votes: votes || 0,
                    newGuilds: newGuilds || 0,
                    newUsers: newUsers || 0,
                    newAds: newAds || 0,
                    timestamp: startOfDay,
                });
            }
            res.json({ success: true, data: history });
        } catch (error) {
            logger.error('[STATS_ERROR] Activity history:', error);
            res.status(500).json({ success: false, error: 'Błąd pobierania historii' });
        }
    });

    router.get('/api/stats/top-servers', async (req, res) => {
        try {
            const limit = parseInt(req.query.limit) || 10;
            const topServers = await db.query(
                `
            SELECT 
                a.id as guildId,
                a.total_votes,
                a.content,
                a.short_description,
                g.name as guildName,
                g.memberCount,
                p.premium as isPremium
            FROM ads a
            LEFT JOIN (
                SELECT guildId, COUNT(*) as memberCount 
                FROM user_levels 
                GROUP BY guildId
            ) g ON a.id = g.guildId
            LEFT JOIN premium p ON a.id = p.guildId
            WHERE a.category = 'serwery'
            ORDER BY a.total_votes DESC
            LIMIT ?
        `,
                [limit],
            );
            const guildSummaries = await fetchGuildSummaries(
                bot,
                topServers.map((server) => server.guildId),
            );
            const enrichedServers = await Promise.all(
                topServers.map(async (server) => {
                    const guild = guildSummaries.get(server.guildId);
                    if (guild) {
                        server.guildName = guild.name;
                        server.icon = guild.icon;
                        server.memberCount = guild.memberCount;
                    }
                    return {
                        ...server,
                        icon: server.icon || 'https://via.placeholder.com/128/1a1a22/e0e0e0?text=?',
                        isPremium: server.isPremium === 'true',
                    };
                }),
            );
            res.json({ success: true, data: enrichedServers });
        } catch (error) {
            logger.error('[STATS_ERROR] Top servers:', error);
            res.status(500).json({ success: false, error: 'Błąd pobierania top serwerów' });
        }
    });

    router.get('/api/stats/voting-stats', async (req, res) => {
        try {
            const weekStats = [];
            const now = Date.now();
            for (let i = 6; i >= 0; i--) {
                const date = new Date(now - i * 24 * 60 * 60 * 1000);
                const dateStr = date.toISOString().split('T')[0];
                const startOfDay = new Date(dateStr).getTime();
                const endOfDay = startOfDay + 24 * 60 * 60 * 1000;
                const votesRow = await db.queryOne(
                    'SELECT COUNT(*) as count FROM user_votes_cooldown WHERE lastVoted BETWEEN ? AND ?',
                    [startOfDay, endOfDay],
                );
                const uniqueVotersRow = await db.queryOne(
                    'SELECT COUNT(DISTINCT userId) as count FROM user_votes_cooldown WHERE lastVoted BETWEEN ? AND ?',
                    [startOfDay, endOfDay],
                );
                const votes = votesRow?.count || 0;
                const uniqueVoters = uniqueVotersRow?.count || 0;
                weekStats.push({
                    date: dateStr,
                    votes,
                    uniqueVoters,
                    dayName: date.toLocaleDateString('pl-PL', { weekday: 'short' }),
                });
            }
            const topVoters = await db.query(
                `
            SELECT userId, COUNT(*) as voteCount
            FROM user_votes_cooldown 
            WHERE lastVoted > ?
            GROUP BY userId
            ORDER BY voteCount DESC
            LIMIT 10
        `,
                [now - 30 * 24 * 60 * 60 * 1000],
            );
            const enrichedTopVoters = await Promise.all(
                topVoters.map(async (v) => {
                    try {
                        const user = await bot.users.fetch(v.userId);
                        return { ...v, username: user.username, avatar: user.displayAvatarURL({ size: 64 }) };
                    } catch {
                        return { ...v, username: `User ${String(v.userId).slice(0, 8)}`, avatar: null };
                    }
                }),
            );
            const totalVotesRow = await db.queryOne('SELECT SUM(total_votes) as total FROM ads');
            res.json({
                success: true,
                data: { weekStats, topVoters: enrichedTopVoters, totalVotes: totalVotesRow?.total || 0 },
            });
        } catch (error) {
            logger.error('[STATS_ERROR] Voting stats:', error);
            res.status(500).json({ success: false, error: 'Błąd pobierania statystyk głosowań' });
        }
    });

    router.get('/api/stats/real-time', async (req, res) => {
        try {
            const shardStats = await collectShardStats(bot);
            const now = Date.now();
            const oneHourAgo = now - 60 * 60 * 1000;
            const todayStart = new Date().setHours(0, 0, 0, 0);
            const realTimeStats = {
                timestamp: now,
                current: {
                    onlineUsers: shardStats.onlineUsers,
                    activeGuilds: shardStats.availableGuilds,
                },
                lastHour: {
                    votes:
                        (
                            await db.queryOne('SELECT COUNT(*) as count FROM user_votes_cooldown WHERE lastVoted > ?', [
                                oneHourAgo,
                            ])
                        )?.count || 0,
                    commands:
                        (
                            await db.queryOne(
                                'SELECT SUM(usage_count) as count FROM command_usage WHERE last_used > ?',
                                [oneHourAgo],
                            )
                        )?.count || 0,
                },
                today: {
                    votes:
                        (
                            await db.queryOne('SELECT COUNT(*) as count FROM user_votes_cooldown WHERE lastVoted > ?', [
                                todayStart,
                            ])
                        )?.count || 0,
                    newUsers:
                        (
                            await db.queryOne(
                                'SELECT COUNT(DISTINCT userId) as count FROM user_levels WHERE termsAcceptedAt > ?',
                                [todayStart],
                            )
                        )?.count || 0,
                    newAds:
                        ((await db.queryOne('SELECT COUNT(*) as count FROM ads WHERE wyslana > ?', [todayStart]))
                            ?.count || 0) +
                        ((await db.queryOne('SELECT COUNT(*) as count FROM ads_bot WHERE wyslana > ?', [todayStart]))
                            ?.count || 0),
                },
                shards: {
                    total: shardStats.shardCount,
                    active: shardStats.shardIds,
                    averagePing: shardStats.averagePing,
                },
            };
            res.json({ success: true, data: realTimeStats });
        } catch (error) {
            logger.error('[STATS_ERROR] Real-time stats:', error);
            res.status(500).json({ success: false, error: 'Błąd pobierania statystyk czasu rzeczywistego' });
        }
    });

    return router;
};

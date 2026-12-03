const SHARD_STATS_TTL_MS = 5000;
const SHARD_STATS_TIMEOUT_MS = parseInt(process.env.SHARD_STATS_TIMEOUT_MS || '4000', 10);
let shardStatsCache = {
    timestamp: 0,
    data: null,
    pending: null,
    pendingStartedAt: 0,
};

function createTimeoutError(label, timeoutMs) {
    const error = new Error(`${label} timed out after ${timeoutMs}ms`);
    error.code = 'ETIMEDOUT';
    return error;
}

function withTimeout(promise, timeoutMs, label) {
    let timer = null;

    return Promise.race([
        promise,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(createTimeoutError(label, timeoutMs)), timeoutMs);
        }),
    ]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

function getLocalShardIds(bot) {
    if (bot.ws?.shards) {
        return Array.from(bot.ws.shards.keys()).sort((left, right) => left - right);
    }

    if (Array.isArray(bot.shard?.ids)) {
        return [...bot.shard.ids].sort((left, right) => left - right);
    }

    return [0];
}

function getTotalShardCount(bot) {
    if (Number.isInteger(bot.shard?.count) && bot.shard.count > 0) {
        return bot.shard.count;
    }

    if (Number.isInteger(bot.options?.shardCount) && bot.options.shardCount > 0) {
        return bot.options.shardCount;
    }

    if (Number.isInteger(bot.ws?.shards?.size) && bot.ws.shards.size > 0) {
        return bot.ws.shards.size;
    }

    return 1;
}

function calculateGuildShardId(guildId, shardCount) {
    if (!guildId || !shardCount) {
        return 0;
    }

    try {
        return Number((BigInt(guildId) >> 22n) % BigInt(shardCount));
    } catch {
        return 0;
    }
}

function createLocalShardStats(client) {
    const memoryUsage = process.memoryUsage();
    const cpuUsage = process.cpuUsage();

    return {
        shardIds: getLocalShardIds(client),
        shardCount: getTotalShardCount(client),
        guildCount: client.guilds.cache.size,
        totalMembers: client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount || 0), 0),
        userCount: client.users.cache.size,
        channelCount: client.channels.cache.size,
        roleCount: client.guilds.cache.reduce((sum, guild) => sum + guild.roles.cache.size, 0),
        emojiCount: client.emojis.cache.size,
        messageCount: client.channels.cache.reduce((sum, channel) => sum + (channel.messages?.cache?.size || 0), 0),
        availableGuilds: client.guilds.cache.filter((guild) => guild.available).size,
        onlineUsers: client.users.cache.filter((user) => user.presence?.status === 'online').size,
        ping: client.ws.ping || 0,
        readyAt: client.readyAt ? client.readyAt.getTime() : null,
        uptime: client.uptime || 0,
        memoryUsedMB: Math.round(memoryUsage.heapUsed / 1024 / 1024),
        memoryTotalMB: Math.round(memoryUsage.heapTotal / 1024 / 1024),
        cpuUserMicros: cpuUsage.user || 0,
        channels: {
            text: client.channels.cache.filter((channel) => channel.type === 0).size,
            voice: client.channels.cache.filter((channel) => channel.type === 2).size,
            category: client.channels.cache.filter((channel) => channel.type === 4).size,
            dm: client.channels.cache.filter((channel) => channel.type === 1).size,
            other: client.channels.cache.filter((channel) => ![0, 1, 2, 4].includes(channel.type)).size,
        },
    };
}

function mergeShardStats(statsList) {
    const normalized = Array.isArray(statsList) && statsList.length > 0 ? statsList : [];
    const shardIds = [...new Set(normalized.flatMap((stats) => stats.shardIds || []))].sort((left, right) => left - right);
    const readyTimestamps = normalized.map((stats) => stats.readyAt).filter(Boolean);
    const totalPing = normalized.reduce((sum, stats) => sum + (stats.ping || 0), 0);

    return {
        shardIds,
        shardCount: normalized.reduce((max, stats) => Math.max(max, stats.shardCount || 0), 0) || 1,
        guildCount: normalized.reduce((sum, stats) => sum + (stats.guildCount || 0), 0),
        totalMembers: normalized.reduce((sum, stats) => sum + (stats.totalMembers || 0), 0),
        userCount: normalized.reduce((sum, stats) => sum + (stats.userCount || 0), 0),
        channelCount: normalized.reduce((sum, stats) => sum + (stats.channelCount || 0), 0),
        roleCount: normalized.reduce((sum, stats) => sum + (stats.roleCount || 0), 0),
        emojiCount: normalized.reduce((sum, stats) => sum + (stats.emojiCount || 0), 0),
        messageCount: normalized.reduce((sum, stats) => sum + (stats.messageCount || 0), 0),
        availableGuilds: normalized.reduce((sum, stats) => sum + (stats.availableGuilds || 0), 0),
        onlineUsers: normalized.reduce((sum, stats) => sum + (stats.onlineUsers || 0), 0),
        averagePing: normalized.length > 0 ? Math.round(totalPing / normalized.length) : 0,
        readyAt: readyTimestamps.length > 0 ? new Date(Math.min(...readyTimestamps)) : null,
        uptime: normalized.length > 0 ? Math.max(...normalized.map((stats) => stats.uptime || 0)) : 0,
        memoryUsedMB: normalized.reduce((sum, stats) => sum + (stats.memoryUsedMB || 0), 0),
        memoryTotalMB: normalized.reduce((sum, stats) => sum + (stats.memoryTotalMB || 0), 0),
        cpuUserMicros: normalized.reduce((sum, stats) => sum + (stats.cpuUserMicros || 0), 0),
        channels: {
            text: normalized.reduce((sum, stats) => sum + (stats.channels?.text || 0), 0),
            voice: normalized.reduce((sum, stats) => sum + (stats.channels?.voice || 0), 0),
            category: normalized.reduce((sum, stats) => sum + (stats.channels?.category || 0), 0),
            dm: normalized.reduce((sum, stats) => sum + (stats.channels?.dm || 0), 0),
            other: normalized.reduce((sum, stats) => sum + (stats.channels?.other || 0), 0),
        },
    };
}

async function collectShardStats(bot, options = {}) {
    const forceRefresh = options?.forceRefresh === true;
    const now = Date.now();
    const timeoutMs = Number.isFinite(options?.timeoutMs) ? options.timeoutMs : SHARD_STATS_TIMEOUT_MS;

    if (!forceRefresh && shardStatsCache.data && now - shardStatsCache.timestamp < SHARD_STATS_TTL_MS) {
        return shardStatsCache.data;
    }

    if (!forceRefresh && shardStatsCache.pending) {
        if (now - shardStatsCache.pendingStartedAt > timeoutMs + 1000) {
            shardStatsCache.pending = null;
            shardStatsCache.pendingStartedAt = 0;
            return mergeShardStats([createLocalShardStats(bot)]);
        }

        return shardStatsCache.pending;
    }

    if (typeof bot.shard?.broadcastEval !== 'function') {
        const localStats = mergeShardStats([createLocalShardStats(bot)]);
        shardStatsCache = { timestamp: now, data: localStats, pending: null, pendingStartedAt: 0 };
        return localStats;
    }

    const pendingPromise = withTimeout(
        bot.shard.broadcastEval((client) => {
            const memoryUsage = process.memoryUsage();
            const cpuUsage = process.cpuUsage();

            return {
                shardIds: Array.from(client.ws.shards.keys()).sort((left, right) => left - right),
                shardCount:
                    (Number.isInteger(client.shard?.count) && client.shard.count > 0
                        ? client.shard.count
                        : Number.isInteger(client.options?.shardCount) && client.options.shardCount > 0
                          ? client.options.shardCount
                          : Number.isInteger(client.ws?.shards?.size) && client.ws.shards.size > 0
                            ? client.ws.shards.size
                            : 1),
                guildCount: client.guilds.cache.size,
                totalMembers: client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount || 0), 0),
                userCount: client.users.cache.size,
                channelCount: client.channels.cache.size,
                roleCount: client.guilds.cache.reduce((sum, guild) => sum + guild.roles.cache.size, 0),
                emojiCount: client.emojis.cache.size,
                messageCount: client.channels.cache.reduce(
                    (sum, channel) => sum + (channel.messages?.cache?.size || 0),
                    0,
                ),
                availableGuilds: client.guilds.cache.filter((guild) => guild.available).size,
                onlineUsers: client.users.cache.filter((user) => user.presence?.status === 'online').size,
                ping: client.ws.ping || 0,
                readyAt: client.readyAt ? client.readyAt.getTime() : null,
                uptime: client.uptime || 0,
                memoryUsedMB: Math.round(memoryUsage.heapUsed / 1024 / 1024),
                memoryTotalMB: Math.round(memoryUsage.heapTotal / 1024 / 1024),
                cpuUserMicros: cpuUsage.user || 0,
                channels: {
                    text: client.channels.cache.filter((channel) => channel.type === 0).size,
                    voice: client.channels.cache.filter((channel) => channel.type === 2).size,
                    category: client.channels.cache.filter((channel) => channel.type === 4).size,
                    dm: client.channels.cache.filter((channel) => channel.type === 1).size,
                    other: client.channels.cache.filter((channel) => ![0, 1, 2, 4].includes(channel.type)).size,
                },
            };
        }),
        timeoutMs,
        'collectShardStats.broadcastEval',
    )
        .then((statsList) => mergeShardStats(statsList))
        .catch(() => mergeShardStats([createLocalShardStats(bot)]))
        .finally(() => {
            if (shardStatsCache.pending === pendingPromise) {
                shardStatsCache.pending = null;
                shardStatsCache.pendingStartedAt = 0;
            }
        });

    shardStatsCache.pending = pendingPromise;
    shardStatsCache.pendingStartedAt = now;

    const aggregated = await shardStatsCache.pending;
    shardStatsCache.timestamp = Date.now();
    shardStatsCache.data = aggregated;
    return aggregated;
}

async function fetchGuildSummaries(bot, guildIds) {
    const uniqueGuildIds = [...new Set((guildIds || []).filter(Boolean))];

    if (uniqueGuildIds.length === 0) {
        return new Map();
    }

    if (typeof bot.shard?.broadcastEval !== 'function') {
        return new Map(
            uniqueGuildIds
                .map((guildId) => {
                    const guild = bot.guilds.cache.get(guildId);
                    if (!guild) return null;
                    return [
                        guildId,
                        {
                            guildId,
                            name: guild.name,
                            memberCount: guild.memberCount || 0,
                            icon: guild.iconURL ? guild.iconURL({ size: 128 }) : null,
                        },
                    ];
                })
                .filter(Boolean),
        );
    }

    try {
        const results = await bot.shard.broadcastEval(
            (client, context) =>
                context.guildIds
                    .map((guildId) => {
                        const guild = client.guilds.cache.get(guildId);
                        if (!guild) return null;

                        return {
                            guildId,
                            name: guild.name,
                            memberCount: guild.memberCount || 0,
                            icon: guild.iconURL ? guild.iconURL({ size: 128 }) : null,
                        };
                    })
                    .filter(Boolean),
            { context: { guildIds: uniqueGuildIds } },
        );

        return new Map(results.flat().map((entry) => [entry.guildId, entry]));
    } catch {
        return new Map();
    }
}

module.exports = {
    calculateGuildShardId,
    collectShardStats,
    fetchGuildSummaries,
    getLocalShardIds,
    getTotalShardCount,
};

const axios = require('axios');
const crypto = require('crypto');
const db = require('../../../utils/mysql');

let verifierTableReady = false;
let botStatsTableReady = false;

function getOwnerIds(bot) {
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    return new Set([...envOwners, ...configOwners].map((id) => String(id || '').trim()).filter(Boolean));
}

async function ensureVerifierTable() {
    if (verifierTableReady) return;

    await db.execute(`
        CREATE TABLE IF NOT EXISTS support_users (
            userId VARCHAR(64) PRIMARY KEY,
            addedBy VARCHAR(64),
            addedAt BIGINT,
            isActive TINYINT(1) DEFAULT 1
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    verifierTableReady = true;
}

async function getVerifierIds(bot) {
    await ensureVerifierTable();
    const rows = await db.query('SELECT userId FROM support_users WHERE isActive = 1');
    const verifierIds = new Set(rows.map((row) => String(row.userId || '').trim()).filter(Boolean));

    for (const ownerId of getOwnerIds(bot)) {
        verifierIds.add(ownerId);
    }

    return verifierIds;
}

async function isVerifier(bot, userId) {
    if (!userId) return false;
    const verifierIds = await getVerifierIds(bot);
    return verifierIds.has(String(userId || '').trim());
}

async function ensureBotStatsTable() {
    if (botStatsTableReady) return;

    await db.execute(`
        CREATE TABLE IF NOT EXISTS bot_ad_stats (
            clientId VARCHAR(64) PRIMARY KEY,
            userId VARCHAR(64),
            apiKeyHash VARCHAR(128),
            createdAt BIGINT DEFAULT 0,
            lastRotatedAt BIGINT DEFAULT 0,
            lastReportedAt BIGINT DEFAULT 0,
            guildCount BIGINT,
            shardCount INT,
            userCount BIGINT,
            statsSource VARCHAR(32) DEFAULT 'owner-api',
            updatedAt BIGINT DEFAULT 0,
            INDEX idx_userId (userId),
            INDEX idx_lastReportedAt (lastReportedAt)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    botStatsTableReady = true;
}

function hashApiKey(apiKey) {
    return crypto.createHash('sha256').update(String(apiKey || '')).digest('hex');
}

function createPlaintextApiKey(clientId) {
    return `ptsz_bot_${clientId}_${crypto.randomBytes(24).toString('hex')}`;
}

async function getBotStatsIntegration(clientId) {
    await ensureBotStatsTable();
    if (!clientId) return null;
    return db.queryOne('SELECT * FROM bot_ad_stats WHERE clientId = ? LIMIT 1', [String(clientId || '').trim()]);
}

async function generateBotStatsApiKey({ clientId, userId }) {
    await ensureBotStatsTable();

    const normalizedClientId = String(clientId || '').trim();
    const normalizedUserId = userId ? String(userId).trim() : null;
    const apiKey = createPlaintextApiKey(normalizedClientId);
    const apiKeyHash = hashApiKey(apiKey);
    const now = Date.now();

    await db.execute(
        `INSERT INTO bot_ad_stats (clientId, userId, apiKeyHash, createdAt, lastRotatedAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
            userId = VALUES(userId),
            apiKeyHash = VALUES(apiKeyHash),
            lastRotatedAt = VALUES(lastRotatedAt),
            updatedAt = VALUES(updatedAt)`,
        [normalizedClientId, normalizedUserId, apiKeyHash, now, now, now],
    );

    return apiKey;
}

async function verifyBotStatsApiKey(clientId, apiKey) {
    if (!clientId || !apiKey) return null;
    const integration = await getBotStatsIntegration(clientId);
    if (!integration?.apiKeyHash) return null;
    return integration.apiKeyHash === hashApiKey(apiKey) ? integration : null;
}

async function saveOwnerBotStats({ clientId, guildCount, shardCount, userCount }) {
    await ensureBotStatsTable();

    const normalizedClientId = String(clientId || '').trim();
    const now = Date.now();

    await db.execute(
        `UPDATE bot_ad_stats
         SET guildCount = ?,
             shardCount = ?,
             userCount = ?,
             statsSource = 'owner-api',
             lastReportedAt = ?,
             updatedAt = ?
         WHERE clientId = ?`,
        [guildCount, shardCount, userCount, now, now, normalizedClientId],
    );

    return getBotStatsIntegration(normalizedClientId);
}

async function fetchDiscordBotIdentity(bot, clientId) {
    if (!clientId) return null;

    try {
        const discordUser = bot.users.cache.get(clientId) || (await bot.users.fetch(clientId, { force: true }));
        if (!discordUser) return null;

        return {
            id: discordUser.id,
            username: discordUser.username,
            globalName: discordUser.globalName || null,
            bot: !!discordUser.bot,
            avatarUrl: discordUser.displayAvatarURL({ dynamic: true, size: 256, format: 'png' }),
            createdAt: discordUser.createdAt || null,
            tag: discordUser.tag || discordUser.username,
        };
    } catch {
        return null;
    }
}

async function fetchExternalBotProfile(clientId) {
    if (!clientId) return null;

    try {
        const response = await axios.get(`https://discord.bots.gg/api/v1/bots/${clientId}`, {
            timeout: 3500,
            validateStatus: () => true,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'PtaszunioBotCatalog/1.0',
            },
        });

        if (response.status < 200 || response.status >= 300 || !response.data || typeof response.data !== 'object') {
            return null;
        }

        return response.data;
    } catch {
        return null;
    }
}

async function fetchDiscordBotListProfile(clientId) {
    if (!clientId) return null;

    try {
        const response = await axios.get(`https://discordbotlist.com/api/v1/bots/${clientId}`, {
            timeout: 3500,
            validateStatus: () => true,
            headers: {
                Accept: 'application/json',
                'User-Agent': 'PtaszunioBotCatalog/1.0',
            },
        });

        if (response.status < 200 || response.status >= 300 || !response.data || typeof response.data !== 'object') {
            return null;
        }

        return response.data;
    } catch {
        return null;
    }
}

function buildBotInvite(clientId, invite) {
    return (
        invite ||
        `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=0&scope=bot%20applications.commands`
    );
}

async function enrichBotAdRecord(adData, bot) {
    const clientId = String(adData?.clientId || '').trim();
    const ownerStats = await getBotStatsIntegration(clientId);
    const discordIdentity = await fetchDiscordBotIdentity(bot, clientId);
    const externalProfile = await fetchExternalBotProfile(clientId);
    const discordBotListProfile = await fetchDiscordBotListProfile(clientId);

    const guildCountRaw = ownerStats?.guildCount ?? externalProfile?.guildCount ?? discordBotListProfile?.stats?.guilds;
    const guildCount = Number.isFinite(Number(guildCountRaw)) ? Number(guildCountRaw) : null;
    const createdAt = discordIdentity?.createdAt || (externalProfile?.addedDate ? new Date(externalProfile.addedDate) : null);

    return {
        ...adData,
        id: adData?.id || clientId,
        clientId,
        name:
            discordIdentity?.username ||
            externalProfile?.username ||
            adData?.name ||
            clientId ||
            'Brak nazwy bota',
        icon:
            discordIdentity?.avatarUrl ||
            externalProfile?.avatarURL ||
            adData?.icon ||
            'https://via.placeholder.com/128/8b5cf6/ffffff?text=B',
        content: adData?.content || externalProfile?.longDescription || 'Brak opisu.',
        short_description:
            adData?.short_description || externalProfile?.shortDescription || discordBotListProfile?.short_description || 'Brak krótkiego opisu.',
        invite: buildBotInvite(clientId, adData?.invite || externalProfile?.botInvite || null),
        activeServers: guildCount,
        serverCountSource:
            ownerStats?.guildCount != null
                ? 'owner-api'
                : externalProfile?.guildCount != null
                ? 'discord.bots.gg'
                : discordBotListProfile?.stats?.guilds != null
                  ? 'discordbotlist.com'
                  : 'unknown',
        verified: externalProfile?.verified === true,
        library: adData?.library || null,
        website: externalProfile?.website || discordBotListProfile?.website || null,
        supportInvite: externalProfile?.supportInvite || discordBotListProfile?.server_invite || null,
        createdAt: createdAt && !Number.isNaN(createdAt.getTime()) ? createdAt.toLocaleDateString('pl-PL') : 'Brak danych',
        ownerSubmittedStats: ownerStats
            ? {
                  guildCount:
                      ownerStats.guildCount !== null && ownerStats.guildCount !== undefined
                          ? Number(ownerStats.guildCount)
                          : null,
                  shardCount:
                      ownerStats.shardCount !== null && ownerStats.shardCount !== undefined
                          ? Number(ownerStats.shardCount)
                          : null,
                  userCount:
                      ownerStats.userCount !== null && ownerStats.userCount !== undefined
                          ? Number(ownerStats.userCount)
                          : null,
                  lastReportedAt: ownerStats.lastReportedAt || 0,
                  lastRotatedAt: ownerStats.lastRotatedAt || 0,
                  hasApiKey: !!ownerStats.apiKeyHash,
              }
            : null,
    };
}

module.exports = {
    buildBotInvite,
    enrichBotAdRecord,
    ensureBotStatsTable,
    fetchDiscordBotIdentity,
    fetchDiscordBotListProfile,
    fetchExternalBotProfile,
    generateBotStatsApiKey,
    getBotStatsIntegration,
    getOwnerIds,
    getVerifierIds,
    hashApiKey,
    isVerifier,
    saveOwnerBotStats,
    verifyBotStatsApiKey,
};

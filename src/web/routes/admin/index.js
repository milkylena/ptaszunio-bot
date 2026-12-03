const express = require('express');
const child_process = require('child_process');
const db = require('../../../../utils/mysql');
const { collectShardStats, fetchGuildSummaries } = require('../../../../utils/sharding');
const {
    ensureTable: ensureMaintenanceTable,
    getAllStates: getAllMaintenanceStates,
    getSelectiveSettings,
    getState: getMaintenanceState,
    normalizeScope: normalizeMaintenanceScope,
    setSelectiveSettings,
    setState: setMaintenanceState,
} = require('../../services/maintenanceMode');
const {
    DASHBOARD_FEATURE_OPTIONS,
    normalizeStringArray,
} = require('../../../../utils/conversationModeOptions');

function buildOwnerCheck(bot) {
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    const ownerSet = new Set([...envOwners, ...configOwners]);

    return function ensureOwner(req, res, next) {
        if (!req.isAuthenticated || !req.isAuthenticated()) {
            return res.redirect('/login');
        }
        if (!req.user || !ownerSet.has(req.user.id)) {
            return res.status(403).render('403', {
                error: 'Brak dostepu do panelu deweloperskiego.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
        return next();
    };
}

async function tableExists(name) {
    const row = await db.queryOne(
        'SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ? LIMIT 1',
        [name],
    );
    return !!row;
}

let supportTablesReady = false;
async function ensureSupportTables() {
    if (supportTablesReady) return;
    await db.execute(`
    CREATE TABLE IF NOT EXISTS support_users (
      userId VARCHAR(64) PRIMARY KEY,
      addedBy VARCHAR(64),
      addedAt BIGINT,
      isActive TINYINT(1) DEFAULT 1
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
    supportTablesReady = true;
}

async function getSupportUsers() {
    await ensureSupportTables();
    const rows = await db.query(
        'SELECT userId, addedBy, addedAt, isActive FROM support_users WHERE isActive = 1 ORDER BY addedAt DESC LIMIT 50',
    );
    return rows || [];
}

function extractUserIdFromSession(data) {
    if (!data) return null;
    try {
        const parsed = JSON.parse(data);
        if (parsed?.passport?.user?.id) return parsed.passport.user.id;
        if (parsed?.passport?.user && typeof parsed.passport.user === 'string') return parsed.passport.user;
        if (parsed?.user?.id) return parsed.user.id;
    } catch {}
    return null;
}

async function revokeUserSessions(userId, tableName = 'sessions') {
    if (!userId) return { removed: 0, reason: 'Brak userId.' };
    if (!/^[a-zA-Z0-9_]+$/.test(tableName)) {
        return { removed: 0, reason: 'Nieprawidlowa nazwa tabeli.' };
    }

    const exists = await tableExists(tableName);
    if (!exists) return { removed: 0, reason: 'Tabela sesji nie istnieje.' };

    const like = `%"id":"${userId}"%`;
    const rows = await db.query(`SELECT session_id, data FROM \`${tableName}\` WHERE data LIKE ?`, [like]);

    const sessionIds = rows
        .filter((row) => extractUserIdFromSession(row.data) === userId)
        .map((row) => row.session_id)
        .filter(Boolean);

    if (sessionIds.length === 0) return { removed: 0, reason: 'Nie znaleziono sesji.' };

    const placeholders = sessionIds.map(() => '?').join(',');
    await db.execute(`DELETE FROM \`${tableName}\` WHERE session_id IN (${placeholders})`, sessionIds);

    return { removed: sessionIds.length, reason: null };
}

async function getActiveSessions(limit = 50) {
    const exists = await tableExists('session_security');
    if (!exists) return [];
    const rows = await db.query(
        'SELECT id, sessionId, userId, ipAddress, userAgent, createdAt, lastActivityAt FROM session_security WHERE isValid = 1 ORDER BY lastActivityAt DESC LIMIT ?',
        [limit],
    );
    return rows || [];
}

async function revokeSingleSession(sessionId) {
    if (!sessionId) return { removed: 0, reason: 'Brak sessionId.' };
    const exists = await tableExists('session_security');
    if (!exists) return { removed: 0, reason: 'Tabela session_security nie istnieje.' };

    await db.execute('UPDATE session_security SET isValid = 0 WHERE sessionId = ?', [sessionId]);

    const sessionsTable = process.env.SESSION_TABLE || 'sessions';
    const sessionsExists = await tableExists(sessionsTable);
    if (sessionsExists) {
        await db.execute(`DELETE FROM \`${sessionsTable}\` WHERE session_id = ?`, [sessionId]);
    }

    return { removed: 1, reason: null };
}

async function getDistinctTableValues(tableName, columnName, limit = 5000) {
    const exists = await tableExists(tableName);
    if (!exists) return [];
    const rows = await db.query(`SELECT DISTINCT \`${columnName}\` AS value FROM \`${tableName}\` WHERE \`${columnName}\` IS NOT NULL LIMIT ?`, [limit]);
    return (rows || []).map((row) => String(row.value || '').trim()).filter(Boolean);
}

async function getKnownUserIds(bot) {
    const ids = new Set((bot?.users?.cache ? [...bot.users.cache.keys()] : []).map((id) => String(id)));
    const sources = [
        ['session_security', 'userId'],
        ['bans', 'userId'],
        ['user_levels', 'userId'],
        ['user_votes_cooldown', 'userId'],
        ['ads', 'userId'],
        ['user_bio_profiles', 'userId'],
        ['command_usage', 'userId'],
    ];

    for (const [tableName, columnName] of sources) {
        const values = await getDistinctTableValues(tableName, columnName);
        values.forEach((value) => ids.add(String(value)));
    }

    return [...ids];
}

async function getActiveBanSet() {
    const exists = await tableExists('bans');
    if (!exists) return new Set();
    const rows = await db.query('SELECT userId FROM bans WHERE banned = 1');
    return new Set((rows || []).map((row) => String(row.userId)));
}

async function getUserSessionStats() {
    const exists = await tableExists('session_security');
    if (!exists) return new Map();
    const rows = await db.query(
        'SELECT userId, COUNT(*) AS sessions, MAX(lastActivityAt) AS lastActivityAt, MAX(ipAddress) AS ipAddress FROM session_security WHERE isValid = 1 GROUP BY userId',
    );
    return new Map((rows || []).map((row) => [String(row.userId), row]));
}

async function getUserLevelMap() {
    const exists = await tableExists('user_levels');
    if (!exists) return new Map();
    const rows = await db.query('SELECT userId, level, exp, termsAcceptedAt FROM user_levels');
    return new Map((rows || []).map((row) => [String(row.userId), row]));
}

async function buildAdminUsers(bot, search = '') {
    const [userIds, banSet, sessionStats, levelMap] = await Promise.all([
        getKnownUserIds(bot),
        getActiveBanSet(),
        getUserSessionStats(),
        getUserLevelMap(),
    ]);

    const query = String(search || '')
        .trim()
        .toLowerCase();

    const users = userIds
        .map((userId) => {
            const cachedUser = bot.users.cache.get(userId) || null;
            const sessionRow = sessionStats.get(userId) || null;
            const levelRow = levelMap.get(userId) || null;
            const username = cachedUser?.username || 'Nieznany użytkownik';
            const tag =
                cachedUser?.discriminator && cachedUser.discriminator !== '0'
                    ? `${cachedUser.username}#${cachedUser.discriminator}`
                    : cachedUser?.globalName || cachedUser?.username || 'Nieznany użytkownik';

            return {
                userId,
                username,
                globalName: cachedUser?.globalName || null,
                tag,
                avatarURL: cachedUser?.displayAvatarURL?.({ size: 128 }) || null,
                banned: banSet.has(userId),
                activeSessions: Number(sessionRow?.sessions || 0),
                lastActivityAt: sessionRow?.lastActivityAt || null,
                ipAddress: sessionRow?.ipAddress || null,
                level: Number(levelRow?.level || 0),
                exp: Number(levelRow?.exp || 0),
                knownInCache: Boolean(cachedUser),
            };
        })
        .filter((entry) => {
            if (!query) return true;
            return [entry.userId, entry.username, entry.globalName, entry.tag].some((value) =>
                String(value || '')
                    .toLowerCase()
                    .includes(query),
            );
        })
        .sort((a, b) => {
            if (b.activeSessions !== a.activeSessions) return b.activeSessions - a.activeSessions;
            if (Number(b.lastActivityAt || 0) !== Number(a.lastActivityAt || 0)) {
                return Number(b.lastActivityAt || 0) - Number(a.lastActivityAt || 0);
            }
            return a.username.localeCompare(b.username, 'pl');
        });

    return users;
}

async function buildUserAdminDetails(bot, userId) {
    const user = bot.users.cache.get(userId) || (await bot.users.fetch(userId).catch(() => null));
    const [banRow, levelRow, bioRow, sessions] = await Promise.all([
        tableExists('bans').then((exists) => (exists ? db.queryOne('SELECT * FROM bans WHERE userId = ? LIMIT 1', [userId]) : null)),
        tableExists('user_levels').then((exists) =>
            exists ? db.queryOne('SELECT * FROM user_levels WHERE userId = ? LIMIT 1', [userId]) : null,
        ),
        tableExists('user_bio_profiles').then((exists) =>
            exists ? db.queryOne('SELECT userId, slug, isPublic FROM user_bio_profiles WHERE userId = ? LIMIT 1', [userId]) : null,
        ),
        tableExists('session_security').then((exists) =>
            exists
                ? db.query(
                      'SELECT sessionId, ipAddress, userAgent, createdAt, lastActivityAt FROM session_security WHERE userId = ? ORDER BY lastActivityAt DESC LIMIT 10',
                      [userId],
                  )
                : [],
        ),
    ]);

    const mutualGuilds = bot.guilds.cache
        .map((guild) => {
            const member = guild.members.cache.get(userId);
            if (!member && guild.ownerId !== userId) return null;

            return {
                guildId: guild.id,
                name: guild.name,
                memberCount: guild.memberCount || 0,
                iconURL: guild.iconURL?.({ size: 64 }) || null,
                owner: guild.ownerId === userId,
                joinedAt: member?.joinedTimestamp || null,
            };
        })
        .filter(Boolean)
        .slice(0, 25);

    return {
        userId,
        username: user?.username || 'Nieznany użytkownik',
        globalName: user?.globalName || null,
        tag:
            user?.discriminator && user.discriminator !== '0'
                ? `${user.username}#${user.discriminator}`
                : user?.globalName || user?.username || userId,
        avatarURL: user?.displayAvatarURL?.({ size: 128 }) || null,
        createdAt: user?.createdTimestamp || null,
        level: Number(levelRow?.level || 0),
        exp: Number(levelRow?.exp || 0),
        joinedBotAt: levelRow?.termsAcceptedAt || sessions?.[0]?.createdAt || null,
        lastIpAddress: sessions?.[0]?.ipAddress || null,
        banned: Boolean(banRow?.banned),
        banReason: banRow?.reason || null,
        bio: bioRow
            ? {
                  slug: bioRow.slug || null,
                  isPublic: Boolean(bioRow.isPublic),
              }
            : null,
        sessions: (sessions || []).map((row) => ({
            sessionId: row.sessionId,
            ipAddress: row.ipAddress || 'unknown',
            userAgent: row.userAgent || 'Brak danych',
            createdAt: row.createdAt || null,
            lastActivityAt: row.lastActivityAt || null,
        })),
        mutualGuilds,
    };
}

async function getPremiumMap() {
    const exists = await tableExists('premium');
    if (!exists) return new Map();
    const rows = await db.query('SELECT guildId, premium, expiresAt FROM premium');
    return new Map((rows || []).map((row) => [String(row.guildId), row]));
}

async function buildAdminServers(bot, search = '') {
    const premiumMap = await getPremiumMap();
    const query = String(search || '')
        .trim()
        .toLowerCase();

    return bot.guilds.cache
        .map((guild) => {
            const premiumRow = premiumMap.get(String(guild.id)) || null;
            return {
                guildId: guild.id,
                name: guild.name,
                ownerId: guild.ownerId || null,
                memberCount: guild.memberCount || 0,
                iconURL: guild.iconURL?.({ size: 128 }) || null,
                channels: guild.channels?.cache?.size || 0,
                roles: guild.roles?.cache?.size || 0,
                premium: premiumRow
                    ? {
                          label: premiumRow.premium || 'manual',
                          expiresAt: premiumRow.expiresAt || null,
                          active: !premiumRow.expiresAt || Number(premiumRow.expiresAt) > Date.now(),
                      }
                    : null,
            };
        })
        .filter((entry) => {
            if (!query) return true;
            return [entry.guildId, entry.name, entry.ownerId].some((value) =>
                String(value || '')
                    .toLowerCase()
                    .includes(query),
            );
        })
        .sort((a, b) => b.memberCount - a.memberCount || a.name.localeCompare(b.name, 'pl'));
}

async function buildServerAdminDetails(bot, guildId) {
    const guild = bot.guilds.cache.get(guildId);
    if (!guild) return null;

    const [owner, premiumRow, adRow] = await Promise.all([
        guild.fetchOwner().catch(() => null),
        tableExists('premium').then((exists) =>
            exists ? db.queryOne('SELECT * FROM premium WHERE guildId = ? LIMIT 1', [guildId]) : null,
        ),
        tableExists('ads').then((exists) =>
            exists ? db.queryOne("SELECT id, short_description, category FROM ads WHERE id = ? AND category = 'serwery' LIMIT 1", [guildId]) : null,
        ),
    ]);

    return {
        guildId: guild.id,
        name: guild.name,
        iconURL: guild.iconURL?.({ size: 128 }) || null,
        ownerId: guild.ownerId || null,
        ownerTag: owner?.user?.tag || owner?.user?.username || guild.ownerId || 'Nieznany właściciel',
        createdAt: guild.createdTimestamp || null,
        memberCount: guild.memberCount || 0,
        channelCount: guild.channels?.cache?.size || 0,
        roleCount: guild.roles?.cache?.size || 0,
        emojiCount: guild.emojis?.cache?.size || 0,
        premium: premiumRow
            ? {
                  label: premiumRow.premium || 'manual',
                  expiresAt: premiumRow.expiresAt || null,
                  active: !premiumRow.expiresAt || Number(premiumRow.expiresAt) > Date.now(),
              }
            : null,
        hasAd: Boolean(adRow),
        adDescription: adRow?.short_description || null,
    };
}

async function buildAdminPremiumEntries(bot, search = '') {
    const exists = await tableExists('premium');
    if (!exists) return [];
    const rows = (await db.query('SELECT guildId, premium, expiresAt FROM premium ORDER BY expiresAt DESC')) || [];
    const guildSummaries = await fetchGuildSummaries(
        bot,
        rows.map((row) => row.guildId),
    );

    const query = String(search || '')
        .trim()
        .toLowerCase();

    return rows
        .map((row) => {
            const guild = guildSummaries.get(row.guildId);
            return {
                guildId: row.guildId,
                type: guild ? 'server' : 'client',
                name: guild?.name || 'Nieznany wpis',
                premium: row.premium || 'manual',
                expiresAt: row.expiresAt || null,
                expired: row.expiresAt ? Number(row.expiresAt) < Date.now() : false,
            };
        })
        .filter((entry) => {
            if (!query) return true;
            return [entry.guildId, entry.name, entry.premium, entry.type].some((value) =>
                String(value || '')
                    .toLowerCase()
                    .includes(query),
            );
        });
}

async function reloadCommands(bot) {
    if (typeof bot.reloadCommands === 'function') {
        await bot.reloadCommands();
        return { method: 'bot.reloadCommands()' };
    }

    const commandsDirFragment = `${require('path').sep}commands${require('path').sep}`;
    const handlersDirFragment = `${require('path').sep}handlers${require('path').sep}`;

    for (const cacheKey of Object.keys(require.cache)) {
        if (cacheKey.includes(commandsDirFragment) || cacheKey.includes(`${handlersDirFragment}handler.js`)) {
            delete require.cache[cacheKey];
        }
    }

    if (bot.commandsData?.clear) bot.commandsData.clear();
    if (bot.commandRegistry?.commands?.clear) bot.commandRegistry.commands.clear();
    if (bot.commandRegistry?.categories?.clear) bot.commandRegistry.categories.clear();

    const handler = require('../../../../handlers/handler');
    await handler(bot);
    return { method: 'handlers/handler.js' };
}

function buildConversationCommandOptions(bot) {
    const commands = typeof bot?.commandRegistry?.getAllCommands === 'function' ? bot.commandRegistry.getAllCommands() : [];
    return commands
        .map((command) => ({
            name: String(command?.name || '').trim(),
            description: String(command?.description || '').trim(),
            category: String(command?.category || 'Inne').trim() || 'Inne',
        }))
        .filter((command) => command.name)
        .sort((a, b) => {
            if (a.category !== b.category) {
                return a.category.localeCompare(b.category, 'pl');
            }
            return a.name.localeCompare(b.name, 'pl');
        });
}

module.exports = (bot) => {
    const router = express.Router();
    const ensureOwner = buildOwnerCheck(bot);

    router.get('/admin', ensureOwner, (req, res) => res.redirect('/admin/devpanel'));
    router.get('/admin/overview', ensureOwner, (req, res) => res.redirect('/admin/devpanel#overview'));
    router.get('/admin/users', ensureOwner, (req, res) => res.redirect('/admin/devpanel#users'));
    router.get('/admin/servers', ensureOwner, (req, res) => res.redirect('/admin/devpanel#servers'));
    router.get('/admin/premium', ensureOwner, (req, res) => res.redirect('/admin/devpanel#premium'));
    router.get('/admin/blacklists', ensureOwner, (req, res) => res.redirect('/admin/devpanel#users'));
    router.get('/admin/broadcast', ensureOwner, (req, res) => res.redirect('/admin/devpanel#broadcast'));

    router.get('/admin/devpanel', ensureOwner, async (req, res) => {
        await ensureMaintenanceTable();
        const activity = req.app?.locals?.webActivityLogger?.getSnapshot
            ? req.app.locals.webActivityLogger.getSnapshot()
            : {
                  since: new Date(),
                  totals: {
                      total: 0,
                      logins: 0,
                      logouts: 0,
                      errors: 0,
                      status: { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 },
                  },
                  uniqueUsers: 0,
                  uniqueIps: 0,
                  topPaths: [],
                  recentEvents: [],
              };

        await ensureSupportTables();
        const premiumRows = await db.query('SELECT * FROM premium ORDER BY expiresAt DESC LIMIT 25');
        const guildSummaries = await fetchGuildSummaries(
            bot,
            premiumRows.map((row) => row.guildId),
        );

        const premium = premiumRows.map((row) => {
            const guild = guildSummaries.get(row.guildId);
            return {
                guildId: row.guildId,
                guildName: guild?.name || 'Nieznany serwer',
                premium: row.premium || 'manual',
                expiresAt: row.expiresAt ? new Date(row.expiresAt).toLocaleString('pl-PL') : 'Brak',
                expired: row.expiresAt ? row.expiresAt < Date.now() : false,
            };
        });

        const bannedRows = await db.query('SELECT * FROM bans WHERE banned = 1 ORDER BY timestamp DESC LIMIT 50');
        const bannedUsers = [];
        for (const row of bannedRows) {
            let user = bot.users.cache.get(row.userId);
            if (!user) {
                try {
                    user = await bot.users.fetch(row.userId);
                } catch {
                }
            }
            bannedUsers.push({
                userId: row.userId,
                username: user?.username || 'Nieznany',
                avatarUrl: user?.displayAvatarURL({ dynamic: true, size: 64 }) || null,
                reason: row.reason || 'Brak',
                bannedBy: row.bannedBy || 'system',
                timestamp: row.timestamp ? new Date(row.timestamp).toLocaleString('pl-PL') : 'Brak',
            });
        }

        const blockedIPRows = await db.query(
            'SELECT * FROM blocked_ips WHERE blocked = 1 ORDER BY timestamp DESC LIMIT 50',
        );
        const blockedIPs = blockedIPRows.map((row) => ({
            ipAddress: row.ipAddress,
            reason: row.reason || 'Brak',
            blockedBy: row.blockedBy || 'system',
            timestamp: row.timestamp ? new Date(row.timestamp).toLocaleString('pl-PL') : 'Brak',
        }));

        const activeSessions = await getActiveSessions(60);

        const alertRows = await db.query('SELECT * FROM alerts ORDER BY timestamp DESC LIMIT 25');
        const alerts = (alertRows || []).map((row) => ({
            alertId: row.alertId,
            content: row.content,
            color: row.color || '#8b5cf6',
            timestamp: row.timestamp ? new Date(row.timestamp).toLocaleString('pl-PL') : 'Brak',
            sentCount: row.sentCount || 0,
            failedCount: row.failedCount || 0,
        }));

        const supportUsersRows = await getSupportUsers();
        const supportUsers = await Promise.all(
            supportUsersRows.map(async (row) => {
                let user = bot.users.cache.get(row.userId);
                if (!user) {
                    user = await bot.users.fetch(row.userId).catch(() => null);
                }

                return {
                    userId: row.userId,
                    username: user?.username || 'Nieznany',
                    addedBy: row.addedBy || 'system',
                    addedAt: row.addedAt ? new Date(row.addedAt).toLocaleString('pl-PL') : 'Brak',
                };
            }),
        );

        const pendingBotQueueRow = await db.queryOne('SELECT COUNT(*) as count FROM adsCheck_bot WHERE status = ?', [
            'pending',
        ]);
        const maintenanceStates = await getAllMaintenanceStates(true);
        const selectiveMaintenanceSettings = await getSelectiveSettings();
        const conversationCommandOptions = buildConversationCommandOptions(bot);
        const systemOverview = {
            totalGuilds: bot.guilds?.cache?.size || 0,
            totalUsers: bot.users?.cache?.size || 0,
            totalChannels: bot.channels?.cache?.size || 0,
            uptimeMs: bot.uptime || 0,
            pingMs: Math.round(bot.ws?.ping || 0),
            memoryMb: Math.round((process.memoryUsage().rss / 1024 / 1024) * 100) / 100,
        };

        res.render('admin/devpanel', {
            pageTitle: 'Panel Deweloperski - Ptaszunio',
            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            user: req.user,
            activity,
            premium,
            bannedUsers,
            blockedIPs,
            activeSessions,
            alerts,
            supportUsers,
            pendingBotQueueCount: pendingBotQueueRow?.count || 0,
            maintenanceStates,
            selectiveMaintenanceSettings,
            conversationCommandOptions,
            dashboardFeatureOptions: DASHBOARD_FEATURE_OPTIONS,
            systemOverview,
            message: req.query.message || null,
            error: req.query.error || null,
        });
    });

    router.post('/admin/devpanel/selective-maintenance/save', ensureOwner, async (req, res) => {
        try {
            const availableCommandNames = new Set(buildConversationCommandOptions(bot).map((command) => command.name));
            const commandNames = normalizeStringArray(req.body?.commandNames, 60)
                .map((value) => String(value || '').replace(/^\//, '').trim())
                .filter((value) => availableCommandNames.has(value));

            await setSelectiveSettings({
                enabled: Boolean(req.body?.enabled),
                reason: req.body?.reason,
                bypassOwners: Boolean(req.body?.bypassOwners),
                commandNames,
                dashboardFeatureKeys: req.body?.dashboardFeatureKeys,
                updatedBy: req.user?.id || null,
            });

            return res.redirect(
                `/admin/devpanel?message=${encodeURIComponent('Selektywna konserwacja zostala zaktualizowana.')}`,
            );
        } catch (error) {
            console.error('[ADMIN_DEVPANEL_SELECTIVE_MAINTENANCE_SAVE]', error);
            return res.redirect(
                `/admin/devpanel?error=${encodeURIComponent('Nie udalo sie zapisac ustawien selektywnej konserwacji.')}`,
            );
        }
    });

    router.get('/admin/api/maintenance', ensureOwner, async (_req, res) => {
        try {
            const maintenance = await getAllMaintenanceStates(true);
            return res.json({ success: true, maintenance });
        } catch (error) {
            console.error('[ADMIN_API_MAINTENANCE]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać statusu maintenance.' });
        }
    });

    router.post('/admin/api/maintenance/toggle', ensureOwner, async (req, res) => {
        try {
            const scope = normalizeMaintenanceScope(req.body?.scope);
            const maintenance = await setMaintenanceState(scope, {
                enabled: Boolean(req.body?.enabled),
                reason: req.body?.reason,
                bypassOwners: req.body?.bypassOwners,
                updatedBy: req.user?.id || null,
            });

            return res.json({ success: true, scope, maintenance });
        } catch (error) {
            console.error('[ADMIN_API_MAINTENANCE_TOGGLE]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się zmienić trybu maintenance.' });
        }
    });

    router.post('/admin/api/system/reload-commands', ensureOwner, async (req, res) => {
        try {
            const result = await reloadCommands(bot);
            return res.json({ success: true, result });
        } catch (error) {
            console.error('[ADMIN_API_SYSTEM_RELOAD_COMMANDS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się przeładować komend.' });
        }
    });

    router.post('/admin/api/system/restart-bot', ensureOwner, async (req, res) => {
        const mode = process.env.AUTO_RESTART || '';

        try {
            if (mode === 'pm2' && process.env.PM2_NAME) {
                child_process.exec(`pm2 restart ${process.env.PM2_NAME}`, (err, stdout) => {
                    if (err) {
                        console.error('[ADMIN_API_SYSTEM_RESTART_PM2]', err);
                        return res.status(500).json({ success: false, error: err.message });
                    }

                    return res.json({ success: true, mode: 'pm2', stdout });
                });
                return;
            }

            if (mode === 'exit') {
                res.json({ success: true, mode: 'exit', message: 'Proces kończy działanie, supervisor powinien go podnieść ponownie.' });
                process.nextTick(() => process.exit(0));
                return;
            }

            return res.status(400).json({
                success: false,
                error: 'Restart nieobsługiwany. Ustaw AUTO_RESTART=pm2 i PM2_NAME albo AUTO_RESTART=exit.',
            });
        } catch (error) {
            console.error('[ADMIN_API_SYSTEM_RESTART]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się zrestartować bota.' });
        }
    });

    router.get('/admin/api/users', ensureOwner, async (req, res) => {
        try {
            const search = String(req.query.search || '').trim();
            const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
            const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '25', 10) || 25));
            const allUsers = await buildAdminUsers(bot, search);
            const total = allUsers.length;
            const totalPages = Math.max(1, Math.ceil(total / limit));
            const offset = (page - 1) * limit;
            const users = allUsers.slice(offset, offset + limit);

            return res.json({
                success: true,
                users,
                pagination: {
                    page,
                    limit,
                    total,
                    totalPages,
                    showingFrom: total === 0 ? 0 : offset + 1,
                    showingTo: Math.min(offset + limit, total),
                },
            });
        } catch (error) {
            console.error('[ADMIN_API_USERS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać użytkowników.' });
        }
    });

    router.get('/admin/api/users/:userId', ensureOwner, async (req, res) => {
        try {
            const userId = String(req.params.userId || '').trim();
            if (!/^\d{17,20}$/.test(userId)) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowe ID użytkownika.' });
            }

            const details = await buildUserAdminDetails(bot, userId);
            return res.json({ success: true, user: details });
        } catch (error) {
            console.error('[ADMIN_API_USER_DETAILS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać danych użytkownika.' });
        }
    });

    router.post('/admin/api/users/:userId/logout', ensureOwner, async (req, res) => {
        try {
            const userId = String(req.params.userId || '').trim();
            const result = await revokeUserSessions(userId, process.env.SESSION_TABLE || 'sessions');
            return res.json({
                success: result.removed > 0,
                removed: result.removed,
                error: result.removed > 0 ? null : result.reason || 'Nie znaleziono sesji.',
            });
        } catch (error) {
            console.error('[ADMIN_API_USER_LOGOUT]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się wylogować użytkownika.' });
        }
    });

    router.post('/admin/api/users/:userId/ban', ensureOwner, async (req, res) => {
        try {
            const userId = String(req.params.userId || '').trim();
            const reason = String(req.body?.reason || 'Brak').trim();
            await db.execute(
                'INSERT INTO bans (userId, banned, reason, bannedBy, timestamp) VALUES (?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE banned = 1, reason = VALUES(reason), bannedBy = VALUES(bannedBy), timestamp = VALUES(timestamp)',
                [userId, reason, req.user.id, Date.now()],
            );
            const sessionsResult = await revokeUserSessions(userId).catch(() => ({ removed: 0 }));
            return res.json({ success: true, removedSessions: sessionsResult.removed || 0 });
        } catch (error) {
            console.error('[ADMIN_API_USER_BAN]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się zablokować użytkownika.' });
        }
    });

    router.post('/admin/api/users/:userId/unban', ensureOwner, async (req, res) => {
        try {
            const userId = String(req.params.userId || '').trim();
            await db.execute(
                'UPDATE bans SET banned = 0, unbanReason = ?, unbannedBy = ?, unbanTimestamp = ? WHERE userId = ?',
                ['manual', req.user.id, Date.now(), userId],
            );
            return res.json({ success: true });
        } catch (error) {
            console.error('[ADMIN_API_USER_UNBAN]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się odblokować użytkownika.' });
        }
    });

    router.get('/admin/api/servers', ensureOwner, async (req, res) => {
        try {
            const search = String(req.query.search || '').trim();
            const servers = await buildAdminServers(bot, search);
            return res.json({ success: true, servers });
        } catch (error) {
            console.error('[ADMIN_API_SERVERS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać serwerów.' });
        }
    });

    router.get('/admin/api/servers/:guildId', ensureOwner, async (req, res) => {
        try {
            const guildId = String(req.params.guildId || '').trim();
            const details = await buildServerAdminDetails(bot, guildId);
            if (!details) {
                return res.status(404).json({ success: false, error: 'Nie znaleziono serwera.' });
            }
            return res.json({ success: true, server: details });
        } catch (error) {
            console.error('[ADMIN_API_SERVER_DETAILS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać danych serwera.' });
        }
    });

    router.post('/admin/api/servers/:guildId/leave', ensureOwner, async (req, res) => {
        try {
            const guildId = String(req.params.guildId || '').trim();
            const guild = bot.guilds.cache.get(guildId);
            if (!guild) {
                return res.status(404).json({ success: false, error: 'Nie znaleziono serwera.' });
            }
            await guild.leave();
            return res.json({ success: true });
        } catch (error) {
            console.error('[ADMIN_API_SERVER_LEAVE]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się opuścić serwera.' });
        }
    });

    router.get('/admin/api/premium', ensureOwner, async (req, res) => {
        try {
            const search = String(req.query.search || '').trim();
            const entries = await buildAdminPremiumEntries(bot, search);
            return res.json({ success: true, entries });
        } catch (error) {
            console.error('[ADMIN_API_PREMIUM]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać premium.' });
        }
    });

    router.post('/admin/api/premium/add', ensureOwner, async (req, res) => {
        try {
            const guildId = String(req.body?.guildId || '').trim();
            const days = Math.max(1, Number.parseInt(req.body?.days || '30', 10) || 30);
            const label = String(req.body?.label || 'manual').trim() || 'manual';
            if (!guildId) {
                return res.status(400).json({ success: false, error: 'Brak ID wpisu.' });
            }
            const expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;
            await db.execute(
                'INSERT INTO premium (guildId, premium, expiresAt) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE premium = VALUES(premium), expiresAt = VALUES(expiresAt)',
                [guildId, label, expiresAt],
            );
            return res.json({ success: true });
        } catch (error) {
            console.error('[ADMIN_API_PREMIUM_ADD]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się nadać premium.' });
        }
    });

    router.post('/admin/api/premium/remove', ensureOwner, async (req, res) => {
        try {
            const guildId = String(req.body?.guildId || '').trim();
            if (!guildId) {
                return res.status(400).json({ success: false, error: 'Brak ID wpisu.' });
            }
            await db.execute('DELETE FROM premium WHERE guildId = ?', [guildId]);
            return res.json({ success: true });
        } catch (error) {
            console.error('[ADMIN_API_PREMIUM_REMOVE]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się usunąć premium.' });
        }
    });

    router.get('/admin/stats', ensureOwner, async (req, res) => {
        try {
            const formatNumber = (value) => Number(value || 0).toLocaleString('pl-PL');
            const formatDuration = (ms) => {
                const safeMs = Math.max(Number(ms || 0), 0);
                const days = Math.floor(safeMs / (1000 * 60 * 60 * 24));
                const hours = Math.floor((safeMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
                const minutes = Math.floor((safeMs % (1000 * 60 * 60)) / (1000 * 60));
                return `${days} d ${hours} h ${minutes} min`;
            };
            const shardStats = await collectShardStats(bot);
            const uptimeStr = formatDuration(shardStats.uptime || 0);

            const memoryUsedMB = shardStats.memoryUsedMB;
            const memoryTotalMB = shardStats.memoryTotalMB;
            const memoryUsagePercent = memoryTotalMB > 0 ? Math.round((memoryUsedMB / memoryTotalMB) * 100) : 0;

            const nodeUptimeMs = process.uptime() * 1000;
            const nodeUptimeStr = formatDuration(nodeUptimeMs);

            const cacheStats = {
                users: formatNumber(shardStats.userCount),
                guilds: formatNumber(shardStats.guildCount),
                channels: formatNumber(shardStats.channelCount),
                roles: formatNumber(shardStats.roleCount),
                emojis: formatNumber(shardStats.emojiCount),
                messages: formatNumber(shardStats.messageCount),
            };

            const channelBreakdown = {
                text: formatNumber(shardStats.channels?.text),
                voice: formatNumber(shardStats.channels?.voice),
                category: formatNumber(shardStats.channels?.category),
                dm: formatNumber(shardStats.channels?.dm),
                other: formatNumber(shardStats.channels?.other),
            };

            const botStats = {
                botId: bot.user.id,
                botName: bot.user.username,
                botDiscriminator: bot.user.discriminator || '0',
                version: process.env.BOT_VERSION || '1.3.0',
                discordjsVersion: require('discord.js').version,
                guildCount: formatNumber(shardStats.guildCount),
                totalMembers: formatNumber(shardStats.totalMembers),
                availableGuilds: formatNumber(shardStats.availableGuilds),
                onlineUsers: formatNumber(shardStats.onlineUsers),
                ping: shardStats.averagePing,
                readyAt: shardStats.readyAt ? new Date(shardStats.readyAt).toLocaleString('pl-PL') : 'Brak danych',
                isReady: !!shardStats.readyAt,
                uptime: uptimeStr,
                memory: {
                    used: `${formatNumber(memoryUsedMB)} MB (${memoryUsagePercent}%)`,
                    total: `${formatNumber(memoryTotalMB)} MB`,
                },
                memoryUsage: `${formatNumber(memoryUsedMB)} / ${formatNumber(memoryTotalMB)} MB`,
                nodeUptime: nodeUptimeStr,
                cpuUsage: `${formatNumber(Math.round(shardStats.cpuUserMicros / 1000))} ms`,
                cache: cacheStats,
                channels: channelBreakdown,
                shards: {
                    total: shardStats.shardCount,
                    active: shardStats.shardIds,
                },
            };

            res.render('admin/stats', {
                pageTitle: 'Statystyki bota - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                botStats,
            });
        } catch (error) {
            bot.logger.error('[ADMIN/STATS] Blad:', error);
            res.status(500).render('404', {
                error: 'Blad podczas pobierania statystyk bota.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/admin/devpanel/logout-user', ensureOwner, async (req, res) => {
        try {
            const userId = (req.body.userId || '').trim();
            const result = await revokeUserSessions(userId, process.env.SESSION_TABLE || 'sessions');
            const msg =
                result.removed > 0
                    ? `Wylogowano ${result.removed} sesji dla ${userId}.`
                    : `Nie udalo sie wylogowac: ${result.reason || 'brak sesji'}.`;
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent(msg)}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad wylogowania uzytkownika.')}`);
        }
    });

    router.post('/admin/devpanel/ban-user', ensureOwner, async (req, res) => {
        try {
            const userId = (req.body.userId || '').trim();
            const reason = (req.body.reason || 'Brak').trim();
            if (!userId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak userId.')}`);
            }

            await db.execute(
                'INSERT INTO bans (userId, banned, reason, bannedBy, timestamp) VALUES (?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE banned = 1, reason = VALUES(reason), bannedBy = VALUES(bannedBy), timestamp = VALUES(timestamp)',
                [userId, reason, req.user.id, Date.now()],
            );

            try {
                const sessionsResult = await revokeUserSessions(userId);

                const recentSessions = await db.query(
                    'SELECT DISTINCT ipAddress FROM session_security WHERE userId = ? AND lastActivityAt > DATE_SUB(NOW(), INTERVAL 30 DAY) ORDER BY lastActivityAt DESC LIMIT 5',
                    [userId],
                );

                if (recentSessions && recentSessions.length > 0) {
                    for (const session of recentSessions) {
                        if (session.ipAddress && session.ipAddress !== 'unknown') {
                            await db.execute(
                                'INSERT INTO blocked_ips (ipAddress, blocked, reason, blockedBy, timestamp) VALUES (?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE blocked = 1, reason = VALUES(reason), blockedBy = VALUES(blockedBy), timestamp = VALUES(timestamp)',
                                [
                                    session.ipAddress,
                                    `Zablokowane z powodu bana użytkownika ${userId}: ${reason}`,
                                    req.user.id,
                                    Date.now(),
                                ],
                            );
                        }
                    }
                }

                return res.redirect(
                    `/admin/devpanel?message=${encodeURIComponent(`Uzytkownik zablokowany. Wylogowano sesje: ${sessionsResult.removed}`)}`,
                );
            } catch (ipBlockError) {
                console.error('[BAN_USER] Error revoking sessions / blocking IPs:', ipBlockError);
                return res.redirect(
                    `/admin/devpanel?message=${encodeURIComponent('Uzytkownik zablokowany (sesje mogly pozostac aktywne).')}`,
                );
            }
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad blokowania uzytkownika.')}`);
        }
    });

    router.post('/admin/devpanel/unban-user', ensureOwner, async (req, res) => {
        try {
            const userId = (req.body.userId || '').trim();
            if (!userId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak userId.')}`);
            }
            await db.execute(
                'UPDATE bans SET banned = 0, unbanReason = ?, unbannedBy = ?, unbanTimestamp = ? WHERE userId = ?',
                ['manual', req.user.id, Date.now(), userId],
            );
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Uzytkownik odblokowany.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad odblokowania uzytkownika.')}`);
        }
    });

    router.post('/admin/devpanel/block-ip', ensureOwner, async (req, res) => {
        try {
            const ipAddress = (req.body.ipAddress || '').trim();
            const reason = (req.body.reason || 'Manualny blok').trim();
            if (!ipAddress) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak adresu IP.')}`);
            }
            await db.execute(
                'INSERT INTO blocked_ips (ipAddress, blocked, reason, blockedBy, timestamp) VALUES (?, 1, ?, ?, ?) ON DUPLICATE KEY UPDATE blocked = 1, reason = VALUES(reason), blockedBy = VALUES(blockedBy), timestamp = VALUES(timestamp)',
                [ipAddress, reason, req.user.id, Date.now()],
            );
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Adres IP zablokowany.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad blokowania adresu IP.')}`);
        }
    });

    router.post('/admin/devpanel/unblock-ip', ensureOwner, async (req, res) => {
        try {
            const ipAddress = (req.body.ipAddress || '').trim();
            if (!ipAddress) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak adresu IP.')}`);
            }
            await db.execute(
                'UPDATE blocked_ips SET blocked = 0, unblockReason = ?, unblockedBy = ?, unblockTimestamp = ? WHERE ipAddress = ?',
                ['manual', req.user.id, Date.now(), ipAddress],
            );
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Adres IP odblokowany.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad odblokowania adresu IP.')}`);
        }
    });

    router.post('/admin/devpanel/sessions/revoke', ensureOwner, async (req, res) => {
        try {
            const sessionId = (req.body.sessionId || '').trim();
            const result = await revokeSingleSession(sessionId);
            const msg =
                result.removed > 0
                    ? 'Sesja zostala wylogowana.'
                    : `Nie udalo sie wylogowac sesji: ${result.reason || 'brak danych'}.`;
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent(msg)}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad wylogowania sesji.')}`);
        }
    });

    router.post('/admin/devpanel/alerts/create', ensureOwner, async (req, res) => {
        try {
            const content = (req.body.content || '').trim();
            const color = (req.body.color || '#8b5cf6').trim();
            if (!content) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak tresci ogloszenia.')}`);
            }
            const alertId = `alert_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            await db.execute(
                'INSERT INTO alerts (alertId, content, color, timestamp, sentCount, failedCount) VALUES (?, ?, ?, ?, 0, 0)',
                [alertId, content, color, Date.now()],
            );
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Ogloszenie dodane.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad dodawania ogloszenia.')}`);
        }
    });

    router.post('/admin/devpanel/alerts/delete', ensureOwner, async (req, res) => {
        try {
            const alertId = (req.body.alertId || '').trim();
            if (!alertId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak alertId.')}`);
            }
            await db.execute('DELETE FROM alerts WHERE alertId = ?', [alertId]);
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Ogloszenie usuniete.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad usuwania ogloszenia.')}`);
        }
    });

    router.post('/admin/devpanel/support/add', ensureOwner, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = (req.body.userId || '').trim();
            if (!userId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak userId.')}`);
            }
            await db.execute(
                'INSERT INTO support_users (userId, addedBy, addedAt, isActive) VALUES (?, ?, ?, 1) ON DUPLICATE KEY UPDATE isActive = 1, addedBy = VALUES(addedBy), addedAt = VALUES(addedAt)',
                [userId, req.user.id, Date.now()],
            );
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Support dodany.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad dodawania supportu.')}`);
        }
    });

    router.post('/admin/devpanel/support/remove', ensureOwner, async (req, res) => {
        try {
            await ensureSupportTables();
            const userId = (req.body.userId || '').trim();
            if (!userId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak userId.')}`);
            }
            await db.execute('UPDATE support_users SET isActive = 0 WHERE userId = ?', [userId]);
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Support usuniety.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad usuwania supportu.')}`);
        }
    });

    router.post('/admin/devpanel/premium/add', ensureOwner, async (req, res) => {
        try {
            const guildId = (req.body.guildId || '').trim();
            const days = parseInt(req.body.days || '30', 10);
            const label = (req.body.label || 'manual').trim();
            if (!guildId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak guildId.')}`);
            }
            const expiresAt = Date.now() + Math.max(days, 1) * 24 * 60 * 60 * 1000;
            await db.execute(
                'INSERT INTO premium (guildId, premium, expiresAt) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE premium = VALUES(premium), expiresAt = VALUES(expiresAt)',
                [guildId, label, expiresAt],
            );
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Premium nadane.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad nadawania premium.')}`);
        }
    });

    router.post('/admin/devpanel/premium/remove', ensureOwner, async (req, res) => {
        try {
            const guildId = (req.body.guildId || '').trim();
            if (!guildId) {
                return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Brak guildId.')}`);
            }
            await db.execute('DELETE FROM premium WHERE guildId = ?', [guildId]);
            return res.redirect(`/admin/devpanel?message=${encodeURIComponent('Premium usuniete.')}`);
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad usuwania premium.')}`);
        }
    });

    router.post('/admin/devpanel/flush-summary', ensureOwner, async (req, res) => {
        try {
            const logger = req.app?.locals?.webActivityLogger;
            if (logger?.flushSummary) {
                await logger.flushSummary();
            }
            return res.redirect(
                `/admin/devpanel?message=${encodeURIComponent('Podsumowanie wyslane na kanal logow.')}`,
            );
        } catch (e) {
            return res.redirect(`/admin/devpanel?error=${encodeURIComponent('Blad wysylania podsumowania.')}`);
        }
    });

    router.post('/admin/devpanel/ads/delete', ensureOwner, async (req, res) => {
        try {
            const adId = (req.body.adId || '').trim();
            if (!adId) {
                return res.redirect(`/admin/ads?error=${encodeURIComponent('Brak adId.')}`);
            }
            await db.execute('DELETE FROM ads WHERE id = ?', [adId]);
            return res.redirect(`/admin/ads?message=${encodeURIComponent('Reklama usunieta.')}`);
        } catch (e) {
            return res.redirect(`/admin/ads?error=${encodeURIComponent('Blad usuwania reklamy.')}`);
        }
    });

    router.get('/admin/ads', ensureOwner, async (req, res) => {
        try {
            const searchQuery = (req.query.search || '').trim();
            const categoryFilter = (req.query.category || '').trim();
            const page = Math.max(1, parseInt(req.query.page || '1', 10));
            const limit = 20;
            const offset = (page - 1) * limit;

            let whereCondition = '1=1';
            let params = [];

            if (searchQuery) {
                whereCondition += ' AND (ads.short_description LIKE ? OR ads.id LIKE ? OR ads.userId LIKE ?)';
                const searchParam = `%${searchQuery}%`;
                params.push(searchParam, searchParam, searchParam);
            }

            if (categoryFilter) {
                whereCondition += ' AND ads.category = ?';
                params.push(categoryFilter);
            }

            const countResult = await db.queryOne(`SELECT COUNT(*) as total FROM ads WHERE ${whereCondition}`, params);
            const total = countResult?.total || 0;
            const totalPages = Math.ceil(total / limit);

            const adsRows = await db.query(
                `SELECT ads.id, ads.userId, ads.category, ads.short_description FROM ads WHERE ${whereCondition} LIMIT ? OFFSET ?`,
                [...params, limit, offset],
            );

            const ads = (adsRows || []).map((row) => {
                const user = bot.users.cache.get(row.userId);
                return {
                    id: row.id,
                    userId: row.userId,
                    username: user?.username || 'Nieznany',
                    category: row.category || 'Brak',
                    description: row.short_description || 'Brak',
                };
            });

            const categories = [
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
                'serwery',
                'boty',
            ];

            res.render('admin/ads', {
                pageTitle: 'Zarządzanie Reklamami - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                ads,
                total,
                page,
                totalPages,
                limit,
                searchQuery,
                categoryFilter,
                categories,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading ads page:', error);
            return res.status(500).render('404', {
                error: 'Błąd przy ładowaniu strony reklamami',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.get('/admin/logs', ensureOwner, (req, res) => res.redirect('/admin/devpanel#users'));

    return router;
};

const { PermissionsBitField } = require('discord.js');
const db = require('../../../utils/mysql');

const userRateLimits = new Map();
const userFailedAttempts = new Map();
const userLockouts = new Map();

const DEFAULT_SECURITY_CONFIG = {
    RATE_LIMIT_WINDOW: 15 * 60 * 1000,
    RATE_LIMIT_MAX_REQUESTS: 150,
    LOCKOUT_DURATION: 30 * 60 * 1000,
    FAILED_ATTEMPTS_THRESHOLD: 5,
};

const SECTION_ACCESS_GROUPS = {
    overview: 'overview',
    stats: 'stats',
    members: 'members',
    guides: 'overview',
    settings: 'settings',
    welcome: 'settings',
    goodbye: 'settings',
    'welcome-dm': 'settings',
    'moderation-permissions': 'settings',
    proposals: 'settings',
    partnerships: 'settings',
    autorole: 'settings',
    activity: 'settings',
    'sticky-messages': 'settings',
    'ad-stats': 'settings',
    logs: 'settings',
    autovoice: 'settings',
    'voice-leaderboard': 'settings',
    leaderboard: 'settings',
    levels: 'settings',
    boost: 'settings',
    'anti-raid': 'settings',
    'ai-chat': 'settings',
    'customize-bot': 'settings',
    'embed-builder': 'settings',
};

let securityLogger = null;
try {
    securityLogger = require('../../../utils/securityLogger');
} catch (_) {
    securityLogger = {
        async logThreatEvent() {},
    };
}

async function ensureDashboardAccessColumns() {
    await db.execute(`
    CREATE TABLE IF NOT EXISTS guild_moderation_permissions (
      guildId VARCHAR(64) PRIMARY KEY,
      kick_role_ids TEXT,
      ban_role_ids TEXT,
      mute_role_ids TEXT,
      unban_role_ids TEXT,
      dashboard_access_role_ids TEXT,
      settings_section_access_json LONGTEXT,
      createdAt BIGINT,
      updatedAt BIGINT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    if (typeof db.ensureColumns === 'function') {
        await db.ensureColumns('guild_moderation_permissions', [
            { name: 'dashboard_access_role_ids', definition: 'TEXT NULL' },
            { name: 'settings_section_access_json', definition: 'LONGTEXT NULL' },
        ]);
    }
}

function normalizeDashboardSectionKey(sectionName) {
    const key = String(sectionName || '')
        .trim()
        .toLowerCase();
    return SECTION_ACCESS_GROUPS[key] || key || 'settings';
}

function normalizeSectionAccessMap(sectionMap) {
    const normalized = {
        overview: [],
        stats: [],
        members: [],
        settings: [],
    };

    const input = sectionMap && typeof sectionMap === 'object' ? sectionMap : {};
    for (const [rawKey, rawRoles] of Object.entries(input)) {
        const normalizedKey = normalizeDashboardSectionKey(rawKey);
        if (!normalized[normalizedKey]) {
            normalized[normalizedKey] = [];
        }

        const roles = Array.isArray(rawRoles) ? rawRoles.map((roleId) => String(roleId)) : [];
        normalized[normalizedKey].push(...roles);
        normalized[normalizedKey] = [...new Set(normalized[normalizedKey])];
    }

    return normalized;
}

async function verifyRealTimePermissions(userId, guildId, bot) {
    try {
        if (!bot || !bot.guilds) {
            console.warn('[SECURITY] verifyRealTimePermissions called without bot instance');
            return false;
        }
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) return false;

        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return false;

        if (guild.ownerId === userId) {
            return true;
        }

        let hasCustomDashboardAccess = null;
        try {
            await ensureDashboardAccessColumns();

            const row = await db.queryOne(
                'SELECT dashboard_access_role_ids FROM guild_moderation_permissions WHERE guildId = ?',
                [guildId],
            );
            const customRoles = (() => {
                try {
                    const parsed = row?.dashboard_access_role_ids ? JSON.parse(row.dashboard_access_role_ids) : [];
                    return Array.isArray(parsed) ? parsed.map((r) => String(r)) : [];
                } catch {
                    return [];
                }
            })();

            if (customRoles.length > 0) {
                const memberRoleIds = member.roles?.cache ? [...member.roles.cache.keys()].map((id) => String(id)) : [];
                hasCustomDashboardAccess = memberRoleIds.some((roleId) => customRoles.includes(roleId));
            }
        } catch {
            hasCustomDashboardAccess = null;
        }

        if (hasCustomDashboardAccess !== null) {
            return hasCustomDashboardAccess;
        }

        const hasPermissions =
            member.permissions.has(PermissionsBitField.Flags.Administrator) ||
            member.permissions.has(PermissionsBitField.Flags.ManageGuild);

        return hasPermissions;
    } catch (error) {
        console.error('[SECURITY] Błąd weryfikacji uprawnień:', error);
        return false;
    }
}

async function verifySettingsSectionRoleAccess(userId, guildId, sectionName, bot) {
    try {
        if (!sectionName) return true;
        const normalizedSection = normalizeDashboardSectionKey(sectionName);
        const guild = bot.guilds.cache.get(guildId);
        if (!guild) return false;
        if (guild.ownerId === userId) return true;

        const member = await guild.members.fetch(userId).catch(() => null);
        if (!member) return false;

        await ensureDashboardAccessColumns();

        const row = await db.queryOne(
            'SELECT settings_section_access_json FROM guild_moderation_permissions WHERE guildId = ?',
            [guildId],
        );
        let sectionMap = {};
        try {
            sectionMap = row?.settings_section_access_json ? JSON.parse(row.settings_section_access_json) : {};
        } catch {
            sectionMap = {};
        }

        const normalizedSectionMap = normalizeSectionAccessMap(sectionMap);

        const allowedRoles = Array.isArray(normalizedSectionMap?.[normalizedSection])
            ? normalizedSectionMap[normalizedSection].map((r) => String(r))
            : [];
        if (allowedRoles.length === 0) return true;

        const memberRoleIds = member.roles?.cache ? [...member.roles.cache.keys()].map((id) => String(id)) : [];
        return memberRoleIds.some((roleId) => allowedRoles.includes(roleId));
    } catch (error) {
        console.error('[SECURITY] Błąd verifySettingsSectionRoleAccess:', error);
        return false;
    }
}

function createSecureRateLimitMiddleware(maxRequests, windowMs) {
    const WINDOW = windowMs || DEFAULT_SECURITY_CONFIG.RATE_LIMIT_WINDOW;
    const MAX = typeof maxRequests === 'number' ? maxRequests : DEFAULT_SECURITY_CONFIG.RATE_LIMIT_MAX_REQUESTS;

    return (req, res, next) => {
        if (req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
            return next();
        }

        if (!req.isAuthenticated || !req.isAuthenticated()) {
            return next();
        }

        const userId = req.user.id;
        const now = Date.now();

        if (!userRateLimits.has(userId)) {
            userRateLimits.set(userId, []);
        }

        let attempts = userRateLimits.get(userId).filter((time) => now - time < WINDOW);

        if (attempts.length >= MAX) {
            return res.status(429).json({
                success: false,
                error: 'Zbyt wiele żądań. Czekaj przed następną próbą.',
            });
        }

        attempts.push(now);
        userRateLimits.set(userId, attempts);
        next();
    };
}

function createPermissionLossDetectionMiddleware(bot, cfg) {
    const SECURITY = { ...DEFAULT_SECURITY_CONFIG, ...(cfg || {}) };

    return async function permissionLossDetection(req, res, next) {
        if (req.path.match(/\.(css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$/)) {
            return next();
        }

        if (!req.isAuthenticated || !req.isAuthenticated()) return next();

        try {
            const userId = req.user.id;
            const guildId = req.params.guildId;
            const ipAddress = req.ip || req.connection?.remoteAddress;

            if (!guildId) return next();

            if (userLockouts.has(userId)) {
                const lockoutTime = userLockouts.get(userId);
                if (Date.now() - lockoutTime < SECURITY.LOCKOUT_DURATION) {
                    await securityLogger.logThreatEvent({
                        userId,
                        userName: req.user.username,
                        action: 'ATTEMPTED_ACCESS_WHILE_LOCKED',
                        severity: 'CRITICAL',
                        guildId,
                        ipAddress,
                        details: { reason: 'User is locked out after multiple failed attempts' },
                    });
                    return res
                        .status(403)
                        .json({ success: false, error: 'Konto zablokowane z powodu podejrzanej aktywności.' });
                } else {
                    userLockouts.delete(userId);
                    userFailedAttempts.delete(userId);
                }
            }

            const hasPermission = await verifyRealTimePermissions(userId, guildId, bot);
            if (!hasPermission) {
                const failedCount = (userFailedAttempts.get(userId) || 0) + 1;
                userFailedAttempts.set(userId, failedCount);

                await securityLogger.logThreatEvent({
                    userId,
                    userName: req.user.username,
                    action: 'UNAUTHORIZED_ACCESS_ATTEMPT',
                    severity: failedCount >= 3 ? 'CRITICAL' : 'HIGH',
                    guildId,
                    ipAddress,
                    details: {
                        message: 'User attempted to access server dashboard without proper permissions',
                        failedAttemptCount: failedCount,
                        sessionToken: req.sessionID,
                        userAgent: req.get('User-Agent'),
                    },
                });

                if (failedCount >= SECURITY.FAILED_ATTEMPTS_THRESHOLD) {
                    userLockouts.set(userId, Date.now());
                    return res.status(403).json({
                        success: false,
                        error: 'Bezpieczne konto. Zbyt wiele nieudanych prób dostępu. Konto zablokowane na 30 minut.',
                    });
                }

                return res.status(403).json({
                    success: false,
                    error: 'Nie masz uprawnień do dostępu do tego serwera. Twoje uprawnienia mogły ulec zmianie.',
                });
            }

            userFailedAttempts.delete(userId);
            next();
        } catch (error) {
            console.error('[SECURITY_MIDDLEWARE]', error);
            res.status(500).json({ success: false, error: 'Błąd weryfikacji bezpieczeństwa' });
        }
    };
}

function createEnsureAuthenticatedMiddleware() {
    return async function ensureAuthenticated(req, res, next) {
        if (!req.isAuthenticated || !req.isAuthenticated()) {
            if (req.session) {
                req.session.returnTo = req.originalUrl;
                req.session.save((err) => {
                    if (req.flash) req.flash('error_msg', 'Musisz być zalogowany, aby uzyskać dostęp do tej strony.');
                    return res.redirect('/login');
                });
            } else {
                if (req.flash) req.flash('error_msg', 'Musisz być zalogowany, aby uzyskać dostęp do tej strony.');
                return res.redirect('/login');
            }
            return;
        }
        try {
            if (req.user && req.user.accessToken) {
                const fetchImpl = typeof fetch === 'function' ? fetch : (await import('undici')).fetch;
                const response = await fetchImpl('https://discord.com/api/users/@me/guilds', {
                    headers: { Authorization: `Bearer ${req.user.accessToken}` },
                });
                if (response.ok) {
                    req.user.guilds = await response.json();
                }
            }
        } catch (_) {}
        next();
    };
}

function createEnsureBotAdminMiddleware(config) {
    return function ensureBotAdmin(req, res, next) {
        if (!req.isAuthenticated || !req.isAuthenticated()) {
            return res.redirect('/login');
        }
        const isAdmin = Array.isArray(config?.adminIDs) && config.adminIDs.includes(req.user.id);
        if (!isAdmin) {
            if (req.flash) req.flash('error_msg', 'Nie masz uprawnień administratora bota.');
            return res.redirect('/');
        }
        next();
    };
}

module.exports = {
    verifyRealTimePermissions,
    verifySettingsSectionRoleAccess,
    normalizeDashboardSectionKey,
    createSecureRateLimitMiddleware,
    createPermissionLossDetectionMiddleware,
    createEnsureAuthenticatedMiddleware,
    createEnsureBotAdminMiddleware,
    __stores: {
        userRateLimits,
        userFailedAttempts,
        userLockouts,
    },
};

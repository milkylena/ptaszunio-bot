const db = require('../../../utils/mysql');
const {
    DASHBOARD_FEATURE_OPTIONS,
    normalizeDashboardFeatureKeys,
    normalizeStringArray,
} = require('../../../utils/conversationModeOptions');

const CACHE_TTL_MS = 10_000;
const cachedStates = new Map();
let selectiveCache = null;
let selectiveCacheAt = 0;

const DEFAULT_REASONS = {
    dashboard: 'Prace serwisowe dashboardu i bota.',
    site: 'Prace serwisowe strony publicznej.',
};

function getOwnerIds(bot) {
    const envOwners = String(process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners.map((id) => String(id)) : [];
    return new Set([...envOwners, ...configOwners]);
}

function isOwnerUser(bot, userId) {
    if (!userId) return false;
    return getOwnerIds(bot).has(String(userId));
}

async function ensureTable() {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS web_maintenance (
            id VARCHAR(32) PRIMARY KEY,
            enabled TINYINT(1) DEFAULT 0,
            reason VARCHAR(255) DEFAULT NULL,
            bypassOwners TINYINT(1) DEFAULT 1,
            updatedBy VARCHAR(64) DEFAULT NULL,
            updatedAt BIGINT DEFAULT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    if (typeof db.ensureColumns === 'function') {
        await db.ensureColumns('web_maintenance', [
            { name: 'bypassOwners', definition: 'TINYINT(1) DEFAULT 1' },
            { name: 'commandNamesJson', definition: 'LONGTEXT NULL' },
            { name: 'dashboardFeatureKeysJson', definition: 'LONGTEXT NULL' },
        ]);
    }
}

function parseJsonArray(value) {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function normalizeCommandNames(input) {
    return normalizeStringArray(input, 80)
        .map((value) => String(value || '').trim().replace(/^\//, ''))
        .filter((value) => /^[a-z0-9._-]{1,64}$/i.test(value));
}

function normalizeScope(scope) {
    return scope === 'site' ? 'site' : 'dashboard';
}

async function createScopeRow(scope) {
    const fresh = {
        id: scope,
        enabled: false,
        reason: null,
        bypassOwners: true,
        updatedBy: null,
        updatedAt: null,
    };
    await db.execute(
        'INSERT INTO web_maintenance (id, enabled, reason, bypassOwners, updatedBy, updatedAt) VALUES (?, ?, ?, ?, ?, ?)',
        [scope, 0, null, 1, null, null],
    );
    return fresh;
}

async function readState(scope = 'dashboard') {
    await ensureTable();
    const normalizedScope = normalizeScope(scope);
    let row = await db.queryOne('SELECT * FROM web_maintenance WHERE id = ? LIMIT 1', [normalizedScope]);

    if (!row && normalizedScope === 'dashboard') {
        const legacy = await db.queryOne('SELECT * FROM web_maintenance WHERE id = ? LIMIT 1', ['global']);
        if (legacy) {
            await db.execute(
                `
                INSERT INTO web_maintenance (id, enabled, reason, bypassOwners, updatedBy, updatedAt)
                VALUES (?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    enabled = VALUES(enabled),
                    reason = VALUES(reason),
                    bypassOwners = VALUES(bypassOwners),
                    updatedBy = VALUES(updatedBy),
                    updatedAt = VALUES(updatedAt)
                `,
                ['dashboard', legacy.enabled ? 1 : 0, legacy.reason || null, 1, legacy.updatedBy || null, legacy.updatedAt || null],
            );
            row = await db.queryOne('SELECT * FROM web_maintenance WHERE id = ? LIMIT 1', ['dashboard']);
        }
    }

    if (!row) {
        return createScopeRow(normalizedScope);
    }

    return {
        id: normalizedScope,
        enabled: Boolean(row.enabled),
        reason: row.reason || null,
        bypassOwners: row.bypassOwners !== 0,
        updatedBy: row.updatedBy || null,
        updatedAt: row.updatedAt ? Number(row.updatedAt) : null,
    };
}

async function getState(scope = 'dashboard', force = false) {
    const normalizedScope = normalizeScope(scope);
    const now = Date.now();
    const cachedEntry = cachedStates.get(normalizedScope);

    if (!force && cachedEntry && now - cachedEntry.cachedAt < CACHE_TTL_MS) {
        return cachedEntry.state;
    }

    const state = await readState(normalizedScope);
    cachedStates.set(normalizedScope, { state, cachedAt: now });
    return state;
}

async function getAllStates(force = false) {
    const [dashboard, site] = await Promise.all([getState('dashboard', force), getState('site', force)]);
    return { dashboard, site };
}

async function getSelectiveSettings(force = false) {
    const now = Date.now();
    if (!force && selectiveCache && now - selectiveCacheAt < CACHE_TTL_MS) {
        return selectiveCache;
    }

    await ensureTable();
    let row = await db.queryOne('SELECT * FROM web_maintenance WHERE id = ? LIMIT 1', ['selective-dashboard']);

    if (!row) {
        await db.execute(
            `INSERT INTO web_maintenance (
                id, enabled, reason, bypassOwners, commandNamesJson, dashboardFeatureKeysJson, updatedBy, updatedAt
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            ['selective-dashboard', 0, null, 1, '[]', '[]', null, null],
        );
        row = await db.queryOne('SELECT * FROM web_maintenance WHERE id = ? LIMIT 1', ['selective-dashboard']);
    }

    const settings = {
        enabled: Boolean(row?.enabled),
        reason: row?.reason || null,
        bypassOwners: row?.bypassOwners !== 0,
        commandNames: normalizeCommandNames(parseJsonArray(row?.commandNamesJson)),
        dashboardFeatureKeys: normalizeDashboardFeatureKeys(parseJsonArray(row?.dashboardFeatureKeysJson)),
        updatedBy: row?.updatedBy || null,
        updatedAt: row?.updatedAt ? Number(row.updatedAt) : null,
    };

    selectiveCache = settings;
    selectiveCacheAt = now;
    return settings;
}

async function setSelectiveSettings({ enabled, reason, bypassOwners, commandNames, dashboardFeatureKeys, updatedBy }) {
    await ensureTable();
    const payload = {
        enabled: Boolean(enabled),
        reason: Boolean(enabled) ? String(reason || '').trim() || 'Wybrane elementy sa chwilowo w konserwacji.' : null,
        bypassOwners: bypassOwners === undefined ? true : Boolean(bypassOwners),
        commandNames: normalizeCommandNames(commandNames),
        dashboardFeatureKeys: normalizeDashboardFeatureKeys(dashboardFeatureKeys),
        updatedBy: updatedBy ? String(updatedBy) : null,
        updatedAt: Date.now(),
    };

    await db.execute(
        `INSERT INTO web_maintenance (
            id, enabled, reason, bypassOwners, commandNamesJson, dashboardFeatureKeysJson, updatedBy, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            enabled = VALUES(enabled),
            reason = VALUES(reason),
            bypassOwners = VALUES(bypassOwners),
            commandNamesJson = VALUES(commandNamesJson),
            dashboardFeatureKeysJson = VALUES(dashboardFeatureKeysJson),
            updatedBy = VALUES(updatedBy),
            updatedAt = VALUES(updatedAt)`,
        [
            'selective-dashboard',
            payload.enabled ? 1 : 0,
            payload.reason,
            payload.bypassOwners ? 1 : 0,
            JSON.stringify(payload.commandNames),
            JSON.stringify(payload.dashboardFeatureKeys),
            payload.updatedBy,
            payload.updatedAt,
        ],
    );

    selectiveCache = payload;
    selectiveCacheAt = Date.now();
    return payload;
}

function resolveDashboardFeatureKeyFromPath(requestPath = '') {
    const path = String(requestPath || '').split('?')[0];
    const settingsMatch = path.match(/^\/(?:api\/)?dashboard\/\d{17,20}\/settings\/([^/]+)/i);
    if (settingsMatch) {
        const raw = String(settingsMatch[1] || '').toLowerCase();
        const aliases = {
            'welcome_dm': 'welcome-dm',
            'welcome-dm': 'welcome-dm',
            moderation_permissions: 'moderation-permissions',
            'moderation-permissions': 'moderation-permissions',
            moderation_approval: 'moderation-approval',
            'moderation-approval': 'moderation-approval',
            sticky_messages: 'sticky-messages',
            'sticky-messages': 'sticky-messages',
            ad_stats: 'ad-stats',
            'ad-stats': 'ad-stats',
            voice_leaderboard: 'voice-leaderboard',
            'voice-leaderboard': 'voice-leaderboard',
            ai_chat: 'ai-chat',
            'ai-chat': 'ai-chat',
            auto_link_download: null,
            verification: null,
            tickets: null,
        };
        if (Object.prototype.hasOwnProperty.call(aliases, raw)) {
            return aliases[raw];
        }
        return raw;
    }

    const directMatch = path.match(/^\/dashboard\/\d{17,20}(?:\/([^/]+))?/i);
    const rawSection = String(directMatch?.[1] || '').toLowerCase();
    if (!rawSection) return 'overview';
    if (rawSection === 'stats') return 'stats';
    if (rawSection === 'members') return 'members';
    if (rawSection === 'settings') return 'settings';
    return null;
}

async function getSelectiveMaintenanceMatch({ path, commandName, isOwner = false }, force = false) {
    const settings = await getSelectiveSettings(force);
    if (!settings.enabled) return null;
    if (settings.bypassOwners && isOwner) return null;

    const cleanCommand = commandName ? String(commandName).trim().replace(/^\//, '') : '';
    if (cleanCommand && settings.commandNames.includes(cleanCommand)) {
        return { type: 'command', key: cleanCommand, settings };
    }

    const featureKey = path ? resolveDashboardFeatureKeyFromPath(path) : null;
    if (featureKey && settings.dashboardFeatureKeys.includes(featureKey)) {
        return { type: 'dashboard', key: featureKey, settings };
    }

    return null;
}

async function setState(scope = 'dashboard', { enabled, reason, updatedBy, bypassOwners }) {
    await ensureTable();
    const normalizedScope = normalizeScope(scope);
    const normalizedEnabled = Boolean(enabled);
    const normalizedReason = normalizedEnabled ? String(reason || '').trim() || DEFAULT_REASONS[normalizedScope] : null;
    const normalizedBypassOwners = bypassOwners === undefined ? true : Boolean(bypassOwners);
    const updatedAt = Date.now();

    await db.execute(
        `
        INSERT INTO web_maintenance (id, enabled, reason, bypassOwners, updatedBy, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            enabled = VALUES(enabled),
            reason = VALUES(reason),
            bypassOwners = VALUES(bypassOwners),
            updatedBy = VALUES(updatedBy),
            updatedAt = VALUES(updatedAt)
        `,
        [
            normalizedScope,
            normalizedEnabled ? 1 : 0,
            normalizedReason,
            normalizedBypassOwners ? 1 : 0,
            updatedBy ? String(updatedBy) : null,
            updatedAt,
        ],
    );

    const state = {
        id: normalizedScope,
        enabled: normalizedEnabled,
        reason: normalizedReason,
        bypassOwners: normalizedBypassOwners,
        updatedBy: updatedBy ? String(updatedBy) : null,
        updatedAt,
    };
    cachedStates.set(normalizedScope, { state, cachedAt: Date.now() });
    return state;
}

module.exports = {
    ensureTable,
    getAllStates,
    getOwnerIds,
    getSelectiveMaintenanceMatch,
    getSelectiveSettings,
    getState,
    isOwnerUser,
    normalizeScope,
    resolveDashboardFeatureKeyFromPath,
    setSelectiveSettings,
    setState,
};

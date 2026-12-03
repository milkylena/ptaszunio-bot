const { v4: uuidv4 } = require('uuid');
const db = require('./mysql');

async function ensurePendingActionsTable() {
    await db.execute(`
        CREATE TABLE IF NOT EXISTS guild_moderation_pending_actions (
            id VARCHAR(36) PRIMARY KEY,
            guildId VARCHAR(64) NOT NULL,
            targetUserId VARCHAR(64) NOT NULL,
            moderatorUserId VARCHAR(64) NOT NULL,
            action VARCHAR(32) NOT NULL,
            reason TEXT,
            extra_data LONGTEXT,
            status VARCHAR(16) NOT NULL DEFAULT 'pending',
            approverUserId VARCHAR(64),
            rejectReason TEXT,
            createdAt BIGINT NOT NULL,
            resolvedAt BIGINT,
            INDEX idx_guild_status (guildId, status)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
}

async function getApprovalConfig(guildId) {
    try {
        await db.ensureColumns('guild_moderation_permissions', [
            { name: 'moderation_approval_config_json', definition: 'LONGTEXT NULL' }
        ]);
        const row = await db.queryOne(
            'SELECT moderation_approval_config_json FROM guild_moderation_permissions WHERE guildId = ?',
            [guildId]
        );
        if (!row?.moderation_approval_config_json) return null;
        return JSON.parse(row.moderation_approval_config_json);
    } catch {
        return null;
    }
}

async function requiresApproval(guildId, action) {
    const config = await getApprovalConfig(guildId);
    if (!config) return null;
    const actionConfig = config[action];
    if (!actionConfig?.enabled) return null;
    if (!Array.isArray(actionConfig.approver_role_ids) || actionConfig.approver_role_ids.length === 0) return null;
    return actionConfig;
}

async function createPendingAction(guildId, targetUserId, moderatorUserId, action, reason, extraData = {}) {
    await ensurePendingActionsTable();
    const id = uuidv4();
    await db.execute(
        `INSERT INTO guild_moderation_pending_actions
         (id, guildId, targetUserId, moderatorUserId, action, reason, extra_data, status, createdAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [id, guildId, targetUserId, moderatorUserId, action, reason, JSON.stringify(extraData), Date.now()]
    );
    return id;
}

async function getPendingAction(id) {
    await ensurePendingActionsTable();
    const row = await db.queryOne(
        'SELECT * FROM guild_moderation_pending_actions WHERE id = ?',
        [id]
    );
    if (!row) return null;
    try { row.extra_data = JSON.parse(row.extra_data || '{}'); } catch { row.extra_data = {}; }
    return row;
}

async function resolvePendingAction(id, status, approverUserId, rejectReason = null) {
    await db.execute(
        `UPDATE guild_moderation_pending_actions
         SET status = ?, approverUserId = ?, rejectReason = ?, resolvedAt = ?
         WHERE id = ? AND status = 'pending'`,
        [status, approverUserId, rejectReason, Date.now(), id]
    );
}

async function updatePendingActionExtraData(id, extraData = {}) {
    const pending = await getPendingAction(id);
    if (!pending) return false;

    const merged = {
        ...(pending.extra_data && typeof pending.extra_data === 'object' ? pending.extra_data : {}),
        ...(extraData && typeof extraData === 'object' ? extraData : {})
    };

    await db.execute(
        'UPDATE guild_moderation_pending_actions SET extra_data = ? WHERE id = ?',
        [JSON.stringify(merged), id]
    );

    return true;
}

module.exports = {
    ensurePendingActionsTable,
    getApprovalConfig,
    requiresApproval,
    createPendingAction,
    getPendingAction,
    resolvePendingAction,
    updatePendingActionExtraData,
};

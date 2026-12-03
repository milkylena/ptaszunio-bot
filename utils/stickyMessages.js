const db = require('./mysql');
const { createCompV2OnSyntax } = require('./compv2syntax');

const stickyCache = new Map();
const stickyLocks = new Set();
let stickyTableReady = false;

const CACHE_TTL_MS = 20_000;
const DEFAULT_COOLDOWN_SECONDS = 20;

function normalizeCooldownSeconds(value) {
    const parsed = Number.parseInt(value, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_COOLDOWN_SECONDS;
    return Math.min(300, Math.max(5, parsed));
}

function normalizeStickyPayload(raw = {}) {
    const enabled = !!raw.enabled;
    const channelIdRaw = String(raw.channelId || '').trim();
    const channelId = /^\d{17,20}$/.test(channelIdRaw) ? channelIdRaw : null;
    const messageContent = String(raw.messageContent || '')
        .trim()
        .slice(0, 1900);
    const cooldownSeconds = normalizeCooldownSeconds(raw.cooldownSeconds);

    return {
        enabled: enabled && !!channelId && messageContent.length > 0,
        channelId,
        messageContent,
        cooldownSeconds,
    };
}

function toModel(row) {
    return {
        enabled: Number(row?.enabled || 0) === 1,
        channelId: row?.channelId ? String(row.channelId) : null,
        messageContent: String(row?.messageContent || ''),
        cooldownSeconds: normalizeCooldownSeconds(row?.cooldownSeconds),
        lastStickyMessageId: row?.lastStickyMessageId ? String(row.lastStickyMessageId) : null,
        lastSentAt: Number(row?.lastSentAt || 0),
        updatedAt: Number(row?.updatedAt || 0),
    };
}

function cacheSet(guildId, model) {
    stickyCache.set(String(guildId), {
        data: model,
        expiresAt: Date.now() + CACHE_TTL_MS,
    });
}

function applyStickyVariables(content, message) {
    const guildName = message.guild?.name || 'Serwer';
    const userTag = message.author?.tag || message.author?.username || 'Uzytkownik';
    const userMention = `<@${message.author?.id || ''}>`;
    const channelMention = `<#${message.channel?.id || ''}>`;
    return String(content || '')
        .replace(/{{\s*server\s*}}/gi, guildName)
        .replace(/{{\s*user\s*}}/gi, userMention)
        .replace(/{{\s*user\.tag\s*}}/gi, userTag)
        .replace(/{{\s*channel\s*}}/gi, channelMention);
}

function buildStickyCompV2Payload(template, message) {
    const content = String(template || '');
    const components = createCompV2OnSyntax(content, [
        { from: /{{\s*server\s*}}/gi, to: message.guild?.name || 'Serwer' },
        { from: /{{\s*user\s*}}/gi, to: `<@${message.author?.id || ''}>` },
        { from: /{{\s*user\.name\s*}}/gi, to: message.author?.username || 'Uzytkownik' },
        { from: /{{\s*user\.tag\s*}}/gi, to: message.author?.tag || message.author?.username || 'Uzytkownik' },
        { from: /{{\s*channel\s*}}/gi, to: `<#${message.channel?.id || ''}>` },
    ]);
    return {
        flags: ['IsComponentsV2'],
        components,
    };
}

async function ensureStickyMessagesTable() {
    if (stickyTableReady) return;

    await db.execute(`
        CREATE TABLE IF NOT EXISTS guild_sticky_messages (
            guildId VARCHAR(64) PRIMARY KEY,
            enabled TINYINT(1) DEFAULT 0,
            channelId VARCHAR(64) NULL,
            messageContent TEXT NULL,
            cooldownSeconds INT DEFAULT 20,
            lastStickyMessageId VARCHAR(64) NULL,
            lastSentAt BIGINT DEFAULT 0,
            createdAt BIGINT NULL,
            updatedAt BIGINT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    if (typeof db.ensureColumns === 'function') {
        await db.ensureColumns('guild_sticky_messages', [
            { name: 'enabled', definition: 'TINYINT(1) DEFAULT 0' },
            { name: 'channelId', definition: 'VARCHAR(64) NULL' },
            { name: 'messageContent', definition: 'TEXT NULL' },
            { name: 'cooldownSeconds', definition: 'INT DEFAULT 20' },
            { name: 'lastStickyMessageId', definition: 'VARCHAR(64) NULL' },
            { name: 'lastSentAt', definition: 'BIGINT DEFAULT 0' },
            { name: 'createdAt', definition: 'BIGINT NULL' },
            { name: 'updatedAt', definition: 'BIGINT NULL' },
        ]);
    }

    stickyTableReady = true;
}

async function getStickyMessageConfig(guildId, { forceFresh = false } = {}) {
    const key = String(guildId || '');
    if (!forceFresh) {
        const cached = stickyCache.get(key);
        if (cached && cached.expiresAt > Date.now()) {
            return cached.data;
        }
    }

    await ensureStickyMessagesTable();
    const row = await db.queryOne('SELECT * FROM guild_sticky_messages WHERE guildId = ?', [key]);
    const model = toModel(row);
    cacheSet(key, model);
    return model;
}

async function saveStickyMessageConfig(guildId, payload) {
    const key = String(guildId || '');
    const normalized = normalizeStickyPayload(payload);
    await ensureStickyMessagesTable();

    const now = Date.now();
    await db.execute(
        `INSERT INTO guild_sticky_messages (
            guildId, enabled, channelId, messageContent, cooldownSeconds, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
            enabled = VALUES(enabled),
            channelId = VALUES(channelId),
            messageContent = VALUES(messageContent),
            cooldownSeconds = VALUES(cooldownSeconds),
            updatedAt = VALUES(updatedAt)`,
        [
            key,
            normalized.enabled ? 1 : 0,
            normalized.channelId,
            normalized.messageContent || null,
            normalized.cooldownSeconds,
            now,
            now,
        ],
    );

    const current = await getStickyMessageConfig(key, { forceFresh: true });
    return current;
}

async function updateStickyMessageState(guildId, patch = {}) {
    const key = String(guildId || '');
    await ensureStickyMessagesTable();

    await db.execute(
        `INSERT INTO guild_sticky_messages (guildId, createdAt, updatedAt)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE updatedAt = VALUES(updatedAt)`,
        [key, Date.now(), Date.now()],
    );

    const sets = [];
    const params = [];

    if (Object.prototype.hasOwnProperty.call(patch, 'lastStickyMessageId')) {
        sets.push('lastStickyMessageId = ?');
        params.push(patch.lastStickyMessageId || null);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'lastSentAt')) {
        sets.push('lastSentAt = ?');
        params.push(Number(patch.lastSentAt || 0));
    }
    sets.push('updatedAt = ?');
    params.push(Date.now());
    params.push(key);

    await db.execute(`UPDATE guild_sticky_messages SET ${sets.join(', ')} WHERE guildId = ?`, params);
    await getStickyMessageConfig(key, { forceFresh: true });
}

async function handleStickyMessageOnIncoming(message, bot) {
    if (!message?.guild || !message?.channel || !message?.author) return false;
    if (message.author.bot || message.webhookId) return false;

    const guildId = String(message.guild.id);
    const lockKey = `${guildId}:${message.channel.id}`;
    if (stickyLocks.has(lockKey)) return false;

    const cfg = await getStickyMessageConfig(guildId);
    if (!cfg.enabled || !cfg.channelId || !cfg.messageContent) return false;
    if (cfg.channelId !== message.channel.id) return false;

    const now = Date.now();
    if (cfg.lastSentAt && now - cfg.lastSentAt < cfg.cooldownSeconds * 1000) {
        return false;
    }

    stickyLocks.add(lockKey);
    try {
        const fresh = await getStickyMessageConfig(guildId, { forceFresh: true });
        if (!fresh.enabled || fresh.channelId !== message.channel.id || !fresh.messageContent) {
            return false;
        }
        if (fresh.lastSentAt && now - fresh.lastSentAt < fresh.cooldownSeconds * 1000) {
            return false;
        }

        if (fresh.lastStickyMessageId) {
            await message.channel.messages.delete(fresh.lastStickyMessageId).catch(() => null);
        }

        let sent = null;
        try {
            const payload = buildStickyCompV2Payload(fresh.messageContent, message);
            sent = await message.channel.send(payload);
        } catch {
            const content = applyStickyVariables(fresh.messageContent, message);
            sent = await message.channel.send({ content });
        }

        await updateStickyMessageState(guildId, {
            lastStickyMessageId: sent.id,
            lastSentAt: Date.now(),
        });

        return true;
    } catch (error) {
        bot?.logger?.error?.(`[STICKY_MESSAGES] Blad obslugi sticky na guild=${guildId}: ${error?.message || error}`);
        return false;
    } finally {
        stickyLocks.delete(lockKey);
    }
}

module.exports = {
    ensureStickyMessagesTable,
    getStickyMessageConfig,
    saveStickyMessageConfig,
    updateStickyMessageState,
    handleStickyMessageOnIncoming,
};

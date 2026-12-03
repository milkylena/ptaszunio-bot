const DEFAULT_TIMEOUT_MS = parseInt(process.env.INTERNAL_BOT_API_TIMEOUT_MS || '2500', 10);

function isEnabled() {
    return process.env.INTERNAL_BOT_API_ENABLED === 'true' && Boolean(process.env.INTERNAL_BOT_API_TOKEN);
}

function getBaseUrl() {
    return process.env.INTERNAL_BOT_API_URL || 'http://127.0.0.1:38866';
}

function createGuildViewModel(guild) {
    if (!guild) return null;

    return {
        id: guild.id,
        name: guild.name,
        ownerId: guild.ownerId || null,
        memberCount: guild.memberCount || 0,
        channelCount: guild.channelCount || 0,
        roleCount: guild.roleCount || 0,
        available: guild.available !== false,
        icon: guild.icon || null,
        iconURL() {
            return guild.icon || null;
        },
    };
}

async function request(pathname, searchParams = {}) {
    if (!isEnabled()) return null;

    const url = new URL(pathname, getBaseUrl());
    for (const [key, value] of Object.entries(searchParams)) {
        if (value !== undefined && value !== null && value !== '') {
            url.searchParams.set(key, String(value));
        }
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            headers: {
                'x-internal-bot-token': process.env.INTERNAL_BOT_API_TOKEN,
            },
            signal: controller.signal,
        });

        if (!response.ok) {
            return null;
        }

        return await response.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

async function requestJson(pathname, body) {
    if (!isEnabled()) return null;

    const url = new URL(pathname, getBaseUrl());
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                'x-internal-bot-token': process.env.INTERNAL_BOT_API_TOKEN,
            },
            body: JSON.stringify(body || {}),
            signal: controller.signal,
        });

        const payload = await response.json().catch(() => null);
        return payload && typeof payload === 'object' ? { ...payload, ok: response.ok, status: response.status } : null;
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

async function getGuildAccessContext(guildId, userId) {
    const payload = await request(`/internal/guilds/${guildId}/access`, { userId });
    if (!payload?.success) return null;

    return {
        guild: createGuildViewModel(payload.guild),
        access: payload.access || null,
    };
}

async function getGuildSettingsContext(guildId, userId, options = {}) {
    const payload = await request(`/internal/guilds/${guildId}/settings-context`, {
        userId,
        includeMembers: options.includeMembers ? 'true' : 'false',
    });
    if (!payload?.success) return null;

    return {
        guild: createGuildViewModel(payload.guild),
        access: payload.access || null,
        settingsContext: payload.settingsContext || null,
    };
}

async function getUserSummary(userId) {
    const payload = await request(`/internal/users/${userId}/summary`);
    if (!payload?.success) return null;
    return payload.user || null;
}

async function getGuildMembers(guildId, userId) {
    const payload = await request(`/internal/guilds/${guildId}/members`, { userId });
    if (!payload?.success) return null;
    return {
        guild: createGuildViewModel(payload.guild),
        access: payload.access || null,
        members: Array.isArray(payload.members) ? payload.members : [],
    };
}

async function moderateGuildMember(guildId, actorUserId, input = {}) {
    return requestJson(`/internal/guilds/${guildId}/moderate`, {
        actorUserId,
        ...input,
    });
}

async function applyGuildBotCustomization(guildId, input = {}) {
    return requestJson(`/internal/guilds/${guildId}/customize-bot`, input);
}

async function sendGuildTicketPanel(guildId, ticketId, input = {}) {
    return requestJson(`/internal/guilds/${guildId}/tickets/${ticketId}/send-panel`, input);
}

async function sendChannelMessage(channelId, input = {}) {
    return requestJson(`/internal/discord/channels/${channelId}/message`, input);
}

async function sendUserDm(userId, input = {}) {
    return requestJson(`/internal/discord/users/${userId}/dm`, input);
}

async function getMutualGuilds(userId) {
    const payload = await request(`/internal/users/${userId}/mutual-guilds`);
    if (!payload?.success) return null;
    return {
        count: Number(payload.count || 0),
        names: Array.isArray(payload.names) ? payload.names : [],
    };
}

module.exports = {
    isEnabled,
    createGuildViewModel,
    getGuildAccessContext,
    getGuildSettingsContext,
    getUserSummary,
    getGuildMembers,
    moderateGuildMember,
    applyGuildBotCustomization,
    sendGuildTicketPanel,
    sendChannelMessage,
    sendUserDm,
    getMutualGuilds,
};

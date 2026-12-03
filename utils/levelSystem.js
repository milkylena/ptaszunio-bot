const { AttachmentBuilder } = require('discord.js');
const canvafy = require('canvafy');
const db = require('./mysql');
const { checkAndAwardQuestBadges } = require('./badges');

const SETTINGS_CACHE_TTL_MS = 30 * 1000;
const ROLES_CACHE_TTL_MS = 30 * 1000;
const DEFAULT_LEVEL_XP_MIN = 15;
const DEFAULT_LEVEL_XP_MAX = 30;
const DEFAULT_LEVEL_COOLDOWN_SECONDS = 60;

const settingsCache = new Map();
const rolesCache = new Map();

const DEFAULT_SETTINGS = {
    enabled: false,
    xp_min: DEFAULT_LEVEL_XP_MIN,
    xp_max: DEFAULT_LEVEL_XP_MAX,
    cooldown_seconds: DEFAULT_LEVEL_COOLDOWN_SECONDS,
    announce_channel_id: null,
    send_level_image: true,
    message_template: '🎉 {user} awansował na poziom **{level}** na serwerze **{server}**!',
    image_background_url: null,
    image_overlay_color: '#0b1020',
    image_overlay_opacity: 45,
    image_text_color: '#ffffff',
    image_accent_color: '#8b5cf6',
    image_progress_color: '#6c53ff',
    image_layout_json: null,
    image_text_x: 180,
    image_text_y: 150,
    image_avatar_size: 112,
    image_title_size: 44,
    image_subtitle_size: 28,
};

function nowMs() {
    return Date.now();
}

function toInt(value, fallback) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function randomInt(min, max) {
    const safeMin = Math.floor(min);
    const safeMax = Math.floor(max);
    return Math.floor(Math.random() * (safeMax - safeMin + 1)) + safeMin;
}

function getExpForNextLevel(level) {
    return 100 + level * 65;
}

function fillTemplate(template, context) {
    const source =
        typeof template === 'string' && template.trim().length > 0 ? template : DEFAULT_SETTINGS.message_template;

    return source
        .replace(/{user}/gi, `<@${context.userId}>`)
        .replace(/{user_tag}/gi, context.userTag)
        .replace(/{user_name}/gi, context.userName)
        .replace(/{level}/gi, String(context.level))
        .replace(/{old_level}/gi, String(context.oldLevel))
        .replace(/{xp_gained}/gi, String(context.xpGained))
        .replace(/{server}/gi, context.serverName);
}

function sanitizeCardText(value, fallback = 'Nieznany') {
    const cleaned = String(value ?? '')
        .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
        .trim();
    return cleaned || fallback;
}

function normalizeHexColor(value, fallback) {
    const candidate = typeof value === 'string' ? value.trim() : '';
    return /^#[0-9a-fA-F]{6}$/.test(candidate) ? candidate : fallback;
}

async function renderLevelCardBuffer(options = {}) {
    const username = sanitizeCardText(options.username, 'Nieznany');
    const level = Math.max(0, toInt(options.level, 0));
    const currentXp = Math.max(0, toInt(options.currentXp, 0));
    const requiredXp = Math.max(1, toInt(options.requiredXp, 1));
    const rank = Math.max(1, toInt(options.rank, 1));
    const accentColor = normalizeHexColor(options.progressColor, '#0CA7FF');
    const textColor = normalizeHexColor(options.textColor, '#0CA7FF');
    const backgroundColor = normalizeHexColor(options.overlayColor, '#070d19');
    const avatarBackgroundColor = normalizeHexColor(options.accentColor, '#0CA7FF');

    const rankCard = new canvafy.Rank()
        .setAvatar(options.avatarUrl)
        .setUsername(username, textColor)
        .setStatus(normalizeUserStatus(options.userStatus))
        .setBorder(avatarBackgroundColor)
        .setBarColor(accentColor)
        .setCurrentXp(currentXp, accentColor)
        .setRequiredXp(requiredXp, '#7F8384')
        .setLevel(level, 'LEVEL')
        .setLevelColor({ text: textColor, number: textColor })
        .setRank(rank, 'RANK')
        .setRankColor({ text: textColor, number: textColor });

    if (options.backgroundUrl) {
        rankCard.setBackground('image', options.backgroundUrl).setOverlayOpacity(0.45);
    } else {
        rankCard.setBackground('color', backgroundColor).setOverlayOpacity(0.55);
    }

    return rankCard.build();
}

function normalizeUserStatus(status) {
    const statusMap = {
        online: 'online',
        idle: 'idle',
        dnd: 'dnd',
        offline: 'offline',
        invisible: 'offline',
        streaming: 'stream',
        stream: 'stream',
    };

    return statusMap[status] || 'offline';
}

async function getGuildLevelSettings(guildId) {
    const cached = settingsCache.get(guildId);
    if (cached && cached.expiresAt > nowMs()) return cached.value;

    let row = null;
    try {
        row = await db.queryOne('SELECT * FROM guild_level_settings WHERE guildId = ?', [guildId]);
    } catch {
        row = null;
    }

    const value = {
        ...DEFAULT_SETTINGS,
        ...(row || {}),
        enabled: !!row?.enabled,
        xp_min: DEFAULT_LEVEL_XP_MIN,
        xp_max: DEFAULT_LEVEL_XP_MAX,
        cooldown_seconds: DEFAULT_LEVEL_COOLDOWN_SECONDS,
        send_level_image: row ? row.message_mode !== 'text' : DEFAULT_SETTINGS.send_level_image,
        image_overlay_color: DEFAULT_SETTINGS.image_overlay_color,
        image_text_color: DEFAULT_SETTINGS.image_text_color,
        image_accent_color: DEFAULT_SETTINGS.image_accent_color,
        image_progress_color: DEFAULT_SETTINGS.image_progress_color,
        image_overlay_opacity: DEFAULT_SETTINGS.image_overlay_opacity,
        image_text_x: DEFAULT_SETTINGS.image_text_x,
        image_text_y: DEFAULT_SETTINGS.image_text_y,
        image_avatar_size: DEFAULT_SETTINGS.image_avatar_size,
        image_title_size: DEFAULT_SETTINGS.image_title_size,
        image_subtitle_size: DEFAULT_SETTINGS.image_subtitle_size,
    };

    settingsCache.set(guildId, { value, expiresAt: nowMs() + SETTINGS_CACHE_TTL_MS });
    return value;
}

async function getLevelRoles(guildId) {
    const cached = rolesCache.get(guildId);
    if (cached && cached.expiresAt > nowMs()) return cached.value;

    let rows = [];
    try {
        rows = await db.query('SELECT level, roleId FROM guild_level_roles WHERE guildId = ? ORDER BY level ASC', [
            guildId,
        ]);
    } catch {
        rows = [];
    }

    rolesCache.set(guildId, { value: rows, expiresAt: nowMs() + ROLES_CACHE_TTL_MS });
    return rows;
}

async function applyLevelRoles(member, guildId, oldLevel, newLevel) {
    if (newLevel <= oldLevel) return;

    const roleRewards = await getLevelRoles(guildId);
    const rolesToAssign = roleRewards.filter((entry) => entry.level > oldLevel && entry.level <= newLevel);

    for (const reward of rolesToAssign) {
        const role = member.guild.roles.cache.get(reward.roleId);
        if (!role) continue;
        if (member.roles.cache.has(role.id)) continue;

        const botTopRole = member.guild.members.me?.roles?.highest;
        if (!botTopRole || role.position >= botTopRole.position) continue;

        try {
            await member.roles.add(role, `Nagroda za poziom ${reward.level}`);
        } catch {
        }
    }
}

async function drawLevelUpImage(member, settings, level, xpGained) {
    const textColor = normalizeHexColor(settings.image_text_color, '#0CA7FF');
    const accentColor = normalizeHexColor(settings.image_progress_color, '#0CA7FF');
    const avatarBackgroundColor = normalizeHexColor(settings.image_accent_color, '#0CA7FF');
    const backgroundColor = normalizeHexColor(settings.image_overlay_color, '#070d19');

    const levelUpCard = new canvafy.LevelUp()
        .setAvatar(member.displayAvatarURL({ extension: 'png', size: 256 }))
        .setUsername(
            sanitizeCardText(member.user.username || member.user.username, member.user.username),
            textColor,
        )
        .setLevels(Math.max(0, level - 1), Math.max(0, level))
        .setBorder(avatarBackgroundColor)
        .setAvatarBorder(accentColor);

    if (settings.image_background_url) {
        levelUpCard.setBackground('image', settings.image_background_url).setOverlayOpacity(0.45);
    } else {
        levelUpCard.setBackground('color', backgroundColor).setOverlayOpacity(0.35);
    }

    return new AttachmentBuilder(await levelUpCard.build(), { name: `level-up-${member.id}.png` });
}

async function sendLevelUpMessage(message, settings, oldLevel, newLevel, xpGained) {
    if (!settings.announce_channel_id) return;
    const targetChannel = message.guild.channels.cache.get(settings.announce_channel_id);

    if (!targetChannel || !targetChannel.isTextBased()) return;

    const content = fillTemplate(settings.message_template, {
        userId: message.author.id,
        userTag: message.author.tag,
        userName: message.author.username,
        level: newLevel,
        oldLevel,
        xpGained,
        serverName: message.guild.name,
    });

    if (settings.send_level_image !== false) {
        try {
            const attachment = await drawLevelUpImage(message.member, settings, newLevel, xpGained);
            await targetChannel.send({
                content,
                files: [attachment],
                allowedMentions: { users: [message.author.id] },
            });
            return;
        } catch {
        }
    }

    await targetChannel.send({
        content,
        allowedMentions: { users: [message.author.id] },
    });
}

async function handleMessageLeveling(message) {
    if (!message?.guild || !message.member || message.author?.bot) return;

    const settings = await getGuildLevelSettings(message.guild.id);
    if (!settings.enabled) return;

    const now = nowMs();
    let current = null;

    try {
        current = await db.queryOne(
            'SELECT level, exp, total_xp, last_message_at FROM guild_user_levels WHERE guildId = ? AND userId = ?',
            [message.guild.id, message.author.id],
        );
    } catch {
        current = null;
    }

    const currentLevel = toInt(current?.level, 0);
    const currentExp = toInt(current?.exp, 0);
    const currentTotalXp = toInt(current?.total_xp, 0);
    const lastMessageAt = toInt(current?.last_message_at, 0);

    if (DEFAULT_LEVEL_COOLDOWN_SECONDS > 0 && now - lastMessageAt < DEFAULT_LEVEL_COOLDOWN_SECONDS * 1000) {
        return;
    }

    const xpGain = randomInt(DEFAULT_LEVEL_XP_MIN, DEFAULT_LEVEL_XP_MAX);
    let nextLevel = currentLevel;
    let nextExp = currentExp + xpGain;

    while (nextExp >= getExpForNextLevel(nextLevel)) {
        nextExp -= getExpForNextLevel(nextLevel);
        nextLevel += 1;
    }

    try {
        await db.execute(
            `INSERT INTO guild_user_levels (guildId, userId, level, exp, total_xp, messages_count, last_message_at)
             VALUES (?, ?, ?, ?, ?, 1, ?)
             ON DUPLICATE KEY UPDATE
               level = VALUES(level),
               exp = VALUES(exp),
               total_xp = VALUES(total_xp),
               messages_count = messages_count + 1,
               last_message_at = VALUES(last_message_at)`,
            [message.guild.id, message.author.id, nextLevel, nextExp, currentTotalXp + xpGain, now],
        );
    } catch {
        return;
    }

    if (nextLevel <= currentLevel) return;

    try {
        await checkAndAwardQuestBadges(message.author.id, 'level', nextLevel);
    } catch {
    }

    await applyLevelRoles(message.member, message.guild.id, currentLevel, nextLevel);
    await sendLevelUpMessage(message, settings, currentLevel, nextLevel, xpGain);
}

function invalidateLevelingCache(guildId) {
    if (!guildId) return;
    settingsCache.delete(guildId);
    rolesCache.delete(guildId);
}

module.exports = {
    handleMessageLeveling,
    getGuildLevelSettings,
    getExpForNextLevel,
    renderLevelCardBuffer,
    invalidateLevelingCache,
};

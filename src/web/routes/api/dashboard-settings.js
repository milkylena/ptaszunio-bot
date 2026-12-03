const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const antiRaidConfig = require('../../../../utils/antiRaidConfig');
const aiChat = require('../../../../utils/aiChat');
const { invalidateLevelingCache } = require('../../../../utils/levelSystem');
const {
    ensureStickyMessagesTable,
    getStickyMessageConfig,
    saveStickyMessageConfig,
    updateStickyMessageState,
} = require('../../../../utils/stickyMessages');
const {
    PermissionsBitField,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ContainerBuilder,
    SectionBuilder,
    SeparatorBuilder,
    TextDisplayBuilder,
} = require('discord.js');
const { buildCompV2Components, CompV2SyntaxError } = require('../../../../utils/compv2syntax');
const { readCommandMessages, readCommandEmojis } = require('../../../core/commandMessagesHotReload');
const { flattenCommandMessageStrings, updateCommandMessageValue } = require('../../../../utils/commandMessageEditor');
const {
    createEnsureAuthenticatedMiddleware,
    verifyRealTimePermissions,
    createSecureRateLimitMiddleware,
    createPermissionLossDetectionMiddleware,
} = require('../../services/security');

const ensureAuthenticated = createEnsureAuthenticatedMiddleware();
const apiRateLimiter = createSecureRateLimitMiddleware(500, 15 * 60 * 1000);
const compv2RateLimiter = createSecureRateLimitMiddleware(500, 15 * 60 * 1000);

const SETTINGS_GET_CACHE_TTL_MS = 15_000;
const settingsGetCache = new Map();
const settingsGetInflight = new Map();
const BULK_SETTINGS_ALLOWED = new Set([
    'welcome',
    'goodbye',
    'welcome_dm',
    'auto_link_download',
    'moderation_permissions',
    'proposals',
    'partnerships',
    'autorole',
    'activity',
    'sticky_messages',
    'logs',
    'autovoice',
    'voice_leaderboard',
    'leaderboard',
    'levels',
    'ai_chat',
    'boost',
    'bump_disboard',
    'bump_ptaszunio',
]);

function isDeveloperUser(bot, userId) {
    return Array.isArray(bot?.config?.owners) && bot.config.owners.includes(userId);
}

function getCompv2MockReplacements(guild) {
    const fallbackAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
    const fallbackServerIcon = guild?.iconURL?.({ size: 1024 }) || 'https://cdn.discordapp.com/embed/avatars/1.png';
    return [
        { from: /{{user}}/gi, to: '@Ptaszunio' },
        { from: /{{user\.name}}/gi, to: 'Ptaszunio' },
        { from: /{{server}}/gi, to: guild?.name || 'Ptaszunio Support' },
        { from: /{{current_members}}/gi, to: '1234' },
        { from: /{{timestamp}}/gi, to: '21.04.2026 21:59' },
        { from: /{{content}}/gi, to: 'Przykladowa tresc propozycji' },
        { from: /{{invite}}/gi, to: 'https://discord.gg/example' },
        { from: /{{time}}/gi, to: '2' },
        { from: /{{cmd}}/gi, to: '/bump' },
        { from: /{{bot}}/gi, to: '@Ptaszunio' },
        { from: /{{role}}/gi, to: '@Spolecznosc' },
        { from: /{{partner}}/gi, to: 'Partner Testowy' },
        { from: /{{date}}/gi, to: '21.04.2026' },
        { from: /{{total_time}}/gi, to: '124h' },
        { from: /{{total_messages}}/gi, to: '8421' },
        { from: /{{boost_level}}/gi, to: '3' },
        { from: /{{boost_count}}/gi, to: '27' },
        { from: /{{leaderboard}}/gi, to: '1. Ptaszunio - 999\n2. Tester - 888' },
        { from: /{{user\.partnerships}}/gi, to: '5' },
        { from: /{{server\.partnerships}}/gi, to: '28' },
        { from: /{{user\.avatar}}/gi, to: fallbackAvatar, in: 'url' },
        { from: /{{user\.avatar:static}}/gi, to: fallbackAvatar, in: 'url' },
        { from: /{{member\.avatar}}/gi, to: fallbackAvatar, in: 'url' },
        { from: /{{member\.avatar:static}}/gi, to: fallbackAvatar, in: 'url' },
        { from: /{{server\.icon}}/gi, to: fallbackServerIcon, in: 'url' },
    ];
}

function getVerificationLiveReplacements(guild) {
    return [
        { from: /{{server}}/gi, to: guild?.name || 'Serwer' },
        { from: /{{server\.id}}/gi, to: guild?.id || '' },
        { from: /{{server\.icon}}/gi, to: guild?.iconURL?.({ size: 1024 }) || '' },
        { from: /{{server\.members}}/gi, to: String(guild?.memberCount || 0) },
        { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>` },
    ];
}

const DEFAULT_VERIFICATION_COMPV2 =
    '::embed<#68d67d> [\n# Weryfikacja - {{server}}\n\nWitaj na naszym serwerze! Aby otrzymać dostęp do kanałów, musisz przejść weryfikację.\n]';

const VERIFICATION_METHOD_BUTTON_LABELS = {
    captcha: 'Rozpocznij Weryfikację CAPTCHA',
    math: 'Rozpocznij Weryfikację Matematyczną',
    logic: 'Rozpocznij Weryfikację Logiczną',
};

async function deletePreviousVerificationMessage(bot, guild, settings) {
    if (!settings?.channel_id || !settings?.message_id) return;

    try {
        const oldChannel = guild.channels.cache.get(settings.channel_id) || (await bot.channels.fetch(settings.channel_id).catch(() => null));
        if (!oldChannel?.isTextBased?.()) return;
        const oldMessage = await oldChannel.messages.fetch(settings.message_id).catch(() => null);
        if (oldMessage) {
            await oldMessage.delete().catch(() => null);
        }
    } catch {
    }
}

async function publishVerificationMessage({ bot, guild, channel, method, compv2Message, previousSettings }) {
    const components = buildCompV2Components(compv2Message, getVerificationLiveReplacements(guild));
    if (!Array.isArray(components) || !components.length) {
        throw new Error('Brak treści wiadomości weryfikacyjnej.');
    }

    if (components.length > 7) {
        throw new Error('Przekroczono limit komponentów wiadomości weryfikacyjnej. Maksymalnie 8 elementów łącznie z przyciskiem.');
    }

    const verificationButton = new ButtonBuilder()
        .setCustomId(`verify_${method}_${guild.id}`)
        .setLabel(VERIFICATION_METHOD_BUTTON_LABELS[method] || VERIFICATION_METHOD_BUTTON_LABELS.captcha)
        .setStyle(ButtonStyle.Primary);

    const finalComponents = [...components, new SeparatorBuilder(), new ActionRowBuilder().addComponents(verificationButton)];

    const sameChannel = previousSettings?.channel_id && previousSettings.channel_id === channel.id;
    if (sameChannel && previousSettings?.message_id) {
        const existingMessage = await channel.messages.fetch(previousSettings.message_id).catch(() => null);
        if (existingMessage) {
            await existingMessage.edit({
                flags: ['IsComponentsV2'],
                components: finalComponents,
            });
            return existingMessage.id;
        }
    }

    await deletePreviousVerificationMessage(bot, guild, previousSettings);

    const createdMessage = await channel.send({
        flags: ['IsComponentsV2'],
        components: finalComponents,
    });

    return createdMessage.id;
}

function ensureApiAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        return res.status(401).json({ success: false, error: 'Nie jesteś zalogowany' });
    }
    return next();
}

router.use(/^\/api\/dashboard\/(.+)\/settings\//, ensureApiAuthenticated, apiRateLimiter);

router.use(/^\/api\/dashboard\/(.+)\/settings\//, ensureApiAuthenticated, apiRateLimiter, async (req, res, next) => {
    if (req.method !== 'GET') return next();

    const guildId = extractGuildIdFromRequest(req);
    const userId = String(req.user?.id || 'anon');
    const key = `${userId}:${guildId}:${req.originalUrl || req.path}`;
    const now = Date.now();
    const cached = settingsGetCache.get(key);
    if (cached && cached.expiresAt > now) {
        return res.json(cached.payload);
    }

    if (settingsGetInflight.has(key)) {
        try {
            await settingsGetInflight.get(key);
            const refreshed = settingsGetCache.get(key);
            if (refreshed && refreshed.expiresAt > Date.now()) {
                return res.json(refreshed.payload);
            }
        } catch {
        }
    }

    let resolveInflight;
    const inflightPromise = new Promise((resolve) => {
        resolveInflight = resolve;
    });
    settingsGetInflight.set(key, inflightPromise);

    const originalJson = res.json.bind(res);
    res.json = function (data) {
        if (data && data.success) {
            settingsGetCache.set(key, {
                payload: data,
                expiresAt: Date.now() + SETTINGS_GET_CACHE_TTL_MS,
            });
        }
        if (settingsGetInflight.get(key) === inflightPromise) {
            settingsGetInflight.delete(key);
            resolveInflight();
        }
        return originalJson(data);
    };

    res.on('close', () => {
        if (settingsGetInflight.get(key) === inflightPromise) {
            settingsGetInflight.delete(key);
            resolveInflight();
        }
    });

    return next();
});

router.get('/api/dashboard/:guildId/settings/bulk', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const apis = parseBulkApis(req.query.apis);
        if (!apis.length) {
            return res.status(400).json({ success: false, error: 'Brak poprawnych sekcji settings.' });
        }

        const bot = req.app.get('bot');
        await checkGuildManagePermission(req.user.id, guildId, bot, req.ip);

        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const isPremium = await hasGuildPremium(guildId);
        const csrf = attachCSRFToken(req, res);

        const data = {};
        await Promise.all(
            apis.map(async (api) => {
                try {
                    if (api === 'moderation_permissions') {
                        await checkGuildOwnerPermission(req.user.id, guildId, bot, req.ip);
                    }
                    data[api] = { success: true, data: await getSettingsDataForApi(api, { guildId, bot, isPremium }) };
                } catch (error) {
                    data[api] = { success: false, error: error?.message || 'Blad pobierania ustawien.' };
                }
            }),
        );

        return res.json({ success: true, csrfToken: csrf || null, data });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message || 'Brak dostepu.' });
    }
});

function extractGuildIdFromRequest(req) {
    const fromParams = String(req?.params?.guildId || '').trim();
    if (/^\d{17,20}$/.test(fromParams)) return fromParams;

    const source = `${req?.originalUrl || ''}${req?.path || ''}`;
    const match = source.match(/\/api\/dashboard\/(\d{17,20})\//);
    if (match && match[1]) return match[1];

    return 'unknown';
}

function parseBulkApis(raw) {
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : String(raw).split(',');
    return list
        .map((api) => String(api || '').trim())
        .filter((api) => api && BULK_SETTINGS_ALLOWED.has(api));
}

async function getSettingsDataForApi(api, { guildId, bot, isPremium }) {
    switch (api) {
        case 'welcome': {
            const stmt = db.prepare('SELECT welcomeChannel, welcomeMessage FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { channelId: settings.welcomeChannel || null, message: settings.welcomeMessage || null };
        }
        case 'goodbye': {
            const stmt = db.prepare('SELECT goodbyeChannel, goodbyeMessage FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { channelId: settings.goodbyeChannel || null, message: settings.goodbyeMessage || null };
        }
        case 'welcome_dm': {
            const stmt = db.prepare('SELECT welcome_dm_enabled FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { welcome_dm_enabled: settings.welcome_dm_enabled !== 0 };
        }
        case 'auto_link_download': {
            const stmt = db.prepare('SELECT auto_link_download_enabled FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { auto_link_download_enabled: settings.auto_link_download_enabled === 1 };
        }
        case 'moderation_permissions': {
            await ensureModerationPermissionsTable();
            const row = await db.queryOne('SELECT * FROM guild_moderation_permissions WHERE guildId = ?', [guildId]);
            const parseList = (value) => {
                try {
                    const parsed = value ? JSON.parse(value) : [];
                    return Array.isArray(parsed) ? parsed : [];
                } catch {
                    return [];
                }
            };
            return {
                kick_role_ids: parseList(row?.kick_role_ids),
                ban_role_ids: parseList(row?.ban_role_ids),
                mute_role_ids: parseList(row?.mute_role_ids),
                unban_role_ids: parseList(row?.unban_role_ids),
                kick_role_limits: parseList(row?.kick_role_limits_json),
                ban_role_limits: parseList(row?.ban_role_limits_json),
                mute_role_limits: parseList(row?.mute_role_limits_json),
                unban_role_limits: parseList(row?.unban_role_limits_json),
                dashboard_access_role_ids: parseList(row?.dashboard_access_role_ids),
                moderation_log_channel_id: row?.moderation_log_channel_id || null,
                settings_section_access: (() => {
                    try {
                        const parsed = row?.settings_section_access_json
                            ? JSON.parse(row.settings_section_access_json)
                            : {};
                        return normalizeSectionAccessMap(parsed && typeof parsed === 'object' ? parsed : {});
                    } catch {
                        return normalizeSectionAccessMap({});
                    }
                })(),
                moderation_approval_config: (() => {
                    try {
                        return row?.moderation_approval_config_json
                            ? JSON.parse(row.moderation_approval_config_json)
                            : {};
                    } catch {
                        return {};
                    }
                })(),
            };
        }
        case 'proposals': {
            const stmt = db.prepare('SELECT proposalChannel, proposalMessage FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { channelId: settings.proposalChannel || null, message: settings.proposalMessage || null };
        }
        case 'partnerships': {
            const settings =
                (await db.queryOne(
                    'SELECT partnerships_channel, partnerships_message, partnerships_role, partnerships_stats_voice_channel, partnerships_stats_voice_format FROM guilds WHERE guildId = ?',
                    [guildId],
                )) || {};
            return {
                channelId: settings.partnerships_channel || null,
                message: settings.partnerships_message || null,
                roleId: settings.partnerships_role || null,
                statsVoiceChannelId: settings.partnerships_stats_voice_channel || null,
                statsVoiceFormat:
                    settings.partnerships_stats_voice_format || '👥 Partnerstwa: {{total}} (dzisiaj: {{today}})',
            };
        }
        case 'autorole': {
            const stmt = db.prepare('SELECT autoroleId FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            const roleIds = normalizeAutoroleIds(settings.autoroleId);
            return { roleIds, roleId: roleIds[0] || null, enabled: roleIds.length > 0 };
        }
        case 'activity': {
            const settings = await db.prepare('SELECT * FROM activity_channels WHERE guildId = ?').all(guildId);
            return settings && settings.length > 0 ? settings : { enabled: false };
        }
        case 'sticky_messages': {
            await ensureStickyMessagesTable();
            const cfg = await getStickyMessageConfig(guildId);
            return {
                enabled: !!cfg.enabled,
                channelId: cfg.channelId || '',
                messageContent: cfg.messageContent || '',
                cooldownSeconds: cfg.cooldownSeconds || 20,
            };
        }
        case 'ai_chat': {
            const settings = await aiChat.getGuildAiChatSettings(guildId);
            return {
                enabled: !!settings.enabled,
                channelIds: Array.isArray(settings.channelIds) ? settings.channelIds : [],
                triggerText: settings.triggerText || aiChat.DEFAULT_TRIGGER,
                providerName: settings.providerName || aiChat.DEFAULT_PROVIDER || 'gemini',
                aiApiKey: settings.apiKey || settings.geminiApiKey || '',
                geminiApiKey: settings.apiKey || settings.geminiApiKey || '',
                customPrompt: isPremium ? settings.customPrompt || '' : '',
                canUseCustomPrompt: isPremium,
                modelName: settings.modelName || aiChat.DEFAULT_MODEL,
            };
        }
        case 'bump_disboard':
        case 'bump_ptaszunio': {
            const bottype = api === 'bump_disboard' ? 'disboard' : 'ptaszunio';
            const settings =
                (await db.queryOne(
                    'SELECT channelId, roleId, bumpMessage FROM bump_settings WHERE guildId = ? AND bottype = ? LIMIT 1',
                    [guildId, bottype],
                )) || {};
            return {
                channelId: settings.channelId || null,
                roleId: settings.roleId || null,
                message: settings.bumpMessage || null,
            };
        }
        case 'logs': {
            if (!isPremium) {
                throw new Error('PREMIUM_REQUIRED');
            }
            const guildStmt = db.prepare('SELECT logsChannel FROM guilds WHERE guildId = ?');
            const guildSettings = (await safeDbGet(guildStmt, [guildId])) || {};
            let logTypes = {};
            try {
                const logStmt = db.prepare('SELECT * FROM log_settings WHERE guildId = ?');
                const logSettings = await safeDbGet(logStmt, [guildId]);
                if (logSettings) {
                    const allColumns = [
                        'message_delete',
                        'message_edit',
                        'message_bulk_delete',
                        'member_join',
                        'member_leave',
                        'member_ban',
                        'member_unban',
                        'member_update',
                        'channel_create',
                        'channel_delete',
                        'channel_update',
                        'role_create',
                        'role_delete',
                        'role_update',
                        'guild_update',
                        'emoji_update',
                        'voice_join',
                        'voice_leave',
                        'voice_move',
                        'invites',
                    ];
                    allColumns.forEach((col) => {
                        logTypes[col] = logSettings[col] === 1;
                    });
                }
            } catch {
            }
            return { channelId: guildSettings.logsChannel || null, logTypes };
        }
        case 'autovoice': {
            const stmt = db.prepare('SELECT autoVoiceChannel, autoVoiceName FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { channelId: settings.autoVoiceChannel || null, name: settings.autoVoiceName || "{user}'s Room" };
        }
        case 'boost': {
            if (!isPremium) {
                throw new Error('PREMIUM_REQUIRED');
            }
            const stmt = db.prepare('SELECT boostChannel, boostMessage FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};
            return { channelId: settings.boostChannel || null, message: settings.boostMessage || null };
        }
        case 'voice_leaderboard': {
            let settings = {};
            try {
                const stmt = db.prepare('SELECT * FROM voice_leaderboard_settings WHERE guildId = ?');
                const row = await safeDbGet(stmt, [guildId]);
                if (row) {
                    settings = {
                        channelId: row.channel_id || null,
                        daily_role_id: row.daily_role_id || null,
                        daily_2nd_role_id: row.daily_2nd_role_id || null,
                        daily_3rd_role_id: row.daily_3rd_role_id || null,
                        weekly_role_id: row.weekly_role_id || null,
                        weekly_2nd_role_id: row.weekly_2nd_role_id || null,
                        weekly_3rd_role_id: row.weekly_3rd_role_id || null,
                        monthly_role_id: row.monthly_role_id || null,
                        monthly_2nd_role_id: row.monthly_2nd_role_id || null,
                        monthly_3rd_role_id: row.monthly_3rd_role_id || null,
                        yearly_role_id: row.yearly_role_id || null,
                        yearly_2nd_role_id: row.yearly_2nd_role_id || null,
                        yearly_3rd_role_id: row.yearly_3rd_role_id || null,
                        message: row.message_template || null,
                    };
                }
            } catch {
            }
            return settings;
        }
        case 'leaderboard': {
            let settings = {};
            try {
                const stmt = db.prepare('SELECT * FROM leaderboard_settings WHERE guildId = ?');
                const row = await safeDbGet(stmt, [guildId]);
                if (row) {
                    settings = {
                        channelId: row.channel_id || null,
                        daily_role_id: row.daily_role_id || null,
                        daily_2nd_role_id: row.daily_2nd_role_id || null,
                        daily_3rd_role_id: row.daily_3rd_role_id || null,
                        weekly_role_id: row.weekly_role_id || null,
                        weekly_2nd_role_id: row.weekly_2nd_role_id || null,
                        weekly_3rd_role_id: row.weekly_3rd_role_id || null,
                        monthly_role_id: row.monthly_role_id || null,
                        monthly_2nd_role_id: row.monthly_2nd_role_id || null,
                        monthly_3rd_role_id: row.monthly_3rd_role_id || null,
                        yearly_role_id: row.yearly_role_id || null,
                        yearly_2nd_role_id: row.yearly_2nd_role_id || null,
                        yearly_3rd_role_id: row.yearly_3rd_role_id || null,
                        message: row.message_template || null,
                    };
                }
            } catch {
            }
            return settings;
        }
        case 'levels': {
            let settings = null;
            let rewards = [];
            try {
                settings = await db.queryOne('SELECT * FROM guild_level_settings WHERE guildId = ?', [guildId]);
                rewards = await db.query(
                    'SELECT level, roleId FROM guild_level_roles WHERE guildId = ? ORDER BY level ASC',
                    [guildId],
                );
            } catch {
            }
            return {
                enabled: !!settings?.enabled,
                announce_channel_id: settings?.announce_channel_id || null,
                send_level_image: settings ? settings.message_mode !== 'text' : true,
                message_template:
                    settings?.message_template || '🎉 {user} awansował na poziom **{level}** na serwerze **{server}**!',
                image_background_url: settings?.image_background_url || null,
                image_overlay_color: settings?.image_overlay_color || '#000000',
                image_overlay_opacity: settings?.image_overlay_opacity ?? 45,
                image_text_color: settings?.image_text_color || '#ffffff',
                image_accent_color: settings?.image_accent_color || '#ffd166',
                image_progress_color: settings?.image_progress_color || '#4ade80',
                image_layout_json: settings?.image_layout_json || null,
                image_text_x: settings?.image_text_x ?? 180,
                image_text_y: settings?.image_text_y ?? 150,
                image_avatar_size: settings?.image_avatar_size ?? 112,
                image_title_size: settings?.image_title_size ?? 44,
                image_subtitle_size: settings?.image_subtitle_size ?? 28,
                roleRewardsJson: JSON.stringify(
                    (rewards || []).map((reward) => ({ level: reward.level, roleId: reward.roleId })),
                ),
            };
        }
        default:
            throw new Error('UNSUPPORTED');
    }
}

router.post(/^\/api\/dashboard\/(.+)\/settings\//, ensureApiAuthenticated, apiRateLimiter, async (req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = function (data) {
        if (data && data.success && req.method === 'POST') {
            const settingType = req.path.split('/settings/')[1]?.split('/')[0] || 'unknown';
            const guildId = extractGuildIdFromRequest(req);
            logSecurityEvent(
                req.user.id,
                guildId,
                `${settingType.toUpperCase()}_WRITE`,
                'SUCCESS',
                { ip: req.ip },
            ).catch((error) => console.error('[SECURITY_LOG] Error logging event:', error.message));
            logOwnerFacingSettingsAudit(req, settingType).catch((error) =>
                console.error('[OWNER_AUDIT] Error logging success change:', error.message),
            );
        }
        return originalJson(data);
    };

    const settingType = req.path.split('/settings/')[1]?.split('/')[0] || 'unknown';
    const guildId = extractGuildIdFromRequest(req);
    logSecurityEvent(req.user.id, guildId, `${settingType.toUpperCase()}_WRITE`, 'ATTEMPT', {
        ip: req.ip,
    }).catch((error) => console.error('[SECURITY_LOG] Error logging event:', error.message));

    next();
});

async function logSecurityEvent(userId, guildId, action, status, details = {}) {
    const safeGuildId = /^\d{17,20}$/.test(String(guildId || '').trim()) ? String(guildId) : 'unknown';
    const safeDetails = JSON.stringify(details || {});

    try {
        await db.execute(
            `
      INSERT INTO api_access_logs (userId, guildId, action, status, ipAddress, timestamp, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
            [userId, safeGuildId, action, status, details.ip || 'unknown', Date.now(), safeDetails],
        );
    } catch (e) {
        console.error('[SECURITY_LOG] Error logging event:', e.message);
    }
}

function getSettingsSectionLabel(settingTypeRaw) {
    const settingType = String(settingTypeRaw || '').toLowerCase();
    const labels = {
        welcome: 'Powitania',
        goodbye: 'Pożegnania',
        welcome_dm: 'Powitanie DM',
        moderation_permissions: 'Permisje moderacji',
        moderation_approval: 'Weryfikacja dwuetapowa',
        proposals: 'Propozycje',
        partnerships: 'Partnerstwa',
        autorole: 'Autorola',
        activity: 'Aktywność',
        sticky_messages: 'Przyczepione wiadomosci',
        logs: 'Logi',
        autovoice: 'Auto Voice',
        voice_leaderboard: 'Topka głosowa',
        leaderboard: 'Topka wiadomości',
        levels: 'Poziomy',
        boost: 'Boosty',
        verification: 'Weryfikacja',
        ai_chat: 'AI Chat',
        anti_raid: 'Anti-Raid',
        tickets: 'Tickety',
        bump_disboard: 'Przypomnienia Disboard',
        bump_ptaszunio: 'Przypomnienia Ptaszunio',
        customize_bot: 'Customizacja bota',
    };
    return labels[settingType] || settingTypeRaw || 'Ustawienia';
}

async function logOwnerFacingSettingsAudit(req, settingTypeRaw) {
    try {
        const guildId = extractGuildIdFromRequest(req);
        if (!/^\d{17,20}$/.test(guildId)) return;

        const sectionLabel = getSettingsSectionLabel(settingTypeRaw);
        const shortAction = `Zmieniono ustawienia sekcji: ${sectionLabel}`;
        const details = JSON.stringify({
            settingType: String(settingTypeRaw || ''),
            path: req.path,
        });

        await db.execute(
            `
      INSERT INTO security_audit (userId, eventType, action, guildId, ipAddress, status, severity, details)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
            [
                req.user?.id || 'unknown',
                'DASHBOARD_SETTINGS_CHANGE',
                shortAction,
                guildId,
                req.ip || 'unknown',
                'SUCCESS',
                'info',
                details,
            ],
        );
    } catch (error) {
        console.error('[OWNER_AUDIT] Error logging owner-facing settings audit:', error.message);
    }
}

function validateGuildId(guildId) {
    return /^\d{17,20}$/.test(guildId);
}

async function checkGuildManagePermission(userId, guildId, bot, ipAddress = 'unknown') {
    try {
        if (!validateGuildId(guildId)) {
            await logSecurityEvent(userId, guildId, 'INVALID_GUILD_ID', 'FAILED', {
                malformedId: guildId,
                ip: ipAddress,
            });
            throw new Error('Invalid guild ID format');
        }

        const hasPermission = await verifyRealTimePermissions(userId, guildId, bot);
        if (!hasPermission) {
            await logSecurityEvent(userId, guildId, 'PERMISSION_CHECK', 'DENIED', {
                reason: 'Insufficient permissions',
                ip: ipAddress,
            });
            throw new Error('Insufficient permissions');
        }
        return true;
    } catch (error) {
        throw error;
    }
}

async function checkGuildOwnerPermission(userId, guildId, bot, ipAddress = 'unknown') {
    if (!validateGuildId(guildId)) {
        await logSecurityEvent(userId, guildId, 'INVALID_GUILD_ID', 'FAILED', { malformedId: guildId, ip: ipAddress });
        throw new Error('Invalid guild ID format');
    }

    const guild = bot.guilds.cache.get(guildId);
    if (!guild) {
        throw new Error('Guild not found');
    }

    if (guild.ownerId !== userId) {
        await logSecurityEvent(userId, guildId, 'OWNER_ONLY_SETTING', 'DENIED', {
            feature: 'moderation_permissions',
            ip: ipAddress,
        });
        throw new Error('Tylko właściciel serwera może zmieniać te ustawienia');
    }

    return true;
}

async function hasGuildPremium(guildId) {
    const stmt = db.prepare(
        'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?) LIMIT 1',
    );
    const premiumRow = await safeDbGet(stmt, [guildId, Date.now()]);
    return !!premiumRow;
}

async function requirePremiumBetaAccess(req, res, next) {
    try {
        const { guildId } = req.params;

        if (!validateGuildId(guildId)) {
            return res.status(400).json({ success: false, error: 'Invalid guild ID format' });
        }

        const isPremium = await hasGuildPremium(guildId);
        if (!isPremium) {
            await logSecurityEvent(req.user?.id || 'unknown', guildId, 'BETA_ACCESS', 'DENIED', {
                feature: req.path,
                ip: req.ip,
            });
            return res.status(403).json({
                success: false,
                error: 'Ta funkcja jest dostępna we wczesnym dostępie Premium (Beta).',
            });
        }

        return next();
    } catch (error) {
        console.error('[BETA_ACCESS]', error);
        return res.status(500).json({ success: false, error: 'Błąd weryfikacji dostępu Beta' });
    }
}

function attachCSRFToken(req, res) {
    return null;
}

function checkBotPermissions(guild, requiredPerms = []) {
    if (!guild) {
        throw new Error('Guild not found');
    }

    const botMember = guild.members.me;
    if (!botMember) {
        throw new Error('Bot is not on this guild');
    }

    const missingPerms = requiredPerms.filter((perm) => !botMember.permissions.has(perm));
    if (missingPerms.length > 0) {
        throw new Error(`Bot missing permissions: ${missingPerms.join(', ')}`);
    }

    return true;
}

async function safeDbGet(stmt, params) {
    try {
        return (await stmt.get(...params)) || null;
    } catch (error) {
        console.error('[DB_ERROR]', error);
        return null;
    }
}

async function safeDbRun(stmt, params) {
    try {
        return await stmt.run(...params);
    } catch (error) {
        console.error('[DB_ERROR]', error);
        throw new Error('Database operation failed');
    }
}

async function ensureModerationPermissionsTable() {
    await db.execute(`
    CREATE TABLE IF NOT EXISTS guild_moderation_permissions (
      guildId VARCHAR(64) PRIMARY KEY,
      kick_role_ids TEXT,
      ban_role_ids TEXT,
      mute_role_ids TEXT,
      unban_role_ids TEXT,
      kick_role_limits_json LONGTEXT,
      ban_role_limits_json LONGTEXT,
      mute_role_limits_json LONGTEXT,
      unban_role_limits_json LONGTEXT,
      dashboard_access_role_ids TEXT,
      moderation_log_channel_id VARCHAR(64),
      settings_section_access_json LONGTEXT,
      createdAt BIGINT,
      updatedAt BIGINT
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    await db.ensureColumns('guild_moderation_permissions', [
        { name: 'kick_role_limits_json', definition: 'LONGTEXT NULL' },
        { name: 'ban_role_limits_json', definition: 'LONGTEXT NULL' },
        { name: 'mute_role_limits_json', definition: 'LONGTEXT NULL' },
        { name: 'unban_role_limits_json', definition: 'LONGTEXT NULL' },
        { name: 'dashboard_access_role_ids', definition: 'TEXT NULL' },
        { name: 'moderation_log_channel_id', definition: 'VARCHAR(64) NULL' },
        { name: 'settings_section_access_json', definition: 'LONGTEXT NULL' },
        { name: 'moderation_approval_config_json', definition: 'LONGTEXT NULL' },
    ]);
}

function normalizeSnowflakeList(raw, maxLength = 100) {
    const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const unique = [...new Set(arr.map((v) => String(v).trim()).filter((v) => /^\d{17,20}$/.test(v)))];
    return unique.slice(0, maxLength);
}

async function validateRoleIdsInGuild(guild, roleIds) {
    for (const roleId of roleIds) {
        if (!guild.roles.cache.has(roleId)) {
            throw new Error(`Nieprawidłowa rola: ${roleId}`);
        }
    }
}

function normalizeRoleLimits(raw) {
    const arr = Array.isArray(raw) ? raw : [];
    return arr
        .map((item) => ({
            roleId: String(item?.roleId || '').trim(),
            maxActions: Number.parseInt(item?.maxActions, 10),
            windowMinutes: Number.parseInt(item?.windowMinutes, 10),
        }))
        .filter(
            (item) =>
                /^\d{17,20}$/.test(item.roleId) &&
                Number.isFinite(item.maxActions) &&
                item.maxActions > 0 &&
                Number.isFinite(item.windowMinutes) &&
                item.windowMinutes > 0,
        )
        .slice(0, 100);
}

function normalizeSectionAccessMap(raw) {
    const input = raw && typeof raw === 'object' ? raw : {};
    const output = {
        overview: [],
        stats: [],
        members: [],
        settings: [],
    };

    const groupMap = {
        overview: 'overview',
        stats: 'stats',
        members: 'members',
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
    };

    for (const [rawSection, rawRoles] of Object.entries(input)) {
        const normalizedSection =
            groupMap[
                String(rawSection || '')
                    .trim()
                    .toLowerCase()
            ] || null;
        if (!normalizedSection) continue;
        output[normalizedSection].push(...normalizeSnowflakeList(rawRoles || []));
        output[normalizedSection] = [...new Set(output[normalizedSection])];
    }

    return output;
}

function normalizeApprovalConfig(raw) {
    const actions = ['kick', 'ban', 'mute', 'unban'];
    const result = {};
    for (const action of actions) {
        const item = raw && typeof raw === 'object' ? raw[action] : null;
        result[action] = {
            enabled: !!item?.enabled,
            approver_role_ids: normalizeSnowflakeList(item?.approver_role_ids || []),
        };
    }
    return result;
}

async function validateUserIdsInGuild(guild, userIds) {
    for (const userId of userIds) {
        const member = guild.members.cache.get(userId) || (await guild.members.fetch(userId).catch(() => null));
        if (!member) {
            throw new Error(`Użytkownik ${userId} nie jest na serwerze`);
        }
    }
}

router.get('/api/dashboard/:guildId/settings/moderation_permissions', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const bot = req.app.get('bot');

        await checkGuildOwnerPermission(req.user.id, guildId, bot, req.ip);
        await ensureModerationPermissionsTable();

        const row = await db.queryOne('SELECT * FROM guild_moderation_permissions WHERE guildId = ?', [guildId]);
        const parseList = (value) => {
            try {
                const parsed = value ? JSON.parse(value) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch {
                return [];
            }
        };

        return res.json({
            success: true,
            data: {
                kick_role_ids: parseList(row?.kick_role_ids),
                ban_role_ids: parseList(row?.ban_role_ids),
                mute_role_ids: parseList(row?.mute_role_ids),
                unban_role_ids: parseList(row?.unban_role_ids),
                kick_role_limits: parseList(row?.kick_role_limits_json),
                ban_role_limits: parseList(row?.ban_role_limits_json),
                mute_role_limits: parseList(row?.mute_role_limits_json),
                unban_role_limits: parseList(row?.unban_role_limits_json),
                dashboard_access_role_ids: parseList(row?.dashboard_access_role_ids),
                moderation_log_channel_id: row?.moderation_log_channel_id || null,
                settings_section_access: (() => {
                    try {
                        const parsed = row?.settings_section_access_json
                            ? JSON.parse(row.settings_section_access_json)
                            : {};
                        return normalizeSectionAccessMap(parsed && typeof parsed === 'object' ? parsed : {});
                    } catch {
                        return normalizeSectionAccessMap({});
                    }
                })(),
                moderation_approval_config: (() => {
                    try {
                        return row?.moderation_approval_config_json
                            ? JSON.parse(row.moderation_approval_config_json)
                            : {};
                    } catch {
                        return {};
                    }
                })(),
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/moderation_permissions', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);

        await checkGuildOwnerPermission(req.user.id, guildId, bot, req.ip);
        if (!guild) {
            return res.status(404).json({ success: false, error: 'Guild not found' });
        }

        await ensureModerationPermissionsTable();

        const payload = {
            kick_role_ids: normalizeSnowflakeList(req.body?.kick_role_ids),
            ban_role_ids: normalizeSnowflakeList(req.body?.ban_role_ids),
            mute_role_ids: normalizeSnowflakeList(req.body?.mute_role_ids),
            unban_role_ids: normalizeSnowflakeList(req.body?.unban_role_ids),
            kick_role_limits: normalizeRoleLimits(req.body?.kick_role_limits),
            ban_role_limits: normalizeRoleLimits(req.body?.ban_role_limits),
            mute_role_limits: normalizeRoleLimits(req.body?.mute_role_limits),
            unban_role_limits: normalizeRoleLimits(req.body?.unban_role_limits),
            dashboard_access_role_ids: normalizeSnowflakeList(req.body?.dashboard_access_role_ids),
            moderation_log_channel_id: /^\d{17,20}$/.test(String(req.body?.moderation_log_channel_id || '').trim())
                ? String(req.body.moderation_log_channel_id).trim()
                : null,
            settings_section_access: normalizeSectionAccessMap(req.body?.settings_section_access),
            moderation_approval_config: normalizeApprovalConfig(req.body?.moderation_approval_config),
        };

        if (payload.moderation_log_channel_id && !guild.channels.cache.has(payload.moderation_log_channel_id)) {
            return res.status(400).json({ success: false, error: 'Wybrany kanal logow moderacji nie istnieje.' });
        }

        await validateRoleIdsInGuild(guild, [
            ...payload.kick_role_ids,
            ...payload.ban_role_ids,
            ...payload.mute_role_ids,
            ...payload.unban_role_ids,
            ...payload.kick_role_limits.map((r) => r.roleId),
            ...payload.ban_role_limits.map((r) => r.roleId),
            ...payload.mute_role_limits.map((r) => r.roleId),
            ...payload.unban_role_limits.map((r) => r.roleId),
            ...payload.dashboard_access_role_ids,
            ...Object.values(payload.settings_section_access).flat(),
            ...Object.values(payload.moderation_approval_config).flatMap((c) => c.approver_role_ids || []),
        ]);

        const now = Date.now();
        await db.execute(
            `INSERT INTO guild_moderation_permissions (
          guildId, kick_role_ids, ban_role_ids, mute_role_ids, unban_role_ids,
          kick_role_limits_json, ban_role_limits_json, mute_role_limits_json, unban_role_limits_json,
          dashboard_access_role_ids, moderation_log_channel_id, settings_section_access_json, moderation_approval_config_json,
          createdAt, updatedAt
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
          kick_role_ids = VALUES(kick_role_ids),
          ban_role_ids = VALUES(ban_role_ids),
          mute_role_ids = VALUES(mute_role_ids),
          unban_role_ids = VALUES(unban_role_ids),
          kick_role_limits_json = VALUES(kick_role_limits_json),
          ban_role_limits_json = VALUES(ban_role_limits_json),
          mute_role_limits_json = VALUES(mute_role_limits_json),
          unban_role_limits_json = VALUES(unban_role_limits_json),
          dashboard_access_role_ids = VALUES(dashboard_access_role_ids),
          moderation_log_channel_id = VALUES(moderation_log_channel_id),
          settings_section_access_json = VALUES(settings_section_access_json),
          moderation_approval_config_json = VALUES(moderation_approval_config_json),
          updatedAt = VALUES(updatedAt)`,
            [
                guildId,
                JSON.stringify(payload.kick_role_ids),
                JSON.stringify(payload.ban_role_ids),
                JSON.stringify(payload.mute_role_ids),
                JSON.stringify(payload.unban_role_ids),
                JSON.stringify(payload.kick_role_limits),
                JSON.stringify(payload.ban_role_limits),
                JSON.stringify(payload.mute_role_limits),
                JSON.stringify(payload.unban_role_limits),
                JSON.stringify(payload.dashboard_access_role_ids),
                payload.moderation_log_channel_id,
                JSON.stringify(payload.settings_section_access),
                JSON.stringify(payload.moderation_approval_config),
                now,
                now,
            ],
        );

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/activity', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const guild = req.app.get('bot').guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const settings = await db.prepare('SELECT * FROM activity_channels WHERE guildId = ?').all(guildId);

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: settings && settings.length > 0 ? settings : { enabled: false },
        });
    } catch (error) {
        console.error('[API_ERROR]', error);
        return res.status(403).json({
            success: false,
            error: error.message || 'Permission denied',
        });
    }
});

router.post('/api/dashboard/:guildId/settings/activity', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId, activityType, activities, activitySettings } = req.body || {};
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ViewChannel]);

        const validTypes = ['counting', 'photo_channel', 'last_letter', 'daily_questions', 'this_or_that', 'kit_hit', 'person_below'];

        if (activities && typeof activities === 'object') {
            const normalized = {};
            const usedChannels = new Set();

            for (const type of validTypes) {
                const raw = activities[type];
                const value = raw ? String(raw).trim() : '';
                const channel = value ? guild.channels.cache.get(value) : null;
                if (value && !channel) {
                    return res.status(400).json({ success: false, error: `Nieprawidłowy kanał dla ${type}` });
                }
                if (value && (type === 'daily_questions' || type === 'this_or_that' || type === 'kit_hit' || type === 'person_below')) {
                    const isText = channel?.type === 0;
                    const isForum = channel?.type === 15;
                    if (!isText && !isForum) {
                        return res.status(400).json({ success: false, error: 'Ta aktywność wymaga kanału tekstowego lub forum' });
                    }
                }
                if (value) {
                    if (usedChannels.has(value)) {
                        return res.status(400).json({ success: false, error: 'Ten sam kanał nie może mieć kilku aktywności jednocześnie' });
                    }
                    usedChannels.add(value);
                    normalized[type] = value;
                } else {
                    normalized[type] = null;
                }
            }

            for (const type of validTypes) {
                await db.execute('DELETE FROM activity_channels WHERE guildId = ? AND activityType = ?', [guildId, type]);
                if (normalized[type]) {
                    const rawDays = Array.isArray(activitySettings?.[type]?.days)
                        ? activitySettings[type].days
                        : [];
                    const cleanDays = rawDays
                        .map((d) => parseInt(String(d), 10))
                        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
                    const settingsPayload =
                        type === 'daily_questions' || type === 'this_or_that' || type === 'kit_hit' || type === 'person_below'
                            ? JSON.stringify({
                                roleId:
                                    activitySettings?.[type]?.roleId &&
                                    /^\d{17,20}$/.test(String(activitySettings[type].roleId))
                                        ? String(activitySettings[type].roleId)
                                        : null,
                                days: cleanDays,
                            })
                            : '{}';
                    await db.execute(
                        `INSERT INTO activity_channels (channelId, guildId, activityType, settings, updatedAt)
                         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
                        [normalized[type], guildId, type, settingsPayload],
                    );
                }
            }

            return res.json({ success: true });
        }

        const legacyType = activityType ? String(activityType).trim() : '';
        if (!legacyType) {
            return res.status(400).json({ success: false, error: 'Brak typu aktywności' });
        }

        const isDisable = legacyType === 'disable';
        if (!isDisable && !validTypes.includes(legacyType)) {
            return res.status(400).json({ success: false, error: 'Invalid activity type' });
        }

        const normalizedChannelId = channelId ? String(channelId).trim() : '';
        const legacyChannel = normalizedChannelId ? guild.channels.cache.get(normalizedChannelId) : null;
        if (normalizedChannelId && !legacyChannel) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }
        if (normalizedChannelId && (legacyType === 'daily_questions' || legacyType === 'this_or_that' || legacyType === 'kit_hit' || legacyType === 'person_below')) {
            const isText = legacyChannel?.type === 0;
            const isForum = legacyChannel?.type === 15;
            if (!isText && !isForum) {
                return res.status(400).json({ success: false, error: 'Ta aktywność wymaga kanału tekstowego lub forum' });
            }
        }

        if (isDisable) {
            if (normalizedChannelId) {
                await db.execute('DELETE FROM activity_channels WHERE guildId = ? AND channelId = ?', [guildId, normalizedChannelId]);
            }
            return res.json({ success: true });
        }

        await db.execute('DELETE FROM activity_channels WHERE guildId = ? AND activityType = ?', [guildId, legacyType]);

        if (normalizedChannelId) {
            await db.execute(
                `INSERT INTO activity_channels (channelId, guildId, activityType, settings, updatedAt)
                 VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
                [normalizedChannelId, guildId, legacyType, '{}'],
            );
        }

        return res.json({ success: true });
    } catch (error) {
        console.error('[API_ERROR]', error);
        return res.status(403).json({
            success: false,
            error: error.message || 'Permission denied',
        });
    }
});

router.get(
    '/api/dashboard/:guildId/settings/sticky_messages',
    ensureAuthenticated,
    apiRateLimiter,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);
            await ensureStickyMessagesTable();

            const cfg = await getStickyMessageConfig(guildId);
            return res.json({
                success: true,
                data: {
                    enabled: !!cfg.enabled,
                    channelId: cfg.channelId || '',
                    messageContent: cfg.messageContent || '',
                    cooldownSeconds: cfg.cooldownSeconds || 20,
                },
            });
        } catch (error) {
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.post(
    '/api/dashboard/:guildId/settings/sticky_messages',
    ensureAuthenticated,
    apiRateLimiter,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);
            await ensureStickyMessagesTable();

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild, [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]);

            const enabled = !!req.body?.enabled;
            const channelIdRaw = String(req.body?.channelId || '').trim();
            const channelId = /^\d{17,20}$/.test(channelIdRaw) ? channelIdRaw : null;
            const messageContentProvided = Object.prototype.hasOwnProperty.call(req.body || {}, 'messageContent');
            const messageContent = messageContentProvided
                ? String(req.body?.messageContent || '')
                      .trim()
                      .slice(0, 1900)
                : null;
            const cooldownSeconds = Math.min(
                300,
                Math.max(5, Number.parseInt(req.body?.cooldownSeconds, 10) || 20),
            );

            const previous = await getStickyMessageConfig(guildId);
            const effectiveMessageContent = messageContentProvided ? messageContent : previous.messageContent || '';

            if (enabled) {
                if (!channelId) {
                    return res.status(400).json({ success: false, error: 'Wybierz kanal dla przyczepionej wiadomosci.' });
                }
                if (!effectiveMessageContent) {
                    return res.status(400).json({
                        success: false,
                        error: 'Najpierw ustaw tresc sticky w Edytorze Wizualnym CompV2.',
                    });
                }
                const channel = guild?.channels?.cache?.get(channelId);
                if (!channel || !channel.isTextBased?.()) {
                    return res.status(400).json({ success: false, error: 'Wybrany kanal nie istnieje lub nie jest tekstowy.' });
                }
            }

            await saveStickyMessageConfig(guildId, {
                enabled,
                channelId,
                messageContent: effectiveMessageContent,
                cooldownSeconds,
            });

            const mustResetState =
                !enabled ||
                previous.channelId !== channelId ||
                previous.messageContent !== effectiveMessageContent;
            if (mustResetState) {
                await updateStickyMessageState(guildId, {
                    lastStickyMessageId: null,
                    lastSentAt: 0,
                });
            }

            return res.json({ success: true });
        } catch (error) {
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.get('/api/dashboard/:guildId/settings/ai_chat', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]);

        const isPremium = await hasGuildPremium(guildId);
        const settings = await aiChat.getGuildAiChatSettings(guildId);

        return res.json({
            success: true,
            data: {
                enabled: !!settings.enabled,
                channelIds: Array.isArray(settings.channelIds) ? settings.channelIds : [],
                triggerText: settings.triggerText || aiChat.DEFAULT_TRIGGER,
                providerName: settings.providerName || aiChat.DEFAULT_PROVIDER || 'gemini',
                aiApiKey: settings.apiKey || settings.geminiApiKey || '',
                geminiApiKey: settings.apiKey || settings.geminiApiKey || '',
                customPrompt: isPremium ? settings.customPrompt || '' : '',
                canUseCustomPrompt: isPremium,
                modelName: settings.modelName || aiChat.DEFAULT_MODEL,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/ai_chat', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages]);

        const isPremium = await hasGuildPremium(guildId);

        const payload = {
            enabled: !!req.body?.enabled,
            triggerText: req.body?.triggerText,
            providerName: req.body?.providerName,
            apiKey: req.body?.aiApiKey || req.body?.geminiApiKey,
            customPrompt: req.body?.customPrompt,
            modelName: req.body?.modelName,
            channelIds: aiChat.normalizeChannelIds(req.body?.channelIds),
        };

        const rawKey = String(payload.apiKey || '').trim();
        if (/^AIza[0-9A-Za-z_\-]{10,}/.test(rawKey)) {
            payload.providerName = 'gemini';
        } else if (/^gsk[-_][A-Za-z0-9]/.test(rawKey)) {
            payload.providerName = 'groq';
        }

        if (payload.channelIds.length > 0) {
            for (const channelId of payload.channelIds) {
                if (!guild.channels.cache.has(channelId)) {
                    return res.status(400).json({ success: false, error: `Nieprawidlowy kanal: ${channelId}` });
                }
            }
        }

        const saved = await aiChat.saveGuildAiChatSettings(guildId, payload, { isPremium });

        return res.json({
            success: true,
            data: {
                enabled: saved.enabled,
                channelIds: saved.channelIds,
                triggerText: saved.triggerText,
                providerName: saved.providerName,
                aiApiKey: saved.apiKey || '',
                geminiApiKey: saved.apiKey || '',
                customPrompt: isPremium ? saved.customPrompt || '' : '',
                canUseCustomPrompt: isPremium,
                modelName: saved.modelName,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/ai_chat/test', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const apiKey = String(req.body?.aiApiKey || req.body?.geminiApiKey || '').trim();
        const providerName = String(req.body?.providerName || aiChat.DEFAULT_PROVIDER || 'gemini').trim().toLowerCase();
        const modelName = String(req.body?.modelName || aiChat.DEFAULT_MODEL || '').trim();
        if (!apiKey || apiKey.length < 10) {
            return res.status(400).json({ success: false, error: 'Podaj klucz API przed testem.' });
        }

        const reply = await aiChat.generateAiReply({
            apiKey,
            providerName,
            userText: 'Odpowiedz jednym zdaniem po polsku: Klucz API dziala poprawnie.',
            guildName: 'Test',
            username: 'Admin',
            customPrompt: null,
            triggerText: 'test',
            modelName: modelName || aiChat.DEFAULT_MODEL,
        });

        return res.json({ success: true, reply });
    } catch (error) {
        return res.status(400).json({ success: false, error: error.message || 'Blad testu klucza.' });
    }
});

router.get('/api/dashboard/:guildId/settings/welcome', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const stmt = db.prepare('SELECT welcomeChannel, welcomeMessage FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                channelId: settings.welcomeChannel || null,
                message: settings.welcomeMessage || null,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/welcome', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        const stmt = db.prepare('UPDATE guilds SET welcomeChannel = ? WHERE guildId = ?');
        await safeDbRun(stmt, [channelId || null, guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/goodbye', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const stmt = db.prepare('SELECT goodbyeChannel, goodbyeMessage FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                channelId: settings.goodbyeChannel || null,
                message: settings.goodbyeMessage || null,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/goodbye', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        const stmt = db.prepare('UPDATE guilds SET goodbyeChannel = ? WHERE guildId = ?');
        await safeDbRun(stmt, [channelId || null, guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/proposals', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const stmt = db.prepare('SELECT proposalChannel, proposalMessage FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                channelId: settings.proposalChannel || null,
                message: settings.proposalMessage || null,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

async function getBumpSettingsResponse(req, res, bottype) {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const settings =
            (await db.queryOne(
                'SELECT channelId, roleId, bumpMessage FROM bump_settings WHERE guildId = ? AND bottype = ? LIMIT 1',
                [guildId, bottype],
            )) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                channelId: settings.channelId || null,
                roleId: settings.roleId || null,
                message: settings.bumpMessage || null,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
}

router.get('/api/dashboard/:guildId/settings/bump_disboard', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    return getBumpSettingsResponse(req, res, 'disboard');
});

router.get('/api/dashboard/:guildId/settings/bump_ptaszunio', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    return getBumpSettingsResponse(req, res, 'ptaszunio');
});

async function saveBumpSettings(req, res, bottype) {
    try {
        const { guildId } = req.params;
        const { channelId, roleId } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
            ...(roleId ? [PermissionsBitField.Flags.ManageRoles] : []),
        ]);

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        if (roleId) {
            if (!guild.roles.cache.has(roleId)) {
                return res.status(400).json({ success: false, error: 'Invalid role' });
            }

            const role = guild.roles.cache.get(roleId);
            const botTopRole = guild.members.me.roles.highest;
            if (role.position >= botTopRole.position) {
                return res.status(400).json({ success: false, error: 'Bot cannot manage this role' });
            }
        }

        await db.execute(
            'INSERT INTO bump_settings (guildId, bottype) VALUES (?, ?) ON DUPLICATE KEY UPDATE guildId = VALUES(guildId)',
            [guildId, bottype],
        );

        await db.execute(
            'UPDATE bump_settings SET channelId = ?, roleId = ? WHERE guildId = ? AND bottype = ?',
            [channelId || null, roleId || null, guildId, bottype],
        );

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
}

router.post('/api/dashboard/:guildId/settings/bump_disboard', ensureAuthenticated, async (req, res) => {
    return saveBumpSettings(req, res, 'disboard');
});

router.post('/api/dashboard/:guildId/settings/bump_ptaszunio', ensureAuthenticated, async (req, res) => {
    return saveBumpSettings(req, res, 'ptaszunio');
});

router.post('/api/dashboard/:guildId/settings/proposals', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
            PermissionsBitField.Flags.ManageMessages,
        ]);

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        const stmt = db.prepare('UPDATE guilds SET proposalChannel = ? WHERE guildId = ?');
        await safeDbRun(stmt, [channelId || null, guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

function normalizeAutoroleIds(rawValue) {
    if (Array.isArray(rawValue)) {
        return [...new Set(rawValue.map((v) => String(v || '').trim()).filter(Boolean))];
    }

    const raw = String(rawValue || '').trim();
    if (!raw) return [];

    if (raw.startsWith('[')) {
        try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return [...new Set(parsed.map((v) => String(v || '').trim()).filter(Boolean))];
            }
        } catch {
            return [];
        }
    }

    if (raw.includes(',')) {
        return [...new Set(raw.split(',').map((v) => String(v || '').trim()).filter(Boolean))];
    }

    return [raw];
}

function encodeAutoroleIds(roleIds) {
    if (!Array.isArray(roleIds) || roleIds.length === 0) return null;
    return roleIds.length === 1 ? roleIds[0] : JSON.stringify(roleIds);
}

router.get('/api/dashboard/:guildId/settings/autorole', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ManageRoles]);

        const csrf = attachCSRFToken(req, res);

        const stmt = db.prepare('SELECT autoroleId FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};
        const roleIds = normalizeAutoroleIds(settings.autoroleId);

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                roleIds,
                roleId: roleIds[0] || null,
                enabled: roleIds.length > 0,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/autorole', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { roleId, roleIds } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ManageRoles]);

        const incomingRoleIds = normalizeAutoroleIds(Array.isArray(roleIds) ? roleIds : roleId);

        if (incomingRoleIds.length > 25) {
            return res.status(400).json({ success: false, error: 'Too many roles selected (max 25)' });
        }

        for (const selectedRoleId of incomingRoleIds) {
            if (!guild.roles.cache.has(selectedRoleId)) {
                return res.status(400).json({ success: false, error: 'Invalid role' });
            }

            const role = guild.roles.cache.get(selectedRoleId);
            const botTopRole = guild.members.me.roles.highest;
            if (role.position >= botTopRole.position) {
                return res.status(400).json({ success: false, error: 'Bot cannot manage this role' });
            }
        }

        const stmt = db.prepare('UPDATE guilds SET autoroleId = ? WHERE guildId = ?');
        await safeDbRun(stmt, [encodeAutoroleIds(incomingRoleIds), guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/partnerships', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const settings =
            (await db.queryOne(
                'SELECT partnerships_channel, partnerships_message, partnerships_role, partnerships_stats_voice_channel, partnerships_stats_voice_format FROM guilds WHERE guildId = ?',
                [guildId],
            )) || {};

        const responseData = {
            channelId: settings.partnerships_channel || null,
            message: settings.partnerships_message || null,
            roleId: settings.partnerships_role || null,
            statsVoiceChannelId: settings.partnerships_stats_voice_channel || null,
            statsVoiceFormat:
                settings.partnerships_stats_voice_format || '👥 Partnerstwa: {{total}} (dzisiaj: {{today}})',
        };

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: responseData,
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/partnerships', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId, roleId, statsVoiceChannelId, statsVoiceFormat } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
            ...(roleId ? [PermissionsBitField.Flags.ManageRoles] : []),
            ...(statsVoiceChannelId ? [PermissionsBitField.Flags.ManageChannels] : []),
        ]);

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        if (roleId && !guild.roles.cache.has(roleId)) {
            return res.status(400).json({ success: false, error: 'Invalid role' });
        }

        if (statsVoiceChannelId && !guild.channels.cache.has(statsVoiceChannelId)) {
            return res.status(400).json({ success: false, error: 'Invalid voice channel' });
        }

        if (statsVoiceChannelId) {
            const voiceChannel = guild.channels.cache.get(statsVoiceChannelId);
            if (voiceChannel.type !== 2) {
                return res.status(400).json({ success: false, error: 'Selected channel must be a voice channel' });
            }
        }

        if (roleId) {
            const role = guild.roles.cache.get(roleId);
            const botTopRole = guild.members.me.roles.highest;
            if (role.position >= botTopRole.position) {
                return res.status(400).json({ success: false, error: 'Bot cannot manage this role' });
            }
        }

        await db.execute(
            'UPDATE guilds SET partnerships_channel = ?, partnerships_role = ?, partnerships_stats_voice_channel = ?, partnerships_stats_voice_format = ? WHERE guildId = ?',
            [
                channelId || null,
                roleId || null,
                statsVoiceChannelId || null,
                statsVoiceFormat || '👥 Partnerstwa: {{total}} (dzisiaj: {{today}})',
                guildId,
            ],
        );

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/logs', ensureAuthenticated, requirePremiumBetaAccess, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const guildStmt = db.prepare('SELECT logsChannel FROM guilds WHERE guildId = ?');
        const guildSettings = (await safeDbGet(guildStmt, [guildId])) || {};

        let logTypes = {};
        try {
            const logStmt = db.prepare('SELECT * FROM log_settings WHERE guildId = ?');
            const logSettings = await safeDbGet(logStmt, [guildId]);
            if (logSettings) {
                const allColumns = [
                    'message_delete',
                    'message_edit',
                    'message_bulk_delete',
                    'member_join',
                    'member_leave',
                    'member_ban',
                    'member_unban',
                    'member_update',
                    'channel_create',
                    'channel_delete',
                    'channel_update',
                    'role_create',
                    'role_delete',
                    'role_update',
                    'guild_update',
                    'emoji_update',
                    'voice_join',
                    'voice_leave',
                    'voice_move',
                    'invites',
                ];
                allColumns.forEach((col) => {
                    logTypes[col] = logSettings[col] === 1;
                });
            }
        } catch (e) {
        }

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                channelId: guildSettings.logsChannel || null,
                logTypes,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post(
    '/api/dashboard/:guildId/settings/logs',
    ensureAuthenticated,
    requirePremiumBetaAccess,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            const { channelId, logTypes } = req.body;

            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages]);

            if (channelId && !guild.channels.cache.has(channelId)) {
                return res.status(400).json({ success: false, error: 'Invalid channel' });
            }

            const guildStmt = db.prepare('UPDATE guilds SET logsChannel = ? WHERE guildId = ?');
            await safeDbRun(guildStmt, [channelId || null, guildId]);

            if (logTypes && Object.keys(logTypes).length > 0) {
                try {
                    const cols = ['guildId', ...Object.keys(logTypes)];
                    const vals = [guildId, ...Object.keys(logTypes).map((key) => (logTypes[key] ? 1 : 0))];
                    const placeholders = cols.map(() => '?').join(', ');

                    const logStmt = db.prepare(`
          INSERT INTO log_settings (${cols.join(', ')})
          VALUES (${placeholders})
          ON DUPLICATE KEY UPDATE ${Object.keys(logTypes)
              .map((col) => `${col} = VALUES(${col})`)
              .join(', ')}
        `);
                    await safeDbRun(logStmt, vals);
                } catch (e) {
                    console.error('[LOGS_API] Błąd zapisywania ustawień logów:', e.message);
                }
            }

            return res.json({ success: true });
        } catch (error) {
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.get('/api/dashboard/:guildId/settings/verification', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ManageRoles]);

        const csrf = attachCSRFToken(req, res);

        let verificationSettings = null;
        try {
            const stmt = db.prepare('SELECT * FROM verification_settings WHERE guildId = ?');
            verificationSettings = await safeDbGet(stmt, [guildId]);
        } catch (e) {
        }

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: verificationSettings
                ? {
                      enabled: !!verificationSettings.enabled,
                      channelId: verificationSettings.channel_id || null,
                      roleId: verificationSettings.role_id || null,
                      removeRoleId: verificationSettings.remove_role_id || null,
                      method: verificationSettings.method || 'captcha',
                      messageId: verificationSettings.message_id || null,
                  }
                : {
                      enabled: false,
                      channelId: null,
                      roleId: null,
                      removeRoleId: null,
                      method: 'captcha',
                      messageId: null,
                  },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/verification', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId, roleId, removeRoleId, method, enabled } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ManageRoles]);

        const previousSettings =
            (await safeDbGet(db.prepare('SELECT * FROM verification_settings WHERE guildId = ?'), [guildId]).catch(() => null)) || null;

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        if (roleId && !guild.roles.cache.has(roleId)) {
            return res.status(400).json({ success: false, error: 'Invalid role' });
        }

        if (removeRoleId && !guild.roles.cache.has(removeRoleId)) {
            return res.status(400).json({ success: false, error: 'Invalid remove role' });
        }

        const validMethods = ['captcha', 'math', 'logic'];
        if (method && !validMethods.includes(method)) {
            return res.status(400).json({ success: false, error: 'Invalid verification method' });
        }

        const botTopRole = guild.members.me.roles.highest;
        if (roleId) {
            const role = guild.roles.cache.get(roleId);
            if (role.position >= botTopRole.position) {
                return res.status(400).json({ success: false, error: 'Bot cannot manage this role' });
            }
        }

        if (removeRoleId) {
            const removeRole = guild.roles.cache.get(removeRoleId);
            if (removeRole.position >= botTopRole.position) {
                return res.status(400).json({ success: false, error: 'Bot cannot manage remove role' });
            }
        }

        let messageId = previousSettings?.message_id || null;
        const normalizedEnabled = !!enabled;
        const normalizedMethod = method || 'captcha';
        const storedCompv2Message = String(previousSettings?.compv2_message || DEFAULT_VERIFICATION_COMPV2).trim();

        if (normalizedEnabled) {
            if (!channelId || !roleId) {
                return res.status(400).json({ success: false, error: 'Channel and role are required when verification is enabled' });
            }

            const channel = guild.channels.cache.get(channelId);
            const botPermissions = channel?.permissionsFor?.(guild.members.me);
            if (
                !channel?.isTextBased?.() ||
                !botPermissions?.has(PermissionsBitField.Flags.ViewChannel) ||
                !botPermissions?.has(PermissionsBitField.Flags.SendMessages) ||
                !botPermissions?.has(PermissionsBitField.Flags.EmbedLinks)
            ) {
                return res.status(400).json({ success: false, error: 'Bot cannot send verification message in this channel' });
            }

            messageId = await publishVerificationMessage({
                bot,
                guild,
                channel,
                method: normalizedMethod,
                compv2Message: storedCompv2Message,
                previousSettings,
            });
        } else {
            await deletePreviousVerificationMessage(bot, guild, previousSettings);
            messageId = null;
        }

        const stmt = db.prepare(`
            INSERT INTO verification_settings (guildId, enabled, channel_id, role_id, remove_role_id, method, compv2_message, message_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                enabled = VALUES(enabled),
                channel_id = VALUES(channel_id),
                role_id = VALUES(role_id),
                remove_role_id = VALUES(remove_role_id),
                method = VALUES(method),
                compv2_message = VALUES(compv2_message),
                message_id = VALUES(message_id)
        `);
        await safeDbRun(stmt, [
            guildId,
            normalizedEnabled ? 1 : 0,
            channelId || null,
            roleId || null,
            removeRoleId || null,
            normalizedMethod,
            storedCompv2Message,
            messageId,
        ]);

        return res.json({ success: true });
    } catch (error) {
        console.error('[VERIFICATION_API] save error:', error);
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/autovoice', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const stmt = db.prepare('SELECT autoVoiceChannel, autoVoiceName FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                channelId: settings.autoVoiceChannel || null,
                name: settings.autoVoiceName || "{user}'s Room",
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/autovoice', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { channelId, name } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ManageChannels]);

        if (channelId) {
            const channel = guild.channels.cache.get(channelId);
            if (!channel || channel.type !== 2) {
                return res.status(400).json({ success: false, error: 'Invalid voice channel' });
            }
        }

        if (name && (name.length < 1 || name.length > 32)) {
            return res.status(400).json({ success: false, error: 'Channel name must be 1-32 characters' });
        }

        const stmt = db.prepare('UPDATE guilds SET autoVoiceChannel = ?, autoVoiceName = ? WHERE guildId = ?');
        await safeDbRun(stmt, [channelId || null, name || null, guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get(
    '/api/dashboard/:guildId/settings/boost',
    ensureAuthenticated,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild);
            if (typeof db.ensureColumns === 'function') {
                await db.ensureColumns('anti_raid_config', [
                    { name: 'detect_mention_spam', definition: 'TINYINT(1) DEFAULT 1' },
                ]);
            }

            const csrf = attachCSRFToken(req, res);

            const stmt = db.prepare('SELECT boostChannel, boostMessage FROM guilds WHERE guildId = ?');
            const settings = (await safeDbGet(stmt, [guildId])) || {};

            return res.json({
                success: true,
                csrfToken: csrf || null,
                data: {
                    channelId: settings.boostChannel || null,
                    message: settings.boostMessage || null,
                },
            });
        } catch (error) {
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.post(
    '/api/dashboard/:guildId/settings/boost',
    ensureAuthenticated,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            const { channelId } = req.body;

            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.EmbedLinks]);

            if (channelId && !guild.channels.cache.has(channelId)) {
                return res.status(400).json({ success: false, error: 'Invalid channel' });
            }

            const stmt = db.prepare('UPDATE guilds SET boostChannel = ? WHERE guildId = ?');
            await safeDbRun(stmt, [channelId || null, guildId]);

            return res.json({ success: true });
        } catch (error) {
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.get('/api/dashboard/:guildId/settings/voice_leaderboard', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        let settings = {};
        try {
            const stmt = db.prepare('SELECT * FROM voice_leaderboard_settings WHERE guildId = ?');
            const row = await safeDbGet(stmt, [guildId]);
            if (row) {
                settings = {
                    channelId: row.channel_id || null,
                    daily_role_id: row.daily_role_id || null,
                    daily_2nd_role_id: row.daily_2nd_role_id || null,
                    daily_3rd_role_id: row.daily_3rd_role_id || null,
                    weekly_role_id: row.weekly_role_id || null,
                    weekly_2nd_role_id: row.weekly_2nd_role_id || null,
                    weekly_3rd_role_id: row.weekly_3rd_role_id || null,
                    monthly_role_id: row.monthly_role_id || null,
                    monthly_2nd_role_id: row.monthly_2nd_role_id || null,
                    monthly_3rd_role_id: row.monthly_3rd_role_id || null,
                    yearly_role_id: row.yearly_role_id || null,
                    yearly_2nd_role_id: row.yearly_2nd_role_id || null,
                    yearly_3rd_role_id: row.yearly_3rd_role_id || null,
                    message: row.message_template || null,
                };
            }
        } catch (e) {
        }

        return res.json({ success: true, csrfToken: csrf || null, data: settings });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/leaderboard', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        let settings = {};
        try {
            const stmt = db.prepare('SELECT * FROM leaderboard_settings WHERE guildId = ?');
            const row = await safeDbGet(stmt, [guildId]);
            if (row) {
                settings = {
                    channelId: row.channel_id || null,
                    daily_role_id: row.daily_role_id || null,
                    daily_2nd_role_id: row.daily_2nd_role_id || null,
                    daily_3rd_role_id: row.daily_3rd_role_id || null,
                    weekly_role_id: row.weekly_role_id || null,
                    weekly_2nd_role_id: row.weekly_2nd_role_id || null,
                    weekly_3rd_role_id: row.weekly_3rd_role_id || null,
                    monthly_role_id: row.monthly_role_id || null,
                    monthly_2nd_role_id: row.monthly_2nd_role_id || null,
                    monthly_3rd_role_id: row.monthly_3rd_role_id || null,
                    yearly_role_id: row.yearly_role_id || null,
                    yearly_2nd_role_id: row.yearly_2nd_role_id || null,
                    yearly_3rd_role_id: row.yearly_3rd_role_id || null,
                    message: row.message_template || null,
                };
            }
        } catch (e) {
        }

        return res.json({ success: true, csrfToken: csrf || null, data: settings });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/leaderboard', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const body = req.body || {};

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages]);

        const channelId = body.channelId || null;

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        const roleKeys = [
            'daily_role_id',
            'daily_2nd_role_id',
            'daily_3rd_role_id',
            'weekly_role_id',
            'weekly_2nd_role_id',
            'weekly_3rd_role_id',
            'monthly_role_id',
            'monthly_2nd_role_id',
            'monthly_3rd_role_id',
            'yearly_role_id',
            'yearly_2nd_role_id',
            'yearly_3rd_role_id',
        ];

        for (const rk of roleKeys) {
            const rid = body[rk];
            if (rid) {
                if (!guild.roles.cache.has(rid))
                    return res.status(400).json({ success: false, error: `Invalid role: ${rk}` });
                const role = guild.roles.cache.get(rid);
                const botTopRole = guild.members.me.roles.highest;
                if (role.position >= botTopRole.position)
                    return res.status(400).json({ success: false, error: `Bot cannot manage role: ${role.name}` });
            }
        }

        try {
            const enabled = channelId ? 1 : 0;
            const cols = [
                'guildId',
                'channel_id',
                'enabled',
                'daily_role_id',
                'daily_2nd_role_id',
                'daily_3rd_role_id',
                'weekly_role_id',
                'weekly_2nd_role_id',
                'weekly_3rd_role_id',
                'monthly_role_id',
                'monthly_2nd_role_id',
                'monthly_3rd_role_id',
                'yearly_role_id',
                'yearly_2nd_role_id',
                'yearly_3rd_role_id',
            ];
            const updateCols = cols
                .filter((c) => c !== 'guildId')
                .map((c) => `${c} = VALUES(${c})`)
                .join(', ');
            const stmt = db.prepare(
                `INSERT INTO leaderboard_settings (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')}) ON DUPLICATE KEY UPDATE ${updateCols}`,
            );
            const vals = [
                guildId,
                channelId || null,
                enabled,
                body.daily_role_id || null,
                body.daily_2nd_role_id || null,
                body.daily_3rd_role_id || null,
                body.weekly_role_id || null,
                body.weekly_2nd_role_id || null,
                body.weekly_3rd_role_id || null,
                body.monthly_role_id || null,
                body.monthly_2nd_role_id || null,
                body.monthly_3rd_role_id || null,
                body.yearly_role_id || null,
                body.yearly_2nd_role_id || null,
                body.yearly_3rd_role_id || null,
            ];
            await safeDbRun(stmt, vals);
        } catch (e) {
            console.error('[LEADERBOARD_API] DB error:', e.message);
        }

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/voice_leaderboard', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const body = req.body || {};

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages]);

        const channelId = body.channelId || null;

        if (channelId && !guild.channels.cache.has(channelId)) {
            return res.status(400).json({ success: false, error: 'Invalid channel' });
        }

        const roleKeys = [
            'daily_role_id',
            'daily_2nd_role_id',
            'daily_3rd_role_id',
            'weekly_role_id',
            'weekly_2nd_role_id',
            'weekly_3rd_role_id',
            'monthly_role_id',
            'monthly_2nd_role_id',
            'monthly_3rd_role_id',
            'yearly_role_id',
            'yearly_2nd_role_id',
            'yearly_3rd_role_id',
        ];

        for (const rk of roleKeys) {
            const rid = body[rk];
            if (rid) {
                if (!guild.roles.cache.has(rid))
                    return res.status(400).json({ success: false, error: `Invalid role: ${rk}` });
                const role = guild.roles.cache.get(rid);
                const botTopRole = guild.members.me.roles.highest;
                if (role.position >= botTopRole.position)
                    return res.status(400).json({ success: false, error: `Bot cannot manage role: ${role.name}` });
            }
        }

        try {
            const enabled = channelId ? 1 : 0;
            const cols = [
                'guildId',
                'channel_id',
                'enabled',
                'daily_role_id',
                'daily_2nd_role_id',
                'daily_3rd_role_id',
                'weekly_role_id',
                'weekly_2nd_role_id',
                'weekly_3rd_role_id',
                'monthly_role_id',
                'monthly_2nd_role_id',
                'monthly_3rd_role_id',
                'yearly_role_id',
                'yearly_2nd_role_id',
                'yearly_3rd_role_id',
            ];
            const placeholders = cols.map(() => '?').join(', ');
            const updateCols = cols
                .filter((c) => c !== 'guildId')
                .map((c) => `${c} = VALUES(${c})`)
                .join(', ');
            const stmt = db.prepare(
                `INSERT INTO voice_leaderboard_settings (${cols.join(',')}) VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updateCols}`,
            );
            const vals = [
                guildId,
                channelId || null,
                enabled,
                body.daily_role_id || null,
                body.daily_2nd_role_id || null,
                body.daily_3rd_role_id || null,
                body.weekly_role_id || null,
                body.weekly_2nd_role_id || null,
                body.weekly_3rd_role_id || null,
                body.monthly_role_id || null,
                body.monthly_2nd_role_id || null,
                body.monthly_3rd_role_id || null,
                body.yearly_role_id || null,
                body.yearly_2nd_role_id || null,
                body.yearly_3rd_role_id || null,
            ];
            await safeDbRun(stmt, vals);
        } catch (e) {
            console.error('[VOICE_LEADERBOARD_API] DB error:', e.message);
        }

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/levels', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        let settings = null;
        let rewards = [];

        try {
            settings = await db.queryOne('SELECT * FROM guild_level_settings WHERE guildId = ?', [guildId]);
            rewards = await db.query(
                'SELECT level, roleId FROM guild_level_roles WHERE guildId = ? ORDER BY level ASC',
                [guildId],
            );
        } catch (e) {
            console.error('[LEVELS_API] Read error:', e.message);
        }

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                enabled: !!settings?.enabled,
                announce_channel_id: settings?.announce_channel_id || null,
                send_level_image: settings ? settings.message_mode !== 'text' : true,
                message_template:
                    settings?.message_template || '🎉 {user} awansował na poziom **{level}** na serwerze **{server}**!',
                image_background_url: settings?.image_background_url || null,
                image_overlay_color: settings?.image_overlay_color || '#000000',
                image_overlay_opacity: settings?.image_overlay_opacity ?? 45,
                image_text_color: settings?.image_text_color || '#ffffff',
                image_accent_color: settings?.image_accent_color || '#ffd166',
                image_progress_color: settings?.image_progress_color || '#4ade80',
                image_layout_json: settings?.image_layout_json || null,
                image_text_x: settings?.image_text_x ?? 180,
                image_text_y: settings?.image_text_y ?? 150,
                image_avatar_size: settings?.image_avatar_size ?? 112,
                image_title_size: settings?.image_title_size ?? 44,
                image_subtitle_size: settings?.image_subtitle_size ?? 28,
                roleRewardsJson: JSON.stringify(
                    (rewards || []).map((reward) => ({ level: reward.level, roleId: reward.roleId })),
                ),
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/levels', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const body = req.body || {};

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ManageRoles]);

        const enabled = !!body.enabled;
        const announceChannelId = body.announce_channel_id || null;
        const sendLevelImage = body.send_level_image !== false;
        const messageMode = sendLevelImage ? 'image' : 'text';
        const xpMin = 15;
        const xpMax = 30;
        const cooldownSeconds = 60;

        if (announceChannelId && !guild.channels.cache.has(announceChannelId)) {
            return res.status(400).json({ success: false, error: 'Nieprawidłowy kanał ogłoszeń level-up.' });
        }

        if (announceChannelId) {
            const channel = guild.channels.cache.get(announceChannelId);
            const botPerms = channel?.permissionsFor(guild.members.me);
            if (!botPerms?.has(PermissionsBitField.Flags.SendMessages)) {
                return res
                    .status(400)
                    .json({ success: false, error: 'Bot nie może pisać na wybranym kanale level-up.' });
            }
        }

        let roleRewards = [];
        try {
            roleRewards = body.roleRewardsJson ? JSON.parse(body.roleRewardsJson) : [];
            if (!Array.isArray(roleRewards)) roleRewards = [];
        } catch {
            return res.status(400).json({ success: false, error: 'Nieprawidłowy format nagród rang.' });
        }

        const uniqueLevels = new Set();
        const uniqueRoles = new Set();
        const cleanRewards = [];

        for (const item of roleRewards) {
            const level = Number.parseInt(item?.level, 10);
            const roleId = item?.roleId;

            if (!Number.isFinite(level) || level < 1 || level > 500) {
                return res.status(400).json({ success: false, error: 'Poziomy rang muszą być w zakresie 1-500.' });
            }

            if (!roleId || !guild.roles.cache.has(roleId)) {
                return res.status(400).json({ success: false, error: 'Jedna z rang levelowych nie istnieje.' });
            }

            const role = guild.roles.cache.get(roleId);
            const botTopRole = guild.members.me.roles.highest;
            if (role.position >= botTopRole.position) {
                return res.status(400).json({ success: false, error: `Bot nie może nadać roli: ${role.name}` });
            }

            if (uniqueLevels.has(level)) {
                return res.status(400).json({ success: false, error: 'Każdy poziom może mieć tylko jedną rangę.' });
            }

            if (uniqueRoles.has(roleId)) {
                return res
                    .status(400)
                    .json({ success: false, error: 'Ta sama rola nie może być przypisana do kilku poziomów.' });
            }

            uniqueLevels.add(level);
            uniqueRoles.add(roleId);
            cleanRewards.push({ level, roleId });
        }

        cleanRewards.sort((a, b) => a.level - b.level);

        const safeOverlayColor = /^#[0-9a-fA-F]{6}$/.test(String(body.image_overlay_color || ''))
            ? body.image_overlay_color
            : '#000000';
        const safeTextColor = /^#[0-9a-fA-F]{6}$/.test(String(body.image_text_color || ''))
            ? body.image_text_color
            : '#ffffff';
        const safeAccentColor = /^#[0-9a-fA-F]{6}$/.test(String(body.image_accent_color || ''))
            ? body.image_accent_color
            : '#ffd166';
        const safeProgressColor = /^#[0-9a-fA-F]{6}$/.test(String(body.image_progress_color || ''))
            ? body.image_progress_color
            : '#4ade80';

        let imageLayoutJson = null;
        if (typeof body.image_layout_json === 'string' && body.image_layout_json.trim().length > 0) {
            try {
                const parsed = JSON.parse(body.image_layout_json);
                const sanitize = (num, min, max, fallback) => {
                    const val = Number.parseInt(num, 10);
                    if (!Number.isFinite(val)) return fallback;
                    return Math.max(min, Math.min(max, val));
                };

                const normalized = {
                    avatar: {
                        x: sanitize(parsed?.avatar?.x, 0, 960, 56),
                        y: sanitize(parsed?.avatar?.y, 0, 360, 122),
                        size: sanitize(parsed?.avatar?.size, 24, 240, 112),
                    },
                    badge: {
                        x: sanitize(parsed?.badge?.x, 0, 960, 210),
                        y: sanitize(parsed?.badge?.y, 0, 360, 118),
                        size: sanitize(parsed?.badge?.size, 12, 80, 28),
                    },
                    name: {
                        x: sanitize(parsed?.name?.x, 0, 960, 210),
                        y: sanitize(parsed?.name?.y, 0, 360, 168),
                        size: sanitize(parsed?.name?.size, 18, 96, 44),
                    },
                    level: {
                        x: sanitize(parsed?.level?.x, 0, 960, 210),
                        y: sanitize(parsed?.level?.y, 0, 360, 214),
                        size: sanitize(parsed?.level?.size, 12, 72, 28),
                    },
                    progress: {
                        x: sanitize(parsed?.progress?.x, 0, 960, 210),
                        y: sanitize(parsed?.progress?.y, 0, 360, 242),
                        width: sanitize(parsed?.progress?.width, 80, 560, 300),
                        height: sanitize(parsed?.progress?.height, 8, 60, 20),
                        radius: sanitize(parsed?.progress?.radius, 0, 40, 10),
                    },
                };

                imageLayoutJson = JSON.stringify(normalized);
            } catch {
                imageLayoutJson = null;
            }
        }

        const imageOverlayOpacity = Math.max(0, Math.min(100, Number.parseInt(body.image_overlay_opacity, 10) || 45));
        const imageTextX = Math.max(0, Math.min(860, Number.parseInt(body.image_text_x, 10) || 180));
        const imageTextY = Math.max(70, Math.min(330, Number.parseInt(body.image_text_y, 10) || 150));
        const imageAvatarSize = Math.max(48, Math.min(220, Number.parseInt(body.image_avatar_size, 10) || 112));
        const imageTitleSize = Math.max(18, Math.min(80, Number.parseInt(body.image_title_size, 10) || 44));
        const imageSubtitleSize = Math.max(12, Math.min(54, Number.parseInt(body.image_subtitle_size, 10) || 28));

        const messageTemplate =
            typeof body.message_template === 'string' && body.message_template.trim().length
                ? body.message_template.trim().slice(0, 1500)
                : '🎉 {user} awansował na poziom **{level}** na serwerze **{server}**!';

        await db.execute(
            `INSERT INTO guild_level_settings (
        guildId, enabled, xp_min, xp_max, cooldown_seconds,
        announce_enabled, announce_channel_id, message_mode, message_template,
        image_background_url, image_overlay_color, image_overlay_opacity,
        image_text_color, image_accent_color,
        image_progress_color,
        image_layout_json,
        image_text_x, image_text_y, image_avatar_size, image_title_size, image_subtitle_size
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        enabled = VALUES(enabled),
        xp_min = VALUES(xp_min),
        xp_max = VALUES(xp_max),
        cooldown_seconds = VALUES(cooldown_seconds),
        announce_enabled = VALUES(announce_enabled),
        announce_channel_id = VALUES(announce_channel_id),
        message_mode = VALUES(message_mode),
        message_template = VALUES(message_template),
        image_background_url = VALUES(image_background_url),
        image_overlay_color = VALUES(image_overlay_color),
        image_overlay_opacity = VALUES(image_overlay_opacity),
        image_text_color = VALUES(image_text_color),
        image_accent_color = VALUES(image_accent_color),
        image_progress_color = VALUES(image_progress_color),
        image_layout_json = VALUES(image_layout_json),
        image_text_x = VALUES(image_text_x),
        image_text_y = VALUES(image_text_y),
        image_avatar_size = VALUES(image_avatar_size),
        image_title_size = VALUES(image_title_size),
        image_subtitle_size = VALUES(image_subtitle_size),
        updated_at = NOW()`,
            [
                guildId,
                enabled ? 1 : 0,
                Math.min(xpMin, xpMax),
                Math.max(xpMin, xpMax),
                cooldownSeconds,
                announceChannelId ? 1 : 0,
                announceChannelId,
                messageMode,
                messageTemplate,
                body.image_background_url || null,
                safeOverlayColor,
                imageOverlayOpacity,
                safeTextColor,
                safeAccentColor,
                safeProgressColor,
                imageLayoutJson,
                imageTextX,
                imageTextY,
                imageAvatarSize,
                imageTitleSize,
                imageSubtitleSize,
            ],
        );

        await db.execute('DELETE FROM guild_level_roles WHERE guildId = ?', [guildId]);
        for (const reward of cleanRewards) {
            await db.execute('INSERT INTO guild_level_roles (guildId, level, roleId) VALUES (?, ?, ?)', [
                guildId,
                reward.level,
                reward.roleId,
            ]);
        }

        invalidateLevelingCache(guildId);

        return res.json({ success: true });
    } catch (error) {
        console.error('[LEVELS_API]', error);
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get(
    '/api/dashboard/:guildId/settings/anti-raid',
    ensureAuthenticated,
    apiRateLimiter,
    requirePremiumBetaAccess,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild);

            const stmt = db.prepare('SELECT * FROM anti_raid_config WHERE guildId = ?');
            let config = await safeDbGet(stmt, [guildId]);

            if (!config) {
                const createStmt = db.prepare(`
        INSERT INTO anti_raid_config (
          guildId, enabled, thresholds_config, whitelisted_users, 
          whitelisted_roles, exempt_channels, action_type
        ) VALUES (?, 0, ?, '[]', '[]', '[]', 'notify')
      `);
                await safeDbRun(createStmt, [guildId, JSON.stringify(getDefaultThresholds())]);
                config = await safeDbGet(stmt, [guildId]);
            }

            let thresholds = getDefaultThresholds();
            if (
                config.thresholds_config &&
                typeof config.thresholds_config === 'string' &&
                config.thresholds_config.trim()
            ) {
                try {
                    thresholds = JSON.parse(config.thresholds_config);
                } catch (e) {
                    console.error('[ANTI_RAID_API] Invalid thresholds JSON:', e);
                }
            }

            let whitelistedUsers = [];
            if (config.whitelisted_users) {
                if (Array.isArray(config.whitelisted_users)) {
                    whitelistedUsers = config.whitelisted_users;
                } else if (typeof config.whitelisted_users === 'string' && config.whitelisted_users.trim()) {
                    try {
                        whitelistedUsers = JSON.parse(config.whitelisted_users);
                    } catch (e) {
                        console.error('[ANTI_RAID_API] Invalid whitelisted_users JSON:', e);
                    }
                }
            }

            let whitelistedRoles = [];
            if (config.whitelisted_roles) {
                if (Array.isArray(config.whitelisted_roles)) {
                    whitelistedRoles = config.whitelisted_roles;
                } else if (typeof config.whitelisted_roles === 'string' && config.whitelisted_roles.trim()) {
                    try {
                        whitelistedRoles = JSON.parse(config.whitelisted_roles);
                    } catch (e) {
                        console.error('[ANTI_RAID_API] Invalid whitelisted_roles JSON:', e);
                    }
                }
            }

            let exemptChannels = [];
            if (config.exempt_channels) {
                if (Array.isArray(config.exempt_channels)) {
                    exemptChannels = config.exempt_channels;
                } else if (typeof config.exempt_channels === 'string' && config.exempt_channels.trim()) {
                    try {
                        exemptChannels = JSON.parse(config.exempt_channels);
                    } catch (e) {
                        console.error('[ANTI_RAID_API] Invalid exempt_channels JSON:', e);
                    }
                }
            }

            const textChannels = guild.channels.cache
                .filter((c) => c.type === 0)
                .map((c) => ({ id: c.id, name: c.name }))
                .sort((a, b) => a.name.localeCompare(b.name));

            const roles = guild.roles.cache
                .filter((r) => !r.managed && r.id !== guild.id)
                .sort((a, b) => b.position - a.position)
                .map((r) => ({ id: r.id, name: r.name }));

            const members = await guild.members.fetch().catch(() => new Map());
            const membersList = Array.from(members.values())
                .filter((m) => !m.user.bot)
                .slice(0, 100)
                .map((m) => ({ id: m.id, name: m.user.username, tag: m.user.tag }));

            const totalIncidentsStmt = db.prepare(
                'SELECT COUNT(*) as count FROM anti_raid_incidents WHERE guildId = ?',
            );
            const totalIncidents = await safeDbGet(totalIncidentsStmt, [guildId]);

            const weekAgo = new Date();
            weekAgo.setDate(weekAgo.getDate() - 7);
            const weekIncidentsStmt = db.prepare(
                'SELECT COUNT(*) as count FROM anti_raid_incidents WHERE guildId = ? AND detected_at >= ?',
            );
            const weekIncidents = await safeDbGet(weekIncidentsStmt, [guildId, weekAgo.toISOString()]);

            const lastIncidentStmt = db.prepare(
                'SELECT detected_at FROM anti_raid_incidents WHERE guildId = ? ORDER BY detected_at DESC LIMIT 1',
            );
            const lastIncident = await safeDbGet(lastIncidentStmt, [guildId]);

            return res.json({
                success: true,
                data: {
                    enabled: config.enabled,
                    detections: {
                        member_joins: config.detect_member_joins,
                        channel_creates: config.detect_channel_creates,
                        channel_deletes: config.detect_channel_deletes,
                        role_creates: config.detect_role_creates,
                        role_deletes: config.detect_role_deletes,
                        mass_bans: config.detect_mass_bans,
                        mass_kicks: config.detect_mass_kicks,
                        bulk_deletes: config.detect_bulk_deletes,
                        mention_spam: config.detect_mention_spam,
                        channel_updates: config.detect_channel_updates,
                        guild_updates: config.detect_guild_updates,
                    },
                    actions: {
                        type: config.action_type,
                        kick_after_threshold: config.action_kick_after_threshold,
                        ban_after_threshold: config.action_ban_after_threshold,
                        remove_roles: config.action_remove_roles,
                    },
                    thresholds,
                    whitelisted_users: whitelistedUsers,
                    whitelisted_roles: whitelistedRoles,
                    exempt_channels: exemptChannels,
                    logs_channel_id: config.logs_channel_id,
                    notify_owner: config.notify_owner,
                    notify_admins: config.notify_admins,
                    stats: {
                        total_incidents: totalIncidents?.count || 0,
                        incidents_this_week: weekIncidents?.count || 0,
                        last_incident_at: lastIncident?.detected_at || null,
                    },
                    availableChannels: textChannels,
                    availableRoles: roles,
                    availableMembers: membersList,
                },
            });
        } catch (error) {
            console.error('[ANTI_RAID_API]', error);
            return res.status(403).json({ success: false, error: error.message || 'Permission denied' });
        }
    },
);

router.post(
    '/api/dashboard/:guildId/settings/anti-raid',
    ensureAuthenticated,
    apiRateLimiter,
    requirePremiumBetaAccess,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            const body = req.body;

            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild);
            if (typeof db.ensureColumns === 'function') {
                await db.ensureColumns('anti_raid_config', [
                    { name: 'detect_mention_spam', definition: 'TINYINT(1) DEFAULT 1' },
                ]);
            }

            const thresholds = body.thresholds || getDefaultThresholds();
            if (!validateThresholds(thresholds)) {
                return res.status(400).json({ success: false, error: 'Invalid thresholds format' });
            }

            const whitelistedUsers = Array.isArray(body.whitelisted_users) ? body.whitelisted_users : [];
            const whitelistedRoles = Array.isArray(body.whitelisted_roles) ? body.whitelisted_roles : [];
            const exemptChannels = Array.isArray(body.exempt_channels) ? body.exempt_channels : [];

            for (const chId of exemptChannels) {
                if (!guild.channels.cache.has(chId)) {
                    return res.status(400).json({ success: false, error: `Channel ${chId} not found` });
                }
            }

            for (const roleId of whitelistedRoles) {
                if (!guild.roles.cache.has(roleId)) {
                    return res.status(400).json({ success: false, error: `Role ${roleId} not found` });
                }
            }

            if (body.logs_channel_id && !guild.channels.cache.has(body.logs_channel_id)) {
                return res.status(400).json({ success: false, error: 'Invalid logs channel' });
            }

            const updateStmt = db.prepare(`
      UPDATE anti_raid_config SET
        enabled = ?,
        detect_member_joins = ?,
        detect_channel_creates = ?,
        detect_channel_deletes = ?,
        detect_role_creates = ?,
        detect_role_deletes = ?,
        detect_mass_bans = ?,
        detect_mass_kicks = ?,
        detect_bulk_deletes = ?,
        detect_mention_spam = ?,
        detect_channel_updates = ?,
        detect_guild_updates = ?,
        action_type = ?,
        action_kick_after_threshold = ?,
        action_ban_after_threshold = ?,
        action_remove_roles = ?,
        thresholds_config = ?,
        whitelisted_users = ?,
        whitelisted_roles = ?,
        exempt_channels = ?,
        logs_channel_id = ?,
        notify_owner = ?,
        notify_admins = ?,
        updated_by = ?,
        updated_at = NOW()
      WHERE guildId = ?
    `);

            await safeDbRun(updateStmt, [
                body.enabled ? 1 : 0,
                body.detections?.member_joins ? 1 : 0,
                body.detections?.channel_creates ? 1 : 0,
                body.detections?.channel_deletes ? 1 : 0,
                body.detections?.role_creates ? 1 : 0,
                body.detections?.role_deletes ? 1 : 0,
                body.detections?.mass_bans ? 1 : 0,
                body.detections?.mass_kicks ? 1 : 0,
                body.detections?.bulk_deletes ? 1 : 0,
                body.detections?.mention_spam ? 1 : 0,
                body.detections?.channel_updates ? 1 : 0,
                body.detections?.guild_updates ? 1 : 0,
                body.actions?.type || 'notify',
                body.actions?.kick_after_threshold ? 1 : 0,
                body.actions?.ban_after_threshold ? 1 : 0,
                body.actions?.remove_roles ? 1 : 0,
                JSON.stringify(thresholds),
                JSON.stringify(whitelistedUsers),
                JSON.stringify(whitelistedRoles),
                JSON.stringify(exemptChannels),
                body.logs_channel_id || null,
                body.notify_owner ? 1 : 0,
                body.notify_admins ? 1 : 0,
                req.user.id,
                guildId,
            ]);

            antiRaidConfig.invalidateCache(guildId);

            await logAuditEvent(guildId, req.user.id, 'ANTI_RAID_CONFIG_UPDATE', {
                enabled: body.enabled,
                detections_updated: true,
            });

            return res.json({ success: true });
        } catch (error) {
            console.error('[ANTI_RAID_API]', error);
            return res.status(403).json({ success: false, error: error.message || 'Permission denied' });
        }
    },
);

router.get(
    '/api/dashboard/:guildId/anti-raid/incidents',
    ensureAuthenticated,
    apiRateLimiter,
    requirePremiumBetaAccess,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

            const stmt = db.prepare(`
      SELECT * FROM anti_raid_incidents 
      WHERE guildId = ? 
      ORDER BY detected_at DESC 
      LIMIT 50
    `);
            const incidents = (await stmt.all(guildId)) || [];

            return res.json({ success: true, data: incidents });
        } catch (error) {
            console.error('[ANTI_RAID_INCIDENTS_API]', error);
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.post(
    '/api/dashboard/:guildId/anti-raid/whitelist/add',
    ensureAuthenticated,
    apiRateLimiter,
    requirePremiumBetaAccess,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            const { user_id, role_id, reason_code } = req.body;

            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

            if (!user_id && !role_id) {
                return res.status(400).json({ success: false, error: 'User ID or Role ID required' });
            }

            const stmt = db.prepare(`
      INSERT INTO anti_raid_whitelist (guildId, user_id, role_id, reason_code, added_by, permanent, created_at)
      VALUES (?, ?, ?, ?, ?, 1, NOW())
      ON DUPLICATE KEY UPDATE reason_code = VALUES(reason_code)
    `);

            await safeDbRun(stmt, [guildId, user_id || null, role_id || null, reason_code || 'admin', req.user.id]);

            return res.json({ success: true });
        } catch (error) {
            console.error('[WHITELIST_API]', error);
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.post(
    '/api/dashboard/:guildId/anti-raid/whitelist/remove',
    ensureAuthenticated,
    apiRateLimiter,
    requirePremiumBetaAccess,
    async (req, res) => {
        try {
            const { guildId } = req.params;
            const { id } = req.body;

            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

            const stmt = db.prepare('DELETE FROM anti_raid_whitelist WHERE guildId = ? AND id = ?');
            await safeDbRun(stmt, [guildId, id]);

            return res.json({ success: true });
        } catch (error) {
            console.error('[WHITELIST_REMOVE_API]', error);
            return res.status(403).json({ success: false, error: error.message });
        }
    },
);

router.get('/api/dashboard/:guildId/settings/welcome_dm', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);

        const stmt = db.prepare('SELECT welcome_dm_enabled FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                welcome_dm_enabled: settings.welcome_dm_enabled !== 0,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/welcome_dm', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { welcome_dm_enabled } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const stmt = db.prepare('UPDATE guilds SET welcome_dm_enabled = ? WHERE guildId = ?');
        await safeDbRun(stmt, [welcome_dm_enabled ? 1 : 0, guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/auto_link_download', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const csrf = attachCSRFToken(req, res);
        const stmt = db.prepare('SELECT auto_link_download_enabled FROM guilds WHERE guildId = ?');
        const settings = (await safeDbGet(stmt, [guildId])) || {};

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                auto_link_download_enabled: settings.auto_link_download_enabled === 1,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/auto_link_download', ensureAuthenticated, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { auto_link_download_enabled } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const stmt = db.prepare('UPDATE guilds SET auto_link_download_enabled = ? WHERE guildId = ?');
        await safeDbRun(stmt, [auto_link_download_enabled ? 1 : 0, guildId]);

        return res.json({ success: true });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/compv2/validate', ensureAuthenticated, compv2RateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { content } = req.body;

        if (!content || typeof content !== 'string') {
            return res.json({ success: true, valid: true, errors: [] });
        }

        try {
            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            createCompV2OnSyntax(content, getCompv2MockReplacements(guild));
            return res.json({ success: true, valid: true, errors: [] });
        } catch (error) {
            if (error instanceof CompV2SyntaxError) {
                return res.json({
                    success: true,
                    valid: false,
                    errors: [
                        {
                            line: error.line,
                            message: error.rawMessage,
                            fullMessage: error.message,
                        },
                    ],
                });
            }
            throw error;
        }
    } catch (error) {
        console.error('[COMPV2_VALIDATE_API]', error);
        return res.json({
            success: true,
            valid: false,
            errors: [
                {
                    line: 0,
                    message: error.message || 'Nieznany błąd parsera',
                },
            ],
        });
    }
});

router.post('/api/dashboard/:guildId/compv2/preview', ensureAuthenticated, compv2RateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { content, settingType } = req.body;

        if (!content || typeof content !== 'string') {
            return res.json({
                success: true,
                preview: '<div style="color: #666; font-style: italic;">Zacznij pisać aby zobaczyć podgląd...</div>',
            });
        }

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);

        if (!guild) {
            return res.status(400).json({ success: false, error: 'Guild not found' });
        }

        const mockUser = {
            id: req.user.id,
            username: req.user.username || 'User',
            displayName: req.user.username || 'User',
            displayAvatarURL: () => req.user.avatarURL || 'https://cdn.discordapp.com/embed/avatars/0.png',
        };
        const mockAvatarUrl = mockUser.displayAvatarURL();
        const mockAvatarUrlStatic = mockAvatarUrl;
        const mockServerIconUrl = guild.iconURL?.({ size: 1024 }) || '';

                let preview = `<div class="discord-message">
    <img class="discord-avatar" src="${mockUser.displayAvatarURL()}" alt="avatar" />
    <div class="discord-message-body">
        <div>
            <span class="discord-username">${mockUser.username}</span>
            <span class="discord-timestamp">${new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
        <div class="discord-content">`;

        const replaceVariables = (text) => {
            return text
                .replace(/{{empty}}/gi, '')
                .replace(
                    /{{user}}/gi,
                    `<span style="color: #5865f2; background: rgba(88,101,242,0.15); padding: 0 2px; border-radius: 3px;">@${mockUser.username}</span>`,
                )
                .replace(/{{user\.name}}/gi, `<span style="color: #f0b232;">${mockUser.username}</span>`)
                .replace(/{{user\.tag}}/gi, `<span style="color: #f0b232;">${mockUser.username}#0001</span>`)
                .replace(/{{user\.display_name}}/gi, `<span style="color: #f0b232;">${mockUser.displayName}</span>`)
                .replace(/{{user\.avatar}}/gi, mockAvatarUrl)
                .replace(/{{user\.avatar:static}}/gi, mockAvatarUrlStatic)
                .replace(/{{member\.avatar}}/gi, mockAvatarUrl)
                .replace(/{{member\.avatar:static}}/gi, mockAvatarUrlStatic)
                .replace(
                    /{{member}}/gi,
                    `<span style="color: #5865f2; background: rgba(88,101,242,0.15); padding: 0 2px; border-radius: 3px;">@${mockUser.username}</span>`,
                )
                .replace(/{{member\.name}}/gi, `<span style="color: #f0b232;">${mockUser.displayName}</span>`)
                .replace(/{{channel}}/gi, '<span style="color: #5865f2;">#general</span>')
                .replace(/{{server}}/gi, `<strong>${guild.name}</strong>`)
                .replace(/{{server\.icon}}/gi, mockServerIconUrl)
                .replace(/{{current_members}}/gi, `<span style="color: #3ba55c;">${guild.memberCount}</span>`)
                .replace(/{{timestamp}}/gi, '<span style="color: #949ba4;">właśnie teraz</span>')
                .replace(/{{time}}/gi, '<span style="color: #f0b232;">2h</span>')
                .replace(/{{cmd}}/gi, '<span style="color: #5865f2;">/bump</span>')
                .replace(/{{bot}}/gi, '<span style="color: #5865f2;">@Disboard</span>')
                .replace(/{{role}}/gi, '<span style="color: #5865f2;">@everyone</span>')
                .replace(/{{content}}/gi, '<em style="color: #b9bbbe;">Przykładowa treść propozycji...</em>')
                .replace(
                    /{{invite}}/gi,
                    '<a href="#" style="color: #00aff4; text-decoration: none;">discord.gg/example</a>',
                )
                .replace(/{{partner}}/gi, '<span style="color: #00aff4;">discord.gg/partner-serwer</span>')
                .replace(/{{user\.partnerships}}/gi, '<span style="color: #3ba55c;">7</span>')
                .replace(/{{server\.partnerships}}/gi, '<span style="color: #3ba55c;">124</span>')
                .replace(/{{date}}/gi, `<span style="color: #949ba4;">${new Date().toLocaleDateString('pl-PL')}</span>`)
                .replace(/{{total_time}}/gi, '<span style="color: #3ba55c;">1234 godziny</span>')
                .replace(/{{total_messages}}/gi, '<span style="color: #3ba55c;">5678 wiadomości</span>')
                .replace(
                    /{{leaderboard}}/gi,
                    '<div style="margin-top: 8px;">🥇 <strong>User1</strong> - 100 pkt<br>🥈 <strong>User2</strong> - 80 pkt<br>🥉 <strong>User3</strong> - 60 pkt</div>',
                )
                .replace(/{{boost_level}}/gi, '<span style="color: #f47fff;">Poziom 3</span>')
                .replace(/{{boost_count}}/gi, '<span style="color: #f47fff;">15 boostów</span>');
        };

        const replaceUrlVariables = (text) => {
            return String(text || '')
                .replace(/{{user\.avatar}}/gi, mockAvatarUrl)
                .replace(/{{user\.avatar:static}}/gi, mockAvatarUrlStatic)
                .replace(/{{member\.avatar}}/gi, mockAvatarUrl)
                .replace(/{{member\.avatar:static}}/gi, mockAvatarUrlStatic)
                .replace(/{{server\.icon}}/gi, mockServerIconUrl || '')
                .replace(/{{empty}}/gi, '');
        };

        const formatDiscordQuotes = (text) => {
            const lines = String(text || '').split('\n');
            const chunks = [];
            let quoteBuffer = [];

            const flushQuotes = () => {
                if (!quoteBuffer.length) return;
                chunks.push(`<div class="discord-quote">${quoteBuffer.join('<br>')}</div>`);
                quoteBuffer = [];
            };

            for (const rawLine of lines) {
                const quoteMatch = rawLine.match(/^\s*>\s?(.*)$/);
                if (quoteMatch) {
                    quoteBuffer.push(quoteMatch[1] || '&nbsp;');
                    continue;
                }

                flushQuotes();
                chunks.push(rawLine);
            }

            flushQuotes();
            return chunks.join('\n');
        };

        const parseMarkdown = (text) => {
            return (
                formatDiscordQuotes(text)
                    .replace(/^### (.+)$/gm, '<div style="font-size: 14px; font-weight: 600; margin: 8px 0;">$1</div>')
                    .replace(/^## (.+)$/gm, '<div style="font-size: 16px; font-weight: 600; margin: 8px 0;">$1</div>')
                    .replace(/^# (.+)$/gm, '<div style="font-size: 18px; font-weight: 700; margin: 10px 0;">$1</div>')
                    .replace(/^-# (.+)$/gm, '<div style="font-size: 11px; color: #949ba4; margin: 4px 0;">$1</div>')
                    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
                    .replace(/__(.+?)__/g, '<u>$1</u>')
                    .replace(/\*(.+?)\*/g, '<em>$1</em>')
                    .replace(/~~(.+?)~~/g, '<s>$1</s>')
                    .replace(
                        /`(.+?)`/g,
                        '<code style="background: #1e1f22; padding: 2px 4px; border-radius: 3px; font-family: \'Consolas\', monospace; font-size: 13px;">$1</code>',
                    )
            );
        };

        const parseButton = (btnStr) => {
            try {
                const linkMatch = btnStr.match(/::button<([^,]+),\s*([^,]+)(?:,\s*([^>]+))?>/);
                if (linkMatch) {
                    const link = replaceUrlVariables(linkMatch[1].trim());
                    let label = replaceVariables(linkMatch[2].trim());
                    const emoji = linkMatch[3] ? linkMatch[3].trim() : '';

                    if (link.startsWith('::')) {
                        return `<button class=\"discord-button\" disabled aria-disabled=\"true\">${emoji ? emoji + ' ' : ''}${label}</button>`;
                    }

                    return `<a href=\"${link}\" target=\"_blank\" class=\"discord-button\">${emoji ? emoji + ' ' : ''}${label}</a>`;
                }

                const funcMatch = btnStr.match(/::button<([^,]+),\s*([^,]+),\s*([^,]+)(?:,\s*([^>]+))?>/);
                if (funcMatch) {
                    const type = funcMatch[2].trim();
                    let label = replaceVariables(funcMatch[3].trim());
                    const emoji = funcMatch[4] ? funcMatch[4].trim() : '';

                    const colors = {
                        primary: '#5865f2',
                        blue: '#5865f2',
                        secondary: '#4e5058',
                        grey: '#4e5058',
                        gray: '#4e5058',
                        success: '#3ba55c',
                        green: '#3ba55c',
                        danger: '#ed4245',
                        red: '#ed4245',
                    };
                    const bgColor = colors[type] || colors.primary;

                    return `<button class=\"discord-button\" style=\"background: ${bgColor};\" disabled aria-disabled=\"true\">${emoji ? emoji + ' ' : ''}${label}</button>`;
                }

                return '';
            } catch (err) {
                console.error('[PARSE_BUTTON_ERROR]', btnStr, err.message);
                return '';
            }
        };

        let processed = content;
        let containerColor = null;
        let isContainer = false;

        try {
            const containerMatch = processed.match(/::container<(#[0-9a-fA-F]{6})>\s*\[([\s\S]*)\]/i);
            if (containerMatch) {
                containerColor = containerMatch[1];
                processed = containerMatch[2];
            } else {
                processed = processed.replace(/::container\s*/gi, '');
            }
            isContainer = content.includes('::container');

            const renderSection = (accessoryRaw, sectionContent) => {
                let parsedContent = replaceVariables(sectionContent);
                parsedContent = parseMarkdown(parsedContent);
                parsedContent = parsedContent.replace(/\n/g, '<br>');

                let accessoryHtml = '';
                const accessory = (accessoryRaw || '').trim();

                if (accessory.startsWith('::thumbnail<')) {
                    const thumbMatch = accessory.match(/::thumbnail<([^,]+)(?:,[^>]*)?>/i);
                    if (thumbMatch) {
                        const thumbnailUrl = replaceUrlVariables(thumbMatch[1].trim());
                        accessoryHtml = `<img src="${thumbnailUrl}" style="width: 80px; height: 80px; border-radius: 8px; margin-left: 12px; object-fit: cover; flex-shrink: 0;" onerror="this.style.display='none'">`;
                    }
                } else if (accessory.startsWith('::button<')) {
                    accessoryHtml = `<div style="margin-left: 12px;">${parseButton(accessory)}</div>`;
                } else if (accessory) {
                    const shorthandLabel = replaceVariables(accessory.replace(/\s*\n\s*/g, ' ').trim());
                    accessoryHtml = `<button style="display: inline-block; background: #5865f2; color: white; padding: 8px 16px; border-radius: 4px; border: none; font-weight: 500; cursor: not-allowed; opacity: 0.7; margin-left: 12px;">${shorthandLabel}</button>`;
                }

                return `<div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; background: #2f3136; padding: 12px; border-radius: 4px; margin: 8px 0;"><div style="flex: 1; min-width: 0;">${parsedContent}</div>${accessoryHtml}</div>`;
            };

            const sectionNestedRegex =
                /::section<\s*((?:::button<[^>]+>)|(?:::thumbnail<[^>]+>))\s*>\s*\[([\s\S]*?)\]/gi;
            processed = processed.replace(sectionNestedRegex, (match, accessory, sectionContent) => {
                return renderSection(accessory, sectionContent);
            });

            const sectionFallbackRegex = /::section<\s*([\s\S]*?)\s*>\s*\[([\s\S]*?)\]/gi;
            processed = processed.replace(sectionFallbackRegex, (match, accessory, sectionContent) => {
                return renderSection(accessory, sectionContent);
            });

            const actionRowRegex = /::(actionrow|actionbar)<([^>]+)>/gi;
            processed = processed.replace(actionRowRegex, (match, type, buttons) => {
                const buttonList = buttons.split(/,\s*(?=::button)/);
                const buttonHtml = buttonList
                    .map((btn) => parseButton(btn.trim()))
                    .filter((b) => b)
                    .join(' ');
                return `<div style="display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0;">${buttonHtml}</div>`;
            });

            const embedRegex = /::embed<(#[0-9a-fA-F]{6})?(?:,\s*(true|false|1|0))?>\s*\[([\s\S]*?)\]/gi;
            processed = processed.replace(embedRegex, (match, color, spoiler, embedContent) => {
                const embedColor = color || '#5865f2';
                const hasSpoiler = spoiler && (spoiler === 'true' || spoiler === '1');
                let parsedEmbed = replaceVariables(embedContent);
                parsedEmbed = parseMarkdown(parsedEmbed);
                parsedEmbed = parsedEmbed.replace(/\n/g, '<br>');
                const embedHtml = `<div style="border-left: 4px solid ${embedColor}; background: #2f3136; padding: 12px 16px; border-radius: 4px; margin: 8px 0;">${parsedEmbed}</div>`;
                if (hasSpoiler) {
                    return `<details style="cursor: pointer; margin: 8px 0;"><summary style="color: #949ba4; font-size: 12px; margin-bottom: 8px; user-select: none;">⚠️ Spoiler - kliknij aby zobaczyć</summary>${embedHtml}</details>`;
                }
                return embedHtml;
            });

            processed = processed.replace(/::separator<([^,>]*)?(?:,\s*([^>]+))?>/gi, (match, divider, spacing) => {
                const hasDivider = !divider || divider === 'true' || divider === '1';
                const normalizedSpacing = String(spacing || 'small').trim().toLowerCase();
                const space = normalizedSpacing === 'large' ? 24 : 8;
                if (hasDivider) {
                    return `<hr class="divider-3gKybi" style="margin:${space}px 0;" />`;
                } else {
                    return `<div style="height:${space}px;"></div>`;
                }
            });

            processed = processed.replace(/::thumbnail<([^,]+)(?:,[^>]*)?>(?!\s*\])/gi, (match, url) => {
                const thumbnailUrl = replaceUrlVariables(url.trim());
                return `<div style="margin: 12px 0;"><img src="${thumbnailUrl}" style="width: 80px; height: 80px; border-radius: 8px; object-fit: cover;" onerror="this.style.display='none'"></div>`;
            });

            processed = processed.replace(/::gallery<:<([^>]+)>>/gi, (match, content) => {
                const firstComma = content.indexOf(',');
                let url = firstComma !== -1 ? content.substring(0, firstComma).trim() : content.trim();
                url = replaceUrlVariables(url);

                url = url.replace(/[&,\s]+$/g, '').trim();

                return `<div style="margin: 12px 0;"><img src="${url}" style="max-width: 400px; max-height: 300px; border-radius: 8px; object-fit: contain;" onerror="this.src='https://via.placeholder.com/400x200?text=Obrazek+nie+zaladowal+sie'; this.alt='Błąd ładowania'"></div>`;
            });

            processed = processed.replace(/::gallery<([^:][^>]+)>/gi, (match, urls) => {
                const urlList = urls
                    .split(',')
                    .map((u) => replaceUrlVariables(u.trim()))
                    .filter((u) => u && u.startsWith('http'));
                if (urlList.length === 0) return '';
                const images = urlList
                    .slice(0, 10)
                    .map(
                        (url) =>
                            `<img src="${url}" style="width: ${urlList.length === 1 ? '400px' : '200px'}; height: 150px; object-fit: cover; border-radius: 8px; margin: 4px;" onerror="this.src='https://via.placeholder.com/200x150?text=Obrazek'">`,
                    )
                    .join('');
                return `<div style="display: flex; flex-wrap: wrap; gap: 4px; margin: 12px 0;">${images}</div>`;
            });

            processed = processed.replace(/::image<([^>]+)>/gi, (match, url) => {
                const imageUrl = replaceUrlVariables(url.trim());
                return `<div style="margin: 12px 0;"><img src="${imageUrl}" style="max-width: 400px; max-height: 300px; border-radius: 8px;" onerror="this.src='https://via.placeholder.com/400x200?text=Obrazek'"></div>`;
            });

            processed = processed.replace(/::button<([^|<,]+)\|([^>]+)>/gi, (match, label, url) => {
                const cleanLabel = replaceVariables(label.trim());
                const buttonUrl = replaceUrlVariables(url.trim());
                return `<div style="margin: 12px 0;">${parseButton(`::button<${buttonUrl}, ${cleanLabel}>`)}</div>`;
            });
            processed = processed.replace(/::button<([^>]+)>(?!\s*,|\s*\])/gi, (match, args) => {
                if (!args.includes('::')) {
                    return `<div style="margin: 12px 0;">${parseButton(match)}</div>`;
                }
                return match;
            });

                        processed = replaceVariables(processed);
                        processed = parseMarkdown(processed);
                        processed = processed.replace(
                            /<a?:([a-zA-Z0-9_]+):(\d{17,20})>/g,
                            (match, name, id) => {
                                const isAnimated = match.startsWith('<a:');
                                const ext = isAnimated ? 'gif' : 'png';
                                return `<img src="https://cdn.discordapp.com/emojis/${id}.${ext}" alt=":${name}:" style="height: 24px; vertical-align: middle; display: inline-block;" />`;
                            }
                        );
        } catch (parseErr) {
            console.error('[COMPV2_PARSE_ERROR]', parseErr.message);
            return res.json({ success: false, error: `Błąd parsowania: ${parseErr.message}` });
        }

        if (isContainer) {
            const bgColor = containerColor || '#2f3136';
            preview += `<div class="discord-embed" style="background: ${bgColor};">${processed}</div>`;
        } else {
            preview += processed;
        }
        preview += '</div></div>';

        return res.json({ success: true, preview });
    } catch (error) {
        console.error('[COMPV2_PREVIEW_API]', error.message, error.stack);
        return res.json({ success: false, error: `Parser error: ${error.message}` });
    }
});

router.post('/api/dashboard/:guildId/compv2/save', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { components: rawComponents, content: rawContent, settingType } = req.body;

        const content =
            typeof rawContent === 'string' && rawContent.trim()
                ? rawContent
                : Array.isArray(rawComponents) && rawComponents.length > 0
                    ? JSON.stringify(rawComponents)
                    : null;

        if (!content) {
            return res.status(400).json({ success: false, error: 'Dodaj chociaż jeden blok.' });
        }

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        const settingTypes = {
            welcome: { dbColumn: 'welcomeMessage', table: 'guilds' },
            goodbye: { dbColumn: 'goodbyeMessage', table: 'guilds' },
            bump_disboard: { dbColumn: 'bumpMessage', table: 'bump_settings', whereClause: 'bottype = "disboard"' },
            bump_ptaszunio: { dbColumn: 'bumpMessage', table: 'bump_settings', whereClause: 'bottype = "ptaszunio"' },
            proposals: { dbColumn: 'proposalMessage', table: 'guilds' },
            partnerships: { dbColumn: 'partnerships_message', table: 'guilds' },
            voice_leaderboard: { dbColumn: 'message_template', table: 'voice_leaderboard_settings' },
            leaderboard: { dbColumn: 'message_template', table: 'leaderboard_settings' },
            boost: { dbColumn: 'boostMessage', table: 'guilds' },
            verification: { dbColumn: 'compv2_message', table: 'verification_settings' },
            sticky_messages: { dbColumn: 'messageContent', table: 'guild_sticky_messages' },
        };

        const config = settingTypes[settingType];
        if (
            !config &&
            !String(settingType || '').startsWith('ticket_') &&
            !String(settingType || '').startsWith('ticket_panel_')
        ) {
            return res.status(400).json({ success: false, error: 'Invalid setting type' });
        }

        if (String(settingType || '').startsWith('ticket_') || String(settingType || '').startsWith('ticket_panel_')) {
            const isPanelMessage = String(settingType || '').startsWith('ticket_panel_');
            const ticketId = String(settingType).slice(isPanelMessage ? 'ticket_panel_'.length : 'ticket_'.length);
            if (!TICKET_FRIENDLY_ID_RE.test(ticketId)) {
                return res.status(400).json({ success: false, error: 'Invalid ticket id' });
            }

            const tid = `${guildId}-${ticketId}`;
            const exists = await db.queryOne('SELECT tid FROM tickets WHERE tid = ?', [tid]);
            if (!exists) {
                return res.status(404).json({ success: false, error: 'Ticket panel not found' });
            }

            const stmt = db.prepare(`UPDATE tickets SET ${isPanelMessage ? 'panelmessage' : 'startmessage'} = ? WHERE tid = ?`);
            await safeDbRun(stmt, [content || null, tid]);
            return res.json({ success: true });
        }

        if (settingType === 'sticky_messages') {
            await ensureStickyMessagesTable();
            await db.execute(
                `INSERT INTO guild_sticky_messages (guildId, messageContent, createdAt, updatedAt)
                 VALUES (?, ?, ?, ?)
                 ON DUPLICATE KEY UPDATE messageContent = VALUES(messageContent), updatedAt = VALUES(updatedAt)`,
                [guildId, content || null, Date.now(), Date.now()],
            );
            return res.json({ success: true });
        }

        if (settingType === 'verification') {
            const previousSettings =
                (await safeDbGet(db.prepare('SELECT * FROM verification_settings WHERE guildId = ?'), [guildId]).catch(() => null)) || null;

            await db.execute(
                `INSERT INTO verification_settings (guildId, compv2_message)
                 VALUES (?, ?)
                 ON DUPLICATE KEY UPDATE compv2_message = VALUES(compv2_message)`,
                [guildId, content || null],
            );

            if (previousSettings?.enabled && previousSettings?.channel_id && previousSettings?.role_id) {
                const channel = guild.channels.cache.get(previousSettings.channel_id);
                if (channel?.isTextBased?.()) {
                    const messageId = await publishVerificationMessage({
                        bot,
                        guild,
                        channel,
                        method: previousSettings.method || 'captcha',
                        compv2Message: content,
                        previousSettings,
                    });

                    await db.execute(
                        `UPDATE verification_settings
                         SET message_id = ?, compv2_message = ?
                         WHERE guildId = ?`,
                        [messageId, content || null, guildId],
                    );
                }
            }

            return res.json({ success: true });
        }

        let query = `UPDATE ${config.table} SET ${config.dbColumn} = ? WHERE guildId = ?`;
        let params = [content || null, guildId];

        if (config.whereClause) {
            query += ` AND ${config.whereClause}`;
        }

        const stmt = db.prepare(query);
        await safeDbRun(stmt, params);

        return res.json({ success: true });
    } catch (error) {
        console.error('[COMPV2_SAVE_API]', error);
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/command-messages', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const bot = req.app.get('bot');

        await checkGuildManagePermission(req.user.id, guildId, bot, req.ip);
        if (!isDeveloperUser(bot, req.user.id)) {
            return res.status(403).json({ success: false, error: 'Brak dostępu do edytora command-messages.' });
        }

        const messages = readCommandMessages();
        const emojis = readCommandEmojis();
        return res.json({
            success: true,
            entries: flattenCommandMessageStrings(messages).sort((a, b) => a.path.localeCompare(b.path, 'pl')),
            filePath: bot.commandMessagesPath || null,
            source: messages,
            emojis,
        });
    } catch (error) {
        console.error('[COMMAND_MESSAGES_API] list error:', error);
        return res.status(500).json({ success: false, error: error.message || 'Błąd serwera.' });
    }
});

router.post('/api/dashboard/:guildId/command-messages', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { path, value } = req.body || {};
        const bot = req.app.get('bot');

        await checkGuildManagePermission(req.user.id, guildId, bot, req.ip);
        if (!isDeveloperUser(bot, req.user.id)) {
            return res.status(403).json({ success: false, error: 'Brak dostępu do edytora command-messages.' });
        }

        if (!path || typeof path !== 'string') {
            return res.status(400).json({ success: false, error: 'Ścieżka pola jest wymagana.' });
        }

        updateCommandMessageValue(path, typeof value === 'string' ? value : '');

        return res.json({ success: true });
    } catch (error) {
        console.error('[COMMAND_MESSAGES_API] save error:', error);
        return res.status(500).json({ success: false, error: error.message || 'Błąd serwera.' });
    }
});

function getDefaultThresholds() {
    return {
        joins: { count: 15, timeWindow: 60 },
        channel_creates: { count: 5, timeWindow: 30 },
        channel_deletes: { count: 5, timeWindow: 30 },
        role_creates: { count: 5, timeWindow: 30 },
        role_deletes: { count: 5, timeWindow: 30 },
        bans: { count: 3, timeWindow: 60 },
        kicks: { count: 3, timeWindow: 60 },
        bulk_deletes: { count: 10, timeWindow: 30 },
        mention_spam: { count: 3, timeWindow: 15, mentionLimit: 8 },
        channel_updates: { count: 5, timeWindow: 30 },
        guild_updates: { count: 1, timeWindow: 30 },
    };
}

function validateThresholds(thresholds) {
    if (!thresholds || typeof thresholds !== 'object') return false;
    for (const key in thresholds) {
        const t = thresholds[key];
        if (!t.count || !t.timeWindow || t.count < 1 || t.timeWindow < 10) {
            return false;
        }
        if (typeof t.mentionLimit !== 'undefined' && t.mentionLimit < 1) {
            return false;
        }
    }
    return true;
}

async function logAuditEvent(guildId, adminId, action, details = {}) {
    try {
        const stmt = db.prepare(`
      INSERT INTO anti_raid_audit_log (guildId, administrator_id, action, details, created_at)
      VALUES (?, ?, ?, ?, NOW())
    `);
        await safeDbRun(stmt, [guildId, adminId, action, JSON.stringify(details)]);
    } catch (e) {
        console.error('[AUDIT_LOG_ERROR]', e.message);
    }
}

const TICKET_FRIENDLY_ID_RE = /^[a-z1-9.\-_]{5,20}$/;
const DEFAULT_TICKET_STARTMESSAGE =
    '::container<> [\n# Witaj w tickecie\n{{user}} dzięki za zgłoszenie. Opisz dokładnie swój problem, a obsługa odpowie najszybciej jak to możliwe.\n]';
const DEFAULT_TICKET_PANELMESSAGE =
    '::container<> [\n# Centrum wsparcia\nKliknij przycisk poniżej, aby otworzyć ticket ze wsparciem.\n]';

let ensureTicketSettingsTablePromise = null;
async function ensureTicketSettingsTable() {
    if (ensureTicketSettingsTablePromise) return ensureTicketSettingsTablePromise;
    ensureTicketSettingsTablePromise = (async () => {
        await db.execute(`
            CREATE TABLE IF NOT EXISTS ticket_settings (
                guildId VARCHAR(64) PRIMARY KEY,
                transcriptChannelId VARCHAR(64) NULL,
                claimEnabled TINYINT(1) DEFAULT 1,
                createdAt BIGINT NULL,
                updatedAt BIGINT NULL
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        `);
        await db.ensureColumns('tickets', [
            { name: 'panelmessage', definition: 'TEXT NULL' },
        ]);
    })();
    return ensureTicketSettingsTablePromise;
}

router.get('/api/dashboard/:guildId/settings/tickets', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);
        await ensureTicketSettingsTable();

        const csrf = attachCSRFToken(req, res);

        let panels = await db.query(
            'SELECT tid, mentions, cperms, startmessage, panelmessage, channelsyntxname, category, color FROM tickets WHERE tid LIKE ?',
            [`${guildId}-%`],
        );
        if (!panels || panels.length === 0) {
            try {
                panels = await db.query(
                    'SELECT tid, mentions, cperms, startmessage, panelmessage, channelsyntxname, category, color FROM tickets WHERE guildId = ?',
                    [guildId],
                );
            } catch (_legacyErr) {
            }
        }

        const data = (panels || []).map((p) => ({
            ...p,
            friendlyId: p.tid.startsWith(`${guildId}-`) ? p.tid.slice(guildId.length + 1) : p.tid,
        }));

        return res.json({ success: true, csrfToken: csrf || null, data });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.get('/api/dashboard/:guildId/settings/tickets/config', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'), req.ip);
        await ensureTicketSettingsTable();

        const csrf = attachCSRFToken(req, res);
        const row = await db.queryOne('SELECT transcriptChannelId, claimEnabled FROM ticket_settings WHERE guildId = ?', [
            guildId,
        ]);

        return res.json({
            success: true,
            csrfToken: csrf || null,
            data: {
                transcriptChannelId: row?.transcriptChannelId || null,
                claimEnabled: row?.claimEnabled !== 0,
            },
        });
    } catch (error) {
        return res.status(403).json({ success: false, error: error.message });
    }
});

router.post('/api/dashboard/:guildId/settings/tickets/config', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { transcriptChannelId, claimEnabled } = req.body;
        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));
        await ensureTicketSettingsTable();

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild);

        if (transcriptChannelId && !guild.channels.cache.has(String(transcriptChannelId))) {
            return res.status(400).json({ success: false, error: 'Kanał transkrypcji nie istnieje.' });
        }

        const now = Date.now();
        await db.execute(
            `INSERT INTO ticket_settings (guildId, transcriptChannelId, claimEnabled, createdAt, updatedAt)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE transcriptChannelId = VALUES(transcriptChannelId), claimEnabled = VALUES(claimEnabled), updatedAt = VALUES(updatedAt)`,
            [guildId, transcriptChannelId || null, claimEnabled === false ? 0 : 1, now, now],
        );

        return res.json({ success: true });
    } catch (error) {
        console.error('[TICKETS_API] config save error:', error);
        return res.status(500).json({ success: false, error: 'Błąd serwera' });
    }
});

router.post('/api/dashboard/:guildId/settings/tickets', ensureAuthenticated, apiRateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { friendlyId, channelsyntxname, categoryId, color, cperms, roleIds, startmessage, panelmessage } = req.body;

        await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

        const bot = req.app.get('bot');
        const guild = bot.guilds.cache.get(guildId);
        checkBotPermissions(guild, [PermissionsBitField.Flags.ManageChannels]);

        if (!friendlyId || !TICKET_FRIENDLY_ID_RE.test(String(friendlyId))) {
            return res.status(400).json({ success: false, error: 'Nieprawidłowy identyfikator panelu (5-20 znaków: a-z, 1-9, ., -, _).' });
        }

        if (!channelsyntxname || String(channelsyntxname).length > 100) {
            return res.status(400).json({ success: false, error: 'Szablon nazwy kanału jest wymagany (max 100 znaków).' });
        }

        if (categoryId && !guild.channels.cache.has(String(categoryId))) {
            return res.status(400).json({ success: false, error: 'Wybrana kategoria nie istnieje.' });
        }

        const roleIdsArr = Array.isArray(roleIds) ? roleIds.filter(Boolean).slice(0, 5) : [];
        for (const id of roleIdsArr) {
            if (!guild.roles.cache.has(String(id))) {
                return res.status(400).json({ success: false, error: `Rola o ID ${id} nie istnieje.` });
            }
        }

        const cpermsNum = parseInt(cperms) || 0;
        if (cpermsNum < 0 || cpermsNum > 7) {
            return res.status(400).json({ success: false, error: 'Nieprawidłowe uprawnienia.' });
        }

        let colorNum = null;
        if (color && String(color).trim()) {
            const hex = String(color).trim().replace('#', '');
            const parsed = parseInt(hex, 16);
            if (isNaN(parsed) || parsed < 0 || parsed > 0xffffff) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowy kolor.' });
            }
            colorNum = parsed;
        }

        const tid = `${guildId}-${friendlyId}`;
        const mentionsStr = roleIdsArr.map((id) => `<@&${id}>`).join(', ');

        const isPremium = !!(await db.queryOne(
            'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
            [guildId, Date.now()],
        ));
        const panelLimit = isPremium ? 15 : 5;
        const existing = await db.queryOne('SELECT tid FROM tickets WHERE tid = ?', [tid]);
        if (!existing) {
            const count = await db.queryOne('SELECT COUNT(*) AS cnt FROM tickets WHERE tid LIKE ?', [`${guildId}-%`]);
            if ((count?.cnt || 0) >= panelLimit) {
                return res.status(400).json({
                    success: false,
                    error: `Osiągnięto limit ${panelLimit} paneli.${!isPremium ? ' Wykup premium, aby zwiększyć limit do 15.' : ''}`,
                });
            }
        }

        let finalStartmessage;
        if (typeof startmessage === 'string') {
            finalStartmessage =
                String(startmessage).trim() || DEFAULT_TICKET_STARTMESSAGE.replace('{id}', friendlyId);
        } else if (existing) {
            const existingPanel = await db.queryOne('SELECT startmessage FROM tickets WHERE tid = ?', [tid]);
            finalStartmessage =
                existingPanel?.startmessage || DEFAULT_TICKET_STARTMESSAGE.replace('{id}', friendlyId);
        } else {
            finalStartmessage = DEFAULT_TICKET_STARTMESSAGE.replace('{id}', friendlyId);
        }

        let finalPanelmessage;
        if (typeof panelmessage === 'string') {
            finalPanelmessage = String(panelmessage).trim() || DEFAULT_TICKET_PANELMESSAGE;
        } else if (existing) {
            const existingPanel = await db.queryOne('SELECT panelmessage FROM tickets WHERE tid = ?', [tid]);
            finalPanelmessage = existingPanel?.panelmessage || DEFAULT_TICKET_PANELMESSAGE;
        } else {
            finalPanelmessage = DEFAULT_TICKET_PANELMESSAGE;
        }

        if (existing) {
            await db.execute(
                'UPDATE tickets SET mentions = ?, cperms = ?, startmessage = ?, panelmessage = ?, channelsyntxname = ?, category = ?, color = ? WHERE tid = ?',
                [mentionsStr, cpermsNum, finalStartmessage, finalPanelmessage, String(channelsyntxname), categoryId || null, colorNum, tid],
            );
        } else {
            await db.execute(
                'INSERT INTO tickets (tid, mentions, cperms, startmessage, panelmessage, channelsyntxname, category, color) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
                [tid, mentionsStr, cpermsNum, finalStartmessage, finalPanelmessage, String(channelsyntxname), categoryId || null, colorNum],
            );
        }

        return res.json({ success: true });
    } catch (error) {
        console.error('[TICKETS_API] POST error:', error);
        return res.status(500).json({ success: false, error: 'Błąd serwera' });
    }
});

router.delete(
    '/api/dashboard/:guildId/settings/tickets/:ticketId',
    ensureAuthenticated,
    apiRateLimiter,
    async (req, res) => {
        try {
            const { guildId, ticketId } = req.params;
            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

            if (!TICKET_FRIENDLY_ID_RE.test(String(ticketId))) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowy identyfikator.' });
            }

            const tid = `${guildId}-${ticketId}`;
            const row = await db.queryOne('SELECT tid FROM tickets WHERE tid = ?', [tid]);
            if (!row) {
                return res.status(404).json({ success: false, error: 'Panel nie istnieje.' });
            }

            await db.execute('DELETE FROM tickets WHERE tid = ?', [tid]);
            await db.execute('DELETE FROM open_tickets WHERE tid = ?', [tid]);

            return res.json({ success: true });
        } catch (error) {
            console.error('[TICKETS_API] DELETE error:', error);
            return res.status(500).json({ success: false, error: 'Błąd serwera' });
        }
    },
);

router.post(
    '/api/dashboard/:guildId/settings/tickets/:ticketId/send-panel',
    ensureAuthenticated,
    apiRateLimiter,
    async (req, res) => {
        try {
            const { guildId, ticketId } = req.params;
            const { channelId, label } = req.body;

            await checkGuildManagePermission(req.user.id, guildId, req.app.get('bot'));

            if (!TICKET_FRIENDLY_ID_RE.test(String(ticketId))) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowy identyfikator.' });
            }

            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            checkBotPermissions(guild, [PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ViewChannel]);

            if (!channelId || !guild.channels.cache.has(String(channelId))) {
                return res.status(400).json({ success: false, error: 'Kanał nie istnieje.' });
            }

            const tid = `${guildId}-${ticketId}`;
            await ensureTicketSettingsTable();

            const panel = await db.queryOne('SELECT tid, panelmessage FROM tickets WHERE tid = ?', [tid]);
            if (!panel) {
                return res.status(404).json({ success: false, error: 'Panel nie istnieje.' });
            }

            const channel = guild.channels.cache.get(String(channelId));
            const buttonLabel =
                label && String(label).trim() ? String(label).trim().slice(0, 80) : 'Utwórz ticket';

            let components;
            const panelMessage = String(panel.panelmessage || DEFAULT_TICKET_PANELMESSAGE).trim() || DEFAULT_TICKET_PANELMESSAGE;

            try {
                components = createCompV2OnSyntax(panelMessage, [
                    { from: /{{server}}/gi, to: guild.name },
                    { from: /{{server\.id}}/gi, to: guild.id, in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'] },
                    { from: /{{server\.icon}}/gi, to: guild.iconURL({ size: 1024 }), in: 'url' },
                ]);
            } catch (error) {
                console.error('[TICKETS_API] invalid panelmessage, using fallback', error);
                components = createCompV2OnSyntax(DEFAULT_TICKET_PANELMESSAGE, [{ from: /{{server}}/gi, to: guild.name }]);
                await db.execute('UPDATE tickets SET panelmessage = ? WHERE tid = ?', [DEFAULT_TICKET_PANELMESSAGE, tid]).catch(() => {});
            }

            let targetContainer = components.find((component) => component instanceof ContainerBuilder);
            if (!targetContainer) {
                targetContainer = new ContainerBuilder().setAccentColor(0x5865f2);
                components.push(targetContainer);
            }

            targetContainer.addSectionComponents((section) =>
                section
                    .addTextDisplayComponents((text) => text.setContent('Otwórz nowe zgłoszenie'))
                    .setButtonAccessory((btn) =>
                        btn
                            .setStyle(ButtonStyle.Primary)
                            .setCustomId(`cv2f\u0000ct\u0000${ticketId}`)
                            .setLabel(buttonLabel),
                    ),
            );

            await channel.send({
                flags: ['IsComponentsV2'],
                components,
            });

            return res.json({ success: true });
        } catch (error) {
            console.error('[TICKETS_API] send-panel error:', error);
            return res.status(500).json({ success: false, error: 'Błąd serwera: ' + error.message });
        }
    },
);

router.post('/api/dashboard/:guildId/compv2/test', ensureAuthenticated, compv2RateLimiter, async (req, res) => {
    try {
        const { guildId } = req.params;
        const { components: rawComponents, content: rawContent } = req.body;

        const content = typeof rawContent === 'string' ? rawContent.trim() : '';
        let components = null;

        if (content) {
            const bot = req.app.get('bot');
            const guild = bot.guilds.cache.get(guildId);
            components = buildCompV2Components(content, getCompv2MockReplacements(guild));
        } else if (Array.isArray(rawComponents) && rawComponents.length) {
            components = rawComponents;
        }

        if (!Array.isArray(components) || !components.length) {
            return res.status(400).json({ success: false, error: 'Brak treści wiadomości.' });
        }

        const bot = req.app.get('bot');
        await checkGuildManagePermission(req.user.id, guildId, bot, req.ip);

        const discordUser = await bot.users.fetch(req.user.id);
        await discordUser.send({ flags: ['IsComponentsV2'], components });

        return res.json({ success: true });
    } catch (error) {
        console.error('[COMPV2_TEST] error:', error);
        return res.status(500).json({ success: false, error: 'Błąd serwera: ' + error.message });
    }
});

module.exports = (bot) => {
    return (req, res, next) => {
        req.app.set('bot', bot);
        next();
    };
};

module.exports.router = router;

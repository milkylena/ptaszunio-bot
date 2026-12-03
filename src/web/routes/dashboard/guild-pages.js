const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const {
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    SectionBuilder,
    ThumbnailBuilder,
    MediaGalleryBuilder,
    MediaGalleryItemBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
} = require('discord.js');
const security = require('../../services/security');
const db = require('../../../../utils/mysql');

const { createLiveEmoji } = require('../../../../utils/emoji');
const EMOJI_SHIELD = createLiveEmoji(process.env, 'SHIELD', '<:shield:1486065112426221618>');
const EMOJI_INFO_BLUE = createLiveEmoji(process.env, 'INFO_BLUE', '<:information:1486065140880248903>');
const EMOJI_ARROW = createLiveEmoji(process.env, 'ARROW', '<a:strzalkaniebienka:1486064312786092163>');

const createEnsureAuthenticatedMiddleware = security.createEnsureAuthenticatedMiddleware;
const verifyRealTimePermissions = security.verifyRealTimePermissions;
const verifySettingsSectionRoleAccess =
    typeof security.verifySettingsSectionRoleAccess === 'function'
        ? security.verifySettingsSectionRoleAccess
        : async () => true;

const DASHBOARD_GUIDE_SECTIONS = [
    { key: 'overview', label: 'Przegląd', path: (guildId) => `/dashboard/${guildId}` },
    { key: 'stats', label: 'Statystyki', path: (guildId) => `/dashboard/${guildId}/stats` },
    { key: 'members', label: 'Członkowie', path: (guildId) => `/dashboard/${guildId}/members` },
    { key: 'settings', label: 'Ustawienia', path: (guildId) => `/dashboard/${guildId}/settings` },
    { key: 'welcome', label: 'Powitania', path: (guildId) => `/dashboard/${guildId}/settings/welcome` },
    { key: 'goodbye', label: 'Pożegnania', path: (guildId) => `/dashboard/${guildId}/settings/goodbye` },
    { key: 'welcome-dm', label: 'Powitanie DM', path: (guildId) => `/dashboard/${guildId}/settings/welcome-dm` },
    {
        key: 'moderation-permissions',
        label: 'Staff Moderacji',
        path: (guildId) => `/dashboard/${guildId}/settings/moderation-permissions`,
    },
    {
        key: 'moderation-approval',
        label: 'Weryfikacja Dwuetapowa',
        path: (guildId) => `/dashboard/${guildId}/settings/moderation-approval`,
    },
    { key: 'proposals', label: 'Propozycje', path: (guildId) => `/dashboard/${guildId}/settings/proposals` },
    { key: 'partnerships', label: 'Partnerstwa', path: (guildId) => `/dashboard/${guildId}/settings/partnerships` },
    { key: 'autorole', label: 'Autorola', path: (guildId) => `/dashboard/${guildId}/settings/autorole` },
    { key: 'activity', label: 'Aktywność', path: (guildId) => `/dashboard/${guildId}/settings/activity` },
    {
        key: 'sticky-messages',
        label: 'Przyczepione wiadomosci',
        path: (guildId) => `/dashboard/${guildId}/settings/sticky-messages`,
    },
    { key: 'ad-stats', label: 'Statystyki reklamy', path: (guildId) => `/dashboard/${guildId}/settings/ad-stats` },
    { key: 'logs', label: 'Logi', path: (guildId) => `/dashboard/${guildId}/settings/logs` },
    { key: 'autovoice', label: 'Auto Voice', path: (guildId) => `/dashboard/${guildId}/settings/autovoice` },
    {
        key: 'voice-leaderboard',
        label: 'Topki Głosowe',
        path: (guildId) => `/dashboard/${guildId}/settings/voice-leaderboard`,
    },
    { key: 'leaderboard', label: 'Topki Wiadomości', path: (guildId) => `/dashboard/${guildId}/settings/leaderboard` },
    { key: 'levels', label: 'System Leveli', path: (guildId) => `/dashboard/${guildId}/settings/levels` },
    { key: 'boost', label: 'Boosty', path: (guildId) => `/dashboard/${guildId}/settings/boost` },
    { key: 'anti-raid', label: 'Anty-Raid', path: (guildId) => `/dashboard/${guildId}/settings/anti-raid` },
    { key: 'ai-chat', label: 'AI Chat', path: (guildId) => `/dashboard/${guildId}/settings/ai-chat` },
    {
        key: 'customize-bot',
        label: 'Customizacja Bota',
        path: (guildId) => `/dashboard/${guildId}/settings/customize-bot`,
    },
];

const DASHBOARD_GUIDE_SECTION_MAP = new Map(DASHBOARD_GUIDE_SECTIONS.map((section) => [section.key, section]));

const dashboardGuidesUploadDir = path.join(__dirname, '../../../../public/uploads/guides');
let dashboardGuidesReady = false;

async function ensureDashboardGuidesTable() {
    if (dashboardGuidesReady) return;

    fs.mkdirSync(dashboardGuidesUploadDir, { recursive: true });
    await db.execute(`
    CREATE TABLE IF NOT EXISTS dashboard_guides (
      id INT AUTO_INCREMENT PRIMARY KEY,
      section_key VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      short_description VARCHAR(255) NULL,
      content LONGTEXT NULL,
      media_url TEXT NULL,
      media_type VARCHAR(32) NULL,
      sort_order INT DEFAULT 0,
      is_published TINYINT(1) DEFAULT 1,
      created_by VARCHAR(64) NULL,
      created_at BIGINT,
      updated_at BIGINT,
      INDEX idx_dashboard_guides_section (section_key),
      INDEX idx_dashboard_guides_published (is_published, sort_order, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

    if (typeof db.ensureColumns === 'function') {
        await db.ensureColumns('dashboard_guides', [
            { name: 'short_description', definition: 'VARCHAR(255) NULL' },
            { name: 'content', definition: 'LONGTEXT NULL' },
            { name: 'media_url', definition: 'TEXT NULL' },
            { name: 'media_type', definition: 'VARCHAR(32) NULL' },
            { name: 'sort_order', definition: 'INT DEFAULT 0' },
            { name: 'is_published', definition: 'TINYINT(1) DEFAULT 1' },
            { name: 'created_by', definition: 'VARCHAR(64) NULL' },
            { name: 'created_at', definition: 'BIGINT NULL' },
            { name: 'updated_at', definition: 'BIGINT NULL' },
        ]);
    }

    dashboardGuidesReady = true;
}

function detectGuideMediaType(url = '', mimeType = '') {
    const value = String(url || '')
        .trim()
        .toLowerCase();
    const type = String(mimeType || '')
        .trim()
        .toLowerCase();

    if (type.startsWith('image/')) return 'image';
    if (type.startsWith('video/')) return 'video';
    if (value.includes('youtube.com/watch') || value.includes('youtu.be/') || value.includes('youtube.com/embed/'))
        return 'youtube';
    if (/\.(gif|png|jpe?g|webp)(\?.*)?$/.test(value)) return 'image';
    if (/\.(mp4|webm|mov|m4v)(\?.*)?$/.test(value)) return 'video';
    return value ? 'link' : null;
}

function toYouTubeEmbed(url = '') {
    const value = String(url || '').trim();
    if (!value) return null;
    try {
        const parsed = new URL(value);
        if (parsed.hostname.includes('youtu.be')) {
            const id = parsed.pathname.replace(/^\//, '').split('/')[0];
            return id ? `https://www.youtube.com/embed/${id}` : null;
        }
        if (parsed.hostname.includes('youtube.com')) {
            if (parsed.pathname.startsWith('/embed/')) {
                return value;
            }
            const id = parsed.searchParams.get('v');
            return id ? `https://www.youtube.com/embed/${id}` : null;
        }
    } catch {
        return null;
    }
    return null;
}

function buildGuideViewModel(guildId, guideRow) {
    const section = DASHBOARD_GUIDE_SECTION_MAP.get(guideRow.section_key) || {
        key: guideRow.section_key,
        label: guideRow.section_key,
        path: null,
    };
    const mediaType = guideRow.media_type || detectGuideMediaType(guideRow.media_url);
    const mediaUrl =
        mediaType === 'youtube' ? toYouTubeEmbed(guideRow.media_url) || guideRow.media_url : guideRow.media_url;

    return {
        id: guideRow.id,
        title: guideRow.title,
        shortDescription: guideRow.short_description || '',
        content: guideRow.content || '',
        sectionKey: section.key,
        sectionLabel: section.label,
        sectionPath: typeof section.path === 'function' ? section.path(guildId) : null,
        mediaType,
        mediaUrl,
        createdAtLabel: guideRow.created_at ? new Date(Number(guideRow.created_at)).toLocaleDateString('pl-PL') : null,
    };
}

const dashboardGuideStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, dashboardGuidesUploadDir),
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const safeName = `guide_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`;
        cb(null, safeName);
    },
});

const dashboardGuideAllowedMimeTypes = new Set([
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'image/gif',
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
]);

const dashboardGuideAllowedExtensions = new Set([
    '.mp4',
    '.webm',
    '.mov',
    '.m4v',
    '.gif',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
]);

const dashboardGuideUpload = multer({
    storage: dashboardGuideStorage,
    limits: { files: 1, fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (dashboardGuideAllowedMimeTypes.has(file.mimetype) || dashboardGuideAllowedExtensions.has(ext)) {
            return cb(null, true);
        }
        req.fileValidationError = 'Do poradników możesz wrzucać tylko GIF, PNG, JPG, WEBP, MP4, WEBM albo MOV.';
        return cb(null, false);
    },
});

function handleDashboardGuideUpload(req, res, next) {
    dashboardGuideUpload.single('mediaFile')(req, res, (error) => {
        if (error) {
            req.guideUploadError =
                error.code === 'LIMIT_FILE_SIZE'
                    ? 'Plik poradnika jest za duży. Maksymalny rozmiar to 50 MB.'
                    : error.message || 'Nie udało się przesłać pliku poradnika.';
        }
        next();
    });
}

function canManageDashboardGuides(userId, bot, isAdmin) {
    if (!userId) return false;
    if (isAdmin) return true;
    if (Array.isArray(bot?.config?.owners) && bot.config.owners.includes(userId)) return true;
    if (Array.isArray(bot?.config?.adminIDs) && bot.config.adminIDs.includes(userId)) return true;
    return false;
}

function getAvatarURL(userId, avatarHash) {
    if (!avatarHash) return null;
    const ext = avatarHash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${userId}/${avatarHash}.${ext}?size=64`;
}

function safeHttpUrl(url) {
    const value = String(url || '').trim();
    if (!value) return null;
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

function clampString(value, maxLen) {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    return raw.length > maxLen ? raw.slice(0, maxLen) : raw;
}

function parseColor(input) {
    if (typeof input === 'number' && Number.isFinite(input)) {
        const n = Math.floor(input);
        if (n >= 0 && n <= 0xffffff) return n;
    }
    const raw = String(input || '').trim();
    const m = raw.match(/^#?([0-9a-f]{6})$/i);
    if (!m) return null;
    return parseInt(m[1], 16);
}

function sanitizeEmbed(input) {
    const embed = input && typeof input === 'object' ? input : {};
    const color = parseColor(embed.color);

    const authorName = clampString(embed.author?.name, 256);
    const authorIcon = safeHttpUrl(embed.author?.icon_url);
    const authorUrl = safeHttpUrl(embed.author?.url);

    const footerText = clampString(embed.footer?.text, 2048);
    const footerIcon = safeHttpUrl(embed.footer?.icon_url);

    const fieldsIn = Array.isArray(embed.fields) ? embed.fields.slice(0, 25) : [];
    const fields = fieldsIn
        .map((f) => ({
            name: clampString(f?.name, 256),
            value: clampString(f?.value, 1024),
            inline: !!f?.inline,
        }))
        .filter((f) => f.name && f.value);

    const timestamp = embed.timestamp ? new Date(embed.timestamp) : null;
    const hasTimestamp = timestamp && !Number.isNaN(timestamp.getTime());

    return {
        title: clampString(embed.title, 256) || undefined,
        description: clampString(embed.description, 4096) || undefined,
        url: safeHttpUrl(embed.url) || undefined,
        color: typeof color === 'number' ? color : undefined,
        author: authorName
            ? {
                  name: authorName,
                  icon_url: authorIcon || undefined,
                  url: authorUrl || undefined,
              }
            : undefined,
        thumbnail: safeHttpUrl(embed.thumbnail?.url) ? { url: safeHttpUrl(embed.thumbnail?.url) } : undefined,
        image: safeHttpUrl(embed.image?.url) ? { url: safeHttpUrl(embed.image?.url) } : undefined,
        footer: footerText
            ? {
                  text: footerText,
                  icon_url: footerIcon || undefined,
              }
            : undefined,
        timestamp: hasTimestamp ? timestamp.toISOString() : undefined,
        fields: fields.length ? fields : undefined,
    };
}

function listSendableTextChannels(guild) {
    const me = guild?.members?.me;
    if (!guild || !me) return [];
    const channels = [];
    for (const channel of guild.channels.cache.values()) {
        if (!channel) continue;
        if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) continue;
        const perms = me.permissionsIn(channel);
        if (!perms?.has(['ViewChannel', 'SendMessages'])) continue;
        channels.push(channel);
    }
    channels.sort((a, b) => (a.rawPosition ?? 0) - (b.rawPosition ?? 0));
    return channels.map((ch) => ({ id: ch.id, name: ch.name }));
}

async function resolveUser(bot, userId) {
    try {
        const user = bot.users.cache.get(userId) || (await bot.users.fetch(userId).catch(() => null));
        if (!user) return { username: userId, avatarURL: null };
        const avatarURL = user.avatar ? getAvatarURL(userId, user.avatar) : null;
        return { username: user.username || userId, avatarURL };
    } catch {
        return { username: userId, avatarURL: null };
    }
}

function timeAgo(ts) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (days > 0) return `${days} d. temu`;
    if (hours > 0) return `${hours} godz. temu`;
    if (mins > 0) return `${mins} min. temu`;
    return 'przed chwilą';
}

function lastNDays(n) {
    const labels = [];
    const now = Date.now();
    for (let i = n - 1; i >= 0; i--) {
        const d = new Date(now - i * 86400000);
        labels.push(d.toISOString().slice(0, 10));
    }
    return labels;
}

function shortDate(isoDate) {
    const [, m, d] = isoDate.split('-');
    return `${d}.${m}`;
}

function countryFlag(code) {
    if (!code || code.length !== 2) return '🌍';
    const offset = 127397;
    return [...code.toUpperCase()].map((c) => String.fromCodePoint(c.charCodeAt(0) + offset)).join('');
}

function formatTrackDuration(durationMs) {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
        return 'LIVE';
    }

    const totalSeconds = Math.floor(durationMs / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
        return [hours, minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
    }

    return [minutes, seconds].map((value) => String(value).padStart(2, '0')).join(':');
}

function formatRequester(track) {
    const requester = track?.requester;
    if (!requester) return 'Nieznany użytkownik';
    if (typeof requester === 'string') return requester;
    if (requester.toString && requester.toString() !== '[object Object]') return requester.toString();
    return requester.username || requester.tag || 'Nieznany użytkownik';
}

async function resolveRequesterLabel(bot, player, track) {
    const requester = track?.requester;
    if (!requester) {
        return 'Nieznany użytkownik';
    }

    if (typeof requester === 'object') {
        const requesterId = requester.id || requester.user?.id || null;
        if (requesterId) {
            const guild =
                bot?.guilds?.cache?.get(String(player?.guildId || player?.guildID || player?.options?.guildId || '')) || null;
            const guildMember = guild?.members?.cache?.get(requesterId) || (await guild?.members?.fetch?.(requesterId).catch(() => null));
            if (guildMember?.displayName) {
                return guildMember.displayName;
            }
        }

        return (
            requester.globalName ||
            requester.displayName ||
            requester.username ||
            requester.tag ||
            requester.user?.globalName ||
            requester.user?.username ||
            requester.user?.tag ||
            'Nieznany użytkownik'
        );
    }

    const raw = String(requester).trim();
    const mentionMatch = raw.match(/^<@!?(\d{17,20})>$/);
    const numericId = mentionMatch?.[1] || (/^\d{17,20}$/.test(raw) ? raw : null);
    if (!numericId) {
        return raw;
    }

    const guild = bot?.guilds?.cache?.get(String(player?.guildId || player?.guildID || player?.options?.guildId || '')) || null;
    const guildMember = guild?.members?.cache?.get(numericId) || (await guild?.members?.fetch?.(numericId).catch(() => null));
    if (guildMember?.displayName) {
        return guildMember.displayName;
    }

    const user = bot?.users?.cache?.get(numericId) || (await bot?.users?.fetch?.(numericId).catch(() => null));
    return user?.globalName || user?.username || user?.tag || raw;
}

function getTrackArtwork(bot, track) {
    return track?.info?.artworkUrl || track?.info?.thumbnail || bot?.config?.embedImage || null;
}

function getActiveMusicFilterKeys(player) {
    const filters = player?.filterManager?.filters || {};
    const hiddenFilters = new Set(['lavalinkFilterPlugin', 'lavalinkLavaDspxPlugin', 'audioOutput']);
    const active = Object.entries(filters)
        .filter(([key, enabled]) => Boolean(enabled) && !hiddenFilters.has(key))
        .map(([key]) => key);

    if (Array.isArray(player?.filterManager?.equalizerBands) && player.filterManager.equalizerBands.length > 0) {
        active.push('bassboost');
    }

    return [...new Set(active)];
}

function buildMusicQueue(bot, player) {
    const queuedTracks = Array.isArray(player?.queue?.tracks) ? player.queue.tracks : [];
    return queuedTracks.slice(0, 25).map((track) => ({
        title: track?.info?.title || 'Nieznany utwór',
        author: track?.info?.author || 'Nieznany autor',
        duration: Number(track?.info?.duration || 0),
        durationLabel: formatTrackDuration(Number(track?.info?.duration || 0)),
        artwork: getTrackArtwork(bot, track) || bot?.config?.embedImage || '',
    }));
}

async function getRemoteLavalinkPlayer(bot, guildId) {
    const nodesSource = bot?.lavalink?.nodeManager?.nodes;
    const nodes =
        nodesSource && typeof nodesSource.values === 'function'
            ? Array.from(nodesSource.values())
            : Array.isArray(nodesSource)
              ? nodesSource
              : [];

    for (const node of nodes) {
        if (!node?.connected || typeof node.fetchPlayer !== 'function') {
            continue;
        }

        try {
            const remotePlayer = await node.fetchPlayer(String(guildId));
            if (remotePlayer && remotePlayer.guildId && !remotePlayer?.timestamp && !remotePlayer?.error) {
                return remotePlayer;
            }
        } catch {
            continue;
        }
    }

    return null;
}

function getLavalinkPlayer(bot, guildId) {
    const players = bot?.lavalink?.players;
    if (!players || !guildId) return null;

    const stringGuildId = String(guildId);
    const directPlayer =
        players.get?.(stringGuildId) ||
        players.get?.(guildId) ||
        players.get?.(Number.isFinite(Number(guildId)) ? Number(guildId) : guildId);

    if (directPlayer) {
        return directPlayer;
    }

    const iterablePlayers =
        typeof players.values === 'function' ? Array.from(players.values()) : Array.isArray(players) ? players : [];

    const matchesGuild = (player) => {
        if (!player) return false;

        const candidateIds = [
            player.guildId,
            player.guildID,
            player.options?.guildId,
            player.options?.guildID,
            player.guild?.id,
            player.node?.options?.guildId,
            player.connection?.guildId,
            player.voiceState?.guildId,
            player.data?.guildId,
        ]
            .filter(Boolean)
            .map((value) => String(value));

        if (candidateIds.includes(stringGuildId)) {
            return true;
        }

        const voiceChannelId = player.voiceChannelId || player.voice?.channelId || player.voiceState?.channelId || null;
        const voiceChannel = voiceChannelId ? bot?.channels?.cache?.get(String(voiceChannelId)) : null;
        return String(voiceChannel?.guild?.id || '') === stringGuildId;
    };

    return (
        iterablePlayers.find((player) => matchesGuild(player)) ||
        null
    );
}

function getMusicTrackInfo(bot, track) {
    if (!track) {
        return {
            key: 'unknown-track',
            title: 'Nieznany utwór',
            author: 'Nieznany autor',
            duration: 0,
            durationLabel: 'LIVE',
            artwork: bot?.config?.embedImage || '',
            uri: null,
        };
    }

    const info = track.info || track;
    const duration = Number(info?.duration || 0);

    return {
        key: `${info?.identifier || track?.encoded || ''}:${info?.title || ''}:${info?.author || ''}:${duration || 0}`,
        title: info?.title || 'Nieznany utwór',
        author: info?.author || 'Nieznany autor',
        duration,
        durationLabel: formatTrackDuration(duration),
        artwork: getTrackArtwork(bot, track) || bot?.config?.embedImage || '',
        uri: info?.uri || null,
    };
}

async function buildMusicState(bot, player, remotePlayer = null) {
    const queuedTracks = Array.isArray(player?.queue?.tracks) ? player.queue.tracks : [];
    const fallbackTrack = player?.queue?.current || queuedTracks[0] || remotePlayer?.track || player?.queue?.previous?.[0] || null;
    const hasActivePlayer = Boolean(
        (player &&
            (player.queue?.current ||
                queuedTracks.length > 0 ||
                player.playing ||
                player.paused ||
                player.voiceChannelId ||
                player.voice?.channelId ||
                player.voiceState?.channelId ||
                player.connection ||
                player.textChannelId)) ||
            (remotePlayer && (remotePlayer.track || remotePlayer.paused || remotePlayer.state?.connected)),
    );

    if (!hasActivePlayer) {
        return {
            success: true,
            active: false,
        };
    }

    const currentTrack = fallbackTrack;
    const filterKeys = getActiveMusicFilterKeys(player);
    const filterChoices = bot.musicControls?.filterChoices || {};
    const position = Number(player?.position || remotePlayer?.state?.position || 0);
    const trackInfo = getMusicTrackInfo(bot, currentTrack);
    const duration = Number(trackInfo.duration || 0);
    const progressPercent = duration > 0 ? Math.max(0, Math.min(100, (position / duration) * 100)) : 0;
    const resolvedGuildId =
        player?.guildId ||
        player?.guildID ||
        player?.options?.guildId ||
        player?.options?.guildID ||
        player?.guild?.id ||
        remotePlayer?.guildId ||
        null;
    const resolvedVoiceChannelId = player?.voiceChannelId || player?.voice?.channelId || player?.voiceState?.channelId || null;
    const voiceChannelName =
        resolvedVoiceChannelId && resolvedGuildId
            ? bot.guilds.cache.get(String(resolvedGuildId))?.channels?.cache?.get(String(resolvedVoiceChannelId))?.name || null
            : bot.channels?.cache?.get(String(resolvedVoiceChannelId || ''))?.name || null;
    const requesterLabel = await resolveRequesterLabel(bot, player, currentTrack);

    return {
        success: true,
        active: true,
        paused: Boolean(player?.paused ?? remotePlayer?.paused),
        playing: Boolean(player?.playing ?? (remotePlayer?.track && !remotePlayer?.paused)),
        synced: Boolean(player?.queue?.current || remotePlayer?.track),
        volume: Number(player?.volume || remotePlayer?.volume || 100),
        repeatMode: String(player?.repeatMode || 'off'),
        stayInChannel: Boolean(player?.getData?.('stayInChannel')),
        position,
        positionLabel: formatTrackDuration(position),
        progressPercent,
        voiceChannelId: resolvedVoiceChannelId,
        voiceChannelName,
        textChannelId: player?.textChannelId || null,
        track: {
            ...trackInfo,
            requester: requesterLabel || formatRequester(currentTrack),
        },
        queue: buildMusicQueue(bot, player),
        filters: {
            activeRaw: filterKeys,
            label:
                typeof bot.musicControls?.formatActiveFilters === 'function'
                    ? bot.musicControls.formatActiveFilters(player)
                    : filterKeys.map((key) => filterChoices[key] || key).join(', ') || 'Brak',
        },
    };
}

function parseJsonArray(value) {
    try {
        const parsed = value ? JSON.parse(value) : [];
        return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
    } catch {
        return [];
    }
}

function parseMuteDurationMs(input) {
    const raw = String(input || '')
        .trim()
        .toLowerCase();
    if (!raw) return null;
    const match = raw.match(/^(\d+)\s*([smhd])$/);
    if (!match) return null;
    const amount = Number.parseInt(match[1], 10);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const unit = match[2];
    const multipliers = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
    return amount * multipliers[unit];
}

function parseModerationLogChannelId(row) {
    const value = String(row?.moderation_log_channel_id || '')
        .trim()
        .replace(/[^\d]/g, '');
    return /^\d{17,20}$/.test(value) ? value : null;
}

function getActionLabel(action) {
    const labels = {
        kick: 'Wyrzucenie',
        ban: 'Ban',
        mute: 'Wyciszenie',
        unban: 'Unban',
    };
    return labels[action] || action;
}

function getActionColor(action) {
    return 0x15b2d1;
}

async function sendModerationDmNotice(targetUser, payload) {
    if (!targetUser) return;
    const components = [
        new ContainerBuilder()
            .setAccentColor(getActionColor(payload.action))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `## ${EMOJI_INFO_BLUE} ${getActionLabel(payload.action)}\n${EMOJI_ARROW} Dotyczy serwera **${payload.guildName}**.`,
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `${EMOJI_ARROW} **Powod:** ${payload.reason}\n${EMOJI_ARROW} **Moderator:** ${payload.moderatorTag}${payload.durationText ? `\n${EMOJI_ARROW} **Czas:** ${payload.durationText}` : ''}${typeof payload.deleteDays === 'number' ? `\n${EMOJI_ARROW} **Usuniete wiadomosci:** ${payload.deleteDays} dni` : ''}`,
                ),
            ),
    ];
    await targetUser.send({ flags: ['IsComponentsV2'], components }).catch(() => null);
}

async function sendModerationLogNotice(guild, channelId, payload) {
    if (!guild || !channelId) return;
    const channel = guild.channels.cache.get(channelId);
    if (!channel || typeof channel.send !== 'function') return;

    const components = [
        new ContainerBuilder()
            .setAccentColor(getActionColor(payload.action))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `## ${EMOJI_SHIELD} ${getActionLabel(payload.action)} wykonano\n${EMOJI_ARROW} **Uzytkownik:** <@${payload.targetId}> (\`${payload.targetId}\`)`,
                ),
            )
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `${EMOJI_ARROW} **Moderator:** <@${payload.moderatorId}> (\`${payload.moderatorId}\`)\n${EMOJI_ARROW} **Powod:** ${payload.reason}${payload.durationText ? `\n${EMOJI_ARROW} **Czas:** ${payload.durationText}` : ''}${typeof payload.deleteDays === 'number' ? `\n${EMOJI_ARROW} **Usuniete wiadomosci:** ${payload.deleteDays} dni` : ''}`,
                ),
            ),
    ];

    await channel.send({ flags: ['IsComponentsV2'], components }).catch(() => null);
}

async function hasModerationPermissionForAction(guildId, member, action) {
    if (!member) return false;
    if (member.id === member.guild.ownerId) return true;

    const roleKeyByAction = {
        kick: 'kick_role_ids',
        ban: 'ban_role_ids',
        mute: 'mute_role_ids',
        unban: 'unban_role_ids',
    };
    const roleKey = roleKeyByAction[action];
    if (!roleKey) return false;

    let row = null;
    try {
        row = await db.queryOne('SELECT * FROM guild_moderation_permissions WHERE guildId = ?', [guildId]);
    } catch {
        row = null;
    }

    const allowedRoleIds = parseJsonArray(row?.[roleKey]);
    if (allowedRoleIds.length > 0) {
        return member.roles.cache.some((role) => allowedRoleIds.includes(role.id));
    }

    return member.permissions.has('ManageGuild');
}

module.exports = (bot) => {
    const router = express.Router();
    const ensureAuthenticated = createEnsureAuthenticatedMiddleware();

    async function authoriseGuild(req, res) {
        const { guildId } = req.params;

        if (!/^\d{17,20}$/.test(guildId)) {
            res.redirect('/dashboard');
            return null;
        }

        const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
        if (!hasPermission) {
            req.flash && req.flash('error_msg', 'Brak uprawnień do zarządzania tym serwerem.');
            res.redirect('/dashboard');
            return null;
        }

        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            req.flash && req.flash('error_msg', 'Bot nie jest na tym serwerze.');
            res.redirect('/dashboard');
            return null;
        }

        return guild;
    }

    async function authoriseGuildApi(req, res) {
        const { guildId } = req.params;
        if (!/^\d{17,20}$/.test(guildId)) {
            res.status(400).json({ success: false, error: 'Nieprawidłowe ID serwera.' });
            return null;
        }

        const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
        if (!hasPermission) {
            res.status(403).json({ success: false, error: 'Nie masz dostępu do tego serwera.' });
            return null;
        }

        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            res.status(404).json({ success: false, error: 'Bot nie znajduje się na tym serwerze.' });
            return null;
        }

        return guild;
    }

    router.get('/dashboard/:guildId', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'overview',
                bot,
            );
            if (!hasSectionAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Przegląd.');
                return res.redirect('/dashboard');
            }

            const { guildId } = req.params;

            const [guildSettings, levelSettings, adData, partnershipsRaw, topMembersRaw, activityRaw, premiumStatus] =
                await Promise.all([
                    db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [guildId]),
                    db.queryOne('SELECT enabled FROM guild_level_settings WHERE guildId = ?', [guildId]),
                    db.queryOne('SELECT id, content FROM ads WHERE id = ?', [guildId]),
                    db.query(
                        'SELECT userId, timestamp FROM partnerships WHERE guildId = ? ORDER BY timestamp DESC LIMIT 5',
                        [guildId],
                    ),
                    db.query(
                        'SELECT userId, level, exp, messages_count FROM guild_user_levels WHERE guildId = ? ORDER BY total_xp DESC LIMIT 5',
                        [guildId],
                    ),
                    db.query(
                        `SELECT date, SUM(message_count) AS total
             FROM user_message_stats
            WHERE guildId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)
            GROUP BY date ORDER BY date`,
                        [guildId],
                    ),
                    db.queryOne(
                        'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                        [guildId, Date.now()],
                    ),
                ]);

            const topMembers = await Promise.all(
                (topMembersRaw || []).map(async (m) => {
                    const u = await resolveUser(bot, m.userId);
                    return { ...m, ...u };
                }),
            );

            const recentPartnerships = await Promise.all(
                (partnershipsRaw || []).map(async (p) => {
                    const u = await resolveUser(bot, p.userId);
                    return { ...p, displayName: u.username, timeAgo: timeAgo(Number(p.timestamp) * 1000) };
                }),
            );

            const totalPartnershipsRow = await db.queryOne(
                'SELECT COUNT(*) as cnt FROM partnerships WHERE guildId = ?',
                [guildId],
            );

            const days14 = lastNDays(14);
            const activityMap = {};
            (activityRaw || []).forEach((r) => {
                activityMap[r.date] = Number(r.total || 0);
            });
            const activityLabels = days14.map(shortDate);
            const activityData = days14.map((d) => activityMap[d] || 0);

            res.render('dashboard/overview', {
                pageTitle: `Przegląd – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                isPremium: !!premiumStatus,
                adStatus: { active: !!adData?.content?.trim() },
                settings: guildSettings || {},
                levelSettings: levelSettings || {},
                channelCount: guild.channels.cache.size,
                roleCount: guild.roles.cache.size,
                topMembers,
                recentPartnerships,
                totalPartnerships: totalPartnershipsRow?.cnt || 0,
                activityLabels,
                activityData,
            });
        } catch (err) {
            console.error('[DASHBOARD_OVERVIEW]', err);
            res.redirect('/dashboard');
        }
    });

    router.get('/dashboard/:guildId/stats', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'stats',
                bot,
            );
            if (!hasSectionAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Statystyki.');
                return res.redirect(`/dashboard/${req.params.guildId}`);
            }

            const { guildId } = req.params;

            const [
                msgStatsRaw,
                voiceStatsRaw,
                topByMsgRaw,
                topByVoiceRaw,
                totalPartnershipsRow,
                totalProposalsRow,
                adStats,
                topCountries,
                premiumStatus,
            ] = await Promise.all([
                db.query(
                    `SELECT date, SUM(message_count) AS total
             FROM user_message_stats
            WHERE guildId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
            GROUP BY date ORDER BY date`,
                    [guildId],
                ),
                db.query(
                    `SELECT date, SUM(voice_minutes) AS total
             FROM user_voice_stats
            WHERE guildId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 90 DAY)
            GROUP BY date ORDER BY date`,
                    [guildId],
                ),
                db.query(
                    'SELECT userId, level, messages_count FROM guild_user_levels WHERE guildId = ? ORDER BY messages_count DESC LIMIT 10',
                    [guildId],
                ),
                db.query(
                    `SELECT userId, SUM(voice_minutes) AS voice_minutes
             FROM user_voice_stats
            WHERE guildId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
            GROUP BY userId ORDER BY voice_minutes DESC LIMIT 10`,
                    [guildId],
                ),
                db.queryOne('SELECT COUNT(*) as cnt FROM partnerships WHERE guildId = ?', [guildId]),
                db.queryOne('SELECT COUNT(*) as cnt FROM proposals WHERE guildId = ?', [guildId]),
                db.queryOne(
                    `SELECT SUM(viewCount) as views, SUM(clickCount) as clicks, SUM(favoriteCount) as favorites
             FROM server_statistics WHERE serverId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)`,
                    [guildId],
                ),
                db.query(
                    `SELECT country, COUNT(*) as count FROM view_logs
            WHERE serverId = ? AND country IS NOT NULL AND country != ''
            GROUP BY country ORDER BY count DESC LIMIT 5`,
                    [guildId],
                ),
                db.queryOne(
                    'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                    [guildId, Date.now()],
                ),
            ]);

            const days90 = lastNDays(90);
            const msgMap = {};
            (msgStatsRaw || []).forEach((r) => {
                msgMap[r.date] = Number(r.total || 0);
            });
            const msgLabels = days90.map(shortDate);
            const msgData90 = days90.map((d) => msgMap[d] || 0);

            const days90Voice = lastNDays(90);
            const days30Voice = days90Voice.slice(-30);
            const voiceMap = {};
            (voiceStatsRaw || []).forEach((r) => {
                voiceMap[r.date] = Number(r.total || 0);
            });
            const voiceLabels = days90Voice.map(shortDate);
            const voiceData = days90Voice.map((d) => voiceMap[d] || 0);

            const totalMessages = msgData90.reduce((s, v) => s + v, 0);
            const totalVoiceMins = days30Voice.reduce((s, d) => s + (voiceMap[d] || 0), 0);
            const totalVoiceHours = Math.round(totalVoiceMins / 60);

            const topByMessages = await Promise.all(
                (topByMsgRaw || []).map(async (m) => {
                    const u = await resolveUser(bot, m.userId);
                    return { ...m, ...u };
                }),
            );
            const topByVoice = await Promise.all(
                (topByVoiceRaw || []).map(async (m) => {
                    const u = await resolveUser(bot, m.userId);
                    return { ...m, ...u };
                }),
            );

            const topCountriesWithFlag = (topCountries || []).map((c) => ({
                ...c,
                flag: countryFlag(c.country),
            }));

            res.render('dashboard/stats', {
                pageTitle: `Statystyki – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                isPremium: !!premiumStatus,
                totalMessages,
                totalVoiceHours,
                totalPartnerships: totalPartnershipsRow?.cnt || 0,
                totalProposals: totalProposalsRow?.cnt || 0,
                msgLabels,
                msgData90,
                voiceLabels,
                voiceData,
                topByMessages,
                topByVoice,
                adStats: {
                    views: adStats?.views || 0,
                    clicks: adStats?.clicks || 0,
                    favorites: adStats?.favorites || 0,
                },
                topCountries: topCountriesWithFlag,
            });
        } catch (err) {
            console.error('[DASHBOARD_STATS]', err);
            res.redirect(`/dashboard/${req.params.guildId}`);
        }
    });

    router.get('/dashboard/:guildId/members', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'members',
                bot,
            );
            if (!hasSectionAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Członkowie.');
                return res.redirect(`/dashboard/${req.params.guildId}`);
            }

            const { guildId } = req.params;

            await guild.members.fetch().catch(() => null);

            const memberRows = await db.query(
                `SELECT u.userId, u.level, u.exp, u.total_xp, u.messages_count, u.last_message_at,
                COALESCE(voice.voice_minutes, 0) AS voice_minutes
           FROM guild_user_levels u
           LEFT JOIN (
             SELECT userId, SUM(voice_minutes) AS voice_minutes
               FROM user_voice_stats
              WHERE guildId = ? AND date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
              GROUP BY userId
           ) voice ON voice.userId = u.userId
          WHERE u.guildId = ?
          ORDER BY u.total_xp DESC`,
                [guildId, guildId],
            );

            const statsByUserId = new Map((memberRows || []).map((row) => [row.userId, row]));

            const members = guild.members.cache.map((discordMember) => {
                const stats = statsByUserId.get(discordMember.id) || {};
                const discordUser = discordMember.user;

                const avatarURL = discordUser?.avatar ? getAvatarURL(discordMember.id, discordUser.avatar) : null;

                return {
                    userId: discordMember.id,
                    displayName:
                        discordMember.displayName ||
                        discordUser?.globalName ||
                        discordUser?.username ||
                        discordMember.id,
                    username: discordUser?.username || null,
                    avatarURL,
                    level: Number(stats.level || 0),
                    exp: Number(stats.exp || 0),
                    total_xp: Number(stats.total_xp || 0),
                    messages_count: Number(stats.messages_count || 0),
                    voice_minutes: Number(stats.voice_minutes || 0),
                    joinedAt: discordMember.joinedTimestamp || null,
                };
            });

            members.sort((a, b) => b.total_xp - a.total_xp || b.messages_count - a.messages_count);

            res.render('dashboard/members', {
                pageTitle: `Członkowie – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                members,
            });
        } catch (err) {
            console.error('[DASHBOARD_MEMBERS]', err);
            res.redirect(`/dashboard/${req.params.guildId}`);
        }
    });

    router.post('/api/dashboard/:guildId/members/:userId/moderate', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return res.status(403).json({ success: false, error: 'Brak dostepu do serwera.' });

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'members',
                bot,
            );
            if (!hasSectionAccess) {
                return res.status(403).json({ success: false, error: 'Brak dostepu do sekcji Czlonkowie.' });
            }

            const guildId = String(req.params.guildId || '');
            const targetUserId = String(req.params.userId || '');
            const action = String(req.body?.action || '')
                .trim()
                .toLowerCase();
            const reason = String(req.body?.reason || '').trim() || 'Akcja wykonana z dashboardu.';

            if (!/^\d{17,20}$/.test(targetUserId)) {
                return res.status(400).json({ success: false, error: 'Nieprawidlowe ID uzytkownika.' });
            }
            if (!['kick', 'ban', 'mute', 'unban'].includes(action)) {
                return res.status(400).json({ success: false, error: 'Nieobslugiwana akcja.' });
            }

            const actorMember = await guild.members.fetch(req.user.id).catch(() => null);
            if (!actorMember) {
                return res.status(403).json({ success: false, error: 'Nie znaleziono twojego czlonkostwa na serwerze.' });
            }

            const canModerate = await hasModerationPermissionForAction(guildId, actorMember, action);
            if (!canModerate) {
                return res.status(403).json({ success: false, error: 'Nie masz uprawnien do tej akcji moderacyjnej.' });
            }

            if (targetUserId === req.user.id) {
                return res.status(400).json({ success: false, error: 'Nie mozesz wykonac akcji na sobie.' });
            }

            const moderationConfig = await db
                .queryOne('SELECT moderation_log_channel_id FROM guild_moderation_permissions WHERE guildId = ?', [guildId])
                .catch(() => null);
            const moderationLogChannelId = parseModerationLogChannelId(moderationConfig);
            const moderatorTag =
                req.user?.global_name ||
                req.user?.username ||
                actorMember.user?.tag ||
                req.user?.id ||
                'Moderator';

            if (action === 'unban') {
                const banInfo = await guild.bans.fetch(targetUserId).catch(() => null);
                if (!banInfo) {
                    return res.status(404).json({ success: false, error: 'Ten uzytkownik nie jest zbanowany.' });
                }
                await guild.members.unban(targetUserId, reason);

                const targetUser = banInfo.user || (await bot.users.fetch(targetUserId).catch(() => null));
                await sendModerationDmNotice(targetUser, {
                    action,
                    guildName: guild.name,
                    reason,
                    moderatorTag,
                });
                await sendModerationLogNotice(guild, moderationLogChannelId, {
                    action,
                    targetId: targetUserId,
                    moderatorId: req.user.id,
                    reason,
                });

                return res.json({ success: true, message: 'Uzytkownik zostal odbanowany.' });
            }

            const targetMember = await guild.members.fetch(targetUserId).catch(() => null);
            if (!targetMember) {
                return res.status(404).json({ success: false, error: 'Uzytkownik nie jest czlonkiem serwera.' });
            }
            if (targetMember.id === guild.ownerId) {
                return res.status(400).json({ success: false, error: 'Nie mozesz karac wlasciciela serwera.' });
            }
            if (
                actorMember.id !== guild.ownerId &&
                actorMember.roles.highest.position <= targetMember.roles.highest.position
            ) {
                return res.status(403).json({ success: false, error: 'Ten uzytkownik ma rowna lub wyzsza range.' });
            }

            if (action === 'kick') {
                if (!targetMember.kickable) {
                    return res.status(400).json({ success: false, error: 'Bot nie moze wyrzucic tego uzytkownika.' });
                }
                await targetMember.kick(reason);
                await sendModerationDmNotice(targetMember.user, {
                    action,
                    guildName: guild.name,
                    reason,
                    moderatorTag,
                });
                await sendModerationLogNotice(guild, moderationLogChannelId, {
                    action,
                    targetId: targetUserId,
                    moderatorId: req.user.id,
                    reason,
                });
                return res.json({ success: true, message: 'Uzytkownik zostal wyrzucony.' });
            }

            if (action === 'ban') {
                if (!targetMember.bannable) {
                    return res.status(400).json({ success: false, error: 'Bot nie moze zbanowac tego uzytkownika.' });
                }
                const days = Number.parseInt(req.body?.days, 10);
                const clampedDays = Number.isFinite(days) ? Math.max(0, Math.min(7, days)) : 0;
                await guild.members.ban(targetUserId, { reason, deleteMessageSeconds: clampedDays * 86400 });
                await sendModerationDmNotice(targetMember.user, {
                    action,
                    guildName: guild.name,
                    reason,
                    moderatorTag,
                    deleteDays: clampedDays,
                });
                await sendModerationLogNotice(guild, moderationLogChannelId, {
                    action,
                    targetId: targetUserId,
                    moderatorId: req.user.id,
                    reason,
                    deleteDays: clampedDays,
                });
                return res.json({ success: true, message: 'Uzytkownik zostal zbanowany.' });
            }

            if (action === 'mute') {
                if (!targetMember.moderatable) {
                    return res.status(400).json({ success: false, error: 'Bot nie moze wyciszyc tego uzytkownika.' });
                }
                const durationMs = parseMuteDurationMs(req.body?.duration);
                if (!durationMs) {
                    return res.status(400).json({ success: false, error: 'Podaj poprawny czas, np. 30m, 2h, 1d.' });
                }
                if (durationMs > 28 * 24 * 60 * 60 * 1000) {
                    return res.status(400).json({ success: false, error: 'Maksymalny czas wyciszenia to 28 dni.' });
                }
                await targetMember.timeout(durationMs, reason);
                const durationText = String(req.body?.duration || '').trim() || `${Math.floor(durationMs / 60000)}m`;
                await sendModerationDmNotice(targetMember.user, {
                    action,
                    guildName: guild.name,
                    reason,
                    moderatorTag,
                    durationText,
                });
                await sendModerationLogNotice(guild, moderationLogChannelId, {
                    action,
                    targetId: targetUserId,
                    moderatorId: req.user.id,
                    reason,
                    durationText,
                });
                return res.json({ success: true, message: 'Uzytkownik zostal wyciszony.' });
            }

            return res.status(400).json({ success: false, error: 'Nieobslugiwana akcja.' });
        } catch (error) {
            console.error('[DASHBOARD_MEMBERS_MODERATE]', error);
            return res.status(500).json({ success: false, error: 'Blad serwera podczas wykonywania akcji.' });
        }
    });

    router.get('/dashboard/:guildId/music', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            res.render('dashboard/music', {
                pageTitle: `Muzyka – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId: req.params.guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
            });
        } catch (err) {
            console.error('[DASHBOARD_MUSIC]', err);
            res.redirect(`/dashboard/${req.params.guildId}`);
        }
    });

    router.get('/dashboard/:guildId/embed-builder', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'embed-builder',
                bot,
            );
            if (!hasSectionAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Kreator embedów.');
                return res.redirect('/dashboard');
            }

            const guildId = req.params.guildId;
            const previewName = bot?.config?.name || bot?.user?.username || 'Ptaszunio';
            const previewAvatar = bot?.user?.displayAvatarURL?.({ size: 128, extension: 'png' }) || 'https://cdn.discordapp.com/embed/avatars/0.png';

            res.render('dashboard/embed-builder', {
                pageTitle: `Kreator embedów – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                previewName,
                previewAvatar,
                bot,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in GET /dashboard/:guildId/embed-builder:', error);
            req.flash && req.flash('error_msg', 'Wystąpił błąd podczas ładowania kreatora embedów.');
            res.redirect(`/dashboard/${req.params.guildId}`);
        }
    });

    router.get('/dashboard/:guildId/embed-builder/channels', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;
            return res.json(listSendableTextChannels(guild));
        } catch (error) {
            console.error('[WEB_ERROR] Error in GET /dashboard/:guildId/embed-builder/channels:', error);
            return res.status(500).json([]);
        }
    });

    router.post('/dashboard/:guildId/embed-builder/send', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const channelId = String(req.body?.channelId || '').trim();
            if (!/^\d{17,20}$/.test(channelId)) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowy kanał.' });
            }

            const channel = guild.channels.cache.get(channelId);
            if (!channel || typeof channel.send !== 'function') {
                return res.status(404).json({ success: false, error: 'Nie znaleziono kanału.' });
            }

            const me = guild.members.me;
            const perms = me?.permissionsIn?.(channel);
            if (!perms?.has(['ViewChannel', 'SendMessages'])) {
                return res.status(403).json({ success: false, error: 'Bot nie ma uprawnień do wysyłania na tym kanale.' });
            }

            const content = clampString(req.body?.content, 2000) || '';
            const embed = sanitizeEmbed(req.body?.embed);
            const hasEmbed = Object.keys(embed).some((k) => embed[k] !== undefined);

            if (!content && !hasEmbed) {
                return res.status(400).json({ success: false, error: 'Wiadomość jest pusta.' });
            }

            await channel.send({
                content: content || undefined,
                embeds: hasEmbed ? [embed] : [],
                allowedMentions: { parse: [] },
            });

            return res.json({ success: true });
        } catch (error) {
            console.error('[WEB_ERROR] Error in POST /dashboard/:guildId/embed-builder/send:', error);
            const msg = String(error?.message || '').trim();
            const safeMsg = msg ? msg.slice(0, 180) : '';
            return res
                .status(500)
                .json({ success: false, error: safeMsg ? `Nie udało się wysłać: ${safeMsg}` : 'Błąd serwera podczas wysyłania.' });
        }
    });

    router.get('/dashboard/:guildId/compv2-builder', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'compv2-builder',
                bot,
            );
            if (!hasSectionAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Kreator CompV2.');
                return res.redirect('/dashboard');
            }

            const guildId = req.params.guildId;
            const previewName = bot?.config?.name || bot?.user?.username || 'Ptaszunio';
            const previewAvatar =
                bot?.user?.displayAvatarURL?.({ size: 128, extension: 'png' }) ||
                bot?.user?.displayAvatarURL?.({ size: 128 }) ||
                'https://cdn.discordapp.com/embed/avatars/0.png';

            res.render('dashboard/compv2-builder', {
                pageTitle: `Kreator CompV2 – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                previewName,
                previewAvatar,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in GET /dashboard/:guildId/compv2-builder:', error);
            req.flash && req.flash('error_msg', 'Wystąpił błąd podczas ładowania kreatora CompV2.');
            res.redirect(`/dashboard/${req.params.guildId}`);
        }
    });

    router.get('/dashboard/:guildId/compv2-builder/channels', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;
            return res.json(listSendableTextChannels(guild));
        } catch (error) {
            console.error('[WEB_ERROR] Error in GET /dashboard/:guildId/compv2-builder/channels:', error);
            return res.status(500).json([]);
        }
    });

    router.post('/dashboard/:guildId/compv2-builder/send', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const channelId = String(req.body?.channelId || '').trim();
            if (!/^\d{17,20}$/.test(channelId)) {
                return res.status(400).json({ success: false, error: 'Nieprawidłowy kanał.' });
            }

            const channel = guild.channels.cache.get(channelId);
            if (!channel || typeof channel.send !== 'function') {
                return res.status(404).json({ success: false, error: 'Nie znaleziono kanału.' });
            }

            const me = guild.members.me;
            const perms = me?.permissionsIn?.(channel);
            if (!perms?.has(['ViewChannel', 'SendMessages'])) {
                return res.status(403).json({ success: false, error: 'Bot nie ma uprawnień do wysyłania na tym kanale.' });
            }

            const payload = req.body && typeof req.body === 'object' ? req.body : {};
            const accentHex = typeof payload.container?.accentColor === 'string' ? payload.container.accentColor : null;
            const accent = parseColor(accentHex) ?? 0x6c53ff;

            const messageContent = clampString(payload?.content, 2000) || '';
            const blocks = Array.isArray(payload.blocks) ? payload.blocks : [];
            if (!blocks.length && !messageContent.trim()) {
                return res.status(400).json({ success: false, error: 'Dodaj treść lub przynajmniej jeden blok.' });
            }
            if (blocks.length > 50) {
                return res.status(400).json({ success: false, error: 'Za dużo bloków (maks 50).' });
            }

            const parseEmojiInput = (raw) => {
                const value = String(raw || '').trim();
                if (!value) return null;
                const m = value.match(/^<(a?):([a-zA-Z0-9_]{2,32}):([0-9]{17,20})>$/);
                if (m) return { animated: m[1] === 'a', name: m[2], id: m[3] };
                return { name: value };
            };

            const container = new ContainerBuilder().setAccentColor(accent);

            for (const block of blocks) {
                const type = String(block?.type || '').trim();
                if (!type) continue;

                if (type === 'text') {
                    const content = clampString(block?.content, 4000) || '';
                    if (!content.trim()) continue;
                    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
                    continue;
                }

                if (type === 'separator') {
                    const divider = block?.divider !== false;
                    const spacingRaw = String(block?.spacing || 'small').toLowerCase();
                    const spacing = spacingRaw === 'large' ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small;
                    const sep = new SeparatorBuilder().setDivider(!!divider).setSpacing(spacing);
                    container.addSeparatorComponents(sep);
                    continue;
                }

                if (type === 'section') {
                    const content = clampString(block?.content, 4000) || '';
                    const accessoryType = String(block?.accessoryType || 'button').toLowerCase();

                    const sec = new SectionBuilder();
                    if (content.trim()) {
                        sec.addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
                    } else {
                        sec.addTextDisplayComponents(new TextDisplayBuilder().setContent(' '));
                    }

                    if (accessoryType === 'thumbnail') {
                        const url = safeHttpUrl(block?.thumbnail?.url);
                        if (!url) {
                            return res.status(400).json({ success: false, error: 'Sekcja: nieprawidłowy URL miniaturki.' });
                        }
                        const thumb = new ThumbnailBuilder().setURL(url);
                        const desc = clampString(block?.thumbnail?.description, 200);
                        if (desc) thumb.setDescription(desc);
                        if (typeof block?.thumbnail?.spoiler === 'boolean') {
                            thumb.setSpoiler(block.thumbnail.spoiler);
                        }
                        sec.setThumbnailAccessory(thumb);
                    } else {
                        const label = clampString(block?.button?.label, 80);
                        const url = safeHttpUrl(block?.button?.url);
                        if (!label || !url) {
                            return res.status(400).json({ success: false, error: 'Sekcja: przycisk wymaga etykiety i linku.' });
                        }
                        const btn = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
                        const emoji = parseEmojiInput(block?.button?.emoji);
                        if (emoji) btn.setEmoji(emoji);
                        sec.setButtonAccessory(btn);
                    }

                    container.addSectionComponents(sec);
                    continue;
                }

                if (type === 'row') {
                    const btnsIn = Array.isArray(block?.buttons) ? block.buttons.slice(0, 5) : [];
                    const btns = [];
                    for (const btnRaw of btnsIn) {
                        const label = clampString(btnRaw?.label, 80);
                        const url = safeHttpUrl(btnRaw?.url);
                        if (!label || !url) continue;
                        const btn = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
                        const emoji = parseEmojiInput(btnRaw?.emoji);
                        if (emoji) btn.setEmoji(emoji);
                        btns.push(btn);
                    }
                    if (!btns.length) continue;
                    container.addActionRowComponents(new ActionRowBuilder().addComponents(...btns));
                    continue;
                }

                if (type === 'gallery') {
                    const itemsIn = Array.isArray(block?.items) ? block.items.slice(0, 10) : [];
                    const items = [];
                    for (const itemRaw of itemsIn) {
                        const url = safeHttpUrl(itemRaw?.url);
                        if (!url) continue;
                        const it = new MediaGalleryItemBuilder().setURL(url);
                        const desc = clampString(itemRaw?.description, 200);
                        if (desc) it.setDescription(desc);
                        if (typeof itemRaw?.spoiler === 'boolean') it.setSpoiler(itemRaw.spoiler);
                        items.push(it);
                    }
                    if (!items.length) continue;
                    container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(...items));
                    continue;
                }
            }

            if (!blocks.length) {
                await channel.send({
                    content: messageContent,
                    allowedMentions: { parse: [] },
                });
            } else {
                await channel.send({
                    content: messageContent || undefined,
                    flags: ['IsComponentsV2'],
                    components: [container],
                    allowedMentions: { parse: [] },
                });
            }

            return res.json({ success: true });
        } catch (error) {
            console.error('[WEB_ERROR] Error in POST /dashboard/:guildId/compv2-builder/send:', error);
            const msg = String(error?.message || '').trim();
            const safeMsg = msg ? msg.slice(0, 180) : '';
            return res
                .status(500)
                .json({ success: false, error: safeMsg ? `Nie udało się wysłać: ${safeMsg}` : 'Błąd serwera podczas wysyłania.' });
        }
    });

    router.get('/api/dashboard/:guildId/music', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const player = getLavalinkPlayer(bot, guild.id);
            const remotePlayer = player ? null : await getRemoteLavalinkPlayer(bot, guild.id);
            const payload = await buildMusicState(bot, player, remotePlayer);
            return res.json(payload);
        } catch (error) {
            console.error('[DASHBOARD_MUSIC_STATUS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać stanu muzyki.' });
        }
    });

    router.get('/api/dashboard/:guildId/music/lyrics', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const player = getLavalinkPlayer(bot, guild.id);
            const currentTrack = player?.queue?.current || player?.queue?.tracks?.[0] || null;
            if (!currentTrack) {
                return res.status(404).json({ success: false, error: 'Brak aktualnie odtwarzanego utworu.' });
            }

            const lyricsResult =
                typeof bot.musicControls?.fetchLyrics === 'function'
                    ? await bot.musicControls.fetchLyrics(currentTrack)
                    : null;

            return res.json({
                success: true,
                source: lyricsResult?.source || null,
                lyrics: lyricsResult?.lyrics || null,
            });
        } catch (error) {
            console.error('[DASHBOARD_MUSIC_LYRICS]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się pobrać tekstu utworu.' });
        }
    });

    router.post('/api/dashboard/:guildId/music/control', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const player = getLavalinkPlayer(bot, guild.id);
            if (!player) {
                return res.status(400).json({ success: false, error: 'Nie ma aktywnego odtwarzacza.' });
            }

            const action = String(req.body?.action || '')
                .trim()
                .toLowerCase();

            switch (action) {
                case 'shuffle':
                    if (typeof player.queue?.shuffle === 'function') {
                        await player.queue.shuffle();
                        return res.json({ success: true });
                    }
                    return res.status(400).json({ success: false, error: 'Nie udało się przetasować kolejki.' });

                case 'previous': {
                    const previousTrack = Array.isArray(player.queue?.previous) ? player.queue.previous[0] : null;
                    if (!previousTrack) {
                        if (player.queue?.current && typeof player.seek === 'function') {
                            await player.seek(0);
                            return res.json({ success: true });
                        }
                        return res.status(400).json({ success: false, error: 'Brak poprzedniego utworu.' });
                    }

                    if (player.queue?.current) {
                        player.queue.tracks.unshift(player.queue.current);
                    }
                    player.queue.current = previousTrack;
                    player.queue.previous.shift();
                    await player.play({ clientTrack: previousTrack, noReplace: false });
                    return res.json({ success: true });
                }

                case 'pause-toggle':
                    if (player.paused) {
                        await player.resume();
                        return res.json({ success: true });
                    }
                    await player.pause();
                    return res.json({ success: true });

                case 'skip':
                    if (!Array.isArray(player.queue?.tracks) || player.queue.tracks.length === 0) {
                        await player.destroy();
                        return res.json({ success: true });
                    }
                    await player.skip(0, false);
                    return res.json({ success: true });

                case 'stop':
                    await player.destroy();
                    return res.json({ success: true });

                case 'loop': {
                    const currentMode = String(player.repeatMode || 'off');
                    const nextMode = currentMode === 'off' ? 'track' : currentMode === 'track' ? 'queue' : 'off';
                    await player.setRepeatMode(nextMode);
                    return res.json({ success: true, repeatMode: nextMode });
                }

                case 'stay-toggle': {
                    const nextState = !Boolean(player.getData('stayInChannel'));
                    player.setData('stayInChannel', nextState);
                    if (nextState) {
                        const pendingDestroy = player.getData('music_destroyTimeout');
                        if (pendingDestroy) {
                            clearTimeout(pendingDestroy);
                            player.setData('music_destroyTimeout', null);
                        }
                    }
                    return res.json({ success: true, stayInChannel: nextState });
                }

                default:
                    return res.status(400).json({ success: false, error: 'Nieobsługiwana akcja.' });
            }
        } catch (error) {
            console.error('[DASHBOARD_MUSIC_CONTROL]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się wykonać akcji.' });
        }
    });

    router.post('/api/dashboard/:guildId/music/volume', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const player = getLavalinkPlayer(bot, guild.id);
            if (!player) {
                return res.status(400).json({ success: false, error: 'Nie ma aktywnego odtwarzacza.' });
            }

            const volume = Number.parseInt(req.body?.volume, 10);
            if (!Number.isFinite(volume) || volume < 0 || volume > 150) {
                return res.status(400).json({ success: false, error: 'Głośność musi być między 0 a 150.' });
            }

            await player.setVolume(volume);
            return res.json({ success: true, volume });
        } catch (error) {
            console.error('[DASHBOARD_MUSIC_VOLUME]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się ustawić głośności.' });
        }
    });

    router.post('/api/dashboard/:guildId/music/filter', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuildApi(req, res);
            if (!guild) return;

            const player = getLavalinkPlayer(bot, guild.id);
            if (!player) {
                return res.status(400).json({ success: false, error: 'Nie ma aktywnego odtwarzacza.' });
            }

            const filter = String(req.body?.filter || '')
                .trim()
                .toLowerCase();
            if (!filter) {
                return res.status(400).json({ success: false, error: 'Nie podano filtra.' });
            }

            if (typeof bot.musicControls?.applyNamedFilter !== 'function') {
                return res.status(500).json({ success: false, error: 'Panel filtrów nie jest dostępny.' });
            }

            await bot.musicControls.applyNamedFilter(player, filter);
            return res.json({ success: true });
        } catch (error) {
            console.error('[DASHBOARD_MUSIC_FILTER]', error);
            return res.status(500).json({ success: false, error: 'Nie udało się ustawić filtra.' });
        }
    });

    router.get('/dashboard/:guildId/guides', ensureAuthenticated, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const hasSectionAccess = await verifySettingsSectionRoleAccess(
                req.user.id,
                req.params.guildId,
                'guides',
                bot,
            );
            if (!hasSectionAccess) {
                req.flash && req.flash('error_msg', 'Nie masz dostępu do sekcji Poradniki.');
                return res.redirect(`/dashboard/${req.params.guildId}`);
            }

            const { guildId } = req.params;
            await ensureDashboardGuidesTable();

            const guideRows = await db.query(
                `SELECT id, section_key, title, short_description, content, media_url, media_type, sort_order, created_at
           FROM dashboard_guides
          WHERE is_published = 1
          ORDER BY sort_order ASC, id DESC`,
            );

            const guides = (guideRows || []).map((guideRow) => buildGuideViewModel(guildId, guideRow));
            const sectionFilters = Array.from(
                new Map(guides.map((guide) => [guide.sectionKey, guide.sectionLabel])).entries(),
            ).map(([key, label]) => ({ key, label }));

            res.render('dashboard/guides', {
                pageTitle: `Poradniki – ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                guides,
                sectionFilters,
                sectionOptions: DASHBOARD_GUIDE_SECTIONS,
                canManageGuides: canManageDashboardGuides(req.user?.id, bot, res.locals.isAdmin),
                guideStatus: {
                    saved: req.query.saved === '1',
                    error: typeof req.query.error === 'string' ? req.query.error : '',
                },
            });
        } catch (err) {
            console.error('[DASHBOARD_GUIDES]', err);
            res.redirect(`/dashboard/${req.params.guildId}`);
        }
    });

    router.post('/dashboard/:guildId/guides', ensureAuthenticated, handleDashboardGuideUpload, async (req, res) => {
        try {
            const guild = await authoriseGuild(req, res);
            if (!guild) return;

            const { guildId } = req.params;
            const canManageGuides = canManageDashboardGuides(req.user?.id, bot, res.locals.isAdmin);
            if (!canManageGuides) {
                return res.redirect(
                    `/dashboard/${guildId}/guides?error=${encodeURIComponent('Tylko developerka może dodawać poradniki.')}`,
                );
            }

            if (req.fileValidationError || req.guideUploadError) {
                const errorMessage = req.fileValidationError || req.guideUploadError;
                return res.redirect(`/dashboard/${guildId}/guides?error=${encodeURIComponent(errorMessage)}`);
            }

            await ensureDashboardGuidesTable();

            const title = String(req.body.title || '').trim();
            const sectionKey = String(req.body.sectionKey || '').trim();
            const shortDescription = String(req.body.shortDescription || '').trim();
            const content = String(req.body.content || '').trim();
            const mediaSrc = String(req.body.mediaSrc || '').trim();
            const parsedSortOrder = Number.parseInt(req.body.sortOrder, 10);
            const sortOrder = Number.isFinite(parsedSortOrder) ? parsedSortOrder : 0;

            if (!title) {
                return res.redirect(
                    `/dashboard/${guildId}/guides?error=${encodeURIComponent('Tytuł poradnika jest wymagany.')}`,
                );
            }

            if (!DASHBOARD_GUIDE_SECTION_MAP.has(sectionKey)) {
                return res.redirect(
                    `/dashboard/${guildId}/guides?error=${encodeURIComponent('Wybierz poprawną sekcję poradnika.')}`,
                );
            }

            let mediaUrl = mediaSrc || null;
            let mediaType = mediaUrl ? detectGuideMediaType(mediaUrl) : null;

            if (req.file) {
                mediaUrl = `/uploads/guides/${req.file.filename}`;
                mediaType = detectGuideMediaType(mediaUrl, req.file.mimetype);
            }

            const now = Date.now();
            await db.execute(
                `INSERT INTO dashboard_guides (
           section_key, title, short_description, content, media_url, media_type, sort_order, is_published, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
                [
                    sectionKey,
                    title,
                    shortDescription || null,
                    content || null,
                    mediaUrl,
                    mediaType,
                    sortOrder,
                    req.user.id,
                    now,
                    now,
                ],
            );

            return res.redirect(`/dashboard/${guildId}/guides?saved=1`);
        } catch (err) {
            console.error('[DASHBOARD_GUIDES_CREATE]', err);
            return res.redirect(
                `/dashboard/${req.params.guildId}/guides?error=${encodeURIComponent('Nie udało się zapisać poradnika.')}`,
            );
        }
    });

    return router;
};

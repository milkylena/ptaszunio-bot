const instance = require('../config/instance');
const {
    MessageFlags,
    AttachmentBuilder,
    PermissionsBitField,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SectionBuilder,
    MediaGalleryBuilder,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    EmbedBuilder,
} = require('discord.js');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const Groq = require('groq-sdk');
const quick = require('quick.db');
const db = require('../utils/mysql');
const { download } = require('@distube/yt-dlp');
const { createCompV2OnSyntax } = require('../utils/compv2syntax.js');
const { getWarsawDateString } = require('../utils/time');
const { botBumpData } = require('../utils/bumpRuntime');
const { timeStamp } = require('console');
const bumpTimers = new Map();
const { reminderStart } = require('../handlers/bumpReminder.js');
const { handleMessageLeveling } = require('../utils/levelSystem');
const { handleStickyMessageOnIncoming } = require('../utils/stickyMessages');
const antiRaid = require('../utils/antiRaid');
const {
    getGuildAiChatSettings,
    generateAiReply,
    getConversationHistory,
    pushConversationMessage,
    DEFAULT_TRIGGER,
} = require('../utils/aiChat');
const { createLiveEmoji } = require('../utils/emoji');

const EMOJI_NO = createLiveEmoji(process.env, 'NO', '<a:No:1376280947669864479>');
const EMOJI_YES = createLiveEmoji(process.env, 'YES', '<a:check_yes:1376280971141447882>');
const EMOJI_INFO = createLiveEmoji(process.env, 'LINK', '<:topggDotPurple:1381737706878537858>');
const EMOJI_YES_BLUE = createLiveEmoji(process.env, 'YES_BLUE', '<a:niebienkicheck:1486061970548457693>');
const EMOJI_SHIELD = createLiveEmoji(process.env, 'SHIELD', '<:shield:1486065112426221618>');
const EMOJI_INFO_BLUE = createLiveEmoji(process.env, 'INFO_BLUE', '<:information:1486065140880248903>');
const EMOJI_CZAS = createLiveEmoji(process.env, 'TIME', '<:timer:1486065091135799478>');

function getEmojiNo(bot) {
    return bot.config?.emoji?.no || '❌';
}

function getMessageCommandLike(content = '') {
    const trimmed = String(content || '').trim();
    if (!trimmed) return 'brak';
    if (!trimmed.startsWith('/')) return 'nie';
    return trimmed.split(/\s+/).slice(0, 3).join(' ');
}

async function logMessageError(bot, scope, message, error, extra = {}) {
    try {
        const guildName = message.guild?.name || 'DM';
        const guildId = message.guild?.id || 'N/A';
        const channelName = message.channel?.name
            ? `#${message.channel.name}`
            : `Channel(${message.channel?.id || 'N/A'})`;
        const channelId = message.channel?.id || 'N/A';
        const userTag = message.author?.tag || 'Unknown';
        const userId = message.author?.id || 'N/A';
        const content = String(message.content || '');
        const contentPreview = content.length > 180 ? `${content.slice(0, 180)}...` : content || 'brak';
        const attachmentCount = message.attachments?.size || 0;
        const messageLink =
            message.guild && message.id
                ? `https://discord.com/channels/${message.guild.id}/${message.channel.id}/${message.id}`
                : 'N/A';
        const commandLike = getMessageCommandLike(content);
        const errorName = error?.name || 'UnknownError';
        const errorMsg = error?.message || String(error);
        const stackFirst = (error?.stack || '').split('\n')[0] || 'Brak stack trace';

        const extraDetails = Object.entries(extra)
            .map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
            .join(' | ');

        await bot.logger.error(
            `[${scope}] Blad podczas przetwarzania messageCreate`,
            `Co sie stalo: ${errorName} - ${errorMsg}`,
            `Uzytkownik: ${userTag} (${userId})`,
            `Serwer: ${guildName} (${guildId})`,
            `Kanal: ${channelName} (${channelId})`,
            `Komenda/uzycie: ${commandLike}`,
            `Wiadomosc (${content.length} znakow): ${contentPreview}`,
            `Zalaczniki: ${attachmentCount}`,
            `Link do wiadomosci: ${messageLink}`,
            `Stack (pierwsza linia): ${stackFirst}`,
            extraDetails ? `Szczegoly: ${extraDetails}` : 'Szczegoly: brak',
        );
    } catch (logError) {
        bot.logger.error(`[${scope}] Nie udalo sie zalogowac szczegolow bledu: ${logError?.message || logError}`);
    }
}

const REVIEWS_CHANNEL_ID = instance.reviewsChannelId;
const REVIEW_MIN_LENGTH = 50;
const REVIEW_MAX_LENGTH = 1000;
const PARTNERSHIP_COOLDOWN = 3 * 24 * 60 * 60;
const NITRO_GIFT_ALERT_USER_IDS = instance.alertUserIds;
const NITRO_GIFT_REGEX = /\b(?:https?:\/\/)?(?:www\.)?(?:discord\.gift|discord(?:app)?\.com\/gifts)\/([a-zA-Z0-9-]+)\b/gi;
const aiReplyCooldown = new Map();
const aiErrorLogCooldown = new Map();
const AUTO_LINK_MAX_DISCORD_FILE_BYTES = 24 * 1024 * 1024;
const AUTO_LINK_MIN_VALID_FILE_BYTES = 1024;
const AUTO_LINK_YTDLP_TIMEOUT_MS = 120000;

let autoLinkYtDlpReadyPromise = null;
let autoLinkYtDlpBinaryPathPromise = null;

function ensureAutoLinkYtDlpReady() {
    if (!autoLinkYtDlpReadyPromise) {
        autoLinkYtDlpReadyPromise = download().catch(() => null);
    }
    return autoLinkYtDlpReadyPromise;
}

function getAutoLinkYtDlpBinaryPath() {
    const resolved = require.resolve('@distube/yt-dlp');
    const distDir = path.dirname(resolved);
    const filename = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
    return path.join(distDir, '..', 'bin', filename);
}

function getAutoLinkYtDlpCandidatePaths() {
    const resolved = require.resolve('@distube/yt-dlp');
    const distDir = path.dirname(resolved);
    const binDir = path.join(distDir, '..', 'bin');
    return [
        getAutoLinkYtDlpBinaryPath(),
        path.join(binDir, 'yt-dlp'),
        path.join(binDir, 'yt-dlp.exe'),
    ];
}

function runAutoLinkYtDlp(binaryPath, args, timeoutMs = AUTO_LINK_YTDLP_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        const child = spawn(binaryPath, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stdout = '';
        let stderr = '';
        let done = false;

        const timeout = setTimeout(() => {
            if (done) return;
            done = true;
            child.kill('SIGKILL');
            reject(new Error('Przekroczono limit czasu pobierania.'));
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString();
        });

        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString();
        });

        child.on('error', (error) => {
            if (done) return;
            done = true;
            clearTimeout(timeout);
            reject(error);
        });

        child.on('close', (code) => {
            if (done) return;
            done = true;
            clearTimeout(timeout);

            if (code === 0) {
                resolve({ stdout, stderr });
                return;
            }

            const reason = (stderr || stdout || '').trim() || `yt-dlp zakończył się kodem ${code}`;
            reject(new Error(reason));
        });
    });
}

function runAutoLinkYtDlpWithPython(binaryPath, args, timeoutMs = AUTO_LINK_YTDLP_TIMEOUT_MS) {
    const pythonBin = process.platform === 'win32' ? 'python' : '/usr/bin/python3';
    return runAutoLinkYtDlp(pythonBin, [binaryPath, ...args], timeoutMs);
}

async function runAutoLinkYtDlpWithRetry(binaryPath, args, retries = 2) {
    let lastError = null;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
            return await runAutoLinkYtDlp(binaryPath, args);
        } catch (error) {
            lastError = error;
            const message = String(error?.message || error);
            if (/ETXTBSY|EBUSY|EACCES|ENOEXEC/i.test(message)) {
                try {
                    return await runAutoLinkYtDlpWithPython(binaryPath, args);
                } catch (pythonError) {
                    lastError = pythonError;
                }
            }
            const isBusy = /ETXTBSY|EBUSY/i.test(message);
            if (!isBusy || attempt === retries) break;
        }
    }

    throw lastError || new Error('Nieznany błąd uruchomienia yt-dlp.');
}

async function resolveAutoLinkWorkingYtDlpBinary() {
    if (autoLinkYtDlpBinaryPathPromise) return autoLinkYtDlpBinaryPathPromise;

    autoLinkYtDlpBinaryPathPromise = (async () => {
        const candidates = Array.from(new Set(getAutoLinkYtDlpCandidatePaths()));

        for (const candidate of candidates) {
            try {
                await fs.access(candidate);

                let probe = null;
                try {
                    probe = await runAutoLinkYtDlpWithRetry(candidate, ['--version'], 2);
                } catch (error) {
                    const message = String(error?.message || error);
                    if (!/ETXTBSY|EBUSY|EACCES|ENOEXEC/i.test(message)) {
                        throw error;
                    }
                    probe = await runAutoLinkYtDlpWithPython(candidate, ['--version'], 15000);
                }

                if (/\d{4}\.\d{2}\.\d{2}|\d+\.\d+/.test(String(probe?.stdout || '').trim())) {
                    return candidate;
                }
            } catch {
            }
        }

        throw new Error('Nie znaleziono działającej binarki yt-dlp.');
    })().catch((error) => {
        autoLinkYtDlpBinaryPathPromise = null;
        throw error;
    });

    return autoLinkYtDlpBinaryPathPromise;
}

async function getAutoLinkDownloadedFile(workDir) {
    const entries = await fs.readdir(workDir, { withFileTypes: true });
    const files = entries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .filter((name) => name.startsWith('media.'))
        .filter((name) => !name.endsWith('.part'))
        .filter((name) => !name.endsWith('.json'))
        .filter((name) => !name.endsWith('.webp'))
        .filter((name) => !name.endsWith('.jpg'))
        .filter((name) => !name.endsWith('.jpeg'))
        .filter((name) => !name.endsWith('.png'));

    if (!files.length) return null;

    let best = null;
    for (const fileName of files) {
        const filePath = path.join(workDir, fileName);
        const stat = await fs.stat(filePath).catch(() => null);
        if (!stat?.isFile()) continue;
        if (!best || stat.size > best.size) {
            best = { filePath, size: stat.size };
        }
    }

    return best;
}

async function cleanupAutoLinkMediaFiles(workDir) {
    const entries = await fs.readdir(workDir, { withFileTypes: true }).catch(() => []);
    const toRemove = entries
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .filter((name) => name.startsWith('media.'));

    await Promise.all(
        toRemove.map((name) => fs.rm(path.join(workDir, name), { force: true }).catch(() => null)),
    );
}

function buildAutoLinkDownloadArgs(outputTemplate, mediaUrl, formatSelector) {
    return [
        '--no-playlist',
        '--no-warnings',
        '--no-progress',
        '--restrict-filenames',
        '--no-write-info-json',
        '--no-write-thumbnail',
        '--no-write-comments',
        '--socket-timeout',
        '15',
        '--max-filesize',
        '24M',
        '-f',
        formatSelector,
        '-o',
        outputTemplate,
        mediaUrl,
    ];
}

function extractAutoLinkUrl(content) {
    const text = String(content || '');
    if (!text) return null;

    const urlRegex = /https?:\/\/[^\s<>()]+/gi;
    const matches = [...text.matchAll(urlRegex)].map((m) => m[0]);

    for (const rawUrl of matches) {
        try {
            const parsed = new URL(rawUrl);
            const host = parsed.hostname.toLowerCase();
            const isSupported =
                host.includes('tiktok.com') ||
                host.includes('youtube.com') ||
                host.includes('youtu.be') ||
                host.includes('x.com') ||
                host.includes('twitter.com') ||
                host.includes('reddit.com') ||
                host.includes('instagram.com');
            if (isSupported) return parsed.toString();
        } catch {
        }
    }

    return null;
}

async function downloadAutoLinkAttachment(mediaUrl, requestId) {
    await ensureAutoLinkYtDlpReady();

    const workDir = path.join(os.tmpdir(), 'ptaszunio-link', `msg-${requestId}`);
    await fs.mkdir(workDir, { recursive: true });

    try {
        const ytDlpBinaryPath = await resolveAutoLinkWorkingYtDlpBinary();
        const outputTemplate = path.join(workDir, 'media.%(ext)s');
        const formatAttempts = [
            'bestvideo*[height<=720]+bestaudio/best[height<=720]/best',
            'bestvideo*[vcodec!=none]+bestaudio/best[vcodec!=none]/best',
            'best[vcodec!=none][acodec!=none]/best[vcodec!=none]/best',
            'best',
        ];

        let lastError = null;
        for (const formatSelector of formatAttempts) {
            await cleanupAutoLinkMediaFiles(workDir);
            try {
                const args = buildAutoLinkDownloadArgs(outputTemplate, mediaUrl, formatSelector);
                await runAutoLinkYtDlpWithRetry(ytDlpBinaryPath, args);
                const probe = await getAutoLinkDownloadedFile(workDir);
                if (probe && probe.size >= AUTO_LINK_MIN_VALID_FILE_BYTES) {
                    lastError = null;
                    break;
                }
                lastError = new Error('Pobrany plik jest pusty lub uszkodzony (0 B).');
            } catch (attemptError) {
                lastError = attemptError;
            }
        }

        if (lastError) throw lastError;

        const downloaded = await getAutoLinkDownloadedFile(workDir);
        if (!downloaded) {
            throw new Error('Nie udało się znaleźć pobranego pliku wideo.');
        }
        if (downloaded.size < AUTO_LINK_MIN_VALID_FILE_BYTES) {
            throw new Error('Pobrany plik jest pusty lub uszkodzony (0 B).');
        }
        if (downloaded.size > AUTO_LINK_MAX_DISCORD_FILE_BYTES) {
            throw new Error('Pobrany plik przekracza limit Discorda (24 MB).');
        }

        const ext = path.extname(downloaded.filePath) || '.mp4';
        const fileBuffer = await fs.readFile(downloaded.filePath);
        return {
            buffer: fileBuffer,
            ext,
        };
    } finally {
        await fs.rm(workDir, { recursive: true, force: true }).catch(() => null);
    }
}

const DEV_GROQ_MODERATION_CONFIG = {
    enabled: Boolean(instance.supportGuildId && instance.moderationLogChannelId),
    guildId: instance.supportGuildId,
    excludedCategoryIds: new Set(instance.excludedCategoryIds),
    alertRoleId: instance.alertRoleId,
    logChannelId: instance.moderationLogChannelId,
    model: 'llama-3.1-8b-instant',
    strikeResetMs: 3 * 24 * 60 * 60 * 1000,
    minConfidence: 0.86,
    maxConcurrentModelCalls: 2,
    channelMinModelGapMs: 1500,
    decisionCacheTtlMs: 45_000,
    modelCircuitBackoffMs: 20_000,
    batchWindowMs: 60_000,
    maxBatchMessages: 40,
    rpmLimit: 30,
    rpdLimit: 14_400,
    tpmLimit: 6_000,
    tpdLimit: 500_000,
    minPromptTokenReserve: 1200,
    apiKey: process.env.DEV_GROQ_MOD_API_KEY || process.env.GROQ_API_KEY || '',
};

let devGroqModerationClient = null;
const devGroqModerationCooldown = new Map();
const devGroqModerationStrikes = new Map();
const devGroqModelChannelCooldown = new Map();
const devGroqDecisionCache = new Map();
const devGroqBatchBuffers = new Map();
const devGroqModelState = {
    inFlight: 0,
    circuitOpenUntil: 0,
    minuteWindowStartedAt: 0,
    minuteRequests: 0,
    minuteTokens: 0,
    dayKey: '',
    dayRequests: 0,
    dayTokens: 0,
};
let devGroqModerationTableReady = false;

function getStrikePolicy(strikeCount) {
    if (strikeCount <= 1) {
        return { level: 1, deleteMessage: false, timeoutMinutes: 0, label: 'ostrzeżenie' };
    }
    if (strikeCount === 2) {
        return { level: 2, deleteMessage: true, timeoutMinutes: 0, label: 'usunięcie' };
    }
    if (strikeCount === 3) {
        return { level: 3, deleteMessage: true, timeoutMinutes: 15, label: 'timeout_15m' };
    }
    if (strikeCount === 4) {
        return { level: 4, deleteMessage: true, timeoutMinutes: 180, label: 'timeout_3h' };
    }
    return { level: 5, deleteMessage: true, timeoutMinutes: 1440, label: 'timeout_24h' };
}

async function notifyNitroGiftMentions(message, bot) {
    if (!message?.guild || !message?.content) return;

    const matches = [...String(message.content).matchAll(NITRO_GIFT_REGEX)];
    if (!matches.length) return;

    const giftCodes = [...new Set(matches.map((match) => String(match[1] || '').trim()).filter(Boolean))];
    if (!giftCodes.length) return;
    const giftLinks = [
        ...new Set(
            matches
                .map((match) => String(match[0] || '').trim())
                .filter(Boolean)
                .map((rawLink) => (rawLink.startsWith('http://') || rawLink.startsWith('https://') ? rawLink : `https://${rawLink}`)),
        ),
    ];

    const alertText =
        `Wykryto link do giftu Nitro.\n` +
        `Serwer: ${message.guild.name} (${message.guild.id})\n` +
        `Kanał: #${message.channel?.name || 'nieznany'} (${message.channel?.id || 'nieznany'})\n` +
        `Autor: ${message.author?.tag || 'nieznany'} (${message.author?.id || 'nieznany'})\n` +
        `Kody: ${giftCodes.map((code) => `\`${code}\``).join(', ')}\n` +
        `Linki giftów: ${giftLinks.join(', ')}\n` +
        `Wiadomość: ${message.url}`;

    for (const userId of NITRO_GIFT_ALERT_USER_IDS) {
        try {
            const user = await bot.users.fetch(userId);
            if (user) {
                await user.send(alertText);
            }
        } catch (error) {
            bot.logger?.error?.(
                `[NITRO_GIFT_ALERT] Nie udało się wysłać alertu do ${userId}: ${error?.message || error}`,
            );
        }
    }
}

async function ensureDevGroqModerationTable() {
    if (devGroqModerationTableReady) return;
    await db.execute(`
        CREATE TABLE IF NOT EXISTS guild_groq_moderation_strikes (
            guild_id VARCHAR(64) NOT NULL,
            user_id VARCHAR(64) NOT NULL,
            strike_count INT NOT NULL DEFAULT 0,
            last_strike_at BIGINT NOT NULL DEFAULT 0,
            updated_at BIGINT NOT NULL DEFAULT 0,
            PRIMARY KEY (guild_id, user_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);
    devGroqModerationTableReady = true;
}

function normalizeModerationText(input = '') {
    const confusableMap = {
        а: 'a',
        е: 'e',
        о: 'o',
        р: 'p',
        с: 'c',
        х: 'x',
        і: 'i',
        ј: 'j',
        ѕ: 's',
        Α: 'a',
        Β: 'b',
        Ε: 'e',
        Ζ: 'z',
        Η: 'h',
        Ι: 'i',
        Κ: 'k',
        Μ: 'm',
        Ν: 'n',
        Ο: 'o',
        Ρ: 'p',
        Τ: 't',
        Χ: 'x',
    };

    return String(input || '')
        .replace(/[\u200B-\u200F\u2060\uFEFF]/g, '')
        .split('')
        .map((ch) => confusableMap[ch] || ch)
        .join('')
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

function detectAntiObfuscation(content = '') {
    const raw = String(content || '');
    const normalized = normalizeModerationText(raw);
    const collapsed = normalized.replace(/[^a-z0-9]/g, '');

    const spacedLetters = /(?:\b[a-zA-Z]\s+){3,}[a-zA-Z]\b/.test(raw);
    const unicodeLookalike = /[\u0370-\u03FF\u0400-\u04FF]/.test(raw);
    const shortener =
        /\b(?:https?:\/\/)?(?:bit\.ly|t\.co|tinyurl\.com|cutt\.ly|is\.gd|ow\.ly|rb\.gy|rebrand\.ly|shorturl\.at)\b/i.test(
            normalized,
        );

    const inviteDirect = /discord\s*(?:\.\s*)?(?:gg|com\s*(?:\/|\s*)\s*invite)/i.test(normalized);
    const inviteMasked =
        collapsed.includes('discordgg') ||
        collapsed.includes('discordcominvite') ||
        collapsed.includes('dscgg') ||
        /d[i1l]sc[o0]rd.*(?:gg|invite)/.test(collapsed);

    const suspiciousSignals = [];
    if (spacedLetters) suspiciousSignals.push('spaced_letters');
    if (unicodeLookalike) suspiciousSignals.push('unicode_lookalike');
    if (shortener) suspiciousSignals.push('link_shortener');
    if (inviteDirect) suspiciousSignals.push('invite_direct_pattern');
    if (inviteMasked) suspiciousSignals.push('invite_masked_pattern');

    return {
        normalized,
        collapsed,
        spacedLetters,
        unicodeLookalike,
        shortener,
        inviteDirect,
        inviteMasked,
        suspiciousSignals,
        score: suspiciousSignals.length,
    };
}

function safeTrim(value, len = 900) {
    const str = String(value || '').trim();
    if (!str) return 'brak';
    return str.length > len ? `${str.slice(0, len)}...` : str;
}

function detectLocalAbuse(content = '') {
    const raw = String(content || '');
    const normalized = normalizeModerationText(raw);

    const vulgarPatterns = [
        /\bk+u+r+w+[aeyio]?\b/i,
        /\bj+e+b+a+[cć]?\b/i,
        /\bp+i+e+r+d+o+l+[a-z]*\b/i,
        /\bc+h+u+j+[a-z]*\b/i,
        /\bc+i+p+[a-z]*\b/i,
        /\bd+e+b+i+l+[a-z]*\b/i,
        /\bz+j+e+b+[a-z]*\b/i,
        /\bs+p+i+e+r+d+[a-z]*\b/i,
    ];

    const vulgarMatchCount = vulgarPatterns.reduce((acc, rx) => acc + (rx.test(normalized) ? 1 : 0), 0);
    const hasSingleVulgar = vulgarMatchCount === 1;
    const hasMultiVulgar = vulgarMatchCount >= 2;
    const hasDirectedInsult =
        /\b(?:ty|ciebie|ciebie|tobie|jeste[sś]|jestes|debil|idiot[aoy]|pizd[oae]|kurw[oae]|chuj[uoa]?)\b/i.test(
            normalized,
        ) && /\b(?:ty|jestes|jeste[sś]|to|taki|taka|jeban[aey]?|kurw[aey]?|debil[a-z]*)\b/i.test(normalized);
    const hasAggroPunctuation = /!{2,}|\?{2,}/.test(raw);

    const vulgar = hasMultiVulgar || hasDirectedInsult || (hasSingleVulgar && hasAggroPunctuation);
    const repeatedChars = /(.)\1{8,}/i.test(raw);
    const repeatedWord = /\b(\p{L}{2,})\b(?:\s+\1\b){4,}/iu.test(normalized);
    const lines = normalized.split(/\n+/).filter((x) => x.trim().length > 0);
    const tooManyLines = lines.length >= 8;

    const upperChars = (raw.match(/[A-ZĄĆĘŁŃÓŚŹŻ]/g) || []).length;
    const letterChars = (raw.match(/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/g) || []).length;
    const capsRatio = letterChars > 0 ? upperChars / letterChars : 0;
    const allCapsSpam = letterChars >= 20 && capsRatio > 0.78;

    const triggered = vulgar || repeatedChars || repeatedWord || tooManyLines || allCapsSpam;
    const severity = vulgar || repeatedWord || (repeatedChars && allCapsSpam) ? 'high' : triggered ? 'medium' : 'low';

    const signals = [];
    if (vulgar) signals.push('wulgaryzmy');
    if (repeatedChars) signals.push('powtarzane_znaki');
    if (repeatedWord) signals.push('powtarzane_slowa');
    if (tooManyLines) signals.push('zalew_liniami');
    if (allCapsSpam) signals.push('caps_flood');

    return {
        triggered,
        severity,
        signals,
        reason: signals.length ? `lokalne wykrycie: ${signals.join(', ')}` : 'brak',
    };
}

function isLikelySafeMessageForModel(message, content, anti, hasAttachments) {
    const txt = String(content || '');
    const hasUrl = /(https?:\/\/|www\.)/i.test(txt);
    const mentionCount = (message.mentions?.users?.size || 0) + (message.mentions?.roles?.size || 0);

    return (
        anti.score === 0 &&
        !hasUrl &&
        !message.mentions?.everyone &&
        mentionCount === 0 &&
        txt.length > 0 &&
        txt.length <= 220
    );
}

function shouldSendToModerationModel(message, content, anti, hasAttachments) {
    const txt = String(content || '').trim();
    if (!txt && !hasAttachments) return false;

    const hasUrl = /(https?:\/\/|www\.)/i.test(txt);
    const hasDiscordInvite = /discord\s*(?:\.\s*)?(?:gg|com\s*(?:\/|\s*)\s*invite)/i.test(txt);
    const mentionCount = (message.mentions?.users?.size || 0) + (message.mentions?.roles?.size || 0);
    const hasMassMention = !!message.mentions?.everyone || mentionCount >= 4;
    const hasSuspiciousLength = txt.length >= 450;

    if (hasDiscordInvite || anti.inviteDirect || anti.inviteMasked) return true;
    if (hasUrl || anti.shortener) return true;
    if (anti.score > 0) return true;
    if (hasMassMention || hasSuspiciousLength) return true;
    if (hasAttachments && txt.length > 0 && (hasUrl || anti.score > 0 || hasMassMention)) return true;

    return false;
}

function isLikelyNeutralDiscussion(content, anti) {
    const txt = String(content || '').trim();
    if (!txt) return false;

    const normalized = anti?.normalized || normalizeModerationText(txt);
    const hasUrl = /(https?:\/\/|www\.|discord\s*(?:\.\s*)?(?:gg|com\s*(?:\/|\s*)\s*invite))/i.test(txt);
    const hasContactLead = /\b(?:napisz(?:cie)?|pw|priv|dm|kontakt|zapraszam|wbija(?:j|jcie)|dolacz(?:aj|cie)|wejdz(?:cie)?|kup|sprzedam|promka|rabat|kod)\b/i.test(normalized);
    const hasConcreteAdMarkers = /\b(?:discord|gg|invite|link|http|www|bit\.ly|tinyurl|cutt\.ly)\b/i.test(normalized);
    const looksConversational = /\b(?:wydaje mi sie|moze byc|przydatn|nie wiadomo|czemu|chyba|na innych|platna opcja|opcja|funkcja|dziala|przyda sie)\b/i.test(normalized);

    if (hasUrl || hasConcreteAdMarkers || hasContactLead) return false;
    return looksConversational;
}

function isLikelyPolicyQuestion(content = '') {
    const txt = String(content || '').trim();
    if (!txt || txt.length > 260) return false;

    const normalized = normalizeModerationText(txt);
    const hasQuestionMark = txt.includes('?');
    const hasQuestionLead = /\b(?:czy|mozna|moze|wolno|jak|kiedy|za co)\b/i.test(normalized);
    const hasPolicyContext =
        /\b(?:regulamin|zasad(?:a|y)|dozwolon(?:e|a)|zakazan(?:e|a)|ostrzez(?:enie|enia)|warn|ban|mute|timeout|moderac(?:ja|ji))\b/i.test(
            normalized,
        );
    const hasSensitiveTopic =
        /\b(?:wyzywac|wyzywanie|obrazac|obraza(?:nie|c)|bluzgac|bluzgi|przeklinac|wulgaryzm(?:y|ow)?|kurw[a-z]*|jeb[a-z]*)\b/i.test(
            normalized,
        );

    const hasDirectMention = /<@!?\d+>|<@&\d+>|@everyone|@here/i.test(txt);
    const hasImperativeAttack =
        /\b(?:wyzywaj|wyzywajcie|obrazaj|obrazajcie|bluzgaj|bluzgajcie|cisnij|cisnijcie)\b/i.test(normalized);

    return (hasQuestionMark || hasQuestionLead) && hasSensitiveTopic && (hasPolicyContext || hasQuestionLead) && !hasDirectMention && !hasImperativeAttack;
}

function getCachedModerationDecision(cacheKey) {
    const entry = devGroqDecisionCache.get(cacheKey);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        devGroqDecisionCache.delete(cacheKey);
        return null;
    }
    return entry.decision || null;
}

function setCachedModerationDecision(cacheKey, decision) {
    devGroqDecisionCache.set(cacheKey, {
        decision,
        expiresAt: Date.now() + DEV_GROQ_MODERATION_CONFIG.decisionCacheTtlMs,
    });
}

function getUtcDayKey(ts = Date.now()) {
    return new Date(ts).toISOString().slice(0, 10);
}

function resetGroqBudgetWindowsIfNeeded(now = Date.now()) {
    const minuteWindowMs = 60_000;
    if (!devGroqModelState.minuteWindowStartedAt || now - devGroqModelState.minuteWindowStartedAt >= minuteWindowMs) {
        devGroqModelState.minuteWindowStartedAt = now;
        devGroqModelState.minuteRequests = 0;
        devGroqModelState.minuteTokens = 0;
    }

    const today = getUtcDayKey(now);
    if (devGroqModelState.dayKey !== today) {
        devGroqModelState.dayKey = today;
        devGroqModelState.dayRequests = 0;
        devGroqModelState.dayTokens = 0;
    }
}

function canConsumeGroqBudget({ estimatedTokens, now = Date.now() }) {
    const cfg = DEV_GROQ_MODERATION_CONFIG;
    resetGroqBudgetWindowsIfNeeded(now);

    const remainingRpm = Math.max(0, cfg.rpmLimit - devGroqModelState.minuteRequests);
    const remainingRpd = Math.max(0, cfg.rpdLimit - devGroqModelState.dayRequests);
    const remainingTpm = Math.max(0, cfg.tpmLimit - devGroqModelState.minuteTokens);
    const remainingTpd = Math.max(0, (cfg.tpdLimit || Number.MAX_SAFE_INTEGER) - devGroqModelState.dayTokens);

    if (remainingRpm <= 0) return { ok: false, reason: 'rpm', remainingRpm, remainingRpd, remainingTpm };
    if (remainingRpd <= 0) return { ok: false, reason: 'rpd', remainingRpm, remainingRpd, remainingTpm };
    if (remainingTpd < Math.max(1, estimatedTokens)) {
        return { ok: false, reason: 'tpd', remainingRpm, remainingRpd, remainingTpm, remainingTpd };
    }
    if (remainingTpm < Math.max(1, estimatedTokens)) {
        return { ok: false, reason: 'tpm', remainingRpm, remainingRpd, remainingTpm, remainingTpd };
    }

    return { ok: true, reason: '', remainingRpm, remainingRpd, remainingTpm, remainingTpd };
}

function consumeGroqBudget({ estimatedTokens, now = Date.now() }) {
    resetGroqBudgetWindowsIfNeeded(now);
    devGroqModelState.minuteRequests += 1;
    devGroqModelState.dayRequests += 1;
    const tokens = Math.max(1, Number(estimatedTokens) || 1);
    devGroqModelState.minuteTokens += tokens;
    devGroqModelState.dayTokens += tokens;
}

function estimateGroqTokensForCandidate(candidate = {}) {
    const text = String(candidate.content || '');
    return Math.max(30, Math.ceil(text.length / 4) + 28);
}

async function getDevStrikeState(guildId, userId) {
    const mapKey = `${guildId}:${userId}`;
    const now = Date.now();
    const fallback = devGroqModerationStrikes.get(mapKey) || { count: 0, lastTs: 0 };

    try {
        await ensureDevGroqModerationTable();
        const row = await db.queryOne(
            'SELECT strike_count, last_strike_at FROM guild_groq_moderation_strikes WHERE guild_id = ? AND user_id = ?',
            [guildId, userId],
        );

        if (!row) {
            return { count: fallback.count || 0, lastTs: fallback.lastTs || 0 };
        }

        let count = Number(row.strike_count) || 0;
        const lastTs = Number(row.last_strike_at) || 0;

        if (lastTs > 0 && now - lastTs > DEV_GROQ_MODERATION_CONFIG.strikeResetMs) {
            count = 0;
            await db.execute(
                'UPDATE guild_groq_moderation_strikes SET strike_count = 0, updated_at = ? WHERE guild_id = ? AND user_id = ?',
                [now, guildId, userId],
            );
        }

        devGroqModerationStrikes.set(mapKey, { count, lastTs });
        return { count, lastTs };
    } catch {
        if (fallback.lastTs > 0 && now - fallback.lastTs > DEV_GROQ_MODERATION_CONFIG.strikeResetMs) {
            const reset = { count: 0, lastTs: 0 };
            devGroqModerationStrikes.set(mapKey, reset);
            return reset;
        }
        return fallback;
    }
}

async function setDevStrikeState(guildId, userId, count, lastTs) {
    const mapKey = `${guildId}:${userId}`;
    devGroqModerationStrikes.set(mapKey, { count, lastTs });

    try {
        await ensureDevGroqModerationTable();
        const now = Date.now();
        await db.execute(
            `INSERT INTO guild_groq_moderation_strikes (guild_id, user_id, strike_count, last_strike_at, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE strike_count = VALUES(strike_count), last_strike_at = VALUES(last_strike_at), updated_at = VALUES(updated_at)`,
            [guildId, userId, count, lastTs, now],
        );
    } catch {
    }
}

async function sendDevModerationLog(bot, message, payload) {
    const cfg = DEV_GROQ_MODERATION_CONFIG;
    if (!cfg.logChannelId) return;

    try {
        const logChannel =
            message.guild.channels.cache.get(cfg.logChannelId) ||
            (await message.guild.channels.fetch(cfg.logChannelId).catch(() => null));
        if (!logChannel || !logChannel.isTextBased?.()) return;

        const messageLink = `https://discord.com/channels/${message.guild.id}/${message.channel.id}/${message.id}`;
        const fields = [
            {
                name: 'Użytkownik',
                value: `${message.author.tag} (${message.author.id})`,
                inline: false,
            },
            {
                name: 'Lokalizacja',
                value: `#${message.channel?.name || 'unknown'} (${message.channel.id})\nKategoria: ${payload.categoryId || 'brak'}`,
                inline: false,
            },
            {
                name: 'Akcja',
                value: `${payload.policyLabel}\nStrike: ${payload.strikeCount}`,
                inline: true,
            },
            {
                name: 'Model',
                value: `Action: ${payload.modelAction}\nConfidence: ${payload.confidence.toFixed(2)}`,
                inline: true,
            },
            {
                name: 'Powód',
                value: safeTrim(payload.reason, 400),
                inline: false,
            },
            {
                name: 'Anti-Obfuscation',
                value: payload.antiSignals.length ? payload.antiSignals.join(', ') : 'brak',
                inline: false,
            },
            {
                name: 'Sygnały lokalne',
                value: payload.localSignals?.length ? payload.localSignals.join(', ') : 'brak',
                inline: false,
            },
            {
                name: 'Wiadomość',
                value: safeTrim(message.content || '[bez treści / załączniki]', 900),
                inline: false,
            },
            {
                name: 'Link',
                value: messageLink,
                inline: false,
            },
        ];

        const embed = new EmbedBuilder()
            .setColor(payload.didTimeout ? '#ef4444' : payload.didDelete ? '#f59e0b' : '#3b82f6')
            .setTitle('Groq AutoMod • log decyzji')
            .setFields(fields)
            .setTimestamp(new Date());

        await logChannel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
    } catch {
    }
}

function getMessageCategoryId(channel) {
    if (!channel) return null;
    if (typeof channel.isThread === 'function' && channel.isThread()) {
        const parent = channel.parent;
        return parent?.parentId || null;
    }
    return channel.parentId || null;
}

function parseGroqModerationDecision(raw) {
    const text = String(raw || '').trim();
    if (!text) return null;

    const withoutFence = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');
    if (start < 0 || end < 0 || end <= start) return null;

    try {
        const parsed = JSON.parse(withoutFence.slice(start, end + 1));
        const action = String(parsed.action || parsed.decision || 'allow')
            .trim()
            .toLowerCase();
        const reason = String(parsed.reason || parsed.note || '')
            .trim()
            .slice(0, 180);
        const confidenceRaw = Number(parsed.confidence);
        const confidence = Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(1, confidenceRaw)) : 0.5;
        const severity = String(parsed.severity || 'medium')
            .trim()
            .toLowerCase();
        const muteMinutesRaw = Number(parsed.muteMinutes ?? parsed.timeoutMinutes ?? 0);
        const muteMinutes = Number.isFinite(muteMinutesRaw) ? Math.max(0, Math.min(1440, muteMinutesRaw)) : 0;

        return {
            action,
            reason,
            confidence,
            severity,
            muteMinutes,
        };
    } catch {
        return null;
    }
}

function parseGroqBatchModerationDecision(raw) {
    const text = String(raw || '').trim();
    if (!text) return [];

    const withoutFence = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');
    if (start < 0 || end < 0 || end <= start) return [];

    try {
        const parsed = JSON.parse(withoutFence.slice(start, end + 1));
        const flagged = Array.isArray(parsed.flagged) ? parsed.flagged : [];

        return flagged
            .map((item) => ({
                id: String(item?.id || '').trim(),
                action: String(item?.action || 'allow').trim().toLowerCase(),
                reason: String(item?.reason || '').trim().slice(0, 220),
                confidence: Number.isFinite(Number(item?.confidence)) ? Number(item.confidence) : 0.5,
                severity: String(item?.severity || 'medium').trim().toLowerCase(),
            }))
            .filter((x) => x.id && ['allow', 'delete', 'mute'].includes(x.action));
    } catch {
        return [];
    }
}

async function flushDevGroqModerationBatch(batchKey, bot) {
    const state = devGroqBatchBuffers.get(batchKey);
    if (!state || state.running) return;

    state.running = true;
    if (state.timer) {
        clearTimeout(state.timer);
        state.timer = null;
    }

    const entries = Array.isArray(state.messages) ? state.messages.slice(0) : [];
    devGroqBatchBuffers.delete(batchKey);
    if (!entries.length) return;

    const cfg = DEV_GROQ_MODERATION_CONFIG;
    const now = Date.now();
    const deterministicById = new Map();

    for (const entry of entries) {
        if (!entry?.message) continue;
        if (entry.deterministicViolation || entry.local?.triggered) {
            deterministicById.set(entry.message.id, {
                id: entry.message.id,
                action: entry.local?.severity === 'high' ? 'mute' : 'delete',
                reason: entry.deterministicViolation
                    ? 'wykryto obfuskację treści (invite/skracacz)'
                    : entry.local?.reason || 'lokalne wykrycie naruszenia',
                confidence: entry.deterministicViolation ? 0.95 : 0.86,
                severity: entry.local?.severity || 'high',
                source: 'local',
            });
        }
    }

    const combinedById = new Map();
    for (const item of deterministicById.values()) combinedById.set(item.id, item);

    if (!combinedById.size) return;

    const entryById = new Map(entries.filter((e) => e?.message?.id).map((e) => [e.message.id, e]));
    const groupedByUser = new Map();
    for (const flagged of combinedById.values()) {
        const entry = entryById.get(flagged.id);
        if (!entry || !entry.message) continue;
        const userId = entry.message.author.id;
        if (!groupedByUser.has(userId)) groupedByUser.set(userId, []);
        groupedByUser.get(userId).push({ entry, flagged });
    }

    for (const [userId, userItems] of groupedByUser.entries()) {
        const baseMessage = userItems[0]?.entry?.message;
        if (!baseMessage?.guild || !baseMessage.member) continue;

        const hasDeterministicSignals = userItems.some(
            (x) => x?.entry?.deterministicViolation || x?.entry?.local?.triggered,
        );
        const maxConfidence = Math.max(...userItems.map((x) => Number(x?.flagged?.confidence || 0)));

        if (!hasDeterministicSignals && userItems.length === 1 && maxConfidence < 0.9) {
            continue;
        }

        const myMember = baseMessage.guild.members.me;
        const canTimeout = !!(
            myMember &&
            myMember.permissions.has(PermissionsBitField.Flags.ModerateMembers) &&
            baseMessage.member.moderatable
        );

        const previous = await getDevStrikeState(baseMessage.guild.id, userId);
        const strikeCount = Math.max(0, Number(previous.count || 0)) + 1;
        await setDevStrikeState(baseMessage.guild.id, userId, strikeCount, Date.now());

        const policy = getStrikePolicy(strikeCount);
        let didDelete = false;
        let didTimeout = false;

        if (policy.deleteMessage) {
            for (const item of userItems) {
                const msg = item.entry.message;
                if (msg?.deletable) {
                    await msg.delete().catch(() => {});
                    didDelete = true;
                }
            }
        }

        if (policy.timeoutMinutes > 0 && canTimeout) {
            await baseMessage.member
                .timeout(policy.timeoutMinutes * 60 * 1000, `Automoderacja Groq: strike ${strikeCount}`)
                .catch(() => {});
            didTimeout = true;
        }

        const topReason =
            userItems
                .map((x) => x.flagged?.reason)
                .filter(Boolean)
                .slice(0, 2)
                .join(' | ') || 'naruszenie zasad czatu';

        let notice = `<@${userId}> sprawdziłem paczkę wiadomości z ostatniej minuty i wykryłem naruszenie (${topReason}). Strike: ${strikeCount}.`;
        if (policy.level === 1) {
            notice += ' To ostrzeżenie - proszę, ogarnij ton i treść.';
        }
        if (didDelete) {
            notice += ' Część wiadomości została usunięta.';
        } else if (policy.level >= 2) {
            notice += ' Próbowałem usunąć wiadomości, ale operacja się nie powiodła.';
        }
        if (didTimeout) {
            notice += ` Dostałeś(-aś) wyciszenie na ${policy.timeoutMinutes} min.`;
        }
        if (cfg.alertRoleId && (didDelete || didTimeout)) {
            notice += ` <@&${cfg.alertRoleId}>`;
        }

        const sent = await baseMessage.channel
            .send({
                content: notice,
                allowedMentions: {
                    users: [userId],
                    roles: cfg.alertRoleId && (didDelete || didTimeout) ? [cfg.alertRoleId] : [],
                    parse: [],
                },
            })
            .catch(() => null);

        const antiSignals = [...new Set(userItems.flatMap((x) => x.entry.anti?.suspiciousSignals || []))];
        const localSignals = [...new Set(userItems.flatMap((x) => x.entry.local?.signals || []))];
        await sendDevModerationLog(bot, baseMessage, {
            categoryId: userItems[0]?.entry?.categoryId || null,
            strikeCount,
            policyLabel: `${policy.label} (batch ${userItems.length} msg)`,
            modelAction: userItems[0]?.flagged?.action || 'delete',
            confidence: Math.max(...userItems.map((x) => Number(x.flagged?.confidence || 0))),
            reason: topReason,
            antiSignals,
            localSignals,
            didDelete,
            didTimeout,
        });
    }
}

async function runDevGroqAutoModeration(message, bot) {
    const cfg = DEV_GROQ_MODERATION_CONFIG;
    if (!cfg.enabled) return false;
    if (!message.guild || message.guild.id !== cfg.guildId) return false;
    if (message.author?.bot) return false;
    if (message.webhookId) return false;
    if (message.system) return false;

    const categoryId = getMessageCategoryId(message.channel);
    if (categoryId && cfg.excludedCategoryIds.has(String(categoryId))) return false;

    const member = message.member;
    if (!member) return false;

    if (
        member.permissions.has(PermissionsBitField.Flags.Administrator) ||
        member.permissions.has(PermissionsBitField.Flags.ManageGuild) ||
        member.permissions.has(PermissionsBitField.Flags.ManageMessages) ||
        member.permissions.has(PermissionsBitField.Flags.ModerateMembers)
    ) {
        return false;
    }

    const myMember = message.guild.members.me;
    if (!myMember) return false;

    const canDelete = message.channel
        .permissionsFor(myMember)
        ?.has(PermissionsBitField.Flags.ManageMessages);
    if (!canDelete) return false;

    if (!cfg.apiKey || String(cfg.apiKey).trim().length < 16) return false;

    const content = String(message.content || '').trim();
    const hasAttachments = (message.attachments?.size || 0) > 0;
    if (!content) return false;

    const anti = detectAntiObfuscation(content);
    const local = detectLocalAbuse(content);
    const deterministicViolation = anti.inviteMasked || anti.inviteDirect || (anti.shortener && anti.score >= 2);
    if (isLikelyPolicyQuestion(content) && !deterministicViolation && !local.triggered) {
        return false;
    }

    if (!deterministicViolation && !local.triggered && !shouldSendToModerationModel(message, content, anti, hasAttachments)) {
        return false;
    }

    if (isLikelySafeMessageForModel(message, content, anti, hasAttachments) && !deterministicViolation && !local.triggered) {
        return false;
    }

    if (isLikelyNeutralDiscussion(content, anti) && !deterministicViolation && !local.triggered) {
        return false;
    }

    const channelKey = `${message.guild.id}:${message.channel.id}`;
    const entry = {
        message,
        content,
        hasAttachments,
        anti,
        local,
        deterministicViolation,
        categoryId,
        queuedAt: Date.now(),
    };

    const existing = devGroqBatchBuffers.get(channelKey) || {
        messages: [],
        timer: null,
        running: false,
    };

    existing.messages.push(entry);
    if (existing.messages.length > cfg.maxBatchMessages * 2) {
        existing.messages = existing.messages.slice(-cfg.maxBatchMessages * 2);
    }

    if (!existing.timer) {
        existing.timer = setTimeout(() => {
            flushDevGroqModerationBatch(channelKey, bot).catch(() => {});
        }, cfg.batchWindowMs);
    }

    devGroqBatchBuffers.set(channelKey, existing);
    return false;
}

function makeAnnouncementEmbed(message) {
    const lines = (message.content || '').split('\n').filter((line) => line.trim().length > 0);
    const titleLine = lines[0]?.trim() || 'Ogłoszenie';
    const description = lines.length > 1 ? lines.slice(1).join('\n').trim() : (message.content || '').trim();

    const embed = new EmbedBuilder()
        .setColor('#904ebf')
        .setAuthor({
            name: message.member?.displayName || message.author.username,
            iconURL: message.author.displayAvatarURL({ size: 128 }),
        })
        .setTitle(`[Strona • Dodaj Bota] ${titleLine}`.slice(0, 256))
        .setURL(`${instance.siteUrl}/`)
        .setDescription(description.slice(0, 4096) || 'Brak dodatkowej treści.')
        .setImage(process.env.EMBED_IMAGE_URL);

    if (message.attachments?.size) {
        const all = [...message.attachments.values()];
        const img = all.find((a) => (a.contentType || '').startsWith('image/'));
        if (img) embed.setImage(img.url);

        const others = all.filter((a) => !(a.contentType || '').startsWith('image/'));
        if (others.length) {
            const list = others
                .slice(0, 5)
                .map((a) => `[${a.name}](${a.url})`)
                .join(' • ');
            embed.addFields({ name: 'Załączniki', value: list });
        }
    }

    return embed;
}

async function logToChannel(bot, type, message, details = {}) {
    try {
        const embed = new EmbedBuilder()
            .setColor(type === 'error' ? '#ff0000' : type === 'warn' ? '#ffff00' : '#00ff00')
            .setImage(bot.config.embedImage)
            .setDescription(
                '# ```📊 Ptaszunio × REKLAMY```\n' +
                    '# `📊` Log z systemu Reklam!\n\n' +
                    `- \`✅\` **Log: \`${message}\`.**\n` +
                    '> -# System Reklam jest aktywny!',
            );

        if (Object.keys(details).length > 0) {
            embed.addFields({ name: 'Szczegóły', value: `\`\`\`json\n${JSON.stringify(details, null, 2)}\`\`\`` });
        }

        const channel = bot.channels.cache.get(bot.config.logChannelId);
        if (channel) {
            await channel.send({ embeds: [embed] });
        }
    } catch (err) {
        bot.logger.error('Błąd podczas wysyłania loga do kanału:', err);
    }
}

function buildPoradnikPayload(bot) {
    const embedColor = bot.config?.mainColor ?? '#904ebf';

    const poradnikContainer = new ContainerBuilder()
        .setAccentColor(parseInt(embedColor.replace(/^#/, ''), 16))
        .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
                `# Hej jestem Ptaszunio <:contributer:1486065139173294251>\n` +
                `Twój pomocniczy <:bot:1486065127034720446>, który ma pełno funkcji, a wszystkie je poznasz w panelu :3\n` 
            ),
            new TextDisplayBuilder().setContent(
                `# Linki i Wprowadzenie\n` +
                    `Zapraszam Cię do mojego panelu, gdzie znajdziesz wszystkie funkcje i możliwości, jakie oferuję: [Panel Ptaszunia](${instance.siteUrl}/).\n` +
                    `Na panelu możesz zarządzać moimi funkcjami, dostosowywać ustawienia i odkrywać nowe możliwości, które pomogą Ci w codziennym korzystaniu ze mnie!\n`,
            ),
        );

    if (bot.config?.embedImage) {
        poradnikContainer.addMediaGalleryComponents((gallery) =>
            gallery.addItems((item) => item.setURL(bot.config.embedImage)),
        );
    }

    return {
        flags: ['IsComponentsV2'],
        components: [poradnikContainer],
    };
}

module.exports = {
    name: 'messageCreate',
    once: false,
    async execute(message, bot) {
        try {
            bot.logger.debug(`WIADOMOSC: ${message.author.tag} -> #${message.channel.name}`, {
                guild: message.guild?.name || 'DM',
                contentLength: message.content?.length || 0,
                hasAttachments: message.attachments.size > 0,
                isBot: message.author.bot,
            });

            const guildHasPremium = !!(await db
                .prepare('SELECT guildId FROM premium WHERE guildId = ?')
                .get(message.guildId));

            reminderStart(bot, message);

            setImmediate(async () => {
                const checkForDefer = (msg) => {
                    if (!msg) return false;
                    if (msg.flags.has('Loading')) return true;
                    return (
                        !msg.content &&
                        !msg.attachments?.size &&
                        !msg.embeds?.length &&
                        !msg.stickers?.size &&
                        !msg.components?.length &&
                        !msg.poll
                    );
                };

                const x = 311;
                let l = 0;
                if (!message.author.bot || !message.interactionMetadata) return;

                if (checkForDefer(message)) {
                    const timeout = setTimeout(async () => {
                        try {
                            message = await message.fetch();
                            if (!checkForDefer(message)) {
                                reminderStart(bot, message);
                            } else if (++l < x) timeout.refresh();
                        } catch (err) {
                            if (err.code === 10008) {
                                return;
                            }
                            console.error('[MSG FETCH ERROR]', err);
                        }
                    }, 2900);
                }
            });

            if (!message.guild || message.author.bot) {
                bot.logger.debug(
                    `[MESSAGE_CREATE] Pominieto wiadomosc (brak gildii/autor to bot): bot=${message.author.bot}, guild=${!!message.guild}`,
                );
                return;
            }
            if (!bot || !bot.user || !bot.user.id) {
                console.error('[MSG CREATE] Krytyczny blad: Obiekt bota lub jego ID jest niedostepne!');
                return;
            }

            try {
                await notifyNitroGiftMentions(message, bot);
            } catch (error) {
                await logMessageError(bot, 'NITRO_GIFT_ALERT', message, error, {
                    action: 'notify_nitro_gift_mentions',
                });
            }

            try {
                const isBanned = (
                    await bot.db.prepare('SELECT banned FROM bans WHERE userId = ?').get(message.author.id)
                )?.banned;
                if (isBanned) {
                    bot.logger.info(`ZABLOKOWANY UZYTKOWNIK: ${message.author.tag} (wiadomosc zignorowana)`);
                    return;
                }
            } catch (error) {
                await logMessageError(bot, 'MSG_CREATE_GLOBAL_BAN', message, error, {
                    action: 'global_ban_check',
                    query: 'SELECT banned FROM bans WHERE userId = ?',
                });
                return message.channel
                    .send({ content: 'Wystapil blad przy sprawdzaniu statusu bana.' })
                    .catch(console.error);
            }

            try {
                await antiRaid.handleMentionSpam(message, bot);
            } catch (error) {
                await logMessageError(bot, 'ANTI_RAID_MENTION_SPAM', message, error, {
                    action: 'handle_mention_spam',
                });
            }

            try {
                await handleMessageLeveling(message);
            } catch (error) {
                bot.logger.error('[LEVEL_SYSTEM] Błąd podczas naliczania XP:', error);
            }

            try {
                const currentDate = getWarsawDateString(new Date());

                const leaderboardSettings = await bot.db
                    .prepare('SELECT enabled FROM leaderboard_settings WHERE guildId = ?')
                    .get(message.guild.id);

                if (leaderboardSettings?.enabled) {
                    await bot.db
                        .prepare(
                            `
                        INSERT INTO user_message_stats (guildId, userId, date, message_count, last_message_at)
                        VALUES (?, ?, ?, 1, CURRENT_TIMESTAMP)
                        ON DUPLICATE KEY UPDATE
                            message_count = message_count + 1,
                            last_message_at = CURRENT_TIMESTAMP
                    `,
                        )
                        .run(message.guild.id, message.author.id, currentDate);

                    bot.logger.debug(
                        `STATS: Zapisano statystyki wiadomości dla ${message.author.tag} na ${message.guild.name}`,
                    );
                }
            } catch (error) {
                bot.logger.error('[LEADERBOARD] Błąd podczas zapisywania statystyk wiadomości:', error);
            }

            try {
                await handleStickyMessageOnIncoming(message, bot);
            } catch (error) {
                bot.logger.error('[STICKY_MESSAGES] Blad podczas obslugi sticky messages:', error);
            }

            try {
                if (bot.activityManager) {
                    const handled = await bot.activityManager.handleMessage(message);
                    if (handled) {
                        return;
                    }
                }
            } catch (error) {
                bot.logger.error('[AKTYWNOŚĆ] Błąd podczas przetwarzania aktywności:', error);
            }

            if (message.channel.id === REVIEWS_CHANNEL_ID) {
                const reviewContent = message.content.trim();

                if (
                    reviewContent.length < REVIEW_MIN_LENGTH ||
                    reviewContent.length > REVIEW_MAX_LENGTH ||
                    message.mentions.users.size > 0 ||
                    message.mentions.roles.size > 0 ||
                    message.mentions.everyone ||
                    reviewContent.startsWith('/') ||
                    reviewContent.includes('discord.gg')
                ) {
                    bot.logger.debug(`NIEPRAWIDLOWA RECENZJA: ${message.author.tag}`, {
                        length: reviewContent.length,
                        hasMentions: message.mentions.users.size > 0,
                        containsInvite: reviewContent.includes('discord.gg'),
                    });
                    return;
                }

                const userAvatarURL = message.author.displayAvatarURL({ dynamic: true, size: 128 });
                const guildIconURL = message.guild?.iconURL({ dynamic: true, size: 64 }) || null;

                try {
                    await bot.db
                        .prepare(
                            `
                        INSERT INTO user_reviews (messageId, userId, userName, userAvatarURL, guildId, guildName, guildIconURL, reviewContent, timestamp)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE
                            userId = VALUES(userId),
                            userName = VALUES(userName),
                            userAvatarURL = VALUES(userAvatarURL),
                            guildId = VALUES(guildId),
                            guildName = VALUES(guildName),
                            guildIconURL = VALUES(guildIconURL),
                            reviewContent = VALUES(reviewContent),
                            timestamp = VALUES(timestamp)
                    `,
                        )
                        .run(
                            message.id,
                            message.author.id,
                            message.author.username,
                            userAvatarURL,
                            message.guild?.id || null,
                            message.guild?.name || null,
                            guildIconURL,
                            reviewContent,
                            message.createdTimestamp,
                        );

                    bot.logger.info(`NOWA RECENZJA: ${message.author.tag}`, {
                        reviewId: message.id,
                        guild: message.guild?.name || 'DM',
                        length: message.content.length,
                        hasMentions: message.mentions.users.size > 0,
                    });
                } catch (error) {
                    bot.logger.error(
                        `[REVIEWS_EVENT] Blad dodawania/aktualizacji recenzji ${message.id}:`,
                        error.stack,
                    );
                }
                return;
            }

            const contentTrimmed = message.content.trim();
            const botMentionPattern1 = `<@${bot.user.id}>`;
            const botMentionPattern2 = `<@!${bot.user.id}>`;

            let botWasPingedForPoradnik = false;
            if (contentTrimmed === botMentionPattern1 || contentTrimmed === botMentionPattern2) {
                botWasPingedForPoradnik = true;
            } else {
                const parts = contentTrimmed.split(/\s+/);
                if ((parts[0] === botMentionPattern1 || parts[0] === botMentionPattern2) && parts.length <= 2) {
                    botWasPingedForPoradnik = true;
                }
            }

            if (botWasPingedForPoradnik) {
                bot.logger.info(`WZMIANKA BOTA: ${message.author.tag}`, {
                    guild: message.guild?.name || 'DM',
                    channel: message.channel.name,
                    fullContent: message.content,
                });

                if (!bot.config) {
                    console.error("[MSG CREATE] Obiekt 'config' jest niezdefiniowany przy probie wyslania poradnika!");
                    return message
                        .reply({
                            content: 'Wystąpił wewnętrzny błąd przy próbie wyświetlenia poradnika (brak konfiguracji).',
                            flags: [MessageFlags.Ephemeral],
                        })
                        .catch(console.error);
                }

                const poradnikPayload = buildPoradnikPayload(bot);

                try {
                    await message.reply({
                        ...poradnikPayload,
                        allowedMentions: { repliedUser: false },
                    });
                    bot.logger.debug(`WYSLANO PORADNIK: ${message.author.tag}`);
                } catch (error) {
                    console.error('Blad podczas wysylania poradnika po wzmiance bota:', error);
                    message.channel
                        .send('Przepraszam, wystapil problem z wyswietleniem poradnika.')
                        .catch(console.error);
                }
                return;
            }

            try {
                const aiSettings = await getGuildAiChatSettings(message.guild.id);
                const aiChannels = Array.isArray(aiSettings?.channelIds) ? aiSettings.channelIds : [];
                const aiEnabled = !!aiSettings?.enabled;
                const triggerText = String(aiSettings?.triggerText || DEFAULT_TRIGGER).trim();
                const messageText = String(message.content || '').trim();

                if (aiEnabled && aiChannels.includes(message.channel.id) && messageText && triggerText) {
                    const msgLower = messageText.toLowerCase();
                    const triggers = triggerText
                        .split(',')
                        .map((t) => t.trim())
                        .filter(Boolean);
                    const triggerLowers = triggers.map((t) => t.toLowerCase());
                    const matchedIndex = triggerLowers.findIndex(
                        (t) => msgLower === t || msgLower.startsWith(`${t} `),
                    );
                    const startsWithTrigger = matchedIndex !== -1;
                    bot.logger.debug?.('[AI_CHAT] trigger check', {
                        guildId: message.guild.id,
                        channelId: message.channel.id,
                        enabled: aiEnabled,
                        triggerText,
                        triggers,
                        startsWithTrigger,
                    });

                    let isReplyToBot = false;
                    if (!startsWithTrigger && message.reference?.messageId) {
                        try {
                            const ref = await message.fetchReference();
                            isReplyToBot = ref?.author?.id === bot.user?.id;
                        } catch {
                            isReplyToBot = false;
                        }
                    }

                    const isTriggered = startsWithTrigger || isReplyToBot;

                    if (isTriggered) {
                        const cooldownKey = `${message.guild.id}:${message.channel.id}`;
                        const lastResponseAt = aiReplyCooldown.get(cooldownKey) || 0;
                        if (Date.now() - lastResponseAt < 3500) {
                            return;
                        }

                        const matchedTrigger = startsWithTrigger ? triggers[matchedIndex] : '';
                        const userText = startsWithTrigger
                            ? messageText.slice(matchedTrigger.length).trim()
                            : messageText;
                        if (!userText) {
                            await message
                                .reply({
                                    content: `Napisz pytanie po wywolaniu, np. "${triggers[0]} opowiedz mi bajke".`,
                                    allowedMentions: { parse: [], repliedUser: false },
                                })
                                .catch(() => {});
                            return;
                        }
                        const conversationContext = {
                            guildId: message.guild.id,
                            channelId: message.channel.id,
                            userId: message.author.id,
                        };
                        const conversationHistory = await getConversationHistory(conversationContext);

                        aiReplyCooldown.set(cooldownKey, Date.now());

                        await message.channel.sendTyping().catch(() => {});

                        let aiReply = '';
                        try {
                            aiReply = await generateAiReply({
                                apiKey: aiSettings.apiKey || aiSettings.geminiApiKey,
                                providerName: aiSettings.providerName,
                                userText,
                                guildName: message.guild?.name,
                                username: message.member?.displayName || message.author?.username,
                                customPrompt: aiSettings.customPrompt,
                                triggerText,
                                modelName: aiSettings.modelName,
                                conversationHistory,
                            });

                            await pushConversationMessage(conversationContext, 'user', userText);
                            await pushConversationMessage(conversationContext, 'model', aiReply);
                        } catch (aiError) {
                            const errMsg = String(aiError?.message || aiError || '');
                            const providerLabel = String(aiSettings?.providerName || 'gemini').toLowerCase() === 'groq'
                                ? 'Groq'
                                : 'Gemini';
                            const msgLower = errMsg.toLowerCase();
                            const rateLimited = msgLower.includes('przekroczono limit zapytan') || msgLower.includes('too many requests');
                            const invalidKey =
                                msgLower.includes('nieprawidlowy klucz api') ||
                                msgLower.includes('invalid api key') ||
                                msgLower.includes('401');

                            if (rateLimited) {
                                aiReply = `Limit ${providerLabel} API zostal chwilowo osiagniety dla tego serwera. Poczekaj moment i sprobuj ponownie.`;
                            } else if (invalidKey) {
                                aiReply = `Klucz API ${providerLabel} jest niepoprawny lub wygasl. Popraw go w Dashboardzie (AI Chat).`;
                            } else {
                                aiReply = 'AI chat jest chwilowo niedostepny. Sprobuj ponownie za chwile.';
                            }

                            if (!rateLimited) {
                                const logKey = `${message.guild.id}:${message.channel.id}:ai-generate`;
                                const now = Date.now();
                                const lastLoggedAt = aiErrorLogCooldown.get(logKey) || 0;
                                if (now - lastLoggedAt > 30_000) {
                                    aiErrorLogCooldown.set(logKey, now);
                                    await logMessageError(bot, 'AI_CHAT_GENERATE', message, aiError, {
                                        action: 'generate_gemini_reply',
                                        triggerText,
                                        configuredChannels: aiChannels.length,
                                    });
                                }
                            }
                        }

                        await message
                            .reply({
                                content: aiReply,
                                allowedMentions: { parse: [], repliedUser: false },
                            })
                            .catch(async (sendError) => {
                                await logMessageError(bot, 'AI_CHAT_REPLY', message, sendError, {
                                    action: 'send_ai_reply',
                                    triggerText,
                                });
                            });
                        return;
                    }
                }
            } catch (error) {
                await logMessageError(bot, 'AI_CHAT', message, error, {
                    action: 'ai_chat_message_handler',
                });
            }

            try {
                const autoLinkUrl = extractAutoLinkUrl(message.content);

                if (autoLinkUrl) {
                    const autoLinkSettings = await bot.db
                        .prepare('SELECT auto_link_download_enabled FROM guilds WHERE guildId = ?')
                        .get(message.guild.id)
                        .catch(() => null);

                    if (autoLinkSettings?.auto_link_download_enabled === 1) {
                        const statusMessage = await message
                            .reply({
                                content: 'Pobieram film...',
                                allowedMentions: { parse: [], repliedUser: false },
                            })
                            .catch(() => null);

                        try {
                            const downloaded = await downloadAutoLinkAttachment(autoLinkUrl, message.id);
                            const attachment = new AttachmentBuilder(downloaded.buffer, {
                                name: `link${downloaded.ext}`,
                            });

                            if (statusMessage) {
                                await statusMessage
                                    .edit({
                                        content: '',
                                        files: [attachment],
                                    })
                                    .catch(() => {});
                            } else {
                                await message
                                    .reply({
                                        files: [attachment],
                                        allowedMentions: { parse: [], repliedUser: false },
                                    })
                                    .catch(() => {});
                            }

                            return;
                        } catch (videoError) {
                            const details = String(videoError?.message || videoError).slice(0, 300);
                            if (statusMessage) {
                                await statusMessage
                                    .edit({
                                        content: `Nie udało się pobrać filmu jako plik. Spróbuj innego linku lub krótszego materiału.\nSzczegóły: ${details}`,
                                    })
                                    .catch(() => {});
                            }
                            return;
                        }
                    }
                }
            } catch (error) {
                await logMessageError(bot, 'VIDEO_LINK_AUTO', message, error, {
                    action: 'auto_video_link_download',
                });
            }

            const guildSettingsPartnerships = await bot.db
                .prepare(
                    `
                    SELECT partnerships_channel, partnerships_message, partnerships_color, partnerships_role
                    FROM guilds
                    WHERE guildId = ?
                `,
                )
                .get(message.guild.id);

            if (
                guildSettingsPartnerships?.partnerships_channel &&
                (message.channel.id === guildSettingsPartnerships.partnerships_channel ||
                    message.channel.parentId === guildSettingsPartnerships.partnerships_channel)
            ) {
                bot.logger.info(`PROBA PARTNERSTWA: ${message.author.tag}`, {
                    guild: message.guild.name,
                    hasMention: message.mentions.users.size > 0,
                    mentionedUser: message.mentions.users.first()?.tag || 'brak',
                });

                const inviteRegex = /(https?:\/\/)?discord\.(gg|com\/invite)\/[a-zA-Z0-9]+/;
                const match = message.content.match(inviteRegex);
                if (!match) {
                    bot.logger.debug(`[PARTNERSTWA] Wiadomosc nie zawiera linku zaproszenia: ${message.content}`);
                    return;
                }

                const inviteLink = match[0];

                let targetGuildId = null;
                try {
                    const invite = await bot.fetchInvite(inviteLink);
                    targetGuildId = invite.guild?.id;
                    if (!targetGuildId) {
                        bot.logger.warn(`[PARTNERSTWA] Nie udało się pobrać ID serwera z invite: ${inviteLink}`);
                        return;
                    }
                } catch (error) {
                    bot.logger.warn(`[PARTNERSTWA] Błąd przy pobieraniu invite ${inviteLink}:`, error.message);
                    return;
                }

                const requiredPermissions = [
                    PermissionsBitField.Flags.SendMessages,
                    PermissionsBitField.Flags.EmbedLinks,
                    ...(guildSettingsPartnerships.partnerships_role ? [PermissionsBitField.Flags.ManageRoles] : []),
                ];
                const botPermissions = message.channel.permissionsFor(message.guild.members.me);
                const missingPermissions = requiredPermissions.filter((perm) => !botPermissions.has(perm));
                if (missingPermissions.length > 0) {
                    bot.logger.warn(`BRAK UPRAWNIEN PARTNERSTWA: ${message.guild.name}`, {
                        missing: missingPermissions,
                        channel: message.channel.name,
                    });
                    return;
                }

                const alreadyExists = await bot.db
                    .prepare(
                        `
                        SELECT 1 FROM partnerships
                        WHERE guildId = ? AND targetGuildId = ? AND timestamp >= ?
                    `,
                    )
                    .get(message.guild.id, targetGuildId, Math.floor(Date.now() / 1000) - PARTNERSHIP_COOLDOWN);

                if (alreadyExists) {
                    bot.logger.warn(`PARTNERSTWO COOLDOWN: ${message.author.tag}`, {
                        guildId: message.guild.id,
                        targetGuildId: targetGuildId,
                        reason: 'Ten serwer już nawiązał partnerstwo z tym serwerem w ostatnie 3 dni',
                    });

                    const userPartnerships = (
                        await bot.db
                            .prepare(
                                `
                            SELECT COUNT(*) as count
                            FROM partnerships
                            WHERE guildId = ? AND userId = ?
                        `,
                            )
                            .get(message.guild.id, message.author.id)
                    )?.count;
                    const totalPartnerships = (
                        await bot.db
                            .prepare(
                                `
                            SELECT COUNT(*) as count
                            FROM partnerships
                            WHERE guildId = ?
                        `,
                            )
                            .get(message.guild.id)
                    )?.count;
                    const recentPartners =
                        (
                            await bot.db
                                .prepare(
                                    `
                                SELECT userId, MAX(timestamp) as lastTimestamp
                                FROM partnerships
                                WHERE guildId = ?
                                GROUP BY userId
                                ORDER BY lastTimestamp DESC
                                LIMIT 3
                            `,
                                )
                                .all(message.guild.id)
                        )
                            .map((row) => `<@${row.userId}>`)
                            .join(', ') || 'Brak ostatnich partnerów';

                    const defaultMessage = `Dziękujemy za partnerstwo, {{user}}!`;
                    let customMessage = guildSettingsPartnerships.partnerships_message || defaultMessage;

                    const compV2Components = createCompV2OnSyntax(customMessage, [
                        { from: /{{user}}/gi, to: `<@${message.author.id}>`, in: 'textDisplays' },
                        {
                            from: /{{user\.display_name}}/gi,
                            to: message.author.displayName,
                            in: ['mediaDescriptions', 'textDisplays'],
                        },
                        {
                            from: /{{user\.avatar}}/gi,
                            to: message.author.displayAvatarURL({ size: 1024 }),
                            in: ['url', 'textDisplays'],
                        },
                        {
                            from: /{{user\.avatar:static}}/gi,
                            to: message.author.displayAvatarURL({ size: 1024, forceStatic: true }),
                            in: ['url', 'textDisplays'],
                        },
                        {
                            from: /{{user\.name}}/gi,
                            to: message.author.username,
                            in: ['mediaDescriptions', 'textDisplays'],
                        },
                        {
                            from: /{{user\.id}}/gi,
                            to: message.author.id,
                            in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                        },
                        { from: /{{member}}/gi, to: `<@${message.author.id}>`, in: 'textDisplays' },
                        {
                            from: /{{member\.name}}/gi,
                            to: message.member.displayName,
                            in: ['mediaDescriptions', 'textDisplays'],
                        },
                        {
                            from: /{{member\.avatar}}/gi,
                            to: message.member.displayAvatarURL({ size: 1024 }),
                            in: ['url', 'textDisplays'],
                        },
                        {
                            from: /{{member\.avatar:static}}/gi,
                            to: message.member.displayAvatarURL({ size: 1024, forceStatic: true }),
                            in: ['url', 'textDisplays'],
                        },
                        { from: /{{server}}/gi, to: message.guild.name },
                        {
                            from: /{{server\.id}}/gi,
                            to: message.guild.id,
                            in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                        },
                        { from: /{{server\.icon}}/gi, to: message.guild.iconURL({ size: 1024 }), in: 'url' },
                        {
                            from: /{{user\.partnerships?}}/gi,
                            to: userPartnerships,
                        },
                        {
                            from: /{{server\.partnerships?}}/gi,
                            to: totalPartnerships,
                        },
                        { from: /{{recent_partners}}/gi, to: recentPartners, in: 'textDisplays' },
                        { from: /{{invite}}/gi, to: inviteLink, in: ['textDisplays', 'url', 'buttonLabels'] },
                        {
                            from: /{{partner}}/gi,
                            to: message.mentions.users.first()
                                ? `<@${message.mentions.users.first().id}>`
                                : 'Nieoznaczony',
                            in: 'textDisplays',
                        },
                    ]);

                    if (
                        compV2Components.length > 0 &&
                        compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                    ) {
                        compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `${getEmojiNo(bot)} | Ten serwer był już partnerem w ciągu ostatnich 3 dni! Spróbuj ponownie później.`,
                            ),
                        );
                    } else {
                        const errorContainer = new ContainerBuilder();
                        errorContainer.addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `${getEmojiNo(bot)} | Ten serwer był już partnerem w ciągu ostatnich 3 dni! Spróbuj ponownie później.`,
                            ),
                        );
                        compV2Components.push(errorContainer);
                    }

                    try {
                        await message.reply({
                            flags: ['IsComponentsV2'],
                            components: compV2Components,
                            allowedMentions: { parse: [], roles: [] },
                        });
                    } catch (replyError) {
                        if (
                            replyError?.code === 50035 &&
                            /MESSAGE_REFERENCE_UNKNOWN_MESSAGE/.test(replyError.message)
                        ) {
                            await message.channel
                                .send({
                                    flags: ['IsComponentsV2'],
                                    components: compV2Components,
                                    allowedMentions: { parse: [], roles: [] },
                                })
                                .catch(() => {});
                        } else {
                            throw replyError;
                        }
                    }
                    return;
                }

                await bot.db
                    .prepare(
                        `
                        INSERT INTO partnerships (guildId, userId, inviteLink, targetGuildId, timestamp)
                        VALUES (?, ?, ?, ?, ?)
                    `,
                    )
                    .run(message.guild.id, message.author.id, inviteLink, targetGuildId, Math.floor(Date.now() / 1000));

                try {
                    const { updatePartnershipStatsVoiceChannel } = require('../utils/partnershipStats');
                    await updatePartnershipStatsVoiceChannel(bot, message.guild.id);
                } catch (statsError) {
                    console.error('[PARTNERSHIPS] Error updating stats voice channel:', statsError);
                }

                try {
                    const { checkAndAwardQuestBadges } = require('../utils/badges');
                    const partnershipCount = (
                        await bot.db
                            .prepare('SELECT COUNT(*) as count FROM partnerships WHERE userId = ?')
                            .get(message.author.id)
                    )?.count;
                    await checkAndAwardQuestBadges(message.author.id, 'partnership', partnershipCount);
                } catch (badgeError) {
                    console.error('[BADGE] Error checking partnership badges:', badgeError);
                }

                const userPartnerships = (
                    await bot.db
                        .prepare(
                            `
                        SELECT COUNT(*) as count
                        FROM partnerships
                        WHERE guildId = ? AND userId = ?
                    `,
                        )
                        .get(message.guild.id, message.author.id)
                )?.count;
                const totalPartnerships = (
                    await bot.db
                        .prepare(
                            `
                        SELECT COUNT(*) as count
                        FROM partnerships
                        WHERE guildId = ?
                    `,
                        )
                        .get(message.guild.id)
                )?.count;
                const recentPartners =
                    (
                        await bot.db
                            .prepare(
                                `
                            SELECT userId, MAX(timestamp) as lastTimestamp
                            FROM partnerships
                            WHERE guildId = ?
                            GROUP BY userId
                            ORDER BY lastTimestamp DESC
                            LIMIT 3
                        `,
                            )
                            .all(message.guild.id)
                    )
                        .map((row) => `<@${row.userId}>`)
                        .join(', ') || 'Brak ostatnich partnerów';

                const defaultMessage = `Dziękujemy za partnerstwo, {{user}}!`;
                let customMessage = guildSettingsPartnerships.partnerships_message || defaultMessage;

                const compV2Components = createCompV2OnSyntax(customMessage, [
                    { from: /{{user}}/gi, to: `<@${message.author.id}>`, in: 'textDisplays' },
                    {
                        from: /{{user\.display_name}}/gi,
                        to: message.author.displayName,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{user\.avatar}}/gi,
                        to: message.author.displayAvatarURL({ size: 1024 }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{user\.avatar:static}}/gi,
                        to: message.author.displayAvatarURL({ size: 1024, forceStatic: true }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{user\.name}}/gi,
                        to: message.author.username,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{user\.id}}/gi,
                        to: message.author.id,
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{member}}/gi, to: `<@${message.author.id}>`, in: 'textDisplays' },
                    {
                        from: /{{member\.name}}/gi,
                        to: message.member.displayName,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{member\.avatar}}/gi,
                        to: message.member.displayAvatarURL({ size: 1024 }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{member\.avatar:static}}/gi,
                        to: message.member.displayAvatarURL({ size: 1024, forceStatic: true }),
                        in: ['url', 'textDisplays'],
                    },
                    { from: /{{server}}/gi, to: message.guild.name },
                    {
                        from: /{{server\.id}}/gi,
                        to: message.guild.id,
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{server\.icon}}/gi, to: message.guild.iconURL({ size: 1024 }), in: 'url' },
                    {
                        from: /{{user\.partnerships?}}/gi,
                        to: userPartnerships,
                    },
                    {
                        from: /{{server\.partnerships?}}/gi,
                        to: totalPartnerships,
                    },
                    { from: /{{recent_partners}}/gi, to: recentPartners, in: 'textDisplays' },
                    { from: /{{invite}}/gi, to: inviteLink, in: ['textDisplays', 'url', 'buttonLabels'] },
                    {
                        from: /{{partner}}/gi,
                        to: message.mentions.users.first() ? `<@${message.mentions.users.first().id}>` : 'Nieoznaczony',
                        in: 'textDisplays',
                    },
                ]);

                bot.logger.info(`UDANE PARTNERSTWO: ${message.author.tag}`, {
                    guild: message.guild.name,
                    inviteLink: inviteLink,
                    roleAssigned: !!guildSettingsPartnerships.partnerships_role,
                    userPartnerships: userPartnerships,
                });

                if (guildSettingsPartnerships.partnerships_role) {
                    const mentionedUsers = message.mentions.users;
                    if (mentionedUsers.size === 0) {
                        bot.logger.debug(
                            `[PARTNERSTWA] Brak oznaczonych uzytkownikow w wiadomosci partnerstwa: ${message.content}`,
                        );
                        if (
                            compV2Components.length > 0 &&
                            compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                        ) {
                            compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `${getEmojiNo(bot)} | Nie oznaczono żadnego użytkownika, rola partnera nie została nadana.`,
                                ),
                            );
                        }
                    } else if (mentionedUsers.size > 1) {
                        bot.logger.debug(
                            `[PARTNERSTWA] Za duzo oznaczonych uzytkownikow (${mentionedUsers.size}) w wiadomosci: ${message.content}`,
                        );
                        if (
                            compV2Components.length > 0 &&
                            compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                        ) {
                            compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                                new TextDisplayBuilder().setContent(
                                    `${getEmojiNo(bot)} | Oznaczono więcej niż jednego użytkownika, rola partnera nie została nadana. Oznacz dokładnie jednego użytkownika.`,
                                ),
                            );
                        }
                    } else {
                        const mentionedUser = mentionedUsers.first();
                        if (mentionedUser.bot) {
                            bot.logger.debug(
                                `[PARTNERSTWA] Oznaczony uzytkownik ${mentionedUser.tag} jest botem, pomijanie nadawania roli.`,
                            );
                            if (
                                compV2Components.length > 0 &&
                                compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                            ) {
                                compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                                    new TextDisplayBuilder().setContent(
                                        `${getEmojiNo(bot)} | Oznaczony użytkownik jest botem, rola partnera nie została nadana.`,
                                    ),
                                );
                            }
                        } else {
                            try {
                                const role = message.guild.roles.cache.get(guildSettingsPartnerships.partnerships_role);
                                if (role) {
                                    const member = message.guild.members.cache.get(mentionedUser.id);
                                    if (member) {
                                        if (!member.roles.cache.has(role.id)) {
                                            await member.roles.add(role);
                                            bot.logger.info(
                                                `NADANO ROLE PARTNERA: ${mentionedUser.tag} -> ${role.name}`,
                                            );
                                        } else {
                                            bot.logger.debug(
                                                `[PARTNERSTWA] Uzytkownik ${mentionedUser.tag} juz ma role ${role.name}.`,
                                            );
                                        }
                                    } else {
                                        bot.logger.warn(
                                            `[PARTNERSTWA] Nie znaleziono czlonka gildii dla uzytkownika ${mentionedUser.id}.`,
                                        );
                                        if (
                                            compV2Components.length > 0 &&
                                            compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                                        ) {
                                            compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                                                new TextDisplayBuilder().setContent(
                                                    `${getEmojiNo(bot)} | Oznaczony użytkownik nie jest członkiem tego serwera, rola nie została nadana.`,
                                                ),
                                            );
                                        }
                                    }
                                } else {
                                    bot.logger.warn(
                                        `[PARTNERSTWA] Rola o ID ${guildSettingsPartnerships.partnerships_role} nie istnieje w gildii ${message.guild.id}.`,
                                    );
                                    if (
                                        compV2Components.length > 0 &&
                                        compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                                    ) {
                                        compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                                            new TextDisplayBuilder().setContent(
                                                `${getEmojiNo(bot)} | Skonfigurowana rola partnera nie istnieje, skontaktuj się z administracją.`,
                                            ),
                                        );
                                    }
                                }
                            } catch (error) {
                                bot.logger.error(
                                    `[PARTNERSTWA] Blad podczas nadawania roli uzytkownikowi ${mentionedUser.tag}:`,
                                    error,
                                );
                                if (
                                    compV2Components.length > 0 &&
                                    compV2Components[compV2Components.length - 1] instanceof ContainerBuilder
                                ) {
                                    compV2Components[compV2Components.length - 1].addTextDisplayComponents(
                                        new TextDisplayBuilder().setContent(
                                            `${getEmojiNo(bot)} | Nie udało się nadać roli partnera z powodu błędu. Skontaktuj się z administracją.`,
                                        ),
                                    );
                                }
                            }
                        }
                    }
                }

                if (bot.config.embedImage && !guildHasPremium) {
                    const sep = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
                    if (compV2Components.at(-1) instanceof ContainerBuilder)
                        compV2Components.at(-1).addMediaGalleryComponents(sep);
                    else compV2Components.push(sep);
                }

                try {
                    await message.reply({
                        flags: ['IsComponentsV2'],
                        components: compV2Components,
                        allowedMentions: { parse: [], roles: [] },
                    });
                } catch (replyError) {
                    if (replyError?.code === 50035 && /MESSAGE_REFERENCE_UNKNOWN_MESSAGE/.test(replyError.message)) {
                        await message.channel
                            .send({
                                flags: ['IsComponentsV2'],
                                components: compV2Components,
                                allowedMentions: { parse: [], roles: [] },
                            })
                            .catch(() => {});
                    } else {
                        throw replyError;
                    }
                }
                bot.logger.debug(`ODPOWIEDZ PARTNERSTWO: ${message.author.tag}`);
                return;
            }

            const guildSettings = await bot.db
                .prepare('SELECT proposalChannel, proposalMessage, proposalColor FROM guilds WHERE guildId = ?')
                .get(message.guild.id);
            if (!guildSettings?.proposalChannel || !guildSettings?.proposalMessage) {
                bot.logger.debug(
                    `[PROPOSALS] Brak ustawionego kanalu lub wiadomosci propozycji dla gildii ${message.guild.id}`,
                );
                return;
            }
            if (message.channel.id !== guildSettings.proposalChannel) {
                bot.logger.debug(
                    `[PROPOSALS] Wiadomosc nie jest w kanale propozycji (${message.channel.id} != ${guildSettings.proposalChannel})`,
                );
                return;
            }

            bot.logger.info(`NOWA PROPOZYCJA: ${message.author.tag}`, {
                guild: message.guild.name,
                contentLength: message.content.length,
                channel: message.channel.name,
            });

            const requiredPermissions = [
                PermissionsBitField.Flags.ViewChannel,
                PermissionsBitField.Flags.SendMessages,
                PermissionsBitField.Flags.EmbedLinks,
                PermissionsBitField.Flags.ManageMessages,
                PermissionsBitField.Flags.CreatePublicThreads,
            ];
            const botPermissions = message.channel.permissionsFor(message.guild.members.me);
            const missingPermissions = requiredPermissions.filter((perm) => !botPermissions.has(perm));
            if (missingPermissions.length > 0) {
                bot.logger.warn(`BRAK UPRAWNIEN PROPOZYCJI: ${message.guild.name}`, {
                    missing: missingPermissions,
                    channel: message.channel.name,
                });
                const errorEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#FF000D')
                    .setDescription(
                        `${getEmojiNo(bot)} Bot nie ma wymaganych uprawnień w kanale: ${missingPermissions.map((p) => Object.keys(PermissionsBitField.Flags).find((k) => PermissionsBitField.Flags[k] === p)).join(', ')}`,
                    );
                await message.reply({ embeds: [errorEmbed], flags: ['Ephemeral'] }).catch(() => {});
                return;
            }

            const imageAttachment =
                message.attachments.find((attachment) => (attachment.contentType || '').startsWith('image/')) || null;
            const proposalImageUrl = imageAttachment?.url || null;
            const proposalContent = message.content?.trim() || 'Załączono propozycję w formie obrazu.';
            const imageLabel = proposalImageUrl ? `[Zobacz zdjęcie](${proposalImageUrl})` : 'Brak załączonego zdjęcia';

            const defaultMessage = `Nowa propozycja od {{user}}!\n\nTreść: {{content}}\nZdjęcie: {{image}}`;
            let customMessage = guildSettings.proposalMessage || defaultMessage;

            let compV2Components;
            try {
                compV2Components = createCompV2OnSyntax(customMessage, [
                    { from: /{{user}}/gi, to: `<@${message.author.id}>`, in: 'textDisplays' },
                    {
                        from: /{{user\.display_name}}/gi,
                        to: message.author.displayName,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{user\.avatar}}/gi,
                        to: message.author.displayAvatarURL({ size: 1024 }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{user\.avatar:static}}/gi,
                        to: message.author.displayAvatarURL({ size: 1024, forceStatic: true }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{user\.name}}/gi,
                        to: message.author.username,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{user\.id}}/gi,
                        to: message.author.id,
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{member}}/gi, to: `<@${message.author.id}>`, in: 'textDisplays' },
                    {
                        from: /{{member\.name}}/gi,
                        to: message.member.displayName,
                        in: ['mediaDescriptions', 'textDisplays'],
                    },
                    {
                        from: /{{member\.avatar}}/gi,
                        to: message.member.displayAvatarURL({ size: 1024 }),
                        in: ['url', 'textDisplays'],
                    },
                    {
                        from: /{{member\.avatar:static}}/gi,
                        to: message.member.displayAvatarURL({ size: 1024, forceStatic: true }),
                        in: ['url', 'textDisplays'],
                    },
                    { from: /{{server}}/gi, to: message.guild.name },
                    {
                        from: /{{server\.id}}/gi,
                        to: message.guild.id,
                        in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                    },
                    { from: /{{server\.icon}}/gi, to: message.guild.iconURL({ size: 1024 }), in: 'url' },
                    { from: /{{content}}/gi, to: proposalContent, in: 'textDisplays' },
                    { from: /{{image}}/gi, to: imageLabel, in: 'textDisplays' },
                    { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>`, in: 'textDisplays' },
                ]);
            } catch (e) {
                await logMessageError(bot, 'PROPOSALS_COMPV2_PARSE', message, e, {
                    action: 'create_compv2_from_template',
                    guildId: message.guild?.id,
                    proposalChannel: guildSettings?.proposalChannel || 'unknown',
                });
                const errorEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#FF000D')
                    .setDescription(
                        `${getEmojiNo(bot)} Blad analizy skladni wiadomosci propozycji. Skontaktuj sie z administracja.`,
                    );
                await message.reply({ embeds: [errorEmbed], flags: ['Ephemeral'] }).catch(() => {});
                return;
            }

            const proposalId = `${message.guild.id}-${Date.now()}`;
            if (proposalImageUrl) {
                const proposalMedia = new MediaGalleryBuilder().addItems((item) => item.setURL(proposalImageUrl));
                if (compV2Components.at(-1) instanceof ContainerBuilder) {
                    compV2Components.at(-1).addMediaGalleryComponents(proposalMedia);
                } else {
                    compV2Components.push(proposalMedia);
                }
            }

            if (bot.config.embedImage && !guildHasPremium) {
                const sep = new MediaGalleryBuilder().addItems((item) => item.setURL(bot.config.embedImage));
                if (compV2Components.at(-1) instanceof ContainerBuilder)
                    compV2Components.at(-1).addMediaGalleryComponents(sep);
                else compV2Components.push(sep);
            }

            const votingRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`proposal_vote_for_${proposalId}`)
                    .setLabel(`ㅤㅤ✅ ZA (0%) - 0ㅤㅤㅤ`)
                    .setStyle(2),
                new ButtonBuilder()
                    .setCustomId(`proposal_vote_against_${proposalId}`)
                    .setLabel(`ㅤㅤ❌ PRZECIW (0%) - 0ㅤㅤㅤ`)
                    .setStyle(2),
            );

            if (compV2Components.at(-1) instanceof ContainerBuilder)
                compV2Components.at(-1).addActionRowComponents(votingRow);
            else compV2Components.push(votingRow);

            const sentMessage = await message.channel
                .send({
                    flags: ['IsComponentsV2'],
                    components: compV2Components,
                    allowedMentions: { parse: [] },
                })
                .catch((e) => {
                    logMessageError(bot, 'PROPOSALS_SEND', message, e, {
                        action: 'send_components_v2_proposal',
                        proposalId,
                    });
                    throw e;
                });

            await message.delete().catch((e) => {
                logMessageError(bot, 'PROPOSALS_DELETE_SOURCE_MESSAGE', message, e, {
                    action: 'delete_source_message',
                    proposalId,
                });
                const errorEmbed = new EmbedBuilder()
                    .setColor(bot.config.errorColor || '#FF000D')
                    .setDescription(`${getEmojiNo(bot)} Nie udalo sie usunac wiadomosci z powodu bledu.`);
                message.channel.send({ embeds: [errorEmbed] }).catch(() => {});
                throw e;
            });

            await bot.db
                .prepare(
                    `
                INSERT INTO proposals (proposalId, guildId, channelId, messageId, authorId, content, imageUrl, createdAt, votesFor, votesAgainst)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
            `,
                )
                .run(
                    proposalId,
                    message.guild.id,
                    message.channel.id,
                    sentMessage.id,
                    message.author.id,
                    proposalContent,
                    proposalImageUrl,
                    Math.floor(Date.now() / 1000),
                );

            await sentMessage
                .startThread({
                    name: `Sugestia ${message.author.tag}`,
                    autoArchiveDuration: 1440,
                })
                .catch((e) => {
                    logMessageError(bot, 'PROPOSALS_THREAD_CREATE', message, e, {
                        action: 'start_thread_for_proposal',
                        proposalId,
                    });
                    const errorEmbed = new EmbedBuilder()
                        .setColor(bot.config.errorColor || '#FF000D')
                        .setDescription(`${getEmojiNo(bot)} Nie udalo sie utworzyc watku z powodu bledu.`);
                    message.channel.send({ embeds: [errorEmbed] }).catch(() => {});
                    throw e;
                });

            bot.logger.info(`UTWORZONO PROPOZYCJE: ${proposalId} od ${message.author.tag}`);
        } catch (error) {
            await logMessageError(bot, 'MESSAGE_CREATE_CRITICAL', message, error, {
                action: 'top_level_message_handler',
                phase: 'main_try_catch',
            });

            const EMOJI_NO_FALLBACK = '❌';
            const emojiNo = bot.config?.emoji?.no || EMOJI_NO_FALLBACK;
            const errorEmbed = new EmbedBuilder()
                .setColor(bot.config.errorColor || '#FF000D')
                .setDescription(
                    `${emojiNo} Wystapil blad podczas przetwarzania propozycji. Skontaktuj sie z administracja.`,
                );
            await message.channel.send({ embeds: [errorEmbed] }).catch(() => {});
        }
    },
};

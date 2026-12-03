const { Client, GatewayIntentBits, Collection, EmbedBuilder, WebhookClient, BaseInteraction, MessageFlags } = require('discord.js');
const path = require('path');
const fs = require('fs').promises;
const fs2 = require('fs');
const db = require('../../utils/mysql');
const { ErrorHandler } = require('../../utils/errorCodes');
const CooldownManager = require('../../utils/cooldownManager');
const BackupManager = require('../../utils/backupManager');
const runtimeMetrics = require('../../utils/runtimeMetrics');
const AdvancedLogger = require('./AdvancedLogger');
const { captureException } = require('./sentry');
const { loadESM } = require('./loadESM');
const { startEnvHotReload } = require('./envHotReload');
const {
    DEFAULT_EMOJIS_PATH,
    DEFAULT_MESSAGES_PATH,
    readCommandEmojis,
    readCommandMessages,
    startCommandEmojisHotReload,
    startCommandMessagesHotReload,
} = require('./commandMessagesHotReload');

class ErrorLogger {
    constructor(bot) {
        this.bot = bot;
        this.webhook = process.env.ERROR_WEBHOOK_URL ? new WebhookClient({ url: process.env.ERROR_WEBHOOK_URL }) : null;
        this.logDir = path.join(__dirname, '../../logs');
        if (!fs2.existsSync(this.logDir)) fs2.mkdirSync(this.logDir, { recursive: true });
    }

    async logError(error, context = {}) {
        const timestamp = new Date().toISOString();
        const errorId = Math.random().toString(36).substring(2, 15);
        const errorData = {
            id: errorId,
            timestamp,
            error: { name: error.name, message: error.message, stack: error.stack },
            context,
            bot: { uptime: this.bot.uptime, readyAt: this.bot.readyAt, user: this.bot.user?.tag },
        };

        this.logToFile(errorData);
        await this.logToWebhook(errorData);
        captureException(error, {
            level: 'error',
            tags: { source: 'error-logger' },
            extra: { context, errorId },
        });
        console.error(`[ERROR ${errorId}]`, error);
        return errorId;
    }

    logToFile(errorData) {
        try {
            const date = new Date().toISOString().split('T')[0];
            const logFile = path.join(this.logDir, `errors-${date}.log`);
            fs2.appendFileSync(logFile, JSON.stringify(errorData) + ',\n');
        } catch (fileError) {
            console.error('Błąd zapisu do pliku logów:', fileError);
        }
    }

    async logToWebhook(errorData) {
        if (!this.webhook) return;
        try {
            const embed = {
                color: 0xff0000,
                title: '🚨 Błąd Bota',
                description: `**ID:** ${errorData.id}\n**Czas:** <t:${Math.floor(new Date(errorData.timestamp).getTime() / 1000)}:R>`,
                fields: [
                    {
                        name: 'Błąd',
                        value: `\`\`\`${errorData.error.name}: ${errorData.error.message}\n${errorData.error.stack?.split('\n').slice(0, 3).join('\n')}\`\`\``,
                    },
                    {
                        name: 'Kontekst',
                        value:
                            Object.keys(errorData.context).length > 0
                                ? `\`\`\`json\n${JSON.stringify(errorData.context, null, 2)}\`\`\``
                                : 'Brak dodatkowych informacji',
                    },
                    {
                        name: 'Status Bota',
                        value: `Uptime: ${Math.floor(errorData.bot.uptime / 1000)}s\nReady: ${errorData.bot.readyAt ? '<t:' + Math.floor(errorData.bot.readyAt.getTime() / 1000) + ':R>' : 'N/A'}`,
                    },
                ],
                timestamp: new Date(),
            };
            await this.webhook.send({ embeds: [embed], username: 'Error Logger' });
        } catch (webhookError) {
            console.error('Błąd wysyłania webhooka:', webhookError);
        }
    }
}

class Bot extends Client {
    constructor(options) {
        super(options);
        this.commands = new Collection();
        this.aliases = new Collection();
        this.logger = null;
        this.errorHandler = null;
        this.cooldownManager = null;
        this.backupManager = null;
        this.db = db;
        this.pendingUpdates = new Map();
        this.activityManager = null;
        this.isReady = false;
        this.startupTime = Date.now();
        this.lastHeartbeatAt = null;
        this.lastWatchdogAt = null;
        this.lastWatchdogDriftMs = 0;
        this.lastFatalProcessError = null;
        this.managedIntervals = new Map();
        this.lastCpuUsage = process.cpuUsage();
        this.lastCpuSampleAt = Date.now();

        this.cache = { userPermissions: new Map(), guildConfigs: new Map(), commandStats: new Map() };
        this.cacheTimeout = 5 * 60 * 1000;
        this.maxCacheSize = 1000;

        this.config = this.initializeConfig();
        this.commandMessagesPath = DEFAULT_MESSAGES_PATH;
        this.commandMessageEmojisPath = DEFAULT_EMOJIS_PATH;
        this.commandMessages = {};
        this.commandMessageEmojis = {};
        this.initializeInteractionResponsePatch();
        this.initializeCommandMessages();
        this.initializeCommandMessageEmojis();
        this.initializeAsyncModules();
        this.initializeBackgroundTasks();
        this.initializeEnvHotReload();
        this.initializeCommandMessagesHotReload();
        this.initializeCommandMessageEmojisHotReload();
    }

    initializeInteractionResponsePatch() {
        const { formatError } = require('../../utils/messageStyle');

        const normalizeOptions = (options) => {
            if (!options || typeof options !== 'object') return options;
            if (!Object.prototype.hasOwnProperty.call(options, 'ephemeral')) return options;
            const ephemeral = options.ephemeral;
            delete options.ephemeral;
            if (!ephemeral) return options;

            const currentFlags = options.flags;
            if (Array.isArray(currentFlags)) {
                if (!currentFlags.includes(MessageFlags.Ephemeral) && !currentFlags.includes('Ephemeral')) {
                    currentFlags.push(MessageFlags.Ephemeral);
                }
                options.flags = currentFlags;
            } else if (currentFlags) {
                options.flags = [currentFlags, MessageFlags.Ephemeral];
            } else {
                options.flags = [MessageFlags.Ephemeral];
            }
            return options;
        };

        const autoStyleErrorOptions = (options) => {
            if (!options || typeof options !== 'object') return options;
            if (typeof options.content !== 'string') return options;

            const trimmed = options.content.trim();
            if (!trimmed) return options;
            if (trimmed.startsWith('>')) return options;
            if (trimmed.includes('\n') || trimmed.includes('```')) return options;

            const customNo = /^<a?:No:\d+>\s*(?:\|\s*)?/i;
            const timerNo = /^<:timer:\d+>\s*(?:\|\s*)?/i;
            const unicodeNo = /^(?:❌|🚫)\s*(?:\|\s*)?/;

            if (!(customNo.test(trimmed) || timerNo.test(trimmed) || unicodeNo.test(trimmed))) {
                return options;
            }

            const stripped = trimmed
                .replace(customNo, '')
                .replace(timerNo, '')
                .replace(unicodeNo, '')
                .trim();

            if (!stripped) return options;

            options.content = formatError(stripped);
            return options;
        };

        const wrap = (proto, methodName) => {
            const original = proto?.[methodName];
            if (!original || original.__ephemeralPatched) return;
            const patched = function patchedInteractionMethod(options, ...rest) {
                const normalized = normalizeOptions(options);
                return original.call(this, autoStyleErrorOptions(normalized), ...rest);
            };
            patched.__ephemeralPatched = true;
            proto[methodName] = patched;
        };

        wrap(BaseInteraction.prototype, 'reply');
        wrap(BaseInteraction.prototype, 'deferReply');
        wrap(BaseInteraction.prototype, 'editReply');
        wrap(BaseInteraction.prototype, 'followUp');
        wrap(BaseInteraction.prototype, 'update');
    }

    initializeConfig() {
        const parseJSON = (envVar, defaultValue = {}) => {
            try {
                return process.env[envVar] ? JSON.parse(process.env[envVar]) : defaultValue;
            } catch (e) {
                console.error(`[CONFIG ERROR] Błąd parsowania ${envVar}: ${e.message}`);
                return defaultValue;
            }
        };

        return {
            version: process.env.APP_VERSION || '1.0.0',
            name: process.env.APP_NAME || 'Ptaszunio',
            description: process.env.APP_DESCRIPTION || 'Unikalny bot reklamowy.',
            token: process.env.DISCORD_BOT_TOKEN,
            clientId: process.env.DISCORD_CLIENT_ID,
            clientSecret: process.env.DISCORD_CLIENT_SECRET,
            callbackURL: process.env.DISCORD_CALLBACK_URL,
            sessionSecret: process.env.SESSION_SECRET,
            turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY,
            tenorApiKey: process.env.TENOR_API_KEY,
            referralProgram: {
                pointsPerReferral: process.env.REFERRALPROGRAM_POINTS_PER_REFFERAL,
                referralCodeLength: process.env.REFERRALPROGRAM_REFERRAL_CODE_LENGTH,
                welcomeMessageChannelId: process.env.REFERRALPROGRAM_WELCOME_CHANNEL_ID,
                referralLinkBase: process.env.REFERRALPROGRAM_REFERRAL_LINK_BASE,
            },
            port: parseInt(process.env.WEB_PORT || '38765'),
            owners: process.env.OWNER_IDS ? process.env.OWNER_IDS.split(',').map((id) => id.trim()) : [],
            adminIDs: process.env.ADMIN_IDS ? process.env.ADMIN_IDS.split(',').map((id) => id.trim()) : [],
            allowedGuildId: process.env.ALLOWED_GUILD_ID || null,
            logChannelId: process.env.LOG_CHANNEL_ID,
            commandLogChannelId: process.env.COMMAND_LOG_CHANNEL_ID,
            errorLogChannelId: process.env.ERROR_LOG_CHANNEL_ID,
            securityLogChannelId: process.env.SECURITY_LOG_CHANNEL_ID,
            databaseLogChannelId: process.env.DATABASE_LOG_CHANNEL_ID,
            networkLogChannelId: process.env.NETWORK_LOG_CHANNEL_ID,
            reviewNotificationChannelId: process.env.REVIEW_NOTIFICATION_CHANNEL_ID,
            adVerificationChannel: process.env.AD_VERIFICATION_CHANNEL_ID,
            supportLogChannelId: process.env.SUPPORT_LOG_CHANNEL_ID,
            changelogChannelId: process.env.CHANGELOG_CHANNEL_ID,
            joinChannel: process.env.JOIN_LEAVE_CHANNEL_ID,
            leaveChannel: process.env.JOIN_LEAVE_CHANNEL_ID,
            verboseLogs: process.env.VERBOSE_LOGS,
            statsChannel: process.env.STATS_CHANNEL_ID,
            sendNonCriticalLogsToDiscord: process.env.SEND_NONCRITICAL_LOGS_TO_DISCORD === 'true' || false,
            devGuildId: process.env.DEV_GUILD_ID,
            supportServerId: process.env.SUPPORT_SERVER_ID,
            embedImage: process.env.EMBED_IMAGE_URL,
            www: process.env.WEB_WWW_URL,
            mainColor: `#${process.env.MAIN_COLOR}`,
            errorColor: `#${process.env.ERROR_COLOR}`,
            warningColor: `#${process.env.WARNING_COLOR}`,
            successColor: `#${process.env.SUCCESS_COLOR}`,
            infoColor: `#${process.env.INFO_COLOR}`,
            serverAdIntervalMinutes: parseInt(process.env.SERVER_AD_INTERVAL_MINUTES || '10'),
            botAdIntervalMinutes: parseInt(process.env.BOT_AD_INTERVAL_MINUTES || '15'),
            sendDelayMs: parseInt(process.env.SEND_DELAY_MS || '500'),
            expPerVote: parseInt(process.env.EXP_PER_VOTE || '20'),
            topPlayersCheckIntervalMinutes: parseInt(process.env.TOP_PLAYERS_CHECK_INTERVAL_MINUTES || '60'),
            emoji: {
                yes: process.env.EMOJI_YES,
                no: process.env.EMOJI_NO,
                info: process.env.EMOJI_INFO,
                warn: process.env.EMOJI_WARN,
            },
            autoSetup: {
                enabled: process.env.AUTO_SETUP_ENABLED === 'true',
                categoryName: process.env.AUTO_SETUP_CATEGORY_NAME,
                channelName: process.env.AUTO_SETUP_CHANNEL_NAME,
                defaultAdContent: process.env.AUTO_SETUP_DEFAULT_AD_CONTENT,
                defaultAdShortDescription: process.env.AUTO_SETUP_DEFAULT_AD_SHORT_DESCRIPTION,
                requiredPermissionsForAutoSetup: process.env.AUTO_SETUP_REQUIRED_PERMISSIONS
                    ? process.env.AUTO_SETUP_REQUIRED_PERMISSIONS.split(',').map((p) => p.trim())
                    : [],
            },
            termsAndPrivacy: {
                enabled: process.env.TERMS_AND_PRIVACY_ENABLED === 'true',
                termsUrl: process.env.TERMS_URL,
                privacyUrl: process.env.PRIVACY_URL,
                acceptanceMessageTitle: process.env.TERMS_ACCEPTANCE_MESSAGE_TITLE,
                acceptanceMessageDescription: process.env.TERMS_ACCEPTANCE_MESSAGE_DESCRIPTION
                    ? process.env.TERMS_ACCEPTANCE_MESSAGE_DESCRIPTION.replace(/\\n/g, '\n')
                    : '',
                acceptance2MessageDescription: process.env.TERMS_ACCEPTANCE2_MESSAGE_DESCRIPTION
                    ? process.env.TERMS_ACCEPTANCE2_MESSAGE_DESCRIPTION.replace(/\\n/g, '\n')
                    : '',
            },
            verboseLogs: process.env.VERBOSE_LOGS === 'true' || false,
            levels: parseJSON('LEVELS', []),
            topBadges: parseJSON('TOP_BADGES', {}),
            supportBadge: parseJSON('SUPPORT_BADGE', {}),
        };
    }

    async initializeAsyncModules() {
        if (!global.Ptaszunio) {
            global.Ptaszunio = {};
        }
        const { chalk, consola, figlet, gradient, boxen } = await loadESM();
        this.logger = new AdvancedLogger(this);
        await this.logger.initialize();
        await this.logger.banner();

        this.errorHandler = new ErrorHandler(this);
        this.cooldownManager = new CooldownManager();
        this.backupManager = new BackupManager(this);

        if (global.gc) {
            const gcInterval = process.env.NODE_ENV === 'production' ? 5 * 60 * 1000 : 15 * 60 * 1000;
            this.gcInterval = setInterval(() => {
                const memBefore = process.memoryUsage().heapUsed;
                global.gc();
                const memAfter = process.memoryUsage().heapUsed;
                const freed = Math.round((memBefore - memAfter) / 1024 / 1024);
                this.logger.debug(`GC: Freed ${freed}MB (${Math.round(memAfter / 1024 / 1024)}MB used)`);
            }, gcInterval);
            this.memoryCheckInterval = setInterval(() => {}, 60 * 1000);
        }

        await require('../../events/tables')(this);
        await require('../../handlers/event')(this);
    }

    initializeBackgroundTasks() {
        this.logBackgroundAction = async (message) => {
            this.logger.database(message);
        };
        this.clearExpiredCache = () => {
            const now = Date.now();
            for (const [key, data] of this.cache.userPermissions.entries())
                if (now - data.timestamp > this.cacheTimeout) this.cache.userPermissions.delete(key);
            for (const [key, data] of this.cache.guildConfigs.entries())
                if (now - data.timestamp > this.cacheTimeout) this.cache.guildConfigs.delete(key);
            if (this.cache.userPermissions.size > this.maxCacheSize) {
                const entriesToDelete = this.cache.userPermissions.size - this.maxCacheSize;
                const keys = Array.from(this.cache.userPermissions.keys()).slice(0, entriesToDelete);
                keys.forEach((key) => this.cache.userPermissions.delete(key));
            }
            if (this.cache.guildConfigs.size > this.maxCacheSize) {
                const entriesToDelete = this.cache.guildConfigs.size - this.maxCacheSize;
                const keys = Array.from(this.cache.guildConfigs.keys()).slice(0, entriesToDelete);
                keys.forEach((key) => this.cache.guildConfigs.delete(key));
            }
            if (this.cache.commandStats.size > this.maxCacheSize) {
                const entriesToDelete = this.cache.commandStats.size - this.maxCacheSize;
                const keys = Array.from(this.cache.commandStats.keys()).slice(0, entriesToDelete);
                keys.forEach((key) => this.cache.commandStats.delete(key));
            }
        };

        this.cacheCleanupInterval = setInterval(() => {
            this.clearExpiredCache();
            this.cooldownManager?.cleanup();
        }, this.cacheTimeout);
        this.cacheCleanupInterval.unref?.();

        const watchdogIntervalMs = parseInt(process.env.WATCHDOG_INTERVAL_MS || '60000', 10);
        const heartbeatIntervalMs = parseInt(process.env.HEARTBEAT_LOG_INTERVAL_MS || '300000', 10);
        const watchdogMaxDriftMs = parseInt(process.env.WATCHDOG_MAX_DRIFT_MS || '120000', 10);
        let lastWatchdogTick = Date.now();

        this.watchdogInterval = setInterval(() => {
            const now = Date.now();
            const driftMs = now - lastWatchdogTick - watchdogIntervalMs;
            lastWatchdogTick = now;
            this.lastWatchdogAt = new Date(now).toISOString();
            this.lastWatchdogDriftMs = driftMs;

            if (driftMs > 10000) {
                this.logger?.warn?.('[WATCHDOG] Wykryto opoznienie event loop', {
                    driftMs,
                    uptimeSec: Math.round(process.uptime()),
                    heapUsedMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
                    wsPing: this.ws?.ping ?? null,
                    readyAt: this.readyAt?.toISOString?.() || null,
                });
            }

            if (driftMs > watchdogMaxDriftMs) {
                this.logger?.error?.('[WATCHDOG] Krytyczne opoznienie event loop. Koncze proces, aby wymusic restart.', {
                    driftMs,
                    watchdogMaxDriftMs,
                    uptimeSec: Math.round(process.uptime()),
                    heapUsedMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
                    wsPing: this.ws?.ping ?? null,
                    readyAt: this.readyAt?.toISOString?.() || null,
                });
                setTimeout(() => process.exit(1), 250).unref?.();
            }
        }, watchdogIntervalMs);
        this.watchdogInterval.unref?.();

        this.heartbeatInterval = setInterval(() => {
            const now = Date.now();
            const cpuUsage = process.cpuUsage(this.lastCpuUsage);
            const elapsedMs = Math.max(1, now - this.lastCpuSampleAt);
            const cpuPercent = Math.min(
                1000,
                Math.round((((cpuUsage.user + cpuUsage.system) / 1000 / elapsedMs) * 100) * 100) / 100,
            );
            const memory = process.memoryUsage();

            this.lastCpuUsage = process.cpuUsage();
            this.lastCpuSampleAt = now;
            this.lastHeartbeatAt = new Date().toISOString();
            runtimeMetrics.updateProcessSnapshot({
                rssMB: Math.round(memory.rss / 1024 / 1024),
                heapUsedMB: Math.round(memory.heapUsed / 1024 / 1024),
                heapTotalMB: Math.round(memory.heapTotal / 1024 / 1024),
                externalMB: Math.round((memory.external || 0) / 1024 / 1024),
                cpuPercent,
                eventLoopLagMs: this.lastWatchdogDriftMs,
            });
            this.logger?.info?.('[HEARTBEAT] Proces aktywny', {
                uptimeSec: Math.round(process.uptime()),
                rssMB: Math.round(memory.rss / 1024 / 1024),
                heapUsedMB: Math.round(memory.heapUsed / 1024 / 1024),
                cpuPercent,
                eventLoopLagMs: this.lastWatchdogDriftMs,
                guilds: this.guilds?.cache?.size || 0,
                users: this.users?.cache?.size || 0,
                wsPing: this.ws?.ping ?? null,
                ready: Boolean(this.readyAt),
            });
        }, heartbeatIntervalMs);
        this.heartbeatInterval.unref?.();

        this.activeIntervals = new Set([this.cacheCleanupInterval, this.watchdogInterval, this.heartbeatInterval]);
    }

    registerManagedInterval(name, handler, intervalMs, options = {}) {
        if (!name || typeof handler !== 'function' || !Number.isFinite(intervalMs) || intervalMs <= 0) {
            throw new Error('registerManagedInterval wymaga name, handler i dodatniego intervalMs');
        }

        const run = async () => {
            await this.runManagedTask(name, handler, options);
        };

        const timer = setInterval(run, intervalMs);
        if (options.unref !== false) {
            timer.unref?.();
        }

        this.managedIntervals.set(name, {
            intervalMs,
            timer,
            running: false,
            lastStartedAt: null,
            lastSucceededAt: null,
            lastError: null,
        });

        this.activeIntervals?.add?.(timer);

        if (options.runImmediately) {
            Promise.resolve(run()).catch((error) => {
                this.logger?.error?.(`[TASK:${name}] Blad natychmiastowego startu`, error);
            });
        }

        return timer;
    }

    async runManagedTask(name, handler, options = {}) {
        const state = this.managedIntervals.get(name);
        const preventOverlap = options.preventOverlap !== false;

        if (preventOverlap && state?.running) {
            runtimeMetrics.recordTaskRun(name, {
                lastStatus: 'skipped_overlap',
                incrementSkipped: 1,
            });
            this.logger?.warn?.(`[TASK:${name}] Poprzednie wykonanie nadal trwa, pomijam nakladajacy sie start.`);
            return;
        }

        const startedAt = Date.now();
        const startedIso = new Date(startedAt).toISOString();

        if (state) {
            state.lastStartedAt = startedIso;
            state.running = true;
        }

        try {
            await handler();
            const finishedIso = new Date().toISOString();
            const durationMs = Date.now() - startedAt;

            if (state) {
                state.lastSucceededAt = finishedIso;
                state.lastError = null;
                state.running = false;
            }

            runtimeMetrics.recordTaskRun(name, {
                incrementRuns: 1,
                lastStartedAt: startedIso,
                lastFinishedAt: finishedIso,
                durationMs,
                lastStatus: 'ok',
                lastError: null,
            });

            if (durationMs >= parseInt(process.env.TASK_SLOW_RUN_MS || '10000', 10)) {
                this.logger?.warn?.(`[TASK:${name}] Dlugie wykonanie zadania`, { durationMs });
            }
        } catch (error) {
            const finishedIso = new Date().toISOString();
            const durationMs = Date.now() - startedAt;
            const taskError = {
                at: finishedIso,
                message: error?.message || String(error),
            };

            if (state) {
                state.lastError = taskError;
                state.running = false;
            }

            runtimeMetrics.recordTaskRun(name, {
                incrementRuns: 1,
                lastStartedAt: startedIso,
                lastFinishedAt: finishedIso,
                durationMs,
                lastStatus: 'error',
                lastError: taskError,
            });

            this.logger?.error?.(`[TASK:${name}] Blad zadania cyklicznego`, error);
        }
    }

    syncConfig(target, source) {
        if (!target || typeof target !== 'object') {
            this.config = source;
            return;
        }

        for (const key of Object.keys(target)) {
            if (!Object.prototype.hasOwnProperty.call(source, key)) {
                delete target[key];
            }
        }

        for (const [key, value] of Object.entries(source)) {
            target[key] = value;
        }
    }

    refreshRuntimeConfig({ changedKeys = [], removedKeys = [] } = {}) {
        const nextConfig = this.initializeConfig();
        this.syncConfig(this.config, nextConfig);
        this.logger?.reloadConfig?.();

        const touchedKeys = [...changedKeys, ...removedKeys];
        const touchedPreview = touchedKeys.slice(0, 12).join(', ');
        const extraCount = touchedKeys.length > 12 ? ` +${touchedKeys.length - 12}` : '';

        this.logger?.info?.(
            `[ENV] Przeladowano .env (${changedKeys.length} zmienionych, ${removedKeys.length} usunietych)${
                touchedPreview ? `: ${touchedPreview}${extraCount}` : ''
            }`,
        );
    }

    initializeEnvHotReload() {
        if (process.env.ENV_HOT_RELOAD === 'false') {
            return;
        }

        this.stopEnvHotReload = startEnvHotReload({
            onReload: ({ changedKeys, removedKeys }) => {
                this.refreshRuntimeConfig({ changedKeys, removedKeys });
            },
            onError: (error) => {
                const message = error?.message || String(error);
                this.logger?.error?.(`[ENV] Blad przeladowania .env: ${message}`);
            },
        });
    }

    initializeCommandMessages() {
        try {
            const messages = readCommandMessages(this.commandMessagesPath);
            this.syncConfig(this.commandMessages, messages);
        } catch (error) {
            const message = error?.message || String(error);
            this.logger?.error?.(`[CMD_MESSAGES] Blad ladowania ${this.commandMessagesPath}: ${message}`);
        }
    }

    initializeCommandMessagesHotReload() {
        if (process.env.COMMAND_MESSAGES_HOT_RELOAD === 'false') {
            return;
        }

        this.stopCommandMessagesHotReload = startCommandMessagesHotReload({
            filePath: this.commandMessagesPath,
            onReload: ({ messages, filePath }) => {
                this.syncConfig(this.commandMessages, messages);
                this.logger?.info?.(`[CMD_MESSAGES] Przeladowano ${filePath}`);
            },
            onError: (error) => {
                const message = error?.message || String(error);
                this.logger?.error?.(`[CMD_MESSAGES] Blad przeladowania ${this.commandMessagesPath}: ${message}`);
            },
        });
    }

    initializeCommandMessageEmojis() {
        try {
            const emojis = readCommandEmojis(this.commandMessageEmojisPath);
            this.syncConfig(this.commandMessageEmojis, emojis);
        } catch (error) {
            const message = error?.message || String(error);
            this.logger?.error?.(`[CMD_EMOJIS] Blad ladowania ${this.commandMessageEmojisPath}: ${message}`);
        }
    }

    initializeCommandMessageEmojisHotReload() {
        if (process.env.COMMAND_MESSAGES_HOT_RELOAD === 'false') {
            return;
        }

        this.stopCommandMessageEmojisHotReload = startCommandEmojisHotReload({
            filePath: this.commandMessageEmojisPath,
            onReload: ({ emojis, filePath }) => {
                this.syncConfig(this.commandMessageEmojis, emojis);
                this.logger?.info?.(`[CMD_EMOJIS] Przeladowano ${filePath}`);
            },
            onError: (error) => {
                const message = error?.message || String(error);
                this.logger?.error?.(`[CMD_EMOJIS] Blad przeladowania ${this.commandMessageEmojisPath}: ${message}`);
            },
        });
    }
}

module.exports = { Bot, ErrorLogger };

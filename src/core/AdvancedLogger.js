const fs = require('fs').promises;
const path = require('path');
const chalk = require('chalk');
const { EmbedBuilder } = require('discord.js');
const { getPinoLogger } = require('./pinoLogger');

class AdvancedLogger {
    constructor(bot) {
        this.bot = bot;
        this.logFile = path.join(__dirname, '../../logs/bot.log');
        this.pino = getPinoLogger({ component: 'advanced-logger' });
        this.logHistory = [];

        this.chalk = require('chalk');
        this.config = {
            console: {
                level: process.env.LOG_LEVEL_CONSOLE || 'normal',
                showTimestamp: process.env.LOG_SHOW_TIMESTAMP !== 'false',
                showLevel: process.env.LOG_SHOW_LEVEL === 'true',
                colors: process.env.LOG_COLORS !== 'false',
            },
            discord: {
                enabled: process.env.LOG_DISCORD_ENABLED === 'true',
                level: process.env.LOG_LEVEL_DISCORD || 'error',
                channelId: process.env.LOG_CHANNEL_ID,
                commandChannelId: process.env.COMMAND_LOG_CHANNEL_ID,
                errorChannelId: process.env.ERROR_LOG_CHANNEL_ID,
                cooldown: parseInt(process.env.LOG_DISCORD_COOLDOWN_MS || '300000', 10),
            },
            file: {
                enabled: process.env.LOG_FILE_ENABLED !== 'false',
                maxSize: parseInt(process.env.LOG_FILE_MAX_SIZE_MB || '10', 10) * 1024 * 1024,
                retentionDays: parseInt(process.env.LOG_FILE_RETENTION_DAYS || '3', 10),
                cleanupIntervalMs: parseInt(process.env.LOG_FILE_CLEANUP_INTERVAL_MS || '86400000', 10),
            },
        };

        this.levelMap = {
            fatal: { console: 'error', discord: 'error' },
            error: { console: 'error', discord: 'error' },
            warn: { console: 'warn', discord: 'warn' },
            info: { console: 'normal', discord: 'normal' },
            success: { console: 'normal', discord: 'normal' },
            start: { console: 'normal', discord: 'normal' },
            ready: { console: 'normal', discord: 'normal' },
            database: { console: 'verbose', discord: 'none' },
            network: { console: 'verbose', discord: 'none' },
            command: { console: 'normal', discord: 'normal' },
            debug: { console: 'verbose', discord: 'none' },
        };

        this.levelOrder = ['none', 'error', 'warn', 'normal', 'verbose'];

        this.logCache = new Map();
        this.cacheTTL = 30 * 1000;

        this.stats = {
            total: 0,
            byLevel: {},
            startTime: Date.now(),
        };

        this.initialize();
    }

    getRawConsole() {
        if (this.originalConsole) {
            return this.originalConsole;
        }

        return {
            log: console.log.bind(console),
            info: console.info?.bind(console) || console.log.bind(console),
            warn: console.warn.bind(console),
            error: console.error.bind(console),
            debug: console.debug?.bind(console) || console.log.bind(console),
            table: console.table?.bind(console),
        };
    }

    writeDirect(level, ...args) {
        const raw = this.getRawConsole();
        const method = raw[level] || raw.log;
        method(...args);
    }

    async initialize() {
        try {
            await fs.mkdir(path.dirname(this.logFile), { recursive: true });
            if (this.config.file.enabled) {
                await this.cleanupOldLogFiles();
                this.startFileCleanupSchedule();
            }
        } catch (error) {
            this.writeDirect('error', 'Błąd tworzenia katalogu logów:', error);
        }
        if (!this.originalConsole) {
            this.originalConsole = {
                log: console.log.bind(console),
                info: console.info?.bind(console) || console.log.bind(console),
                warn: console.warn.bind(console),
                error: console.error.bind(console),
                debug: console.debug?.bind(console) || console.log.bind(console),
            };
            const proxy =
                (level) =>
                (...args) => {
                    try {
                        const text = args
                            .map((a) => {
                                if (typeof a === 'string') return a;
                                if (a instanceof Error) return a.stack || a.message;
                                try {
                                    return JSON.stringify(a);
                                } catch {
                                    return String(a);
                                }
                            })
                            .join(' ・ ');
                        const targetLevel =
                            level === 'error' && /(DeprecationWarning|ExperimentalWarning|MaxListenersExceededWarning)/.test(text)
                                ? 'warn'
                                : level;
                        this[targetLevel](this.sanitize(text));
                    } catch (_) {
                        this.originalConsole[level === 'info' ? 'log' : level](...args);
                    }
                };
            console.log = proxy('info');
            console.info = proxy('info');
            console.warn = proxy('warn');
            console.error = proxy('error');
            console.debug = proxy('debug');
        }
    }

    reloadConfig() {
        this.config = {
            console: {
                level: process.env.LOG_LEVEL_CONSOLE || 'normal',
                showTimestamp: process.env.LOG_SHOW_TIMESTAMP !== 'false',
                showLevel: process.env.LOG_SHOW_LEVEL === 'true',
                colors: process.env.LOG_COLORS !== 'false',
            },
            discord: {
                enabled: process.env.LOG_DISCORD_ENABLED === 'true',
                level: process.env.LOG_LEVEL_DISCORD || 'error',
                channelId: process.env.LOG_CHANNEL_ID,
                commandChannelId: process.env.COMMAND_LOG_CHANNEL_ID,
                errorChannelId: process.env.ERROR_LOG_CHANNEL_ID,
                cooldown: parseInt(process.env.LOG_DISCORD_COOLDOWN_MS || '300000', 10),
            },
            file: {
                enabled: process.env.LOG_FILE_ENABLED !== 'false',
                maxSize: parseInt(process.env.LOG_FILE_MAX_SIZE_MB || '10', 10) * 1024 * 1024,
                retentionDays: parseInt(process.env.LOG_FILE_RETENTION_DAYS || '3', 10),
                cleanupIntervalMs: parseInt(process.env.LOG_FILE_CLEANUP_INTERVAL_MS || '86400000', 10),
            },
        };
    }

    startFileCleanupSchedule() {
        if (this.fileCleanupInterval || !this.config.file.enabled) return;

        const intervalMs = this.config.file.cleanupIntervalMs;
        if (!Number.isFinite(intervalMs) || intervalMs <= 0) return;

        this.fileCleanupInterval = setInterval(() => {
            this.cleanupOldLogFiles().catch((error) => {
                this.writeDirect('error', 'Błąd czyszczenia starych logów:', error);
            });
        }, intervalMs);
        this.fileCleanupInterval.unref?.();
        this.bot?.activeIntervals?.add?.(this.fileCleanupInterval);
    }

    async cleanupOldLogFiles() {
        const retentionDays = this.config.file.retentionDays;
        if (!Number.isFinite(retentionDays) || retentionDays <= 0) return;

        const logDir = path.dirname(this.logFile);
        const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
        const files = await fs.readdir(logDir).catch(() => []);

        let removedCount = 0;
        for (const file of files) {
            if (file === path.basename(this.logFile)) continue;
            if (!file.startsWith('bot.log.') && !file.startsWith('errors-')) continue;

            const filePath = path.join(logDir, file);
            const stats = await fs.stat(filePath).catch(() => null);
            if (!stats) continue;
            if (stats.mtimeMs >= cutoffMs) continue;

            await fs.unlink(filePath).catch(() => {});
            removedCount++;
        }

        if (removedCount > 0) {
            this.writeDirect('log', this.chalk.hex('#D97706')(`[LOGGER] Usunięto ${removedCount} starych plików logów`));
        }
    }

    getTimestamp() {
        return new Date().toLocaleTimeString('pl-PL', {
            hour12: false,
            timeZone: process.env.LOG_TIMEZONE || process.env.TZ || 'Europe/Warsaw',
        });
    }

    getDateStamp() {
        return new Date().toLocaleDateString('pl-PL');
    }

    shouldLogToConsole(level) {
        const levelInfo = this.levelMap[level];
        if (!levelInfo) return false;
        const consoleLevel = this.levelOrder.indexOf(this.config.console.level);
        const messageLevel = this.levelOrder.indexOf(levelInfo.console);
        return messageLevel <= consoleLevel;
    }

    getDiscordChannelId(level) {
        if (level === 'error' && this.config.discord.errorChannelId) {
            return this.config.discord.errorChannelId;
        }
        if (level === 'command' && this.config.discord.commandChannelId) {
            return this.config.discord.commandChannelId;
        }
        return this.config.discord.channelId;
    }

    shouldLogToDiscord(level) {
        if (!this.config.discord.enabled) return false;
        if (level === 'error' || level === 'fatal') return false;
        const levelInfo = this.levelMap[level];
        if (!levelInfo) return false;
        if (level === 'command' && this.config.discord.commandChannelId) {
            return true;
        }
        const discordLevel = this.levelOrder.indexOf(this.config.discord.level);
        const messageLevel = this.levelOrder.indexOf(levelInfo.discord);
        if (messageLevel > discordLevel) return false;
        return Boolean(this.getDiscordChannelId(level));
    }

    formatError(error) {
        if (!error) return '';
        if (error instanceof Error) return `${error.name}: ${error.message}`;
        if (typeof error === 'object') {
            try {
                return JSON.stringify(error, null, 0).slice(0, 150);
            } catch {
                return String(error).slice(0, 150);
            }
        }
        return String(error).slice(0, 150);
    }

    isPlainObject(value) {
        return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Error);
    }

    formatMetaValue(value) {
        if (value === null || value === undefined) return String(value);
        if (typeof value === 'number' || typeof value === 'boolean') return String(value);
        if (typeof value === 'string') {
            const normalized = this.sanitize(value).replace(/\s+/g, ' ').trim();
            return normalized.length > 80 ? `${normalized.slice(0, 77)}...` : normalized;
        }
        if (value instanceof Date) return value.toISOString();
        if (Array.isArray(value)) {
            if (value.length === 0) return '[]';
            const preview = value.slice(0, 3).map((item) => this.formatMetaValue(item)).join(', ');
            return value.length > 3 ? `[${preview}, +${value.length - 3}]` : `[${preview}]`;
        }
        if (this.isPlainObject(value)) {
            const keys = Object.keys(value);
            if (keys.length === 0) return '{}';
            const preview = keys
                .slice(0, 3)
                .map((key) => `${key}:${this.formatMetaValue(value[key])}`)
                .join(', ');
            return keys.length > 3 ? `{${preview}, +${keys.length - 3}}` : `{${preview}}`;
        }
        return this.formatError(value);
    }

    buildMetaLines(obj, style) {
        const entries = Object.entries(obj || {}).filter(([, value]) => value !== undefined);
        if (entries.length === 0) return [];

        const lines = [];
        let current = '';
        const maxLineLength = 100;

        for (const [key, value] of entries) {
            const token = `${key}=${this.formatMetaValue(value)}`;
            const next = current ? `${current}  ${token}` : token;
            if (next.length > maxLineLength && current) {
                lines.push(current);
                current = token;
            } else {
                current = next;
            }
        }

        if (current) lines.push(current);
        return lines.map((line) => style.faint(line));
    }

    sanitize(text) {
        if (typeof text !== 'string') return text;
        const removeBracketPrefix = /^\s*\[[^\]]+\]\s*/;
        const removeCustomEmoji = /^\s*(?:<a?:\w+:\d+>\s*)+/i;
        const removeUnicodeEmoji = /^\s*[\p{Extended_Pictographic}\u200D\uFE0F]+/u;

        const lines = text
            .replace(/\r\n/g, '\n')
            .split('\n')
            .map((line) => String(line || '').replace(removeBracketPrefix, '').trim())
            .filter(Boolean)
            .map((line) => {
                let out = line.replace(removeCustomEmoji, '');
                out = out.replace(removeUnicodeEmoji, '').trim();
                out = out.replace(/\s*\|\s*/g, ' ・ ');
                out = out.replace(/\s+/g, ' ').trim();
                return out;
            })
            .filter(Boolean);

        return lines.join(' ・ ');
    }

    getLevelStyle(level) {
        const labelMap = {
            error: 'ERROR',
            fatal: 'FATAL',
            warn: 'WARN',
            info: 'INFO',
            success: 'SUCCESS',
            start: 'START',
            ready: 'READY',
            database: 'DATABASE',
            network: 'NETWORK',
            command: 'COMMAND',
            debug: 'DEBUG',
        };

        const palette = {
            error: { label: '#7DD3FC', msg: '#E5E7EB', faint: '#94A3B8' },
            fatal: { label: '#7DD3FC', msg: '#E5E7EB', faint: '#94A3B8' },
            warn: { label: '#FDE68A', msg: '#E5E7EB', faint: '#A1A1AA' },
            info: { label: '#CBD5E1', msg: '#E5E7EB', faint: '#94A3B8' },
            success: { label: '#CBD5E1', msg: '#E5E7EB', faint: '#94A3B8' },
            start: { label: '#CBD5E1', msg: '#E5E7EB', faint: '#94A3B8' },
            ready: { label: '#CBD5E1', msg: '#E5E7EB', faint: '#94A3B8' },
            database: { label: '#94A3B8', msg: '#CBD5E1', faint: '#94A3B8' },
            network: { label: '#94A3B8', msg: '#CBD5E1', faint: '#94A3B8' },
            command: { label: '#CBD5E1', msg: '#E5E7EB', faint: '#94A3B8' },
            debug: { label: '#6B7280', msg: '#9CA3AF', faint: '#6B7280' },
        };

        const p = palette[level] || palette.info;
        const label = (labelMap[level] || level)
            .toString()
            .toUpperCase()
            .padEnd(7);
        const tag = this.chalk.hex(p.label)(label);
        const color = this.chalk.hex(p.msg);
        const faint = this.chalk.hex(p.faint);
        const key = this.chalk.hex('#94A3B8');
        const val = this.chalk.hex('#E5E7EB');
        return { tag, color, faint, key, val };
    }

    flattenText(value) {
        return this.sanitize(String(value || ''));
    }

    collectMetaTokens(args) {
        const tokens = [];

        for (const arg of args || []) {
            if (arg === undefined || arg === null) continue;

            if (arg instanceof Error) {
                tokens.push(`${arg.name}: ${this.flattenText(arg.message || arg.stack || 'Unknown error')}`);
                continue;
            }

            if (typeof arg === 'object' && (arg.stack || arg.message)) {
                const name = arg.name || 'Error';
                const message = this.flattenText(arg.message || arg.stack || String(arg));
                tokens.push(`${name}: ${message}`);

                for (const [key, value] of Object.entries(arg)) {
                    if (key === 'stack' || key === 'message' || key === 'name' || value === undefined) continue;
                    tokens.push(`${key}=${this.formatMetaValue(value)}`);
                }
                continue;
            }

            if (this.isPlainObject(arg)) {
                for (const [key, value] of Object.entries(arg)) {
                    if (value === undefined) continue;
                    tokens.push(`${key}=${this.formatMetaValue(value)}`);
                }
                continue;
            }

            const text = typeof arg === 'string' ? this.flattenText(arg) : this.formatMetaValue(arg);
            if (text) tokens.push(text);
        }

        return tokens;
    }

    trimLine(text, maxLength = 220) {
        if (!text || text.length <= maxLength) return text;
        return `${text.slice(0, maxLength - 3)}...`;
    }

    async log(level, message, ...args) {
        if (!this.shouldLogToConsole(level)) return;

        const normalizedMessage = typeof message === 'string' ? message : this.formatError(message);

        if (level !== 'command') {
            const cacheKey = `${level}:${String(normalizedMessage).substring(0, 50)}`;
            const now = Date.now();
            if (this.logCache.has(cacheKey)) {
                const last = this.logCache.get(cacheKey);
                if (now - last < this.cacheTTL) return;
            }
            this.logCache.set(cacheKey, now);
            if (this.logCache.size > 100) {
                const entries = Array.from(this.logCache.entries()).slice(-80);
                this.logCache = new Map(entries);
            }
        }

        this.stats.total++;
        this.stats.byLevel[level] = (this.stats.byLevel[level] || 0) + 1;

        this.logToPino(level, normalizedMessage, args);

        this.logToConsole(level, normalizedMessage, args);

        if (this.config.file.enabled) {
            await this.writeToFile(level, normalizedMessage, args);
        }

        if (this.shouldLogToDiscord(level)) {
            await this.sendToDiscord(level, normalizedMessage, args);
        }
    }

    logToConsole(level, message, args) {
        const timestamp = this.getTimestamp();
        const style = this.getLevelStyle(level);
        const timeStr = this.config.console.showTimestamp ? this.chalk.hex('#6B7280')(`[${timestamp}]`) : '';
        const mainMsg = this.flattenText(message);
        const metaTokens = this.collectMetaTokens(args);
        const metaPart =
            metaTokens.length > 0
                ? `${style.faint(' ・ ')}${style.faint(this.trimLine(metaTokens.slice(0, 4).join(' ・ '), 180))}`
                : '';
        const out = this.trimLine(
            timeStr ? `${timeStr} ${style.tag} ${style.color(mainMsg)}${metaPart}` : `${style.tag} ${style.color(mainMsg)}${metaPart}`,
            320,
        );

        const original = this.originalConsole || console;
        const consoleMethod =
            { error: original.error, warn: original.warn, debug: original.debug }[level] || original.log;
        consoleMethod(out);
    }

    logToPino(level, message, args) {
        try {
            const metaTokens = this.collectMetaTokens(args);
            const pinoLevelMap = {
                fatal: 'fatal',
                error: 'error',
                warn: 'warn',
                info: 'info',
                success: 'info',
                start: 'info',
                ready: 'info',
                database: 'debug',
                network: 'debug',
                command: 'info',
                debug: 'debug',
            };

            const pinoLevel = pinoLevelMap[level] || 'info';
            this.pino[pinoLevel](
                {
                    logType: level,
                    meta: metaTokens,
                },
                this.flattenText(message),
            );
        } catch (_) {
        }
    }

    async writeToFile(level, message, args) {
        try {
            try {
                const stats = await fs.stat(this.logFile);
                if (stats.size > this.config.file.maxSize) {
                    await this.rotateLogFile();
                }
            } catch {
            }
            const dateStamp = this.getDateStamp();
            const timestamp = this.getTimestamp();
            const fullMessage = [
                this.sanitize(message),
                ...args.map((arg) => (typeof arg === 'string' ? this.sanitize(arg) : this.formatError(arg))),
            ].join(' ');
            const logEntry = `[${dateStamp} ${timestamp}] [${level.toUpperCase()}] ${fullMessage}\n`;
            await fs.appendFile(this.logFile, logEntry);
            this.logHistory.push(logEntry);
            if (this.logHistory.length > 1000) this.logHistory.shift();
        } catch (error) {
            this.writeDirect('error', 'Błąd zapisu do pliku logów:', error);
        }
    }

    async rotateLogFile() {
        try {
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
            const rotatedFile = `${this.logFile}.${timestamp}`;
            await fs.copyFile(this.logFile, rotatedFile);
            await fs.writeFile(this.logFile, '');
            this.writeDirect('log', chalk.hex('#D97706')(`[LOGGER] Przekręcono plik logów: ${rotatedFile}`));

            const logDir = path.dirname(this.logFile);
            const files = await fs.readdir(logDir);
            const logFiles = files.filter((f) => f.startsWith('bot.log.')).sort();
            if (logFiles.length > 5) {
                const toDelete = logFiles.slice(0, logFiles.length - 5);
                for (const file of toDelete) {
                    await fs.unlink(path.join(logDir, file)).catch(() => {});
                }
            }
        } catch (error) {
            this.writeDirect('error', 'Błąd przekręcania pliku logów:', error);
        }
    }

    async sendToDiscord(level, message, args) {
        try {
            if (level !== 'command') {
                const cacheKey = `discord:${level}:${message.substring(0, 50)}`;
                const lastSent = this.logCache.get(cacheKey) || 0;
                if (Date.now() - lastSent < this.config.discord.cooldown) return;
                this.logCache.set(cacheKey, Date.now());
            }

            const channelId = this.getDiscordChannelId(level);
            if (!channelId) return;

            const channel = await this.bot.channels.fetch(channelId).catch(() => null);
            if (!channel) return;

            const colorMap = {
                error: 0xdc2626,
                warn: 0xd97706,
                info: 0x3b82f6,
                success: 0x10b981,
                fatal: 0x7f1d1d,
                start: 0x8b5cf6,
                ready: 0x0ea5e9,
            };
            const color = colorMap[level] || 0x6b7280;

            const embed = new EmbedBuilder()
                .setColor(color)
                .setTitle(`${level.toUpperCase()}: ${message.substring(0, 100)}`)
                .setTimestamp();
            let description = `\`\`\`${message}\`\`\``;
            if (['error', 'fatal', 'warn'].includes(level) && args.length > 0) {
                const allDiag = args
                    .map((arg) => (typeof arg === 'string' ? this.sanitize(arg) : this.formatError(arg)))
                    .filter(Boolean)
                    .join('\n');
                if (allDiag) description += `\n**Diagnostyka:**\n\`\`\`${allDiag.substring(0, 2500)}\`\`\``;
            }
            if (['success', 'info'].includes(level) && args.length > 0) {
                const infoText = args
                    .map((arg) => (typeof arg === 'string' ? this.sanitize(arg) : this.formatError(arg)))
                    .filter(Boolean)
                    .join('\n');
                if (infoText) description += `\n**Informacje:**\n\`\`\`${infoText.substring(0, 500)}\`\`\``;
            }
            if (level === 'command' && args.length > 0) {
                const diagnostics = args
                    .map((arg) => (typeof arg === 'string' ? this.sanitize(arg) : this.formatError(arg)))
                    .filter(Boolean)
                    .join('\n');
                if (diagnostics) {
                    description += `\n**Diagnostyka:**\n\`\`\`${diagnostics.substring(0, 2500)}\`\`\``;
                }
            }
            embed.setDescription(description.substring(0, 4000));
            if (['start', 'ready'].includes(level)) {
                embed.addFields({
                    name: 'Statystyki bota',
                    value: `Serwery: ${this.bot.guilds.cache.size}\nUptime: ${Math.round(process.uptime() / 60)}min`,
                    inline: true,
                });
            }
            await channel.send({ embeds: [embed] }).catch(() => {});
        } catch (error) {
            this.writeDirect('error', 'Błąd wysyłania loga na Discord:', error);
        }
    }

    async info(message, ...args) {
        await this.log('info', message, ...args);
    }
    async success(message, ...args) {
        await this.log('success', message, ...args);
    }
    async warn(message, ...args) {
        await this.log('warn', message, ...args);
    }
    async error(message, ...args) {
        await this.log('error', message, ...args);
    }
    async fatal(message, ...args) {
        await this.log('fatal', message, ...args);
    }
    async start(message, ...args) {
        await this.log('start', message, ...args);
    }
    async ready(message, ...args) {
        await this.log('ready', message, ...args);
    }
    async database(message, ...args) {
        await this.log('database', message, ...args);
    }
    async network(message, ...args) {
        await this.log('network', message, ...args);
    }
    async command(message, ...args) {
        await this.log('command', message, ...args);
    }
    async debug(message, ...args) {
        await this.log('debug', message, ...args);
    }

    section(title, subtitle = '') {
        const width = Math.min(Math.max(process.stdout.columns || 80, 60), 100);
        const line = '─'.repeat(width - 4);
        this.writeDirect('log', this.chalk.hex('#4B5563')(`┌${line}┐`));
        if (title) this.writeDirect('log', this.chalk.hex('#9CA3AF')(`│ ${title}`.padEnd(width - 1) + '│'));
        if (subtitle) this.writeDirect('log', this.chalk.hex('#6B7280')(`│ ${subtitle}`.padEnd(width - 1) + '│'));
        this.writeDirect('log', this.chalk.hex('#4B5563')(`└${line}┘`));
    }

    statsTable(title, data) {
        const width = Math.min(process.stdout.columns || 80, 60);
        this.writeDirect('log', this.chalk.hex('#4B5563')(`\n  ┌─ ${title} ─` + '─'.repeat(width - title.length - 7)));
        Object.entries(data).forEach(([key, value]) => {
            const paddedKey = key.padEnd(25);
            this.writeDirect('log', this.chalk.gray(`  │ ${paddedKey} `) + this.chalk.white(value));
        });
        this.writeDirect('log', this.chalk.hex('#4B5563')('  └' + '─'.repeat(width - 4)));
    }

    divider(text = '', color = '#4B5563') {
        const width = Math.min(Math.max(process.stdout.columns || 80, 60), 120);
        const line = '─'.repeat(width - 4);
        if (text) {
            const label = ` ${text} `;
            const left = Math.max(0, Math.floor((line.length - label.length) / 2));
            const right = Math.max(0, line.length - label.length - left);
            this.writeDirect('log', this.chalk.hex(color)(`┈${'─'.repeat(left)}${label}${'─'.repeat(right)}┈`));
        } else {
            this.writeDirect('log', this.chalk.hex(color)(`┈${line}┈`));
        }
    }

    table(data, title = '') {
        if (title) {
            this.writeDirect('log', this.chalk.hex('#3B82F6').bold(`\n  ${title}`));
            this.writeDirect('log', this.chalk.hex('#4B5563')('  ' + '─'.repeat(title.length + 2)));
        }
        const raw = this.getRawConsole();
        if (typeof raw.table === 'function') {
            raw.table(data);
            return;
        }
        this.writeDirect('log', data);
    }

    async banner() {
        await this.start(`Ptaszunio v${this.bot.config.version} uruchomiony`, {
            node: process.version,
            servers: this.bot.guilds.cache.size,
            time: new Date().toLocaleString('pl-PL'),
        });
    }

    getStats() {
        const uptime = Date.now() - this.stats.startTime;
        const hours = Math.floor(uptime / (1000 * 60 * 60));
        const minutes = Math.floor((uptime % (1000 * 60 * 60)) / (1000 * 60));
        return {
            total: this.stats.total,
            byLevel: this.stats.byLevel,
            uptime: `${hours}h ${minutes}m`,
            cacheSize: this.logCache.size,
        };
    }

    clearCache() {
        this.logCache.clear();
        this.writeDirect('log', this.chalk.hex('#10B981')('[LOGGER] Cache logów wyczyszczony'));
    }
}

module.exports = AdvancedLogger;

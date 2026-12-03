require('dotenv').config();
const { Bot, ErrorLogger } = require('./src/core/Bot');
const { validateRuntimeConfig } = require('./src/core/runtimeConfig');
const { initSentry, captureException } = require('./src/core/sentry');
const { getPinoLogger } = require('./src/core/pinoLogger');

validateRuntimeConfig({ requireBotToken: true });
initSentry({ service: 'ptaszunio', processType: 'shard' });
const bootstrapLogger = getPinoLogger({ component: 'bot-bootstrap' });

function bootLog(level, message) {
    const timestamp = new Date().toLocaleTimeString('pl-PL', {
        hour12: false,
        timeZone: process.env.LOG_TIMEZONE || process.env.TZ || 'Europe/Warsaw',
    });
    const label = String(level || 'BOOT').toUpperCase().padEnd(7);
    bootstrapLogger.info({ logType: level.toLowerCase() }, message);
    console.log(`[${timestamp}] ${label} ${message}`);
}

(async function main() {
    bootLog('BOOT', 'Laczenie shardu z Discord API...');

    global.Ptaszunio = new Bot({
        intents: [
            require('discord.js').GatewayIntentBits.Guilds,
            require('discord.js').GatewayIntentBits.GuildMessages,
            require('discord.js').GatewayIntentBits.MessageContent,
            require('discord.js').GatewayIntentBits.GuildMembers,
            require('discord.js').GatewayIntentBits.GuildVoiceStates,
        ],
    });
    global.errorLogger = new ErrorLogger(global.Ptaszunio);

    try {
        require('./src/core/shutdown')(global.Ptaszunio);
    } catch (e) {
        console.error('Failed to register shutdown handlers:', e.message);
    }

    global.Ptaszunio.rest.on('rateLimited', (data) => {
        const ms = data.timeToReset ?? data.timeout ?? '?';
        global.Ptaszunio.logger?.warn(`Otrzymano limit: ${ms} ms. Pozostalo ${data.limit} zadan.`);
    });

    global.Ptaszunio.on('warning', (warning) => {
        global.Ptaszunio.logger?.warn('PROCESS WARNING:', warning);
    });

    global.Ptaszunio.on('guildDelete', async (guild) => {
        if (!global.Ptaszunio.isReady) return;
        global.Ptaszunio.logger?.info(
            `[EVENT guildDelete] Bot zostal usuniety z serwera: ${guild.name} (ID: ${guild.id})`,
        );
    });

    try {
        await global.Ptaszunio.login(process.env.DISCORD_BOT_TOKEN);
    } catch (err) {
        captureException(err, {
            level: 'fatal',
            tags: { source: 'bot-login' },
        });
        console.error('Blad logowania bota:', err);
        process.exit(1);
    }
})();

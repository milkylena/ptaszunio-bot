require('dotenv').config();
const path = require('path');
const { ShardingManager } = require('discord.js');
const { validateRuntimeConfig } = require('./src/core/runtimeConfig');
const { initSentry, captureException } = require('./src/core/sentry');
const { getPinoLogger } = require('./src/core/pinoLogger');

validateRuntimeConfig({ requireBotToken: true });
initSentry({ service: 'ptaszunio', processType: 'manager' });
const bootstrapLogger = getPinoLogger({ component: 'sharding-manager' });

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
    const token = process.env.DISCORD_BOT_TOKEN;

    if (!token) {
        console.error('Brak DISCORD_BOT_TOKEN w zmiennych srodowiskowych.');
        process.exit(1);
    }

    const parsedTotalShards = parseInt(process.env.TOTAL_SHARDS || '', 10);
    const totalShards = Number.isInteger(parsedTotalShards) && parsedTotalShards > 0 ? parsedTotalShards : 'auto';
    const totalShardsLabel = totalShards === 'auto' ? 'auto' : String(totalShards);

    bootLog('BOOT', `Sharding manager startuje. totalShards=${totalShardsLabel}`);

    const manager = new ShardingManager(path.join(__dirname, 'bot.js'), {
        token,
        totalShards,
        respawn: true,
    });

    manager.on('shardCreate', (shard) => {
        bootLog('BOOT', `Uruchamianie shardu #${shard.id}`);

        shard.on('death', () => {
            bootLog('ERROR', `Shard #${shard.id} zakonczyl prace.`);
        });

        shard.on('disconnect', () => {
            bootLog('WARN', `Shard #${shard.id} rozlaczony.`);
        });

        shard.on('reconnecting', () => {
            bootLog('WARN', `Shard #${shard.id} laczy sie ponownie.`);
        });
    });

    try {
        const shards = await manager.spawn({ amount: totalShards, delay: 7000, timeout: -1 });
        const shardIds = Array.from(shards.keys()).sort((left, right) => left - right);

        bootLog('BOOT', `Manager aktywny. totalShards=${shardIds.length}, shards=[${shardIds.join(', ')}]`);
    } catch (error) {
        captureException(error, {
            level: 'fatal',
            tags: { source: 'sharding-manager' },
        });
        console.error('Blad uruchamiania shardow:', error);
        process.exit(1);
    }
})();

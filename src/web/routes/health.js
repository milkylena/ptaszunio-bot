const express = require('express');
const router = express.Router();
const runtimeMetrics = require('../../../utils/runtimeMetrics');

module.exports = (bot) => {
    router.get('/health', (req, res) => {
        const health = {
            status: 'ok',
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            memory: process.memoryUsage(),
            version: bot.config.version,
            guilds: bot.guilds.cache.size,
            users: bot.users.cache.size,
            commands: bot.commands.size,
            database: bot.db ? 'connected' : 'disconnected',
            heartbeat: {
                lastHeartbeatAt: bot.lastHeartbeatAt || null,
                lastWatchdogAt: bot.lastWatchdogAt || null,
                lastWatchdogDriftMs: bot.lastWatchdogDriftMs ?? null,
            },
            fatalProcessError: bot.lastFatalProcessError || null,
        };
        if (!bot.user) {
            health.status = 'warning';
            health.details = 'Bot user not available';
        }
        const memUsagePercent = (health.memory.heapUsed / health.memory.heapTotal) * 100;
        if (memUsagePercent > 90) {
            health.status = 'warning';
            health.memoryWarning = `High memory usage: ${memUsagePercent.toFixed(1)}%`;
        }
        res.status(health.status === 'ok' ? 200 : 503).json(health);
    });

    router.get('/health/detailed', (req, res) => {
        const detailedHealth = {
            status: 'ok',
            timestamp: new Date().toISOString(),
            process: {
                pid: process.pid,
                uptime: process.uptime(),
                memory: process.memoryUsage(),
                cpu: process.cpuUsage(),
                version: process.version,
                platform: process.platform,
            },
            bot: {
                user: bot.user?.tag,
                id: bot.user?.id,
                readyAt: bot.readyAt,
                uptime: bot.uptime,
                guilds: bot.guilds.cache.size,
                users: bot.users.cache.size,
                commands: bot.commands.size,
                ping: bot.ws.ping,
            },
            cache: {
                userPermissions: bot.cache?.userPermissions?.size || 0,
                guildConfigs: bot.cache?.guildConfigs?.size || 0,
                commandStats: bot.cache?.commandStats?.size || 0,
            },
            heartbeat: {
                lastHeartbeatAt: bot.lastHeartbeatAt || null,
                lastWatchdogAt: bot.lastWatchdogAt || null,
                lastWatchdogDriftMs: bot.lastWatchdogDriftMs ?? null,
            },
            fatalProcessError: bot.lastFatalProcessError || null,
            managedIntervals: Array.from(bot.managedIntervals?.entries?.() || []).map(([name, state]) => ({
                name,
                intervalMs: state.intervalMs,
                running: state.running,
                lastStartedAt: state.lastStartedAt,
                lastSucceededAt: state.lastSucceededAt,
                lastError: state.lastError,
            })),
            runtimeMetrics: runtimeMetrics.getSnapshot(),
            cooldowns: bot.cooldownManager?.getStats ? bot.cooldownManager.getStats() : {},
            database: {
                status: bot.db ? 'connected' : 'disconnected',
            },
        };
        if (!bot.user || !bot.readyAt) {
            detailedHealth.status = 'error';
        } else if (bot.ws.ping > 1000) {
            detailedHealth.status = 'warning';
        }
        res.status(detailedHealth.status === 'ok' ? 200 : detailedHealth.status === 'warning' ? 200 : 503).json(
            detailedHealth,
        );
    });

    return router;
};

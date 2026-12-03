const fs = require('fs');
const path = require('path');
const pino = require('pino');

let rootLogger = null;

function resolveLogLevel() {
    const candidate = String(process.env.PINO_LEVEL || process.env.LOG_LEVEL || 'info').toLowerCase();
    const allowed = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);
    return allowed.has(candidate) ? candidate : 'info';
}

function createRootLogger() {
    const logsDir = path.join(__dirname, '../../logs');
    fs.mkdirSync(logsDir, { recursive: true });

    return pino(
        {
            level: resolveLogLevel(),
            timestamp: pino.stdTimeFunctions.isoTime,
            base: {
                service: process.env.APP_NAME || 'Ptaszunio',
                env: process.env.NODE_ENV || 'development',
                pid: process.pid,
            },
        },
        pino.destination({
            dest: path.join(logsDir, 'app.jsonl'),
            mkdir: true,
            sync: false,
        }),
    );
}

function getPinoLogger(bindings = {}) {
    if (!rootLogger) {
        rootLogger = createRootLogger();
    }

    if (!bindings || Object.keys(bindings).length === 0) {
        return rootLogger;
    }

    return rootLogger.child(bindings);
}

module.exports = {
    getPinoLogger,
};

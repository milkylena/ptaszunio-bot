const { z } = require('zod');

const envSchema = z.object({
    APP_NAME: z.string().optional(),
    APP_VERSION: z.string().optional(),
    NODE_ENV: z.string().optional(),
    DISCORD_BOT_TOKEN: z.string().min(1).optional(),
    SESSION_SECRET: z.string().min(12).optional(),
    DISCORD_CLIENT_ID: z.string().min(1).optional(),
    DISCORD_CLIENT_SECRET: z.string().min(1).optional(),
    DISCORD_CALLBACK_URL: z.string().url().optional(),
    SENTRY_DSN: z.string().url().optional(),
    SENTRY_ENVIRONMENT: z.string().optional(),
    SENTRY_RELEASE: z.string().optional(),
    SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).optional(),
    LOG_TIMEZONE: z.string().optional(),
    LOG_LEVEL_CONSOLE: z.enum(['none', 'error', 'warn', 'normal', 'verbose']).optional(),
    PINO_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).optional(),
});

function formatIssues(error) {
    return error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`).join('; ');
}

function validateRuntimeConfig(options = {}) {
    const parsed = envSchema.safeParse(process.env);
    if (!parsed.success) {
        throw new Error(`Nieprawidłowa konfiguracja środowiska: ${formatIssues(parsed.error)}`);
    }

    const env = parsed.data;
    const missing = [];

    if (options.requireBotToken && !env.DISCORD_BOT_TOKEN) {
        missing.push('DISCORD_BOT_TOKEN');
    }

    if (options.requireSessionSecret && !env.SESSION_SECRET) {
        missing.push('SESSION_SECRET');
    }

    if (options.requireDiscordOAuth) {
        if (!env.DISCORD_CLIENT_ID) missing.push('DISCORD_CLIENT_ID');
        if (!env.DISCORD_CLIENT_SECRET) missing.push('DISCORD_CLIENT_SECRET');
    }

    if (missing.length > 0) {
        throw new Error(`Brak wymaganych zmiennych środowiskowych: ${missing.join(', ')}`);
    }

    return env;
}

module.exports = {
    envSchema,
    validateRuntimeConfig,
};

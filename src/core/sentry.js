const Sentry = require('@sentry/node');

let initialized = false;

function initSentry(options = {}) {
    if (initialized) {
        return Sentry;
    }

    const dsn = process.env.SENTRY_DSN;
    if (!dsn) {
        return Sentry;
    }

    const tracesSampleRate = Number.parseFloat(process.env.SENTRY_TRACES_SAMPLE_RATE || '0');

    Sentry.init({
        dsn,
        environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
        release: process.env.SENTRY_RELEASE || process.env.APP_VERSION || undefined,
        tracesSampleRate: Number.isFinite(tracesSampleRate) ? tracesSampleRate : 0,
        initialScope: (scope) => {
            scope.setTag('service', options.service || process.env.APP_NAME || 'Ptaszunio');
            if (options.processType) {
                scope.setTag('process_type', options.processType);
            }
        },
    });

    initialized = true;
    return Sentry;
}

function captureException(error, context = {}) {
    if (!initialized || !error) {
        return;
    }

    Sentry.withScope((scope) => {
        for (const [key, value] of Object.entries(context.tags || {})) {
            scope.setTag(key, String(value));
        }

        for (const [key, value] of Object.entries(context.extra || {})) {
            scope.setExtra(key, value);
        }

        if (context.user && typeof context.user === 'object') {
            scope.setUser(context.user);
        }

        if (context.level) {
            scope.setLevel(context.level);
        }

        Sentry.captureException(error);
    });
}

module.exports = {
    Sentry,
    initSentry,
    captureException,
};

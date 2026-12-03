const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

function createRouteRateLimiter({
    windowMs,
    limit,
    name,
    message = 'Zbyt wiele żądań. Spróbuj ponownie później.',
}) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        skipSuccessfulRequests: false,
        keyGenerator: (req) => {
            if (req.user?.id) {
                return `user:${req.user.id}:${name}`;
            }

            return `ip:${ipKeyGenerator(req.ip)}:${name}`;
        },
        handler: (req, res) => {
            req.app?.locals?.bot?.logger?.warn?.('[RATE_LIMIT] Limit zadziałał', {
                limiter: name,
                ip: req.ip,
                userId: req.user?.id || null,
                path: req.originalUrl,
            });

            res.status(429).json({
                success: false,
                error: message,
            });
        },
    });
}

module.exports = {
    createRouteRateLimiter,
};

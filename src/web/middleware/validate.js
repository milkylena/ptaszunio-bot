const { z } = require('zod');

function formatZodError(error) {
    return error.issues.map((issue) => issue.message).join('; ');
}

function validateRequest(schemas = {}) {
    return (req, res, next) => {
        try {
            req.validated = req.validated || {};

            for (const [target, schema] of Object.entries(schemas)) {
                if (!schema) continue;
                const parsed = schema.safeParse(req[target]);
                if (!parsed.success) {
                    return res.status(400).json({
                        success: false,
                        error: formatZodError(parsed.error),
                    });
                }
                req.validated[target] = parsed.data;
            }

            return next();
        } catch (error) {
            return next(error);
        }
    };
}

module.exports = {
    z,
    validateRequest,
    formatZodError,
};

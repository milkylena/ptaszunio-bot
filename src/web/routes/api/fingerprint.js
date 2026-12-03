const express = require('express');
const router = express.Router();
const { z, validateRequest } = require('../../middleware/validate');

module.exports = (bot) => {
    const fingerprintBodySchema = z.object({
        sessionId: z.string().min(1, 'Missing sessionId'),
        fingerprint: z.string().min(1, 'Missing fingerprint').max(10000, 'Fingerprint payload too large'),
    });

    router.post('/fingerprint', validateRequest({ body: fingerprintBodySchema }), (req, res) => {
        try {
            const { sessionId, fingerprint } = req.validated.body;

            const logger = req.app.locals.webActivityLogger;
            if (logger && logger.setFingerprint) {
                logger.setFingerprint(sessionId, fingerprint);
            }

            res.json({ success: true });
        } catch (error) {
            console.error('Fingerprint error:', error);
            res.status(500).json({ error: 'Internal server error' });
        }
    });

    return router;
};

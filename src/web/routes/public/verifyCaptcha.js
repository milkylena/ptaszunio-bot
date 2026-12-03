const express = require('express');
const router = express.Router();

module.exports = (bot) => {
    router.post('/verify-captcha', async (req, res) => {
        const { token } = req.body;
        const secretKey = process.env.TURNSTILE_SECRET_KEY;

        if (!token) {
            return res.json({ success: false, error: 'Brak tokena captcha.' });
        }

        if (!secretKey) {
            return res
                .status(500)
                .json({ success: false, error: 'Błąd konfiguracji serwera – brak klucza sekretnego.' });
        }

        try {
            const fetchImpl = typeof fetch === 'function' ? fetch : require('undici').fetch;
            const response = await fetchImpl('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: `secret=${encodeURIComponent(secretKey)}&response=${encodeURIComponent(token)}`,
            });

            const data = await response.json();
            if (data.success) {
                req.session.isHuman = true;
                res.json({ success: true });
            } else {
                res.json({ success: false, error: 'Weryfikacja captcha nieudana.', details: data });
            }
        } catch (error) {
            try {
                bot?.logger?.error('[WEB_ERROR] Błąd serwera podczas weryfikacji captcha:', error);
            } catch {}
            res.status(500).json({
                success: false,
                error: 'Błąd serwera podczas weryfikacji captcha.',
                details: error.message,
            });
        }
    });

    return router;
};

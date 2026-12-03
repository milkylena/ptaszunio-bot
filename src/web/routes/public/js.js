const express = require('express');
const router = express.Router();

module.exports = (bot, app) => {
    router.get('/no-javascript', (req, res) => {
        res.render('nojavascript', {
            pageTitle: 'Włącz JavaScript - Ptaszunio',
            favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            returnUrl: req.query.return || '/',
        });
    });

    router.post('/api/confirm-javascript', (req, res) => {
        res.cookie('javascript_enabled', 'true', {
            maxAge: 24 * 60 * 60 * 1000,
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
        });
        res.json({ success: true });
    });

    if (!app.locals.onlineUsers) app.locals.onlineUsers = new Map();
    router.post('/api/ping-online', (req, res) => {
        const sessionId =
            (req.ip || req.headers['x-forwarded-for'] || '0.0.0.0') + (req.headers['user-agent'] || 'unknown');
        app.locals.onlineUsers.set(sessionId, Date.now());
        res.json({ status: 'ok' });
    });

    return router;
};

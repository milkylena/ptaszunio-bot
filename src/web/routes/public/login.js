module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();

    router.get('/login', (req, res) => {
        if (req.isAuthenticated()) {
            if (req.query.desktop === 'true') {
                return res.redirect('/auth/desktop');
            }
            return res.redirect('/');
        }

        if (req.query.desktop === 'true') {
            req.session.isDesktopAuth = true;
        }

        const returnTo = req.session.returnTo || req.query.returnTo || '/';

        res.render('login', {
            pageTitle: 'Logowanie - Ptaszunio',
            favicon: bot.user.displayAvatarURL(),
            returnTo: returnTo,
        });
    });

    return router;
};

module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();

    router.get('/logout', (req, res, next) => {
        try {
            req.app?.locals?.webActivityLogger?.logLogout(req.user, req);
        } catch {}
        req.logout((err) => {
            if (err) {
                return next(err);
            }
            req.flash('success_msg', 'Pomyślnie wylogowano!');
            res.redirect('/');
        });
    });

    return router;
};

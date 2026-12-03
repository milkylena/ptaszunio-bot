module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();

    function isAdmin(req) {
        return req.user && req.user.id === process.env.ADMIN_USER_ID;
    }

    router.get('/admin/live-users', (_req, res) => {
        return res.redirect('/admin/devpanel#users');
    });

    return router;
};

const express = require('express');

module.exports = () => {
    const router = express.Router();
    router.get('/admin/premium', (_req, res) => res.redirect('/admin/devpanel#premium'));
    return router;
};

const express = require('express');
const router = express.Router();
const badgesUtil = require('../../../../utils/badges');

router.get('/all', async (req, res) => {
    try {
        const result = await badgesUtil.getAllBadges();
        if (result.success) {
            res.json({ success: true, badges: result.badges });
        } else {
            res.status(500).json({ success: false, message: result.message });
        }
    } catch (err) {
        res.status(500).json({ success: false, message: 'Błąd serwera.' });
    }
});

module.exports = router;

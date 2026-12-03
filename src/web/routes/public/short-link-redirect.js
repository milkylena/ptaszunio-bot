const express = require('express');
const router = express.Router();
const customLinksManager = require('../../../../utils/customLinksManager');

router.get('/s/:slug', async (req, res) => {
    try {
        const { slug } = req.params;

        const link = await customLinksManager.getLinkBySlug(slug);

        if (!link) {
            return res.status(404).json({ success: false, message: 'Link nie znaleziony' });
        }

        customLinksManager.incrementClicks(slug).catch(err => {
            console.error('Error incrementing click counter:', err);
        });

        res.redirect(link.target_url);
    } catch (error) {
        console.error('Error processing short link redirect:', error);
        res.status(500).json({ success: false, message: 'Błąd serwera' });
    }
});

module.exports = router;

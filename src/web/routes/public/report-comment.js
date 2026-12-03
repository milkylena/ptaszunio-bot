const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        return res.status(401).json({ success: false, message: 'Musisz być zalogowany.' });
    }
    return next();
}

const VALID_REASONS = new Set(['spam', 'abuse', 'hate', 'nsfw', 'scam', 'other']);

module.exports = (bot) => {
    router.post('/report-comment', ensureAuthenticated, async (req, res) => {
        try {
            const { commentId, reason, description } = req.body || {};
            const reporterId = req.user.id;

            if (!commentId || !reason || !VALID_REASONS.has(reason)) {
                return res.status(400).json({ success: false, message: 'Nieprawidłowe dane.' });
            }

            const existing = await db.queryOne(
                'SELECT id FROM comment_reports WHERE commentId = ? AND reporterId = ? AND status = "pending"',
                [commentId, reporterId],
            );
            if (existing) {
                return res.status(400).json({ success: false, message: 'Już zgłosiłeś ten komentarz.' });
            }

            await db.execute(
                'INSERT INTO comment_reports (commentId, reporterId, reason, description, reportedAt, status) VALUES (?, ?, ?, ?, ?, "pending")',
                [commentId, reporterId, reason, description || null, Date.now()],
            );

            return res.json({ success: true, message: 'Dziękujemy! Zgłoszenie zostało przyjęte.' });
        } catch (error) {
            console.error('[WEB_ERROR] Error reporting comment:', error);
            return res.status(500).json({ success: false, message: 'Błąd podczas zgłaszania.' });
        }
    });

    return router;
};

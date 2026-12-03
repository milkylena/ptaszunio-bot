const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

module.exports = (bot) => {
    router.get('/api/user-stats/:userId', async (req, res) => {
        try {
            const { userId } = req.params;

            if (!userId) {
                return res.status(400).json({ success: false, message: 'Brak wymaganego parametru userId.' });
            }

            const userLevel = await db.queryOne('SELECT level, exp FROM user_levels WHERE userId = ?', [userId]);

            const userReviews = await db.query('SELECT rating FROM reviews WHERE userId = ?', [userId]);

            const userBadges = await db.query(
                `SELECT b.badgeId, b.name, b.emoji, b.description, b.tier 
         FROM user_badges ub
         JOIN badges b ON ub.badgeId = b.badgeId
         WHERE ub.userId = ?
         ORDER BY b.tier DESC, ub.awardedAt DESC`,
                [userId],
            );

            const reviewCount = userReviews ? userReviews.length : 0;
            const level = userLevel?.level || 0;

            return res.json({
                success: true,
                level: level,
                exp: userLevel?.exp || 0,
                reviewCount: reviewCount,
                badges: userBadges || [],
            });
        } catch (error) {
            console.error('[USER_STATS_ERROR] Error fetching user stats:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Błąd podczas pobierania statystyk użytkownika.' });
        }
    });

    return router;
};

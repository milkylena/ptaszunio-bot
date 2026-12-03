const express = require('express');
const db = require('../../../../utils/mysql');
const { z, validateRequest } = require('../../middleware/validate');

function ensureAuthenticated(req, res, next) {
    if (!req.isAuthenticated || !req.isAuthenticated()) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    return next();
}

module.exports = (bot) => {
    const router = express.Router();
    const favoriteParamsSchema = z.object({
        serverId: z.string().min(1, 'Missing serverId'),
    });

    router.post(
        '/api/favorite/:serverId',
        ensureAuthenticated,
        validateRequest({ params: favoriteParamsSchema }),
        async (req, res) => {
        try {
            const { serverId } = req.validated.params;
            const userId = req.user.id;

            const existing = await db.queryOne('SELECT id FROM favorites WHERE userId = ? AND serverId = ?', [
                userId,
                serverId,
            ]);

            if (existing) {
                await db.execute('DELETE FROM favorites WHERE userId = ? AND serverId = ?', [userId, serverId]);

                await db.execute(
                    'UPDATE server_statistics SET favoriteCount = favoriteCount - 1 WHERE serverId = ? AND date = CURDATE()',
                    [serverId],
                );

                return res.json({ success: true, action: 'removed', message: 'Usunięto z ulubionych' });
            } else {
                await db.execute('INSERT INTO favorites (userId, serverId, addedAt) VALUES (?, ?, ?)', [
                    userId,
                    serverId,
                    Date.now(),
                ]);

                await db.execute(
                    'INSERT INTO server_statistics (serverId, date, favoriteCount) VALUES (?, CURDATE(), 1) ON DUPLICATE KEY UPDATE favoriteCount = favoriteCount + 1',
                    [serverId],
                );

                return res.json({ success: true, action: 'added', message: 'Dodano do ulubionych' });
            }
        } catch (error) {
            console.error('[API_ERROR] Error toggling favorite:', error);
            return res.status(500).json({ success: false, error: 'Server error' });
        }
    });

    router.get('/api/favorites', ensureAuthenticated, async (req, res) => {
        try {
            const userId = req.user.id;
            const limit = Math.min(parseInt(req.query.limit || '50', 10), 100);
            const offset = Math.max(0, parseInt(req.query.offset || '0', 10));

            const favorites = await db.query(
                `SELECT f.serverId, f.addedAt, a.short_description, a.tags, a.category 
         FROM favorites f 
         LEFT JOIN ads a ON f.serverId = a.id 
         WHERE f.userId = ? 
         ORDER BY f.addedAt DESC 
         LIMIT ? OFFSET ?`,
                [userId, limit, offset],
            );

            const enriched = favorites.map((fav) => {
                const guild = bot.guilds.cache.get(fav.serverId);
                return {
                    serverId: fav.serverId,
                    name: guild?.name || 'Unknown Server',
                    icon: guild?.iconURL({ dynamic: true, size: 128 }),
                    memberCount: guild?.memberCount || 0,
                    description: fav.short_description || 'No description',
                    category: fav.category || 'Unknown',
                    tags: fav.tags ? fav.tags.split(',') : [],
                    addedAt: fav.addedAt,
                };
            });

            return res.json({ success: true, data: enriched });
        } catch (error) {
            console.error('[API_ERROR] Error fetching favorites:', error);
            return res.status(500).json({ success: false, error: 'Server error' });
        }
    });

    router.get(
        '/api/favorite-status/:serverId',
        ensureAuthenticated,
        validateRequest({ params: favoriteParamsSchema }),
        async (req, res) => {
        try {
            const { serverId } = req.validated.params;
            const userId = req.user.id;

            const favorite = await db.queryOne('SELECT id FROM favorites WHERE userId = ? AND serverId = ?', [
                userId,
                serverId,
            ]);

            return res.json({ success: true, isFavorite: !!favorite });
        } catch (error) {
            console.error('[API_ERROR] Error checking favorite status:', error);
            return res.status(500).json({ success: false, error: 'Server error' });
        }
    });

    return router;
};

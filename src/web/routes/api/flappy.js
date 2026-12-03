const instance = require('../../../../config/instance');
const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { v4: uuidv4 } = require('uuid');

const DEVELOPER_ID = instance.ownerId;

module.exports = (bot, logger = console) => {
    router.get('/api/flappy/skins', async (req, res) => {
        try {
            const skins = await db.query(
                'SELECT id, skinId, name, imageUrl, createdBy, createdAt FROM flappy_skins WHERE approved = 1 ORDER BY createdAt DESC',
            );
            res.json({ success: true, data: skins || [] });
        } catch (error) {
            logger.error('[FLAPPY] Error getting skins:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    router.post('/api/flappy/skins', async (req, res) => {
        try {
            const userId = req.user?.id;
            const { name, imageUrl, imageBase64 } = req.body;

            if (userId !== DEVELOPER_ID) {
                return res.status(403).json({ success: false, error: 'Unauthorized' });
            }

            if (!name || (!imageUrl && !imageBase64)) {
                return res.status(400).json({ success: false, error: 'Missing name or image' });
            }

            const skinId = `custom-${uuidv4().slice(0, 8)}`;
            const finalImageUrl = imageBase64 || imageUrl;

            const result = await db.query(
                'INSERT INTO flappy_skins (skinId, name, imageUrl, imageBase64, createdBy, approved) VALUES (?, ?, ?, ?, ?, 1)',
                [skinId, name, finalImageUrl, imageBase64 || null, userId],
            );

            res.json({
                success: true,
                data: {
                    id: result.insertId,
                    skinId,
                    name,
                    imageUrl: finalImageUrl,
                    createdBy: userId,
                    createdAt: new Date(),
                },
            });
        } catch (error) {
            logger.error('[FLAPPY] Error adding skin:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    router.post('/api/flappy/progress', async (req, res) => {
        try {
            const userId = req.user?.id;
            if (!userId) {
                return res.status(401).json({ success: false, error: 'Not authenticated' });
            }

            const { highScore, gamesPlayed, totalScore, selectedSkinId, username, avatarUrl } = req.body;

            await db.query(
                `INSERT INTO flappy_progress (userId, username, avatarUrl, highScore, gamesPlayed, totalScore, selectedSkinId)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
         username = VALUES(username),
         avatarUrl = VALUES(avatarUrl),
         highScore = GREATEST(highScore, VALUES(highScore)),
         gamesPlayed = gamesPlayed + VALUES(gamesPlayed),
         totalScore = totalScore + VALUES(totalScore),
         selectedSkinId = VALUES(selectedSkinId),
         updatedAt = CURRENT_TIMESTAMP`,
                [
                    userId,
                    username,
                    avatarUrl,
                    highScore || 0,
                    gamesPlayed || 0,
                    totalScore || 0,
                    selectedSkinId || 'default',
                ],
            );

            res.json({ success: true });
        } catch (error) {
            logger.error('[FLAPPY] Error updating progress:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    router.get('/api/flappy/leaderboard', async (req, res) => {
        try {
            const limit = Math.min(parseInt(req.query.limit || 20), 100);
            const leaderboard = await db.query(
                'SELECT userId, username, avatarUrl, highScore, gamesPlayed FROM flappy_progress ORDER BY highScore DESC LIMIT ?',
                [limit],
            );
            res.json({ success: true, data: leaderboard || [] });
        } catch (error) {
            logger.error('[FLAPPY] Error getting leaderboard:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    router.get('/api/flappy/progress/:userId', async (req, res) => {
        try {
            const progress = await db.queryOne(
                'SELECT userId, username, avatarUrl, highScore, gamesPlayed, totalScore, selectedSkinId FROM flappy_progress WHERE userId = ?',
                [req.params.userId],
            );
            res.json({ success: true, data: progress || null });
        } catch (error) {
            logger.error('[FLAPPY] Error getting progress:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    return router;
};

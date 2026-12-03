const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { z, validateRequest } = require('../../middleware/validate');

const COOLDOWN_DURATION = 3 * 60 * 60 * 1000;

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    return res.status(401).json({ success: false, message: 'Musisz być zalogowany, aby głosować.' });
}

module.exports = (bot) => {
    const voteBodySchema = z.object({
        itemId: z.string().min(1, 'Brak itemId'),
        itemType: z.enum(['serwer', 'bot'], { error: 'Nieprawidłowy typ elementu. Dozwolone: serwer, bot.' }),
    });

    const voteCooldownQuerySchema = z.object({
        itemId: z.string().min(1, 'Brak itemId'),
        itemType: z.enum(['serwer', 'bot'], { error: 'Nieprawidłowy typ elementu.' }),
    });

    router.post('/api/vote', ensureAuthenticated, validateRequest({ body: voteBodySchema }), async (req, res) => {
        try {
            const { itemId, itemType } = req.validated.body;
            const userId = req.user.id;

            const tableName = itemType === 'serwer' ? 'ads' : 'ads_bot';
            const idColumn = itemType === 'serwer' ? 'id' : 'clientId';
            const itemExists = await db.queryOne(`SELECT * FROM ${tableName} WHERE ${idColumn} = ?`, [itemId]);

            if (!itemExists) {
                return res.status(404).json({
                    success: false,
                    message: `${itemType === 'serwer' ? 'Serwer' : 'Bot'} nie został znaleziony.`,
                });
            }

            const lastVote = await db.queryOne(
                'SELECT lastVoted FROM user_votes_cooldown WHERE userId = ? AND itemId = ? AND type = ?',
                [userId, itemId, itemType],
            );

            const now = Date.now();

            if (lastVote && lastVote.lastVoted) {
                const timeSinceLastVote = now - lastVote.lastVoted;
                if (timeSinceLastVote < COOLDOWN_DURATION) {
                    const remainingTime = COOLDOWN_DURATION - timeSinceLastVote;
                    const hours = Math.floor(remainingTime / (60 * 60 * 1000));
                    const minutes = Math.floor((remainingTime % (60 * 60 * 1000)) / (60 * 1000));
                    return res.status(429).json({
                        success: false,
                        message: `Możesz zagłosować ponownie za ${hours}h ${minutes}min.`,
                        cooldownRemaining: remainingTime,
                    });
                }
            }

            await db.execute(
                'INSERT INTO user_votes_cooldown (userId, itemId, type, lastVoted) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE lastVoted = VALUES(lastVoted)',
                [userId, itemId, itemType, now],
            );

            await db.execute(
                'INSERT INTO user_votes (user_id, vote_type, target_id, voted_at) VALUES (?, ?, ?, ?)',
                [userId, itemType, itemId, new Date(now)],
            );

            await db.execute(
                `UPDATE ${tableName} SET total_votes = COALESCE(total_votes, 0) + 1 WHERE ${idColumn} = ?`,
                [itemId],
            );

            const updatedItem = await db.queryOne(`SELECT total_votes FROM ${tableName} WHERE ${idColumn} = ?`, [
                itemId,
            ]);
            const totalVotes = updatedItem?.total_votes || 0;

            try {
                const expAmount = 10;
                const { level, exp } = (await db.queryOne('SELECT level, exp FROM user_levels WHERE userId = ?', [
                    userId,
                ])) || { level: 0, exp: 0 };
                const newExp = (exp || 0) + expAmount;

                await db.execute(
                    'INSERT INTO user_levels (userId, level, exp) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE exp = VALUES(exp)',
                    [userId, level || 0, newExp],
                );
            } catch (expError) {
                console.warn('[VOTE] Nie udało się dodać EXP:', expError.message);
            }

            return res.json({
                success: true,
                message: 'Dziękujemy za głos! 🎉',
                totalVotes,
                nextVoteTime: now + COOLDOWN_DURATION,
            });
        } catch (error) {
            console.error('[VOTE_ERROR] Error processing vote:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Wystąpił błąd podczas przetwarzania głosu.' });
        }
    });

    router.get(
        '/api/vote/cooldown',
        ensureAuthenticated,
        validateRequest({ query: voteCooldownQuerySchema }),
        async (req, res) => {
        try {
            const { itemId, itemType } = req.validated.query;
            const userId = req.user.id;

            const lastVote = await db.queryOne(
                'SELECT lastVoted FROM user_votes_cooldown WHERE userId = ? AND itemId = ? AND type = ?',
                [userId, itemId, itemType],
            );

            const now = Date.now();

            if (!lastVote || !lastVote.lastVoted) {
                return res.json({ success: true, canVote: true, cooldownRemaining: 0 });
            }

            const timeSinceLastVote = now - lastVote.lastVoted;
            const canVote = timeSinceLastVote >= COOLDOWN_DURATION;
            const cooldownRemaining = canVote ? 0 : COOLDOWN_DURATION - timeSinceLastVote;

            return res.json({
                success: true,
                canVote,
                cooldownRemaining,
                nextVoteTime: lastVote.lastVoted + COOLDOWN_DURATION,
            });
        } catch (error) {
            console.error('[VOTE_COOLDOWN_ERROR] Error checking cooldown:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Wystąpił błąd podczas sprawdzania cooldownu.' });
        }
    });

    return router;
};

const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { randomBytes } = require('crypto');

function ensureAuthenticated(req, res, next) {
    if (req.isAuthenticated()) {
        return next();
    }
    return res.status(401).json({ success: false, message: 'Musisz być zalogowany, aby dodać recenzję.' });
}

async function isBotAdmin(userId) {
    const ids = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    return ids.includes(userId);
}

module.exports = (bot) => {
    router.post('/review', ensureAuthenticated, async (req, res) => {
        try {
            const { itemId, itemType, rating, comment } = req.body;
            const userId = req.user.id;
            const userName = req.user.username;

            if (!itemId || !itemType || !rating || !comment) {
                return res.status(400).json({ success: false, message: 'Wszystkie pola są wymagane.' });
            }

            if (!['serwer', 'bot'].includes(itemType)) {
                return res.status(400).json({ success: false, message: 'Nieprawidłowy typ elementu.' });
            }

            const ratingNum = parseInt(rating);
            if (isNaN(ratingNum) || ratingNum < 1 || ratingNum > 5) {
                return res.status(400).json({ success: false, message: 'Ocena musi być od 1 do 5.' });
            }

            if (comment.length < 10 || comment.length > 500) {
                return res.status(400).json({ success: false, message: 'Komentarz musi mieć od 10 do 500 znaków.' });
            }

            const tableName = itemType === 'serwer' ? 'ads' : 'ads_bot';
            const idColumn = itemType === 'serwer' ? 'id' : 'clientId';
            const itemExists = await db.queryOne(`SELECT * FROM ${tableName} WHERE ${idColumn} = ?`, [itemId]);

            if (!itemExists) {
                return res.status(404).json({
                    success: false,
                    message: `${itemType === 'serwer' ? 'Serwer' : 'Bot'} nie został znaleziony.`,
                });
            }

            const existingReview = await db.queryOne(
                'SELECT * FROM reviews WHERE userId = ? AND itemId = ? AND itemType = ?',
                [userId, itemId, itemType],
            );

            if (existingReview) {
                return res.status(400).json({ success: false, message: 'Już dodałeś recenzję do tego elementu.' });
            }

            const reviewId = randomBytes(16).toString('hex');
            const createdAt = Math.floor(Date.now() / 1000);

            const commentLower = comment.toLowerCase();
            const words = commentLower.split(/\s+/).filter(Boolean);
            const uniqueWordCount = new Set(words).size || 0;
            const linkMatches = commentLower.match(/https?:\/\/\S+/g) || [];
            const spamReasons = [];
            let spamScore = 0;

            if (commentLower.includes('@everyone') || commentLower.includes('@here')) {
                spamScore += 5;
                spamReasons.push('wzmianki');
            }

            if (linkMatches.length > 2) {
                spamScore += 3;
                spamReasons.push('za dużo linków');
            }

            if (words.length > 6 && uniqueWordCount / words.length < 0.4) {
                spamScore += 2;
                spamReasons.push('powtarzalność');
            }

            const bannedPhrases = ['free nitro', 'discord nitro', 'steam gift', 'airdrop', 'crypto'];
            if (bannedPhrases.some((phrase) => commentLower.includes(phrase))) {
                spamScore += 4;
                spamReasons.push('podejrzane słowa');
            }

            if (spamScore > 0) {
                const action = spamScore >= 5 ? 'blocked' : 'flagged';
                try {
                    await db.execute(
                        'INSERT INTO spam_detection_log (commentId, userId, spamScore, reason, action, detectedAt) VALUES (?, ?, ?, ?, ?, ?)',
                        [reviewId, userId, spamScore, spamReasons.join(', ') || 'nieznany', action, Date.now()],
                    );
                } catch (logError) {
                    console.warn('[REVIEW] Failed to log spam detection:', logError.message);
                }

                if (spamScore >= 5) {
                    return res.status(400).json({
                        success: false,
                        message:
                            'Komentarz został zablokowany przez automatyczną moderację. Uprość treść i spróbuj ponownie.',
                    });
                }
            }

            let userAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
            try {
                const discordUser = await bot.users.fetch(userId);
                userAvatar = discordUser.displayAvatarURL({ dynamic: true, size: 64, format: 'png' });
            } catch (err) {
                console.warn('[REVIEW] Could not fetch user avatar:', err.message);
            }

            await db.execute(
                'INSERT INTO reviews (reviewId, userId, userName, itemId, itemType, rating, comment, createdAt, replies) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [reviewId, userId, userName, itemId, itemType, ratingNum, comment, createdAt, '[]'],
            );

            return res.json({
                success: true,
                message: 'Recenzja została dodana pomyślnie! 🎉',
            });
        } catch (error) {
            console.error('[REVIEW_ERROR] Error adding review:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Wystąpił błąd podczas dodawania recenzji.' });
        }
    });

    router.delete('/review/:reviewId', ensureAuthenticated, async (req, res) => {
        try {
            const { reviewId } = req.params;
            const userId = req.user.id;

            const isAdmin = await isBotAdmin(userId);
            if (!isAdmin) {
                return res.status(403).json({ success: false, message: 'Brak uprawnień.' });
            }

            const review = await db.queryOne('SELECT * FROM reviews WHERE reviewId = ?', [reviewId]);
            if (!review) {
                return res.status(404).json({ success: false, message: 'Recenzja nie znaleziona.' });
            }

            await db.execute('DELETE FROM reviews WHERE reviewId = ?', [reviewId]);

            return res.json({
                success: true,
                message: 'Recenzja została usunięta.',
            });
        } catch (error) {
            console.error('[REVIEW_ERROR] Error deleting review:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Wystąpił błąd podczas usuwania recenzji.' });
        }
    });

    router.post('/review/:reviewId/reply', ensureAuthenticated, async (req, res) => {
        try {
            const { reviewId } = req.params;
            const { content } = req.body;
            const userId = req.user.id;
            const userName = req.user.username;

            const isAdmin = await isBotAdmin(userId);
            if (!isAdmin) {
                return res.status(403).json({ success: false, message: 'Brak uprawnień.' });
            }

            if (!content || content.trim().length < 1) {
                return res.status(400).json({ success: false, message: 'Odpowiedź nie może być pusta.' });
            }

            const review = await db.queryOne('SELECT * FROM reviews WHERE reviewId = ?', [reviewId]);
            if (!review) {
                return res.status(404).json({ success: false, message: 'Recenzja nie znaleziona.' });
            }

            let replies = [];
            try {
                replies = JSON.parse(review.replies || '[]');
            } catch {
                replies = [];
            }

            let replyAvatar = 'https://cdn.discordapp.com/embed/avatars/0.png';
            try {
                const replyUser = await bot.users.fetch(userId);
                replyAvatar = replyUser.displayAvatarURL({ dynamic: true, size: 48, format: 'png' });
            } catch {}

            const newReply = {
                userId,
                userName,
                userAvatar: replyAvatar,
                comment: content.trim(),
                createdAt: Math.floor(Date.now() / 1000),
            };

            replies.push(newReply);

            await db.execute('UPDATE reviews SET replies = ? WHERE reviewId = ?', [JSON.stringify(replies), reviewId]);

            return res.json({
                success: true,
                message: 'Odpowiedź została dodana.',
            });
        } catch (error) {
            console.error('[REVIEW_ERROR] Error adding reply:', error.stack || error);
            return res.status(500).json({ success: false, message: 'Wystąpił błąd podczas dodawania odpowiedzi.' });
        }
    });

    return router;
};

const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

router.get('/api/top-voters', async (req, res) => {
    try {
        const topVoters = await db.query(`
            SELECT user_id, COUNT(*) as votes_count, MAX(voted_at) as last_vote
            FROM user_votes
            GROUP BY user_id
            ORDER BY votes_count DESC, last_vote DESC
            LIMIT 10
        `);

        const votersWithLast = await Promise.all(topVoters.map(async (voter) => {
            const lastVote = await db.queryOne(
                'SELECT vote_type, target_id, voted_at FROM user_votes WHERE user_id = ? ORDER BY voted_at DESC LIMIT 1',
                [voter.user_id]
            );
            return {
                userId: voter.user_id,
                votesCount: voter.votes_count,
                lastVote: lastVote || null
            };
        }));

        res.json({ success: true, voters: votersWithLast });
    } catch (error) {
        console.error('[TOP_VOTERS_ERROR]', error);
        res.status(500).json({ success: false, message: 'Błąd pobierania top głosujących.' });
    }
});

module.exports = () => router;

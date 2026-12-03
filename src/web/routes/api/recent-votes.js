const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');

module.exports = (bot) => {
    router.get('/api/recent-votes', async (req, res) => {
        try {
            const limit = req.query.limit || 10;

            const recentVotes = await db
                .prepare(
                    `SELECT userId, itemId, type, lastVoted 
         FROM user_votes_cooldown 
         ORDER BY lastVoted DESC 
         LIMIT ?`,
                )
                .all(parseInt(limit));

            if (!recentVotes || recentVotes.length === 0) {
                return res.json({ success: true, votes: [] });
            }

            const enrichedVotes = await Promise.all(
                recentVotes.map(async (vote) => {
                    let name = 'Nieznany';
                    let icon = null;

                    if (vote.type === 'serwer') {
                        try {
                            const guild = await bot.guilds.fetch(vote.itemId).catch(() => null);
                            if (guild) {
                                name = guild.name;
                                icon = guild.iconURL({ dynamic: true, size: 128 });
                            } else {
                                const adData = await db.queryOne('SELECT name, icon FROM ads WHERE id = ?', [
                                    vote.itemId,
                                ]);
                                if (adData) {
                                    name = adData.name;
                                    icon = adData.icon;
                                }
                            }
                        } catch (e) {
                            console.error(`Błąd pobierania serwera ${vote.itemId}:`, e.message);
                        }
                    } else if (vote.type === 'bot') {
                        try {
                            const botUser = await bot.users.fetch(vote.itemId).catch(() => null);
                            if (botUser) {
                                name = botUser.username;
                                icon = botUser.displayAvatarURL({ dynamic: true, size: 128 });
                            } else {
                                const adData = await db.queryOne('SELECT name, icon FROM ads_bot WHERE clientId = ?', [
                                    vote.itemId,
                                ]);
                                if (adData) {
                                    name = adData.name;
                                    icon = adData.icon;
                                }
                            }
                        } catch (e) {
                            console.error(`Błąd pobierania bota ${vote.itemId}:`, e.message);
                        }
                    }

                    return {
                        itemId: vote.itemId,
                        type: vote.type,
                        name: name,
                        icon: icon,
                        votedAt: vote.lastVoted,
                        votedAtFormatted: new Date(vote.lastVoted).toLocaleString('pl-PL'),
                    };
                }),
            );

            res.json({
                success: true,
                votes: enrichedVotes,
            });
        } catch (error) {
            console.error('Błąd pobierania ostatnich głosów:', error);
            res.status(500).json({
                success: false,
                message: 'Błąd pobierania głosów',
            });
        }
    });

    return router;
};

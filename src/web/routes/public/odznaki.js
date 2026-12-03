module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();
    const db = require('../../../../utils/mysql');

    router.get('/odznaki', async (req, res) => {
        try {
            const totalUsersResult = await db.queryOne('SELECT COUNT(DISTINCT userId) as totalUsers FROM user_levels');
            const totalUsers = totalUsersResult?.totalUsers || 1;

            let allBadges = await db.query(
                `
        SELECT b.*, 
               COALESCE(ub.userCount, 0) as userCount,
               ROUND((COALESCE(ub.userCount, 0) / ?) * 100, 2) as rarity
        FROM badges b
        LEFT JOIN (
          SELECT badgeId, COUNT(DISTINCT userId) as userCount
          FROM user_badges
          GROUP BY badgeId
        ) ub ON b.badgeId = ub.badgeId
        ORDER BY b.tier DESC, b.name ASC
      `,
                [totalUsers],
            );

            allBadges = allBadges.map((badge) => {
                const emojiString = badge.emoji || '';
                const match = emojiString.match(/^<a?:(\w+):(\d+)>$/);
                if (match) {
                    const isAnimated = emojiString.startsWith('<a:');
                    return {
                        ...badge,
                        isCustom: true,
                        imageUrl: `https://cdn.discordapp.com/emojis/${match[2]}.${isAnimated ? 'gif' : 'png'}`,
                    };
                }
                return { ...badge, isCustom: false, imageUrl: null };
            });

            let userBadges = [];
            let unlockedBadgeIds = [];
            if (req.isAuthenticated()) {
                userBadges = await db.query(
                    `SELECT b.*, 
                  COALESCE(ub.userCount, 0) as userCount,
                  ROUND((COALESCE(ub.userCount, 0) / ?) * 100, 2) as rarity,
                  ub_user.awardedBy, ub_user.awardedAt
           FROM user_badges ub_user
           JOIN badges b ON ub_user.badgeId = b.badgeId 
           LEFT JOIN (
             SELECT badgeId, COUNT(DISTINCT userId) as userCount
             FROM user_badges
             GROUP BY badgeId
           ) ub ON b.badgeId = ub.badgeId
           WHERE ub_user.userId = ? 
           ORDER BY b.tier DESC, b.name ASC`,
                    [totalUsers, req.user.id],
                );
                userBadges = userBadges.map((badge) => {
                    const emojiString = badge.emoji || '';
                    const match = emojiString.match(/^<a?:(\w+):(\d+)>$/);
                    if (match) {
                        const isAnimated = emojiString.startsWith('<a:');
                        return {
                            ...badge,
                            isCustom: true,
                            imageUrl: `https://cdn.discordapp.com/emojis/${match[2]}.${isAnimated ? 'gif' : 'png'}`,
                        };
                    }
                    return { ...badge, isCustom: false, imageUrl: null };
                });
                unlockedBadgeIds = userBadges.map((b) => b.badgeId);
            }

            const badgesByCategory = {};
            allBadges.forEach((badge) => {
                const category = badge.category || 'Inne';
                if (!badgesByCategory[category]) {
                    badgesByCategory[category] = [];
                }
                badgesByCategory[category].push(badge);
            });

            const topCollectors = await db.query(
                `SELECT userId, COUNT(DISTINCT badgeId) as badgeCount 
         FROM user_badges 
         GROUP BY userId 
         ORDER BY badgeCount DESC 
         LIMIT 10`,
            );

            res.render('odznaki', {
                pageTitle: 'Odznaki - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                badgesByCategory,
                unlockedBadgeIds,
                userBadges,
                topCollectors,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd przy ładowaniu odznak:', error);
            res.status(500).render('404', {
                pageTitle: 'Błąd - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                error: error.message,
            });
        }
    });

    return router;
};

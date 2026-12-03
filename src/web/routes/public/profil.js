const instance = require('../../../../config/instance');
const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const badgesUtil = require('../../../../utils/badges');

function expForNextLevel_Web(currentLevel, botConfigLevels) {
    if (!botConfigLevels || botConfigLevels.length === 0) {
        return 5 * (currentLevel * currentLevel) + 50 * currentLevel + 100;
    }
    const nextLevelDef = botConfigLevels.find((l) => l.level === currentLevel + 1);
    return nextLevelDef ? nextLevelDef.exp_required : null;
}

async function findPublicBioSlug(userId) {
    if (!userId) return '';
    const bioProfile = await db.queryOne(
        'SELECT slug FROM user_bio_profiles WHERE userId = ? AND isPublic = 1 AND slug IS NOT NULL AND slug != "" LIMIT 1',
        [userId],
    );
    return String(bioProfile?.slug || '').trim();
}

module.exports = (bot) => {
    function ensureDeveloper(req, res, next) {
        if (req.user && instance.ownerIds.includes(req.user.id)) return next();
        return res.status(403).json({ success: false, message: 'Brak uprawnień.' });
    }
    router.get('/profil', (req, res) => {
        if (req.isAuthenticated && req.isAuthenticated()) {
            return res.redirect(`/profil/${req.user.id}`);
        } else {
            return res.redirect('/login');
        }
    });
    router.get('/profil/:id', async (req, res) => {
        try {
            let targetUserId = null;
            let eaid = -1;

            if (req.params.id && /^\d{17,20}$/.test(req.params.id)) {
                targetUserId = req.params.id;
            } else if (req.isAuthenticated && req.isAuthenticated()) {
                targetUserId = req.user.id;
                eaid = 4;
            } else {
                req.flash && req.flash('error_msg', 'Aby zobaczyć swój profil, musisz się najpierw zalogować.');
                return res.redirect('/login');
            }

            const publicBioSlug = await findPublicBioSlug(targetUserId);
            if (publicBioSlug) {
                return res.redirect(`/u/${encodeURIComponent(publicBioSlug)}`);
            }

            const profileUser = await bot.users.fetch(targetUserId).catch(() => null);
            if (!profileUser) {
                return res.status(404).render('404', {
                    error: 'Nie znaleziono użytkownika o podanym ID.',
                    favicon: bot.user.displayAvatarURL(),
                });
            }

            const userData = (await db.queryOne('SELECT * FROM user_levels WHERE userId = ?', [targetUserId])) || {
                level: 0,
                exp: 0,
            };
            const safeUserExp = userData?.exp ?? 0;
            const rankRow = await db.queryOne('SELECT COUNT(*) as `rank` FROM user_levels WHERE exp > ?', [
                safeUserExp,
            ]);
            const rank = (rankRow?.rank || 0) + 1;

            const neededExp = expForNextLevel_Web(userData.level, bot.config.levels);

            let progressPercent = 0;
            if (neededExp === null) {
                progressPercent = 100;
            } else if (neededExp > 0) {
                const currentLevelDef = bot.config.levels?.find((l) => l.level === userData.level);
                const expRequiredForCurrentLevelStart = currentLevelDef?.exp_required || 0;
                const expGainedInThisLevelSegment = (userData?.exp ?? 0) - expRequiredForCurrentLevelStart;
                const expToGainInThisLevelSegment = neededExp - expRequiredForCurrentLevelStart;
                if (expToGainInThisLevelSegment > 0) {
                    progressPercent = Math.min(
                        100,
                        Math.floor((expGainedInThisLevelSegment / expToGainInThisLevelSegment) * 100),
                    );
                } else {
                    progressPercent = 100;
                }
            }

            userData.exp = userData?.exp ?? 0;

            const totalUsersResult = await db.queryOne('SELECT COUNT(DISTINCT userId) as totalUsers FROM user_levels');
            const totalUsers = totalUsersResult?.totalUsers || 1;

            let userBadges = (
                await db.query(
                    `SELECT b.name, b.description, b.emoji,
                COALESCE(ub_count.userCount, 0) as userCount,
                ROUND((COALESCE(ub_count.userCount, 0) / ?) * 100, 2) as rarity
         FROM user_badges ub
         JOIN badges b ON ub.badgeId = b.badgeId
         LEFT JOIN (
           SELECT badgeId, COUNT(DISTINCT userId) as userCount
           FROM user_badges
           GROUP BY badgeId
         ) ub_count ON b.badgeId = ub_count.badgeId
         WHERE ub.userId = ?`,
                    [totalUsers, targetUserId],
                )
            ).map((badge) => {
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

            return res.render('profil', {
                pageTitle: `Profil - ${profileUser.username}`,
                favicon: bot.user.displayAvatarURL(),
                user: req.user,
                profileUser: profileUser,
                isAdmin: res.locals.isAdmin,
                isDeveloper: Boolean(req.user && instance.ownerIds.includes(req.user.id)),
                levelData: { level: userData?.level ?? 0, exp: userData?.exp ?? 0 },
                rank,
                neededExp: neededExp ?? 0,
                progressPercent,
                badges: userBadges,
                eaid,
                botConfigLevels: bot.config.levels,
            });
            router.post('/profil/:id/assign-badge', ensureDeveloper, async (req, res) => {
                const { badgeId } = req.body;
                const targetUserId = req.params.id;
                console.log('[DEBUG] assign-badge request:', { badgeId, targetUserId, user: req.user?.id });
                if (!badgeId || !/^\d{17,20}$/.test(targetUserId)) {
                    console.warn('[DEBUG] assign-badge: nieprawidłowe dane', { badgeId, targetUserId });
                    return res.status(400).json({ success: false, message: 'Nieprawidłowe dane.' });
                }
                try {
                    const badgeInfo = await badgesUtil.getBadge(badgeId);
                    console.log('[DEBUG] assign-badge: badgeInfo', badgeInfo);
                    if (!badgeInfo.success || !badgeInfo.badge) {
                        console.warn('[DEBUG] assign-badge: odznaka nie istnieje', { badgeId });
                        return res.status(404).json({ success: false, message: 'Odznaka nie istnieje.' });
                    }
                    const result = await badgesUtil.assignBadge(targetUserId, badgeId, req.user.id);
                    console.log('[DEBUG] assign-badge: wynik assignBadge', result);
                    return res.json(result);
                } catch (err) {
                    console.error('[WEB_ERROR] Błąd przy nadawaniu odznaki:', err);
                    return res.status(500).json({ success: false, message: 'Błąd serwera.', debug: err?.message, stack: err?.stack });
                }
            });

            router.post('/profil/:id/remove-badge', ensureDeveloper, async (req, res) => {
                const { badgeId } = req.body;
                const targetUserId = req.params.id;
                console.log('[DEBUG] remove-badge request:', { badgeId, targetUserId, user: req.user?.id });
                if (!badgeId || !/^\d{17,20}$/.test(targetUserId)) {
                    console.warn('[DEBUG] remove-badge: nieprawidłowe dane', { badgeId, targetUserId });
                    return res.status(400).json({ success: false, message: 'Nieprawidłowe dane.' });
                }
                try {
                    const badgeInfo = await badgesUtil.getBadge(badgeId);
                    console.log('[DEBUG] remove-badge: badgeInfo', badgeInfo);
                    if (!badgeInfo.success || !badgeInfo.badge) {
                        console.warn('[DEBUG] remove-badge: odznaka nie istnieje', { badgeId });
                        return res.status(404).json({ success: false, message: 'Odznaka nie istnieje.' });
                    }
                    const result = await badgesUtil.revokeBadge(targetUserId, badgeId);
                    console.log('[DEBUG] remove-badge: wynik revokeBadge', result);
                    return res.json(result);
                } catch (err) {
                    console.error('[WEB_ERROR] Błąd przy usuwaniu odznaki:', err);
                    return res.status(500).json({ success: false, message: 'Błąd serwera.', debug: err?.message, stack: err?.stack });
                }
            });
        } catch (error) {
            console.error('[WEB_ERROR] Błąd w /profil route:', error.stack);
            return res.status(500).render('404', {
                error: 'Błąd podczas ładowania profilu.',
                favicon: bot.user.displayAvatarURL(),
            });
        }
    });
    return router;
};

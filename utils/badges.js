const db = require('./mysql');

async function addBadge(badgeId, name, description = null, emoji = null, tier = 1, category = "Ogólna", isSecret = 0) {
    try {
        await db.execute(
            'INSERT INTO badges (badgeId, name, description, emoji, tier, category, isSecret) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [badgeId, name, description, emoji, tier, category, isSecret ? 1 : 0]
        );
        return { success: true, message: `Dodano odznakę "${name}" (ID: ${badgeId}, Poziom: ${tier}, Kategoria: ${category}).` };
    } catch (error) {
        console.error('Błąd podczas dodawania odznaki:', error);
        return { success: false, message: `Błąd podczas dodawania odznaki: ${error.message}` };
    }
}

async function removeBadge(badgeId) {
    try {
        await db.execute('DELETE FROM user_badges WHERE badgeId = ?', [badgeId]);
        const result = await db.execute('DELETE FROM badges WHERE badgeId = ?', [badgeId]);
        if ((result?.affectedRows || 0) > 0) {
            return { success: true, message: `Odznaka "${badgeId}" została usunięta wraz z wszystkimi przypisaniami.` };
        } else {
            return { success: false, message: `Nie znaleziono odznaki o ID "${badgeId}".` };
        }
    } catch (error) {
        console.error('Błąd podczas usuwania odznaki:', error);
        return { success: false, message: `Błąd podczas usuwania odznaki: ${error.message}` };
    }
}

async function assignBadge(userId, badgeId, awardedBy, awardedAt = Date.now()) { 
    try {
        const existingBadge = await db.queryOne('SELECT badgeId FROM badges WHERE badgeId = ?', [badgeId]);
        if (!existingBadge) {
            return { success: false, message: `Odznaka o ID "${badgeId}" nie istnieje.` };
        }
        await db.execute(
            'INSERT IGNORE INTO user_badges (userId, badgeId, awardedBy, awardedAt) VALUES (?, ?, ?, ?)',
            [userId, badgeId, awardedBy, awardedAt]
        );
        return { success: true, message: `Przypisano odznakę "${badgeId}" użytkownikowi ${userId}.` };
    } catch (error) {
        console.error('Błąd podczas przypisywania odznaki:', error);
        return { success: false, message: `Błąd podczas przypisywania odznaki: ${error.message}` };
    }
}

async function revokeBadge(userId, badgeId) {
    try {
        const result = await db.execute('DELETE FROM user_badges WHERE userId = ? AND badgeId = ?', [userId, badgeId]);
        if ((result?.affectedRows || 0) > 0) {
            return { success: true, message: `Odebrano odznakę "${badgeId}" użytkownikowi ${userId}.` };
        } else {
            return { success: false, message: `Użytkownik ${userId} nie posiada odznaki "${badgeId}".` };
        }
    } catch (error) {
        console.error('Błąd podczas odbierania odznaki:', error);
        return { success: false, message: `Błąd podczas odbierania odznaki: ${error.message}` };
    }
}

async function getAllBadges() {
    try {
        const badges = await db.query('SELECT * FROM badges');
        return { success: true, badges };
    } catch (error) {
        console.error('Błąd podczas pobierania wszystkich odznak:', error);
        return { success: false, message: `Błąd podczas pobierania wszystkich odznak: ${error.message}`, badges: [] };
    }
}

async function getUserBadges(userId) { 
    try {
        const query = `SELECT b.*, ub.awardedBy, ub.awardedAt FROM user_badges ub JOIN badges b ON ub.badgeId = b.badgeId WHERE ub.userId = ? ORDER BY b.tier DESC, b.name ASC`;
        const badges = await db.query(query, [userId]);
        return { success: true, badges };
    } catch (error) {
        console.error('Błąd podczas pobierania odznak użytkownika:', error);
        return { success: false, message: `Błąd podczas pobierania odznak użytkownika: ${error.message}`, badges: [] };
    }
}

async function getBadge(badgeId) {
    try {
        const badge = await db.queryOne('SELECT * FROM badges WHERE badgeId = ?', [badgeId]);
        return { success: true, badge };
    } catch (error) {
         console.error('Błąd podczas pobierania informacji o odznace:', error);
        return { success: false, message: `Błąd podczas pobierania informacji o odznace: ${error.message}`, badge: null };
    }
}

async function getPublicBadges() {
    try {
        const badges = await db.query('SELECT * FROM badges WHERE isSecret = 0 ORDER BY tier DESC, name ASC');
        return { success: true, badges };
    } catch (error) {
        console.error('Błąd podczas pobierania publicznych odznak:', error);
        return { success: false, message: `Błąd podczas pobierania publicznych odznak: ${error.message}`, badges: [] };
    }
}

async function initializeQuestBadges() {
    const questBadges = [
        { id: 'voting_bronze', name: 'Brązowy Głosujący', description: 'Oddał 10 głosów', emoji: '🥉', tier: 1, category: 'Głosowanie' },
        { id: 'voting_silver', name: 'Srebrny Głosujący', description: 'Oddał 50 głosów', emoji: '🥈', tier: 2, category: 'Głosowanie' },
        { id: 'voting_gold', name: 'Złoty Głosujący', description: 'Oddał 100 głosów', emoji: '🥇', tier: 3, category: 'Głosowanie' },
        { id: 'voting_diamond', name: 'Diamentowy Głosujący', description: 'Oddał 500 głosów', emoji: '💎', tier: 4, category: 'Głosowanie' },
        { id: 'voting_legend', name: 'Legenda Głosowania', description: 'Oddał 1000 głosów', emoji: '👑', tier: 5, category: 'Głosowanie' },

        { id: 'level_novice', name: 'Nowicjusz', description: 'Osiągnął poziom 5', emoji: '🌱', tier: 1, category: 'Poziomy' },
        { id: 'level_experienced', name: 'Doświadczony', description: 'Osiągnął poziom 10', emoji: '🌿', tier: 2, category: 'Poziomy' },
        { id: 'level_expert', name: 'Ekspert', description: 'Osiągnął poziom 25', emoji: '🌳', tier: 3, category: 'Poziomy' },
        { id: 'level_master', name: 'Mistrz', description: 'Osiągnął poziom 50', emoji: '🏆', tier: 4, category: 'Poziomy' },
        { id: 'level_legend', name: 'Legenda', description: 'Osiągnął poziom 100', emoji: '👑', tier: 5, category: 'Poziomy' },

        { id: 'partnership_networker', name: 'Sieciarz', description: 'Ma 5 partnerstw', emoji: '🤝', tier: 1, category: 'Partnerstwa' },
        { id: 'partnership_connector', name: 'Połączony', description: 'Ma 10 partnerstw', emoji: '🔗', tier: 2, category: 'Partnerstwa' },
        { id: 'partnership_master', name: 'Sieć Mistrz', description: 'Ma 25 partnerstw', emoji: '🌐', tier: 3, category: 'Partnerstwa' },
        { id: 'partnership_legend', name: 'Partner Legenda', description: 'Ma 50 partnerstw', emoji: '💼', tier: 4, category: 'Partnerstwa' },

        { id: 'ads_advertiser', name: 'Reklamodawca', description: 'Opublikował 5 reklam', emoji: '📢', tier: 1, category: 'Reklamy' },
        { id: 'ads_marketer', name: 'Marketingowiec', description: 'Opublikował 10 reklam', emoji: '📊', tier: 2, category: 'Reklamy' },
        { id: 'ads_specialist', name: 'Specjalista Reklam', description: 'Opublikował 25 reklam', emoji: '🎯', tier: 3, category: 'Reklamy' },
        { id: 'ads_expert', name: 'Ekspert Reklam', description: 'Opublikował 50 reklam', emoji: '📈', tier: 4, category: 'Reklamy' },

        { id: 'activity_daily', name: 'Codzienny Aktywista', description: 'Aktywny przez 7 dni z rzędu', emoji: '📅', tier: 1, category: 'Aktywność' },
        { id: 'activity_weekly', name: 'Tygodniowy Wojownik', description: 'Aktywny przez 30 dni z rzędu', emoji: '📊', tier: 2, category: 'Aktywność' },
        { id: 'activity_monthly', name: 'Miesięczny Mistrz', description: 'Aktywny przez 90 dni z rzędu', emoji: '🏅', tier: 3, category: 'Aktywność' },

        { id: 'commands_user', name: 'Użytkownik Komend', description: 'Użył 100 komend', emoji: '💬', tier: 1, category: 'Komendy' },
        { id: 'commands_power', name: 'Mocarz Komend', description: 'Użył 500 komend', emoji: '⚡', tier: 2, category: 'Komendy' },
        { id: 'commands_expert', name: 'Ekspert Komend', description: 'Użył 1000 komend', emoji: '🎯', tier: 3, category: 'Komendy' },

        { id: 'reviews_writer', name: 'Pisarz Recenzji', description: 'Napisał 5 recenzji', emoji: '✍️', tier: 1, category: 'Recenzje' },
        { id: 'reviews_critic', name: 'Krytyk', description: 'Napisał 15 recenzji', emoji: '📝', tier: 2, category: 'Recenzje' },
        { id: 'reviews_expert', name: 'Ekspert Recenzji', description: 'Napisał 30 recenzji', emoji: '🎭', tier: 3, category: 'Recenzje' },

        { id: 'time_veteran', name: 'Weteran', description: 'Konto ma 1 rok', emoji: '🕰️', tier: 1, category: 'Czas' },
        { id: 'time_ancient', name: 'Staruszek', description: 'Konto ma 2 lata', emoji: '🏛️', tier: 2, category: 'Czas' },
        { id: 'time_legendary', name: 'Legendarny', description: 'Konto ma 5 lat', emoji: '⚱️', tier: 3, category: 'Czas' },

        { id: 'social_recruiter', name: 'Rekruter', description: 'Zaprosił 5 przyjaciół', emoji: '👥', tier: 1, category: 'Społeczność' },
        { id: 'social_networker', name: 'Budowniczy Sieci', description: 'Zaprosił 15 przyjaciół', emoji: '🌍', tier: 2, category: 'Społeczność' },
        { id: 'social_leader', name: 'Lider Społeczności', description: 'Zaprosił 50 przyjaciół', emoji: '👑', tier: 3, category: 'Społeczność' },

        { id: 'premium_supporter', name: 'Premium Supporter', description: 'Ma status Premium', emoji: '💎', tier: 2, category: 'Premium' },
        { id: 'premium_loyal', name: 'Lojalny Premium', description: 'Ma Premium przez 6 miesięcy', emoji: '👑', tier: 3, category: 'Premium' },
        { id: 'premium_legend', name: 'Premium Legenda', description: 'Ma Premium przez rok', emoji: '🏆', tier: 4, category: 'Premium' },
        { id: 'support_member', name: 'Wspierający', description: 'Dołączył do serwera wsparcia', emoji: '🛡️', tier: 2, category: 'Specjalne' },
        { id: 'bug_hunter', name: 'Łowca Bugów', description: 'Zgłosił 5 błędów', emoji: '🐛', tier: 2, category: 'Specjalne' },
        { id: 'contributor', name: 'Kontrybutor', description: 'Przyczynił się do rozwoju', emoji: '🤝', tier: 3, category: 'Specjalne' },
        { id: 'season_easter_bunny_2026', name: 'Króliczek Wielkanocny 2026', description: 'Brał udział w wydarzeniu Wielkanocnym 2026', emoji: '<:bunny:1490290025676537949>', tier: 3, category: 'Sezony' },
    ];

    let addedCount = 0;
    for (const badge of questBadges) {
        const existing = await db.queryOne('SELECT badgeId FROM badges WHERE badgeId = ?', [badge.id]);
        if (!existing) {
            await addBadge(badge.id, badge.name, badge.description, badge.emoji, badge.tier, badge.category, false);
            addedCount++;
        }
    }

    if (addedCount > 0) {
        console.log(`[BADGES] Dodano ${addedCount} nowych odznak questowych.`);
    }
}

async function checkAndAwardQuestBadges(userId, questType, value) {
    const questConfigs = {
        voting: [
            { threshold: 10, badgeId: 'voting_bronze' },
            { threshold: 50, badgeId: 'voting_silver' },
            { threshold: 100, badgeId: 'voting_gold' },
            { threshold: 500, badgeId: 'voting_diamond' },
            { threshold: 1000, badgeId: 'voting_legend' },
        ],
        level: [
            { threshold: 5, badgeId: 'level_novice' },
            { threshold: 10, badgeId: 'level_experienced' },
            { threshold: 25, badgeId: 'level_expert' },
            { threshold: 50, badgeId: 'level_master' },
            { threshold: 100, badgeId: 'level_legend' },
        ],
        partnership: [
            { threshold: 5, badgeId: 'partnership_networker' },
            { threshold: 10, badgeId: 'partnership_connector' },
            { threshold: 25, badgeId: 'partnership_master' },
            { threshold: 50, badgeId: 'partnership_legend' },
        ],
        ads: [
            { threshold: 5, badgeId: 'ads_advertiser' },
            { threshold: 10, badgeId: 'ads_marketer' },
            { threshold: 25, badgeId: 'ads_specialist' },
            { threshold: 50, badgeId: 'ads_expert' },
        ],
        activity: [
            { threshold: 7, badgeId: 'activity_daily' },
            { threshold: 30, badgeId: 'activity_weekly' },
            { threshold: 90, badgeId: 'activity_monthly' },
        ],
        commands: [
            { threshold: 100, badgeId: 'commands_user' },
            { threshold: 500, badgeId: 'commands_power' },
            { threshold: 1000, badgeId: 'commands_expert' },
        ],
        reviews: [
            { threshold: 5, badgeId: 'reviews_writer' },
            { threshold: 15, badgeId: 'reviews_critic' },
            { threshold: 30, badgeId: 'reviews_expert' },
        ],
        time: [
            { threshold: 365, badgeId: 'time_veteran' },
            { threshold: 730, badgeId: 'time_ancient' },
            { threshold: 1825, badgeId: 'time_legendary' },
        ],
        social: [
            { threshold: 5, badgeId: 'social_recruiter' },
            { threshold: 15, badgeId: 'social_networker' },
            { threshold: 50, badgeId: 'social_leader' },
        ],
        premium: [
            { threshold: 1, badgeId: 'premium_supporter' },
            { threshold: 180, badgeId: 'premium_loyal' },
            { threshold: 365, badgeId: 'premium_legend' },
        ],
    };

    const configs = questConfigs[questType];
    if (!configs) return;

    for (const config of configs) {
        if (value >= config.threshold) {
            const hasBadge = await db.queryOne('SELECT 1 FROM user_badges WHERE userId = ? AND badgeId = ?', [userId, config.badgeId]);
            if (!hasBadge) {
                await assignBadge(userId, config.badgeId, 'system', Date.now());
                console.log(`[QUEST] Użytkownik ${userId} otrzymał odznakę ${config.badgeId} za ${questType} (${value})`);
            }
        }
    }
}

async function checkAndAwardSpecialBadges(userId, badgeType, bot = null) {
    const specialBadgeConfigs = {
        support_member: async () => {
            if (!bot || !bot.config.supportServerId) return false;

            try {
                const guild = bot.guilds.cache.get(bot.config.supportServerId);
                if (!guild) return false;

                const member = await guild.members.fetch(userId).catch(() => null);
                return !!member;
            } catch (error) {
                console.error('[BADGE] Error checking support server membership:', error);
                return false;
            }
        },
        event_birthday: () => {
            return false;
        },
        event_halloween: () => {
            const now = new Date();
            const month = now.getMonth() + 1;
            const day = now.getDate();
            return month === 10 && day >= 25 && day <= 31;
        },
        event_christmas: () => {
            const now = new Date();
            const month = now.getMonth() + 1;
            const day = now.getDate();
            return month === 12 && day >= 20 && day <= 31;
        },
        event_easter: () => {
            const now = new Date();
            const month = now.getMonth() + 1;
            const day = now.getDate();
            return (month === 3 && day >= 20) || (month === 4 && day <= 10);
        },
    };

    const config = specialBadgeConfigs[badgeType];
    if (!config) return;

    if (badgeType === 'support_member') {
        config().then(async (shouldAward) => {
            if (shouldAward) {
                const hasBadge = await db.queryOne('SELECT 1 FROM user_badges WHERE userId = ? AND badgeId = ?', [userId, badgeType]);
                if (!hasBadge) {
                    await assignBadge(userId, badgeType, 'system', Date.now());
                    console.log(`[SPECIAL BADGE] Użytkownik ${userId} otrzymał odznakę ${badgeType}`);
                }
            }
        }).catch(error => {
            console.error(`[BADGE] Error checking special badge ${badgeType}:`, error);
        });
    } else {
        const shouldAward = config();
        if (shouldAward) {
            const hasBadge = await db.queryOne('SELECT 1 FROM user_badges WHERE userId = ? AND badgeId = ?', [userId, badgeType]);
            if (!hasBadge) {
                await assignBadge(userId, badgeType, 'system', Date.now());
                console.log(`[SPECIAL BADGE] Użytkownik ${userId} otrzymał odznakę ${badgeType}`);
            }
        }
    }
}

async function trackCommandUsage(userId) {
    try {
        const currentUsage = await db.queryOne('SELECT usage_count FROM command_usage WHERE userId = ?', [userId]);
        const newCount = (currentUsage?.usage_count || 0) + 1;

        await db.execute(
            'INSERT INTO command_usage (userId, usage_count, last_used) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE usage_count = VALUES(usage_count), last_used = VALUES(last_used)',
            [userId, newCount, Date.now()]
        );

        await checkAndAwardQuestBadges(userId, 'commands', newCount);
    } catch (error) {
        console.error('[BADGE] Error tracking command usage:', error);
    }
}

async function trackReviewSubmission(userId) {
    try {
        const reviewCount = (await db.queryOne('SELECT COUNT(*) as count FROM reviews WHERE userId = ?', [userId]))?.count || 0;
        await checkAndAwardQuestBadges(userId, 'reviews', reviewCount);
    } catch (error) {
        console.error('[BADGE] Error tracking review submission:', error);
    }
}

async function checkAccountAgeBadges(userId, user) {
    if (!user || !user.createdAt) return;

    const accountAgeDays = Math.floor((Date.now() - user.createdAt.getTime()) / (1000 * 60 * 60 * 24));
    await checkAndAwardQuestBadges(userId, 'time', accountAgeDays);
}

module.exports = {
    addBadge,
    removeBadge,
    assignBadge,
    revokeBadge,
    getAllBadges,
    getUserBadges,
    getBadge,
    getPublicBadges,
    initializeQuestBadges,
    checkAndAwardQuestBadges,
    checkAndAwardSpecialBadges,
    trackCommandUsage,
    trackReviewSubmission,
    checkAccountAgeBadges,
};

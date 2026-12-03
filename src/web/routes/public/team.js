const express = require('express');
const router = express.Router();

const { fetchTeamMembers } = require('../../services/shared');

const CACHE_DURATION = 5 * 60 * 1000;
const cache = new Map();

const ROLE_ORDER = {
    Zarzad: 1,
    Opiekun: 2,
    Support: 3,
    MlodszySupport: 4,
    BetaTester: 5,
};

function normalizeRole(role) {
    return String(role || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, '');
}

function sortMembersByRole(members) {
    return [...members].sort((a, b) => {
        const aOrder = ROLE_ORDER[normalizeRole(a.role)] || 999;
        const bOrder = ROLE_ORDER[normalizeRole(b.role)] || 999;
        if (aOrder !== bOrder) return aOrder - bOrder;
        return String(a.name || '').localeCompare(String(b.name || ''), 'pl');
    });
}

function buildRoleStats(members) {
    const roleStatsMap = new Map();

    for (const member of members) {
        const role = member.role || 'Inna rola';
        roleStatsMap.set(role, (roleStatsMap.get(role) || 0) + 1);
    }

    return Array.from(roleStatsMap.entries())
        .map(([role, count]) => ({ role, count }))
        .sort((a, b) => {
            const aOrder = ROLE_ORDER[normalizeRole(a.role)] || 999;
            const bOrder = ROLE_ORDER[normalizeRole(b.role)] || 999;
            if (aOrder !== bOrder) return aOrder - bOrder;
            return a.role.localeCompare(b.role, 'pl');
        });
}

module.exports = (bot) => {
    router.get('/team', async (req, res) => {
        try {
            const cacheKey = 'team_page_v1';
            const cached = cache.get(cacheKey);

            if (cached && Date.now() - cached.timestamp < CACHE_DURATION) {
                return res.render('team/index', {
                    ...cached.data,
                    user: req.user,
                    isAdmin: res.locals.isAdmin,
                    favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                });
            }

            const fetchedMembers = await fetchTeamMembers(bot);
            const teamMembers = sortMembersByRole(fetchedMembers);
            const roleStats = buildRoleStats(teamMembers);

            const data = {
                pageTitle: 'Zespol Ptaszunio',
                teamMembers,
                roleStats,
                teamCount: teamMembers.length,
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            };

            cache.set(cacheKey, { data, timestamp: Date.now() });

            return res.render('team/index', {
                ...data,
                user: req.user,
                isAdmin: res.locals.isAdmin,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Blad ladowania strony /team:', error);
            return res.status(500).render('404', {
                error: 'Nie udalo sie zaladowac strony zespolu.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    return router;
};

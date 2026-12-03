const express = require('express');
const router = express.Router();
const security = require('../../services/security');
const db = require('../../../../utils/mysql');

const createEnsureAuthenticatedMiddleware = security.createEnsureAuthenticatedMiddleware;
const verifyRealTimePermissions = security.verifyRealTimePermissions;

module.exports = (bot) => {
    const ensureAuthenticated = createEnsureAuthenticatedMiddleware();

    async function getAuditRowsForGuild(guildId) {
        try {
            const rows = await db.query(
                `SELECT id, userId, eventType, action, status, severity, details, ipAddress, timestamp
                 FROM security_audit
                 WHERE guildId = ?
                   AND eventType = 'DASHBOARD_SETTINGS_CHANGE'
                 ORDER BY timestamp DESC
                 LIMIT 150`,
                [guildId],
            );

            return (rows || []).map((row) => ({
                ...row,
                eventType: 'USTAWIENIA',
            }));
        } catch (error) {
            console.error('[CHANGES] security_audit fetch failed:', error.message);
            return [];
        }
    }

    async function resolveGuildAccess(req, res, guildId) {
        const hasPermission = await verifyRealTimePermissions(req.user.id, guildId, bot);
        if (!hasPermission) {
            req.flash && req.flash('error_msg', 'Brak uprawnień do zarządzania tym serwerem.');
            res.redirect('/dashboard');
            return null;
        }

        const guild = bot.guilds.cache.get(guildId);
        if (!guild) {
            req.flash && req.flash('error_msg', 'Bot nie jest na tym serwerze.');
            res.redirect('/dashboard');
            return null;
        }

        return guild;
    }

    router.get('/dashboard/:guildId/changes', ensureAuthenticated, async (req, res) => {
        try {
            const guildId = String(req.params.guildId || '');
            const guild = await resolveGuildAccess(req, res, guildId);
            if (!guild) return;

            const changelogs = await db.query(
                `SELECT id, version, title, description, releaseDate, category, iconEmoji
                 FROM changelogs
                 WHERE isPublished = 1
                 ORDER BY releaseDate DESC
                 LIMIT 12`,
            );

            const changelogWithEntries = await Promise.all(
                (changelogs || []).map(async (log) => {
                    const entries = await db.query(
                        `SELECT type, text, icon
                         FROM changelog_entries
                         WHERE changelogId = ?
                         ORDER BY position ASC
                         LIMIT 5`,
                        [log.id],
                    );
                    return { ...log, entries: entries || [] };
                }),
            );

            const auditRows = await getAuditRowsForGuild(guildId);

            const userIds = [...new Set((auditRows || []).map((row) => String(row.userId || '')).filter(Boolean))];
            const userMap = new Map();

            await Promise.all(
                userIds.map(async (userId) => {
                    try {
                        const user = bot.users.cache.get(userId) || (await bot.users.fetch(userId).catch(() => null));
                        userMap.set(userId, user?.tag || user?.username || userId);
                    } catch {
                        userMap.set(userId, userId);
                    }
                }),
            );

            const auditEntries = (auditRows || []).map((row) => ({
                ...row,
                actorName: userMap.get(String(row.userId || '')) || row.userId || 'Unknown',
            }));

            res.render('dashboard/changes', {
                pageTitle: `Historia zmian - ${guild.name}`,
                favicon: bot.user.displayAvatarURL(),
                guildId,
                guild,
                changelogs: changelogWithEntries,
                auditEntries,
                user: req.user,
                isAdmin: res.locals.isAdmin,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in /dashboard/:guildId/changes:', error);
            req.flash && req.flash('error_msg', 'Błąd podczas ładowania historii zmian.');
            res.redirect('/dashboard');
        }
    });

    return router;
};

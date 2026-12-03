const express = require('express');
const db = require('../../../../utils/mysql');

module.exports = (bot) => {
    const router = express.Router();

    router.get('/changelog', async (req, res) => {
        try {
            const changelogs = await db.query(
                `SELECT id, version, title, description, releaseDate, category, iconEmoji, isHighlighted
         FROM changelogs
         WHERE isPublished = 1
         ORDER BY releaseDate DESC`,
            );

            const changelogsWithEntries = await Promise.all(
                changelogs.map(async (log) => {
                    const entries = await db.query(
                        `SELECT id, type, text, icon, position
             FROM changelog_entries
             WHERE changelogId = ?
             ORDER BY position ASC`,
                        [log.id],
                    );
                    return {
                        ...log,
                        entries,
                        releaseDateFormatted: formatDate(log.releaseDate),
                    };
                }),
            );

            res.render('changelog', {
                changelogs: changelogsWithEntries,
                title: 'Changelog',
                description: 'Historia zmian i aktualizacji bota Ptaszunio',
            });
        } catch (error) {
            bot.logger?.error?.('[CHANGELOG] Error loading changelog:', error);
            res.status(500).render('error', {
                message: 'Błąd podczas ładowania changelogów',
                error: { message: error.message },
            });
        }
    });

    router.get('/api/changelog', async (req, res) => {
        try {
            const { limit = 50, offset = 0, version } = req.query;

            let query = 'SELECT * FROM changelogs WHERE isPublished = 1';
            let params = [];

            if (version) {
                query += ' AND version = ?';
                params.push(version);
            }

            query += ' ORDER BY releaseDate DESC LIMIT ? OFFSET ?';
            params.push(parseInt(limit), parseInt(offset));

            const changelogs = await db.query(query, params);

            const changelogsWithEntries = await Promise.all(
                changelogs.map(async (log) => {
                    const entries = await db.query(
                        'SELECT type, text, icon FROM changelog_entries WHERE changelogId = ? ORDER BY position ASC',
                        [log.id],
                    );
                    return { ...log, entries };
                }),
            );

            res.json({
                success: true,
                data: changelogsWithEntries,
                count: changelogsWithEntries.length,
            });
        } catch (error) {
            bot.logger?.error?.('[CHANGELOG API] Error:', error);
            res.status(500).json({
                success: false,
                error: error.message,
            });
        }
    });

    return router;
};

function formatDate(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return date.toLocaleDateString('pl-PL', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

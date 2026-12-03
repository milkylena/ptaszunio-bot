const express = require('express');
const db = require('../../../../utils/mysql');

function buildOwnerCheck(bot) {
    const envOwners = (process.env.OWNER_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    const configOwners = Array.isArray(bot?.config?.owners) ? bot.config.owners : [];
    const ownerSet = new Set([...envOwners, ...configOwners]);

    return function ensureOwner(req, res, next) {
        if (!req.isAuthenticated || !req.isAuthenticated()) {
            return res.redirect('/login');
        }
        if (!req.user || !ownerSet.has(req.user.id)) {
            return res.status(403).render('403', {
                error: 'Brak dostepu do panelu deweloperskiego.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
        return next();
    };
}

module.exports = (bot) => {
    const router = express.Router();
    const ensureOwner = buildOwnerCheck(bot);

    router.get('/admin/comment-reports', ensureOwner, async (req, res) => {
        try {
            const status = (req.query.status || 'pending').trim();
            const search = (req.query.search || '').trim();

            let where = '1=1';
            const params = [];

            if (status) {
                where += ' AND cr.status = ?';
                params.push(status);
            }

            if (search) {
                where += ' AND (cr.commentId LIKE ? OR cr.reporterId LIKE ?)';
                params.push(`%${search}%`, `%${search}%`);
            }

            const rows = await db.query(
                `SELECT cr.id, cr.commentId, cr.reporterId, cr.reason, cr.description, cr.status, cr.reportedAt, cr.reviewedBy, cr.reviewedAt,
                r.userName, r.comment, r.itemId
         FROM comment_reports cr
         LEFT JOIN reviews r ON r.reviewId = cr.commentId
         WHERE ${where}
         ORDER BY cr.reportedAt DESC
         LIMIT 100`,
                params,
            );

            const reports = await Promise.all(
                (rows || []).map(async (row) => {
                    let reporterName = row.reporterId;
                    let reviewerName = row.reviewedBy;

                    try {
                        const reporter = await bot.users.fetch(row.reporterId);
                        reporterName = reporter?.tag || reporter?.username || row.reporterId;
                    } catch {}

                    if (row.reviewedBy) {
                        try {
                            const reviewer = await bot.users.fetch(row.reviewedBy);
                            reviewerName = reviewer?.tag || reviewer?.username || row.reviewedBy;
                        } catch {}
                    }

                    return {
                        ...row,
                        reporterName,
                        reviewerName,
                    };
                }),
            );

            res.render('admin/comment_reports', {
                pageTitle: 'Zgłoszenia komentarzy - Ptaszunio',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
                user: req.user,
                reports,
                status,
                search,
                message: req.query.message || null,
                error: req.query.error || null,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error loading comment reports:', error);
            return res.status(500).render('404', {
                error: 'Błąd przy ładowaniu zgłoszeń komentarzy.',
                favicon: bot.user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        }
    });

    router.post('/admin/comment-reports/resolve', ensureOwner, async (req, res) => {
        try {
            const reportId = (req.body.reportId || '').trim();
            if (!reportId) {
                return res.redirect('/admin/comment-reports?error=' + encodeURIComponent('Brak reportId.'));
            }

            await db.execute(
                'UPDATE comment_reports SET status = "resolved", reviewedBy = ?, reviewedAt = ? WHERE id = ?',
                [req.user.id, Date.now(), reportId],
            );

            return res.redirect(
                '/admin/comment-reports?message=' + encodeURIComponent('Zgłoszenie oznaczone jako rozwiązane.'),
            );
        } catch (error) {
            console.error('[WEB_ERROR] Error resolving comment report:', error);
            return res.redirect('/admin/comment-reports?error=' + encodeURIComponent('Błąd podczas aktualizacji.'));
        }
    });

    router.post('/admin/comment-reports/delete', ensureOwner, async (req, res) => {
        try {
            const reportId = (req.body.reportId || '').trim();
            if (!reportId) {
                return res.redirect('/admin/comment-reports?error=' + encodeURIComponent('Brak reportId.'));
            }

            await db.execute('DELETE FROM comment_reports WHERE id = ?', [reportId]);
            return res.redirect('/admin/comment-reports?message=' + encodeURIComponent('Zgłoszenie usunięte.'));
        } catch (error) {
            console.error('[WEB_ERROR] Error deleting comment report:', error);
            return res.redirect('/admin/comment-reports?error=' + encodeURIComponent('Błąd podczas usuwania.'));
        }
    });

    router.post('/admin/comment-reports/delete-comment', ensureOwner, async (req, res) => {
        try {
            const reviewId = (req.body.reviewId || '').trim();
            if (!reviewId) {
                return res.redirect('/admin/comment-reports?error=' + encodeURIComponent('Brak reviewId.'));
            }

            await db.execute('DELETE FROM reviews WHERE reviewId = ?', [reviewId]);
            await db.execute(
                'UPDATE comment_reports SET status = "resolved", reviewedBy = ?, reviewedAt = ? WHERE commentId = ?',
                [req.user.id, Date.now(), reviewId],
            );

            return res.redirect('/admin/comment-reports?message=' + encodeURIComponent('Komentarz usunięty.'));
        } catch (error) {
            console.error('[WEB_ERROR] Error deleting review from reports:', error);
            return res.redirect(
                '/admin/comment-reports?error=' + encodeURIComponent('Błąd podczas usuwania komentarza.'),
            );
        }
    });

    return router;
};

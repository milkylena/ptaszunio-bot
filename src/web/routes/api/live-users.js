module.exports = (bot) => {
    const express = require('express');
    const router = express.Router();

    router.get('/api/live-users/count', (req, res) => {
        try {
            const userSessionService = req.app.locals.userSessionService;
            if (!userSessionService) {
                return res.status(503).json({ error: 'Service unavailable' });
            }

            const sessions = userSessionService.getActiveSessions();
            const uniqueUsers = new Set(sessions.map((s) => s.user_id));

            res.json({
                online: uniqueUsers.size,
                sessions: sessions.length,
                timestamp: new Date().toISOString(),
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    router.get('/api/live-users/list', (req, res) => {
        try {
            const userSessionService = req.app.locals.userSessionService;
            if (!userSessionService) {
                return res.status(503).json({ error: 'Service unavailable' });
            }

            const summary = userSessionService.getOnlineUsersSummary();

            res.json({
                totalOnline: summary.totalOnline,
                byPage: Object.keys(summary.byPage).map((page) => ({
                    page,
                    userCount: summary.byPage[page].length,
                    users: summary.byPage[page].map((u) => ({
                        username: u.username,
                        avatar: u.avatar_url,
                        inactiveMinutes: u.inactive_minutes,
                    })),
                })),
                users: summary.sessions.map((s) => ({
                    userId: s.user_id,
                    username: s.username,
                    avatar: s.avatar_url,
                    currentPage: s.current_page,
                    loginTime: s.login_timestamp,
                    lastActivity: s.last_activity_timestamp,
                    inactiveMinutes: s.inactive_minutes,
                })),
                timestamp: new Date().toISOString(),
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    router.get('/api/live-users/stats', async (req, res) => {
        try {
            const userSessionService = req.app.locals.userSessionService;
            if (!userSessionService) {
                return res.status(503).json({ error: 'Service unavailable' });
            }

            const stats = userSessionService.getHourlySummary();

            res.json({
                ...stats,
                timestamp: new Date().toISOString(),
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    return router;
};

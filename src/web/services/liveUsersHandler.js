module.exports = function setupLiveUsersHandler(io, userSessionService) {
    const liveUsersNamespace = io.of('/live-users');

    const connectedClients = new Set();

    liveUsersNamespace.on('connection', (socket) => {
        connectedClients.add(socket.id);
        console.log(`[LIVE_USERS] Client connected: ${socket.id} (Total: ${connectedClients.size})`);

        broadcastOnlineUsers(socket);

        socket.on('request:online-users', async () => {
            await broadcastOnlineUsers(socket);
        });

        socket.on('subscribe:online-users', async () => {
            socket.join('online-users-updates');
            console.log(`[LIVE_USERS] Client subscribed to updates: ${socket.id}`);
            await broadcastOnlineUsers(socket);
        });

        socket.on('subscribe:user-activity', (userId) => {
            if (userId) {
                socket.join(`user-activity:${userId}`);
                console.log(`[LIVE_USERS] Client subscribed to activity of user: ${userId}`);
            }
        });

        socket.on('unsubscribe:online-users', () => {
            socket.leave('online-users-updates');
        });

        socket.on('disconnect', () => {
            connectedClients.delete(socket.id);
            console.log(`[LIVE_USERS] Client disconnected: ${socket.id} (Total: ${connectedClients.size})`);
        });

        socket.on('error', (error) => {
            console.error(`[LIVE_USERS] Socket error for ${socket.id}:`, error.message);
        });
    });

    async function broadcastOnlineUsers(socket) {
        try {
            const summary = await userSessionService.getOnlineUsersSummary();
            const formattedUsers = formatUsersForBroadcast(summary.sessions);

            socket.emit('online-users', {
                timestamp: new Date().toISOString(),
                totalOnline: summary.totalOnline,
                users: formattedUsers,
                byPage: summary.byPage
                    ? Object.keys(summary.byPage).map((page) => ({
                          page,
                          count: summary.byPage[page].length,
                          users: formatUsersForBroadcast(summary.byPage[page]),
                      }))
                    : [],
            });
        } catch (error) {
            console.error('[LIVE_USERS] Error broadcasting online users:', error.message);
            socket.emit('error', { message: 'Failed to fetch online users' });
        }
    }

    function formatUsersForBroadcast(sessions) {
        return (sessions || []).map((session) => ({
            userId: session.user_id,
            username: session.username,
            avatarUrl: session.avatar_url,
            currentPage: session.current_page,
            loginTime: session.login_timestamp,
            lastActivity: session.last_activity_timestamp,
            inactiveMinutes: session.inactive_minutes || 0,
        }));
    }

    async function broadcastToAll() {
        try {
            const summary = await userSessionService.getOnlineUsersSummary();
            const formattedUsers = formatUsersForBroadcast(summary.sessions);

            liveUsersNamespace.emit('online-users', {
                timestamp: new Date().toISOString(),
                totalOnline: summary.totalOnline,
                users: formattedUsers,
                byPage: summary.byPage
                    ? Object.keys(summary.byPage).map((page) => ({
                          page,
                          count: summary.byPage[page].length,
                          users: formatUsersForBroadcast(summary.byPage[page]),
                      }))
                    : [],
            });
        } catch (error) {
            console.error('[LIVE_USERS] Error broadcasting to all:', error.message);
        }
    }

    async function broadcastUserLoggedIn(userId, sessionData) {
        try {
            liveUsersNamespace.to('online-users-updates').emit('user:logged-in', {
                timestamp: new Date().toISOString(),
                user: {
                    userId,
                    username: sessionData.username,
                    avatarUrl: sessionData.avatarUrl,
                    currentPage: sessionData.currentPage,
                },
            });

            await broadcastToAll();
        } catch (error) {
            console.error('[LIVE_USERS] Error broadcasting login:', error.message);
        }
    }

    async function broadcastUserLoggedOut(userId) {
        try {
            liveUsersNamespace.to('online-users-updates').emit('user:logged-out', {
                timestamp: new Date().toISOString(),
                userId,
            });

            await broadcastToAll();
        } catch (error) {
            console.error('[LIVE_USERS] Error broadcasting logout:', error.message);
        }
    }

    async function broadcastUserActivity(userId, pageInfo) {
        try {
            liveUsersNamespace.to('online-users-updates').emit('user:activity', {
                timestamp: new Date().toISOString(),
                userId,
                currentPage: pageInfo.page,
                pageTitle: pageInfo.title,
                inactiveMinutes: pageInfo.inactiveMinutes || 0,
            });

            liveUsersNamespace.to(`user-activity:${userId}`).emit('activity:update', {
                page: pageInfo.page,
                title: pageInfo.title,
                timestamp: new Date().toISOString(),
            });

            await broadcastToAll();
        } catch (error) {
            console.error('[LIVE_USERS] Error broadcasting activity:', error.message);
        }
    }

    const broadcastInterval = setInterval(() => {
        if (connectedClients.size > 0) {
            broadcastToAll().catch((err) => {
                console.error('[LIVE_USERS] Error in periodic broadcast:', err.message);
            });
        }
    }, 30000);

    return {
        broadcastToAll,
        broadcastUserLoggedIn,
        broadcastUserLoggedOut,
        broadcastUserActivity,
        broadcastOnlineUsers,
        stop: () => {
            clearInterval(broadcastInterval);
            console.log('[LIVE_USERS] Stopped broadcasting');
        },
        getConnectedClients: () => connectedClients.size,
    };
};

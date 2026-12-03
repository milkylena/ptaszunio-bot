const db = require('../../../utils/mysql');
const { collectShardStats } = require('../../../utils/sharding');

class RealtimeService {
    constructor(io, bot) {
        this.io = io;
        this.bot = bot;
        this.connectedUsers = new Map();
        this.guildRooms = new Map();
        this.ticketRooms = new Map();
        this.ticketTyping = new Map();
        this.ticketPresence = new Map();
        this.broadcastInterval = null;
        this.lastShardStats = null;
        this.lastShardStatsAt = 0;

        this.setupNamespaces();
    }

    async getCachedShardStats(ttlMs = 5000) {
        const now = Date.now();
        if (this.lastShardStats && now - this.lastShardStatsAt < ttlMs) {
            return this.lastShardStats;
        }

        const stats = await collectShardStats(this.bot);
        this.lastShardStats = stats;
        this.lastShardStatsAt = now;
        return stats;
    }

    setupNamespaces() {
        this.io.of('/dashboard').on('connection', (socket) => {
            this.handleDashboardConnection(socket);
        });

        this.io.of('/admin').on('connection', (socket) => {
            this.handleAdminConnection(socket);
        });

        this.io.of('/stats').on('connection', (socket) => {
            this.handleStatsConnection(socket);
        });

        this.io.of('/support').on('connection', (socket) => {
            this.handleSupportConnection(socket);
        });
    }

    handleDashboardConnection(socket) {
        const userId = socket.handshake.auth.userId;
        const guildId = socket.handshake.auth.guildId;

        if (!userId || !guildId) {
            socket.disconnect();
            return;
        }

        if (!this.connectedUsers.has(userId)) {
            this.connectedUsers.set(userId, new Set());
        }
        this.connectedUsers.get(userId).add(socket.id);

        socket.join(`guild:${guildId}`);
        if (!this.guildRooms.has(guildId)) {
            this.guildRooms.set(guildId, new Set());
        }
        this.guildRooms.get(guildId).add(socket.id);

        console.log(`[SOCKET] User ${userId} connected to guild ${guildId} (${socket.id})`);

        socket.emit('connection:success', {
            userId,
            guildId,
            timestamp: new Date().toISOString(),
        });

        socket.on('settings:update', async (data) => {
            await this.handleSettingsUpdate(socket, data);
        });

        socket.on('disconnect', () => {
            this.connectedUsers.get(userId)?.delete(socket.id);
            this.guildRooms.get(guildId)?.delete(socket.id);
            console.log(`[SOCKET] User ${userId} disconnected`);
        });

        socket.on('guild:stats:request', async () => {
            const stats = await this.getGuildStats(guildId);
            socket.emit('guild:stats', stats);
        });

        socket.on('guild:members:request', async () => {
            const members = await this.getGuildMembers(guildId);
            socket.emit('guild:members', members);
        });

        socket.on('guild:config:request', async () => {
            const config = await this.getGuildConfig(guildId);
            socket.emit('guild:config', config);
        });
    }

    handleAdminConnection(socket) {
        const userId = socket.handshake.auth.userId;
        const isAdmin = socket.handshake.auth.isAdmin === true;

        if (!isAdmin) {
            socket.disconnect();
            return;
        }

        console.log(`[SOCKET][ADMIN] Admin ${userId} connected`);

        socket.on('admin:stats:request', async () => {
            const stats = await this.getAdminStats();
            socket.emit('admin:stats', stats);
        });

        socket.on('admin:users:online', async () => {
            const onlineCount = this.connectedUsers.size;
            socket.emit('admin:users:online', { count: onlineCount });
        });

        socket.on('admin:guilds:total', async () => {
            const totalGuilds = (await this.getCachedShardStats()).guildCount;
            socket.emit('admin:guilds:total', { count: totalGuilds });
        });

        socket.on('disconnect', () => {
            console.log(`[SOCKET][ADMIN] Admin ${userId} disconnected`);
        });
    }

    handleStatsConnection(socket) {
        console.log(`[SOCKET][STATS] Public connection (${socket.id})`);

        socket.on('stats:global:request', async () => {
            const stats = await this.getGlobalStats();
            socket.emit('stats:global', stats);
        });

        socket.on('disconnect', () => {
            console.log(`[SOCKET][STATS] Public disconnected`);
        });
    }

    async handleSupportConnection(socket) {
        const userId = socket.handshake.auth.userId;
        const ticketId = socket.handshake.auth.ticketId;

        if (!userId || !ticketId) {
            socket.disconnect();
            return;
        }

        const room = `ticket:${ticketId}`;
        socket.join(room);

        if (!this.ticketRooms.has(ticketId)) {
            this.ticketRooms.set(ticketId, new Set());
        }
        this.ticketRooms.get(ticketId).add(socket.id);

        console.log(`[SOCKET][SUPPORT] User ${userId} joined ticket #${ticketId} (${socket.id})`);

        await this.addPresence(ticketId, userId, socket);

        socket.emit('ticket:connected', {
            ticketId,
            userId,
            timestamp: new Date().toISOString(),
        });

        socket.on('ticket:typing:start', async () => {
            await this.handleTypingStart(ticketId, userId, socket);
        });

        socket.on('ticket:typing:stop', () => {
            this.handleTypingStop(ticketId, userId);
        });

        socket.on('disconnect', () => {
            this.ticketRooms.get(ticketId)?.delete(socket.id);
            this.handleTypingStop(ticketId, userId);
            this.removePresence(ticketId, userId);
            console.log(`[SOCKET][SUPPORT] User ${userId} left ticket #${ticketId}`);
        });
    }

    async handleTypingStart(ticketId, userId, socket) {
        try {
            const user = await this.getUserInfo(userId);
            if (!user) return;

            if (!this.ticketTyping.has(ticketId)) {
                this.ticketTyping.set(ticketId, new Map());
            }

            const typingMap = this.ticketTyping.get(ticketId);

            if (typingMap.has(userId)) {
                clearTimeout(typingMap.get(userId));
            }

            socket.to(`ticket:${ticketId}`).emit('ticket:typing', {
                userId,
                userName: user.userName,
                userAvatar: user.userAvatar,
                userType: user.userType,
                timestamp: new Date().toISOString(),
            });

            const timeout = setTimeout(() => {
                this.handleTypingStop(ticketId, userId);
            }, 1000);

            typingMap.set(userId, timeout);
        } catch (error) {
            console.error('[SOCKET][SUPPORT] Error handling typing start:', error);
        }
    }

    handleTypingStop(ticketId, userId) {
        const typingMap = this.ticketTyping.get(ticketId);
        if (!typingMap) return;

        if (typingMap.has(userId)) {
            clearTimeout(typingMap.get(userId));
            typingMap.delete(userId);
        }

        this.io.of('/support').to(`ticket:${ticketId}`).emit('ticket:typing:stop', {
            userId,
            timestamp: new Date().toISOString(),
        });
    }

    async getUserInfo(userId) {
        try {
            const isSupport = await db.queryOne('SELECT userId FROM support_users WHERE userId = ? AND isActive = 1', [
                userId,
            ]);

            let user = this.bot.users.cache.get(userId);
            if (!user) {
                user = await this.bot.users.fetch(userId).catch(() => null);
            }

            if (!user) return null;

            return {
                userId: user.id,
                userName: user.username,
                userAvatar: user.displayAvatarURL({ size: 128 }),
                userType: isSupport ? 'support' : 'user',
            };
        } catch (error) {
            console.error('[SOCKET][SUPPORT] Error getting user info:', error);
            return null;
        }
    }

    async addPresence(ticketId, userId, socket) {
        try {
            const user = await this.getUserInfo(userId);
            if (!user) return;

            if (!this.ticketPresence.has(ticketId)) {
                this.ticketPresence.set(ticketId, new Map());
            }

            const presenceMap = this.ticketPresence.get(ticketId);
            presenceMap.set(userId, {
                ...user,
                joinedAt: new Date().toISOString(),
            });

            const presenceList = Array.from(presenceMap.values());
            this.io.of('/support').to(`ticket:${ticketId}`).emit('ticket:presence:update', {
                users: presenceList,
                timestamp: new Date().toISOString(),
            });

            console.log(`[SOCKET][SUPPORT] User ${userId} now viewing ticket #${ticketId}`);
        } catch (error) {
            console.error('[SOCKET][SUPPORT] Error adding presence:', error);
        }
    }

    removePresence(ticketId, userId) {
        try {
            const presenceMap = this.ticketPresence.get(ticketId);
            if (!presenceMap) return;

            presenceMap.delete(userId);

            const presenceList = Array.from(presenceMap.values());
            this.io.of('/support').to(`ticket:${ticketId}`).emit('ticket:presence:update', {
                users: presenceList,
                timestamp: new Date().toISOString(),
            });

            console.log(`[SOCKET][SUPPORT] User ${userId} stopped viewing ticket #${ticketId}`);
        } catch (error) {
            console.error('[SOCKET][SUPPORT] Error removing presence:', error);
        }
    }

    broadcastToGuild(guildId, event, data) {
        this.io.of('/dashboard').to(`guild:${guildId}`).emit(event, data);
    }

    broadcastToUser(userId, event, data) {
        const sockets = this.connectedUsers.get(userId);
        if (sockets) {
            sockets.forEach((socketId) => {
                this.io.of('/dashboard').to(socketId).emit(event, data);
            });
        }
    }

    broadcastToAdmins(event, data) {
        this.io.of('/admin').emit(event, data);
    }

    broadcastToPublic(event, data) {
        this.io.of('/stats').emit(event, data);
    }

    async getGuildStats(guildId) {
        try {
            const stats = await db.query(
                `SELECT 
                    (SELECT COUNT(*) FROM guilds WHERE guildId = ?) as members,
                    (SELECT COUNT(*) FROM messages WHERE guildId = ? AND timestamp > DATE_SUB(NOW(), INTERVAL 24 HOUR)) as messagesLast24h,
                    (SELECT COUNT(*) FROM commands_log WHERE guildId = ? AND timestamp > DATE_SUB(NOW(), INTERVAL 1 HOUR)) as commandsLastHour
                `,
                [guildId, guildId, guildId],
            );
            return stats[0] || {};
        } catch (error) {
            console.error('[SOCKET] Error getting guild stats:', error);
            return {};
        }
    }

    async getGuildMembers(guildId) {
        try {
            const members = await db.query(
                `SELECT userId, level, exp FROM user_levels WHERE guildId = ? ORDER BY exp DESC LIMIT 10`,
                [guildId],
            );
            return members || [];
        } catch (error) {
            console.error('[SOCKET] Error getting guild members:', error);
            return [];
        }
    }

    async getGuildConfig(guildId) {
        try {
            const config = await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [guildId]);
            return config || null;
        } catch (error) {
            console.error('[SOCKET] Error getting guild config:', error);
            return null;
        }
    }

    async getAdminStats() {
        try {
            const shardStats = await this.getCachedShardStats();
            const stats = {
                totalGuilds: shardStats.guildCount,
                totalMembers: shardStats.totalMembers,
                onlineUsers: this.connectedUsers.size,
                uptime: shardStats.uptime,
                ping: shardStats.averagePing,
                shards: {
                    total: shardStats.shardCount,
                    active: shardStats.shardIds,
                },
                timestamp: new Date().toISOString(),
            };
            return stats;
        } catch (error) {
            console.error('[SOCKET] Error getting admin stats:', error);
            return {};
        }
    }

    async getGlobalStats() {
        try {
            const shardStats = await this.getCachedShardStats();
            const stats = {
                totalGuilds: shardStats.guildCount,
                totalMembers: shardStats.totalMembers,
                averagePing: shardStats.averagePing,
                uptime: Math.floor(shardStats.uptime / 1000),
                shards: {
                    total: shardStats.shardCount,
                    active: shardStats.shardIds,
                },
                status: 'online',
                timestamp: new Date().toISOString(),
            };
            return stats;
        } catch (error) {
            console.error('[SOCKET] Error getting global stats:', error);
            return {};
        }
    }

    async handleSettingsUpdate(socket, data) {
        try {
            const { guildId, setting, value } = data;

            if (!guildId || !setting || value === undefined) {
                socket.emit('error', { message: 'Invalid settings update' });
                return;
            }

            await db
                .query(
                    'INSERT INTO guild_settings_log (guildId, setting, oldValue, newValue, timestamp) VALUES (?, ?, ?, ?, NOW())',
                    [guildId, setting, null, JSON.stringify(value)],
                )
                .catch(() => {});

            this.broadcastToGuild(guildId, 'settings:changed', {
                setting,
                value,
                timestamp: new Date().toISOString(),
            });

            socket.emit('settings:update:success', { setting });
        } catch (error) {
            console.error('[SOCKET] Error handling settings update:', error);
            socket.emit('error', { message: error.message });
        }
    }

    startPeriodicBroadcasts() {
        if (this.broadcastInterval) return;

        this.broadcastInterval = setInterval(async () => {
            const adminStats = await this.getAdminStats();
            this.broadcastToAdmins('admin:stats:update', adminStats);

            const globalStats = await this.getGlobalStats();
            this.broadcastToPublic('stats:global:update', globalStats);
        }, 5000);

        this.bot.logger?.debug?.('[SOCKET] Periodic broadcasts started');
    }

    stopPeriodicBroadcasts() {
        if (this.broadcastInterval) {
            clearInterval(this.broadcastInterval);
            this.broadcastInterval = null;
            this.bot.logger?.debug?.('[SOCKET] Periodic broadcasts stopped');
        }
    }

    broadcastToTicket(ticketId, event, data) {
        this.io.of('/support').to(`ticket:${ticketId}`).emit(event, data);
    }

    broadcastNewMessage(ticketId, message) {
        this.broadcastToTicket(ticketId, 'ticket:message:new', {
            message,
            timestamp: new Date().toISOString(),
        });
    }

    broadcastTicketUpdate(ticketId, updates) {
        this.broadcastToTicket(ticketId, 'ticket:updated', {
            updates,
            timestamp: new Date().toISOString(),
        });
    }

    shutdown() {
        this.stopPeriodicBroadcasts();
        this.connectedUsers.clear();
        this.guildRooms.clear();
        this.ticketRooms.clear();
        this.ticketTyping.clear();
        this.ticketPresence.clear();
    }
}

module.exports = RealtimeService;

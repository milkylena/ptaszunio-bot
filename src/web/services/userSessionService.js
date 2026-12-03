const instance = require('../../../config/instance');

const { EmbedBuilder } = require('discord.js');
const db = require('../../../utils/mysql');

class UserSessionService {
    constructor(bot) {
        this.bot = bot;
        this.activeSessions = new Map();
        this.createdSessions = new Set();
        this.pageViewsMemory = new Map();
        this.pageStatsAggregator = new Map();
        this.hoursummary = {
            logins: [],
            logouts: [],
            topPages: {},
            totalViews: 0,
            hour: null,
        };
        this.notificationChannelId = process.env.WEB_ACTIVITY_LOG_CHANNEL_ID || '';
        this.notificationCooldown = new Map();
        this.pageViewCooldownMs = 5000;
        this.loginLogoutCooldownMs = 30000;
        this.aggregationInterval = 3600000;
        this.statsCleanupInterval = 86400000;
        this.hourlySummaryInterval = 3600000;
        this.runningJobs = new Set();

        this.startAggregation();
    }

    async createSession(user, sessionId, req) {
        if (!user || !user.id) return null;

        if (this.createdSessions.has(sessionId)) {
            return this.activeSessions.get(user.id) || null;
        }

        const ipAddress = this.extractIP(req);
        const userAgent = req.get('user-agent') || 'Unknown';

        try {
            const query = `
                INSERT INTO web_user_sessions 
                (user_id, session_id, username, avatar_url, ip_address, user_agent)
                VALUES (?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                avatar_url = VALUES(avatar_url), ip_address = VALUES(ip_address)
            `;

            const avatarUrl = user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png` : null;

            await db.query(query, [user.id, sessionId, user.username, avatarUrl, ipAddress, userAgent]);

            this.createdSessions.add(sessionId);

            const sessionData = {
                userId: user.id,
                sessionId,
                username: user.username,
                avatarUrl,
                currentPage: '/',
                loginTime: new Date(),
                lastPageChange: new Date(),
                ipAddress,
            };

            this.activeSessions.set(user.id, sessionData);

            this.pageViewsMemory.set(user.id, {
                page: '/',
                lastUpdate: new Date(),
                startTime: new Date(),
            });

            this.hoursummary.logins.push({
                userId: user.id,
                username: user.username,
                avatar: user.avatar,
                timestamp: new Date(),
                ip: ipAddress,
            });

            return sessionData;
        } catch (error) {
            console.error('[USER_SESSION] Error creating session:', error.message);
            return null;
        }
    }

    async updateCurrentPage(userId, pagePath, pageTitle) {
        if (!userId) return;

        try {
            if (this.activeSessions.has(userId)) {
                const session = this.activeSessions.get(userId);
                session.currentPage = pagePath;
                session.lastPageChange = new Date();
            }

            if (this.pageViewsMemory.has(userId)) {
                const oldView = this.pageViewsMemory.get(userId);

                this.accumulatePageStats(userId, oldView.page, oldView.lastUpdate);
            }

            this.pageViewsMemory.set(userId, {
                page: pagePath,
                title: pageTitle,
                lastUpdate: new Date(),
                startTime: new Date(),
            });

            this.hoursummary.topPages[pagePath] = (this.hoursummary.topPages[pagePath] || 0) + 1;
            this.hoursummary.totalViews += 1;

        } catch (error) {
            console.error('[USER_SESSION] Error updating page:', error.message);
        }
    }

    accumulatePageStats(userId, pagePath, lastUpdate) {
        const now = new Date();
        const duration = Math.floor((now - lastUpdate) / 1000);
        const dateKey = now.toISOString().split('T')[0];
        const hour = now.getHours();
        const key = `${userId}:${pagePath}:${dateKey}:${hour}`;

        if (!this.pageStatsAggregator.has(key)) {
            this.pageStatsAggregator.set(key, {
                userId,
                page: pagePath,
                date: dateKey,
                hour,
                viewCount: 0,
                totalTime: 0,
            });
        }

        const stats = this.pageStatsAggregator.get(key);
        stats.viewCount += 1;
        stats.totalTime += duration;
    }

    async endSession(userId) {
        if (!userId) return;

        try {
            const session = this.activeSessions.get(userId);
            const loginTime = session?.loginTime || new Date();
            const duration = Math.floor((new Date() - loginTime) / 1000);

            await db.query(
                `UPDATE web_user_sessions 
                 SET logout_timestamp = NOW(), session_duration_seconds = ?
                 WHERE user_id = ? AND logout_timestamp IS NULL 
                 ORDER BY login_timestamp DESC LIMIT 1`,
                [duration, userId],
            );

            if (this.pageViewsMemory.has(userId)) {
                const pageView = this.pageViewsMemory.get(userId);
                this.accumulatePageStats(userId, pageView.page, pageView.lastUpdate);
                this.pageViewsMemory.delete(userId);
            }

            this.activeSessions.delete(userId);

            this.hoursummary.logouts.push({
                userId,
                timestamp: new Date(),
                duration,
            });

        } catch (error) {
            console.error('[USER_SESSION] Error ending session:', error.message);
        }
    }

    async getActiveSessions() {
        const sessions = Array.from(this.activeSessions.values()).map((session) => ({
            user_id: session.userId,
            username: session.username,
            avatar_url: session.avatarUrl,
            current_page: session.currentPage,
            login_timestamp: session.loginTime,
            last_activity_timestamp: session.lastPageChange,
            inactive_minutes: Math.floor((new Date() - session.lastPageChange) / 60000),
        }));

        return sessions;
    }

    async notifyLogin(user, ipAddress) {
    }

    async notifyLogout(userId) {
    }

    async notifyPageView(userId, pagePath, pageTitle) {
    }

    shouldNotify(action, userId) {
        const key = `${userId}:${action}`;
        const now = Date.now();
        const lastNotify = this.notificationCooldown.get(key);

        const cooldown = action === 'pageview' ? this.pageViewCooldownMs : this.loginLogoutCooldownMs;

        if (lastNotify && now - lastNotify < cooldown) {
            return false;
        }

        this.notificationCooldown.set(key, now);
        return true;
    }

    extractIP(req) {
        return (
            req.headers['x-forwarded-for']?.split(',')[0].trim() ||
            req.headers['x-real-ip'] ||
            req.connection?.remoteAddress ||
            req.socket?.remoteAddress ||
            'Unknown'
        );
    }

    startAggregation() {
        const runJob = async (name, fn) => {
            if (this.runningJobs.has(name)) {
                console.warn(`[USER_SESSION] Job ${name} nadal trwa, pomijam nakladajace sie wykonanie`);
                return;
            }

            this.runningJobs.add(name);
            try {
                await fn();
            } finally {
                this.runningJobs.delete(name);
            }
        };

        const flushTimer = setInterval(() => {
            runJob('flushAggregatedStats', () => this.flushAggregatedStats()).catch((err) => {
                console.error('[USER_SESSION] Error flushing stats:', err.message);
            });
        }, this.aggregationInterval);
        flushTimer.unref?.();
        this.bot.activeIntervals?.add?.(flushTimer);

        const hourlyTimer = setInterval(() => {
            runJob('sendHourlySummaryNotification', () => this.sendHourlySummaryNotification()).catch((err) => {
                console.error('[USER_SESSION] Error sending hourly summary:', err.message);
            });
        }, this.hourlySummaryInterval);
        hourlyTimer.unref?.();
        this.bot.activeIntervals?.add?.(hourlyTimer);

        const cleanupTimer = setInterval(() => {
            runJob('cleanupOldStats', () => this.cleanupOldStats()).catch((err) => {
                console.error('[USER_SESSION] Error cleaning old stats:', err.message);
            });
        }, this.statsCleanupInterval);
        cleanupTimer.unref?.();
        this.bot.activeIntervals?.add?.(cleanupTimer);

        this.bot.logger?.debug?.('[USER_SESSION] Aggregation started (1 hour interval)');
    }

    async flushAggregatedStats() {
        if (this.pageStatsAggregator.size === 0) {
            return;
        }

        try {
            const stats = Array.from(this.pageStatsAggregator.values());
            console.log(`[USER_SESSION] Flushing ${stats.length} aggregated page stats to database...`);

            for (const stat of stats) {
                await db.query(
                    `INSERT INTO web_user_page_stats 
                     (user_id, page_path, page_title, view_count, total_time_seconds, date, hour)
                     VALUES (?, ?, ?, ?, ?, ?, ?)
                     ON DUPLICATE KEY UPDATE 
                     view_count = view_count + VALUES(view_count),
                     total_time_seconds = total_time_seconds + VALUES(total_time_seconds)`,
                    [
                        stat.userId,
                        stat.page,
                        '',
                        stat.viewCount,
                        stat.totalTime,
                        stat.date,
                        stat.hour,
                    ],
                );
            }

            this.pageStatsAggregator.clear();
            console.log('[USER_SESSION] Aggregated stats flushed successfully');
        } catch (error) {
            console.error('[USER_SESSION] Error flushing aggregated stats:', error.message);
        }
    }

    async cleanupOldStats() {
        try {
            const ninetyDaysAgo = new Date();
            ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90);
            const dateStr = ninetyDaysAgo.toISOString().split('T')[0];

            await db.query(`DELETE FROM web_user_page_stats WHERE date < ?`, [dateStr]);

            console.log('[USER_SESSION] Old page stats cleaned up');
        } catch (error) {
            console.error('[USER_SESSION] Error cleaning old stats:', error.message);
        }
    }

    async sendHourlySummaryNotification() {
        try {
            const channel = await this.bot.channels.fetch(this.notificationChannelId).catch(() => null);
            if (!channel) return;

            const summary = this.hoursummary;
            const topPages = Object.entries(summary.topPages)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5);

            if (summary.logins.length === 0 && summary.logouts.length === 0 && summary.totalViews === 0) {
                return;
            }

            const now = new Date();
            const hourStr = `${now.getHours().toString().padStart(2, '0')}:00`;

            let topPagesText = topPages.length
                ? topPages.map(([page, count]) => `📄 \`${page}\` • ${count}x`).join('\n')
                : '• Brak wyświetleń';

            const embed = new EmbedBuilder()
                .setTitle(`📊 Podsumowanie aktywności (${hourStr})`)
                .setColor(0x8b5cf6)
                .setDescription(`Godzina: ${now.toLocaleString('pl-PL')}`)
                .addFields(
                    {
                        name: '👥 Logowania',
                        value:
                            summary.logins.length > 0
                                ? summary.logins
                                      .map((l) => `• ${l.username}`)
                                      .join('\n')
                                      .substring(0, 1024)
                                : '• Brak',
                        inline: true,
                    },
                    {
                        name: '👋 Wylogowania',
                        value: summary.logouts.length > 0 ? `• ${summary.logouts.length} użytkowników` : '• Brak',
                        inline: true,
                    },
                    {
                        name: '📄 TOP strony',
                        value: topPagesText,
                        inline: false,
                    },
                    {
                        name: '📈 Statystyki',
                        value: `• Łącznie views: **${summary.totalViews}**\n• Online teraz: **${this.getActiveSessions().length}**`,
                        inline: false,
                    },
                )
                .setFooter({ text: 'Podsumowanie co godzinę' })
                .setTimestamp();

            await channel.send({ embeds: [embed] }).catch(() => {});

            this.hoursummary = {
                logins: [],
                logouts: [],
                topPages: {},
                totalViews: 0,
                hour: new Date().getHours(),
            };

            console.log('[USER_SESSION] Hourly summary sent');
        } catch (error) {
            console.error('[USER_SESSION] Error sending hourly summary:', error.message);
        }
    }

    async getOnlineUsersSummary() {
        const sessions = await this.getActiveSessions();
        const groupedByPage = {};

        for (const session of sessions) {
            const page = session.current_page || '/';
            if (!groupedByPage[page]) {
                groupedByPage[page] = [];
            }
            groupedByPage[page].push(session);
        }

        return {
            totalOnline: sessions.length,
            byPage: groupedByPage,
            sessions,
        };
    }

    getHourlySummary() {
        const sessions = this.getActiveSessions();
        const currentHour = new Date().toISOString().slice(0, 13) + ':00:00';

        const topPages = {};
        let totalViewCount = 0;

        for (const [key, stats] of this.pageStatsAggregator.entries()) {
            const now = new Date();
            const hour = now.getHours();
            if (stats.hour === hour) {
                topPages[stats.page] = (topPages[stats.page] || 0) + stats.viewCount;
                totalViewCount += stats.viewCount;
            }
        }

        const topPagesList = Object.entries(topPages)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([page, count]) => ({ page, count }));

        return {
            currentOnline: sessions.length,
            currentHour,
            topPages: topPagesList,
            totalPageViews: totalViewCount,
        };
    }

    async getUserPageStats(userId, days = 7) {
        try {
            const daysAgo = new Date();
            daysAgo.setDate(daysAgo.getDate() - days);
            const dateStr = daysAgo.toISOString().split('T')[0];

            const [results] = await db.query(
                `SELECT page_path, page_title, SUM(view_count) as views, 
                        SUM(total_time_seconds) as total_time, date, hour
                 FROM web_user_page_stats
                 WHERE user_id = ? AND date >= ?
                 GROUP BY page_path, date, hour
                 ORDER BY date DESC, hour DESC`,
                [userId, dateStr],
            );

            return results || [];
        } catch (error) {
            console.error('[USER_SESSION] Error fetching user stats:', error.message);
            return [];
        }
    }
}

module.exports = UserSessionService;

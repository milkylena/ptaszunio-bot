const cron = require('node-cron');
const { ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MediaGalleryBuilder } = require('discord.js');
const { buildCompV2Components, CompV2SyntaxError } = require('../utils/compv2syntax');
const db = require('../utils/mysql');
const { getWarsawDateString, getWarsawDayBounds } = require('../utils/time');

class LeaderboardHandler {
    constructor(bot) {
        this.bot = bot;
        this.cronJob = null;
        this.init();
    }

    init() {
        this.cronJob = cron.schedule(
            '00 00 * * *',
            () => {
                this.sendDailyLeaderboards();
            },
            {
                scheduled: false,
                timezone: 'Europe/Warsaw',
            },
        );

        this.cronJob.start();
        this.bot.logger.debug('[LEADERBOARD] System codziennych topek uruchomiony (00:00 kazdego dnia, czas polski)');
        this.premiumGuildsCache = new Map();
        this.cacheMaxAge = 5 * 60 * 1000;
    }

    async getPremiumGuilds(guildIds = []) {
        const now = Date.now();
        const cacheKey = 'all_premium';

        if (this.premiumGuildsCache.has(cacheKey)) {
            const cached = this.premiumGuildsCache.get(cacheKey);
            if (now - cached.timestamp < this.cacheMaxAge) {
                return cached.guilds;
            }
        }

        const premiumGuilds = await db
            .prepare('SELECT guildId FROM premium WHERE (expiresAt IS NULL OR expiresAt > ?)')
            .all(Date.now());
        const premiumSet = new Set(premiumGuilds.map((g) => g.guildId));

        this.premiumGuildsCache.set(cacheKey, { timestamp: now, guilds: premiumSet });
        return premiumSet;
    }

    async sendDailyLeaderboards() {
        const yesterday = this.getYesterdayDateWarsaw();
        const today = this.getTodayDateWarsaw();

        this.bot.logger.info(`[LEADERBOARD] Rozpoczynanie wysyłania topek za ${yesterday} (dziś: ${today})`);

        try {
            await this.getPremiumGuilds();

            const guildsWithMessageLeaderboard = await db
                .prepare('SELECT * FROM leaderboard_settings WHERE enabled = 1 AND channel_id IS NOT NULL')
                .all();

            const guildsWithVoiceLeaderboard = await db
                .prepare('SELECT * FROM voice_leaderboard_settings WHERE enabled = 1 AND channel_id IS NOT NULL')
                .all();

            let successCount = 0;
            let errorCount = 0;

            for (const guildSettings of guildsWithMessageLeaderboard) {
                try {
                    const success = await this.sendGuildMessageLeaderboard(guildSettings, yesterday);
                    if (success) {
                        successCount++;
                        await this.awardPeriodRoles(guildSettings.guildId, yesterday, 'message');
                    } else {
                        errorCount++;
                    }
                } catch (error) {
                    errorCount++;
                    this.bot.logger.error(
                        `[LEADERBOARD] Błąd wysyłania topki wiadomości dla gildii ${guildSettings.guildId}:`,
                        error,
                    );
                }
            }

            for (const guildSettings of guildsWithVoiceLeaderboard) {
                try {
                    const success = await this.sendGuildVoiceLeaderboard(guildSettings, yesterday);
                    if (success) {
                        successCount++;
                        await this.awardPeriodRoles(guildSettings.guildId, yesterday, 'voice');
                    } else {
                        errorCount++;
                    }
                } catch (error) {
                    errorCount++;
                    this.bot.logger.error(
                        `[LEADERBOARD] Błąd wysyłania topki głosowej dla gildii ${guildSettings.guildId}:`,
                        error,
                    );
                }
            }

            this.bot.logger.info(
                `[LEADERBOARD] Zakończono wysyłanie topek: ${successCount} sukces, ${errorCount} błędów`,
            );
        } catch (error) {
            this.bot.logger.error('[LEADERBOARD] Krytyczny błąd podczas wysyłania codziennych topek:', error);
        }
    }

    async sendGuildMessageLeaderboard(guildSettings, date) {
        const guild = this.bot.guilds.cache.get(guildSettings.guildId);
        if (!guild) {
            this.bot.logger.warn(`[LEADERBOARD] Nie znaleziono gildii ${guildSettings.guildId}`);
            return false;
        }

        const channel = guild.channels.cache.get(guildSettings.channel_id);
        if (!channel) {
            this.bot.logger.warn(
                `[LEADERBOARD] Nie znaleziono kanału ${guildSettings.channel_id} w gildii ${guild.name}`,
            );
            return false;
        }

        const allStats = await db
            .prepare(
                `
            SELECT userId, message_count
            FROM user_message_stats 
            WHERE guildId = ? AND date = ?
            ORDER BY message_count DESC
        `,
            )
            .all(guildSettings.guildId, date);

        if (allStats.length === 0) {
            this.bot.logger.debug(`[LEADERBOARD] Brak statystyk za ${date} dla gildii ${guild.name}`);
            return false;
        }

        const totalMessages = allStats.reduce((sum, s) => sum + (s.message_count || 0), 0);

        const stats = allStats.slice(0, 10);

        let leaderboardText = '';
        const medals = ['🥇', '🥈', '🥉'];

        for (let i = 0; i < stats.length; i++) {
            const stat = stats[i];
            const medal = i < 3 ? medals[i] : `${i + 1}.`;
            const user = await this.bot.users.fetch(stat.userId).catch(() => ({ tag: 'Nieznany użytkownik' }));
            leaderboardText += `${medal} **${user.tag}** - ${stat.message_count} wiadomości\n`;
        }

        let messageTemplate =
            guildSettings.message_template ||
            `::container<#2b2d31> [
# 📊 Topka Dnia - {{date}}

**{{server}}** - Łączne wiadomości wczoraj: **{{total_messages}}**

{{leaderboard}}

::separator<true, large>

Gratulacje zwycięzcom! 🎉
Dzięki za aktywność na serwerze!
]`;

        let components;
        try {
            components = buildCompV2Components(messageTemplate, [
                { from: /{{date}}/gi, to: this.formatDatePolish(date), in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{server}}/gi, to: guild.name, in: ['mediaDescriptions', 'textDisplays'] },
                {
                    from: /{{server\\.id}}/gi,
                    to: guild.id,
                    in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                },
                { from: /{{server\\.icon}}/gi, to: guild.iconURL({ size: 1024 }), in: 'url' },
                {
                    from: /{{total_messages}}/gi,
                    to: totalMessages.toString(),
                    in: ['mediaDescriptions', 'textDisplays'],
                },
                { from: /{{leaderboard}}/gi, to: leaderboardText, in: 'textDisplays' },
                { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>`, in: 'textDisplays' },
            ]);
        } catch (e) {
            if (e instanceof CompV2SyntaxError) {
                this.bot.logger.error(
                    `[LEADERBOARD] Błąd składni CompV2 dla gildii ${guild.name}: linia ${e.line}: ${e.rawMessage}`,
                );
                components = [
                    new ContainerBuilder()
                        .setAccentColor(0x2b2d31)
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `# 📊 Topka Dnia - ${this.formatDatePolish(date)}\n\n**${guild.name}** - Łączne wiadomości wczoraj: **${totalMessages}**\n\n${leaderboardText}\n\nGratulacje zwycięzcom! 🎉\nDzięki za aktywność na serwerze!`,
                            ),
                        ),
                ];
            } else {
                throw e;
            }
        }

        const guildHasPremium = this.premiumGuildsCache.get('all_premium')?.guilds?.has(guildSettings.guildId) || false;
        if (this.bot.config.embedImage && !guildHasPremium) {
            const gallery = new MediaGalleryBuilder().addItems((item) => item.setURL(this.bot.config.embedImage));
            if (components.at(-1) instanceof ContainerBuilder) {
                components.at(-1).addMediaGalleryComponents(gallery);
            } else {
                components.push(gallery);
            }
        }

        const sentMessage = await channel.send({
            flags: ['IsComponentsV2'],
            components: components,
        });

        const leaderboardData = {
            date: date,
            stats: stats,
            totalMessages: totalMessages,
        };

        await db
            .prepare(
                `
            INSERT INTO daily_leaderboards 
            (guildId, date, leaderboard_data, total_messages, message_id, created_at)
            VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON DUPLICATE KEY UPDATE
                leaderboard_data = VALUES(leaderboard_data),
                total_messages = VALUES(total_messages),
                message_id = VALUES(message_id),
                created_at = CURRENT_TIMESTAMP
        `,
            )
            .run(guild.id, date, JSON.stringify(leaderboardData), totalMessages, sentMessage.id);

        this.bot.logger.info(
            `[LEADERBOARD] Wysłano topkę wiadomości dla gildii ${guild.name} (${stats.length} użytkowników, ${totalMessages} wiadomości)`,
        );
        return true;
    }

    async sendGuildVoiceLeaderboard(guildSettings, date) {
        const guild = this.bot.guilds.cache.get(guildSettings.guildId);
        if (!guild) {
            this.bot.logger.warn(`[LEADERBOARD] Nie znaleziono gildii ${guildSettings.guildId}`);
            return false;
        }

        const channel = guild.channels.cache.get(guildSettings.channel_id);
        if (!channel) {
            this.bot.logger.warn(
                `[LEADERBOARD] Nie znaleziono kanału głosowego ${guildSettings.channel_id} w gildii ${guild.name}`,
            );
            return false;
        }

        const baseRows = await db
            .prepare(
                `
            SELECT userId, voice_minutes
            FROM user_voice_stats
            WHERE guildId = ? AND date = ?
        `,
            )
            .all(guildSettings.guildId, date);

        const { start, end } = getWarsawDayBounds(date);
        const endExclusive = new Date(end.getTime() - 1);

        const sessions = await db
            .prepare(
                `
            SELECT userId, joinTime, leaveTime
            FROM voice_sessions
            WHERE guildId = ? AND leaveTime IS NULL AND joinTime <= ?
        `,
            )
            .all(guildSettings.guildId, endExclusive);

        const extraMap = new Map();
        for (const s of sessions) {
            const join = new Date(s.joinTime);
            const leave = s.leaveTime ? new Date(s.leaveTime) : new Date();
            const ovStart = join > start ? join : start;
            const ovEnd = leave < end ? leave : end;
            const seconds = Math.floor((ovEnd - ovStart) / 1000);
            if (seconds > 0) {
                const mins = Math.floor(seconds / 60);
                if (mins > 0) {
                    extraMap.set(s.userId, (extraMap.get(s.userId) || 0) + mins);
                }
            }
        }

        const combined = new Map();
        for (const r of baseRows) combined.set(r.userId, r.voice_minutes || 0);
        for (const [uid, m] of extraMap) combined.set(uid, (combined.get(uid) || 0) + m);

        const statsArr = Array.from(combined.entries()).map(([userId, voice_minutes]) => ({ userId, voice_minutes }));
        statsArr.sort((a, b) => b.voice_minutes - a.voice_minutes);
        const stats = statsArr.slice(0, 10);

        const totalMinutes = Array.from(combined.values()).reduce((sum, mins) => sum + mins, 0);

        if (stats.length === 0) {
            this.bot.logger.debug(`[LEADERBOARD] Brak statystyk głosowych za ${date} dla gildii ${guild.name}`);
            return false;
        }

        let leaderboardText = '';
        const medals = ['🥇', '🥈', '🥉'];

        for (let i = 0; i < stats.length; i++) {
            const stat = stats[i];
            const medal = i < 3 ? medals[i] : `${i + 1}.`;
            const user = await this.bot.users.fetch(stat.userId).catch(() => ({ tag: 'Nieznany użytkownik' }));
            const hours = Math.floor(stat.voice_minutes / 60);
            const minutes = stat.voice_minutes % 60;
            const timeStr = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
            leaderboardText += `${medal} **${user.tag}** - ${timeStr}\n`;
        }

        let messageTemplate =
            guildSettings.message_template ||
            `::container<#2b2d31> [
# 🎤 Topka Głosowa Dnia - {{date}}

**{{server}}** - Łączny czas głosowy wczoraj: **{{total_time}}**

{{leaderboard}}

::separator<true, large>

Gratulacje zwycięzcom! 🎉
Dzięki za aktywność głosową na serwerze!
]`;

        let components;
        try {
            components = buildCompV2Components(messageTemplate, [
                { from: /{{date}}/gi, to: this.formatDatePolish(date), in: ['mediaDescriptions', 'textDisplays'] },
                { from: /{{server}}/gi, to: guild.name, in: ['mediaDescriptions', 'textDisplays'] },
                {
                    from: /{{server\\.id}}/gi,
                    to: guild.id,
                    in: ['mediaDescriptions', 'textDisplays', 'url', 'buttonLabels'],
                },
                { from: /{{server\\.icon}}/gi, to: guild.iconURL({ size: 1024 }), in: 'url' },
                {
                    from: /{{total_time}}/gi,
                    to: this.formatVoiceTime(totalMinutes),
                    in: ['mediaDescriptions', 'textDisplays'],
                },
                { from: /{{leaderboard}}/gi, to: leaderboardText, in: 'textDisplays' },
                { from: /{{timestamp}}/gi, to: `<t:${Math.floor(Date.now() / 1000)}:R>`, in: 'textDisplays' },
            ]);
        } catch (e) {
            if (e instanceof CompV2SyntaxError) {
                this.bot.logger.error(
                    `[LEADERBOARD] Błąd składni CompV2 dla gildii ${guild.name}: linia ${e.line}: ${e.rawMessage}`,
                );
                components = [
                    new ContainerBuilder()
                        .setAccentColor(0x2b2d31)
                        .addTextDisplayComponents(
                            new TextDisplayBuilder().setContent(
                                `# 🎤 Topka Głosowa Dnia - ${this.formatDatePolish(date)}\n\n**${guild.name}** - Łączny czas głosowy wczoraj: **${this.formatVoiceTime(totalMinutes)}**\n\n${leaderboardText}\n\nGratulacje zwycięzcom! 🎉\nDzięki za aktywność głosową na serwerze!`,
                            ),
                        ),
                ];
            } else {
                throw e;
            }
        }

        const guildHasPremium = this.premiumGuildsCache.get('all_premium')?.guilds?.has(guildSettings.guildId) || false;
        if (this.bot.config.embedImage && !guildHasPremium) {
            const gallery = new MediaGalleryBuilder().addItems((item) => item.setURL(this.bot.config.embedImage));
            if (components.at(-1) instanceof ContainerBuilder) {
                components.at(-1).addMediaGalleryComponents(gallery);
            } else {
                components.push(gallery);
            }
        }

        const sentMessage = await channel.send({
            flags: ['IsComponentsV2'],
            components: components,
        });

        const leaderboardData = {
            date: date,
            stats: stats,
            totalMinutes: totalMinutes,
        };

        await db
            .prepare(
                `
            INSERT INTO daily_leaderboards
            (guildId, date, leaderboard_data, total_messages, message_id, created_at)
            VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
            ON DUPLICATE KEY UPDATE
                leaderboard_data = VALUES(leaderboard_data),
                total_messages = VALUES(total_messages),
                message_id = VALUES(message_id),
                created_at = CURRENT_TIMESTAMP
        `,
            )
            .run(
                guild.id,
                date + '_voice',
                JSON.stringify(leaderboardData),
                totalMinutes,
                sentMessage.id,
            );

        this.bot.logger.info(
            `[LEADERBOARD] Wysłano topkę głosową dla gildii ${guild.name} (${stats.length} użytkowników, ${totalMinutes} minut)`,
        );
        return true;
    }

    async awardPeriodRoles(guildId, date, type = 'message') {
        const guild = this.bot.guilds.cache.get(guildId);
        if (!guild) return;

        let settings;
        if (type === 'voice') {
            settings = await db.prepare('SELECT * FROM voice_leaderboard_settings WHERE guildId = ?').get(guildId);
        } else {
            settings = await db.prepare('SELECT * FROM leaderboard_settings WHERE guildId = ?').get(guildId);
        }
        if (!settings) return;

        try {
            if (settings.daily_role_id) {
                await this.awardDailyRole(guild, settings.daily_role_id, date, type, 1);
            }
            if (settings.daily_2nd_role_id) {
                await this.awardDailyRole(guild, settings.daily_2nd_role_id, date, type, 2);
            }
            if (settings.daily_3rd_role_id) {
                await this.awardDailyRole(guild, settings.daily_3rd_role_id, date, type, 3);
            }

            const dateObj = new Date(date + 'T00:00:00+01:00');
            if (dateObj.getDay() === 0) {
                if (settings.weekly_role_id) {
                    await this.awardWeeklyRole(guild, settings.weekly_role_id, date, type, 1);
                }
                if (settings.weekly_2nd_role_id) {
                    await this.awardWeeklyRole(guild, settings.weekly_2nd_role_id, date, type, 2);
                }
                if (settings.weekly_3rd_role_id) {
                    await this.awardWeeklyRole(guild, settings.weekly_3rd_role_id, date, type, 3);
                }
            }

            const tomorrow = new Date(dateObj);
            tomorrow.setDate(tomorrow.getDate() + 1);
            if (tomorrow.getDate() === 1) {
                if (settings.monthly_role_id) {
                    await this.awardMonthlyRole(guild, settings.monthly_role_id, date, type, 1);
                }
                if (settings.monthly_2nd_role_id) {
                    await this.awardMonthlyRole(guild, settings.monthly_2nd_role_id, date, type, 2);
                }
                if (settings.monthly_3rd_role_id) {
                    await this.awardMonthlyRole(guild, settings.monthly_3rd_role_id, date, type, 3);
                }
            }

            if (tomorrow.getMonth() === 0 && tomorrow.getDate() === 1) {
                if (settings.yearly_role_id) {
                    await this.awardYearlyRole(guild, settings.yearly_role_id, date, type, 1);
                }
                if (settings.yearly_2nd_role_id) {
                    await this.awardYearlyRole(guild, settings.yearly_2nd_role_id, date, type, 2);
                }
                if (settings.yearly_3rd_role_id) {
                    await this.awardYearlyRole(guild, settings.yearly_3rd_role_id, date, type, 3);
                }
            }
        } catch (error) {
            this.bot.logger.error(`[LEADERBOARD] Błąd przyznawania ról ${type} dla gildii ${guild.name}:`, error);
        }
    }

    async awardDailyRole(guild, roleId, date, type, position = 1) {
        const table = type === 'voice' ? 'user_voice_stats' : 'user_message_stats';
        const column = type === 'voice' ? 'voice_minutes' : 'message_count';

        const winner = await db
            .prepare(
                `
            SELECT userId, ${column}
            FROM ${table}
            WHERE guildId = ? AND date = ?
            ORDER BY ${column} DESC
            LIMIT 1 OFFSET ${position - 1}
        `,
            )
            .get(guild.id, date);

        if (!winner) return;

        const period = date;
        await this.awardRoleToUser(guild, roleId, winner.userId, `daily_${position}`, period, winner[column], type);
    }

    async awardWeeklyRole(guild, roleId, endDate, type, position = 1) {
        const endDateObj = new Date(endDate + 'T00:00:00+01:00');
        const startDateObj = new Date(endDateObj);
        startDateObj.setDate(startDateObj.getDate() - 6);

        const startDate = startDateObj.toISOString().split('T')[0];
        const table = type === 'voice' ? 'user_voice_stats' : 'user_message_stats';
        const column = type === 'voice' ? 'voice_minutes' : 'message_count';
        const sumColumn = type === 'voice' ? 'total_minutes' : 'total_messages';

        const winner = await db
            .prepare(
                `
            SELECT userId, SUM(${column}) as ${sumColumn}
            FROM ${table}
            WHERE guildId = ? AND date BETWEEN ? AND ?
            GROUP BY userId
            ORDER BY ${sumColumn} DESC
            LIMIT 1 OFFSET ${position - 1}
        `,
            )
            .get(guild.id, startDate, endDate);

        if (!winner) return;

        const weekPeriod = `${new Date(endDate).getFullYear()}-W${this.getWeekNumber(new Date(endDate))}`;
        await this.awardRoleToUser(
            guild,
            roleId,
            winner.userId,
            `weekly_${position}`,
            weekPeriod,
            winner[sumColumn],
            type,
        );
    }

    async awardMonthlyRole(guild, roleId, endDate, type, position = 1) {
        const endDateObj = new Date(endDate + 'T00:00:00+01:00');
        const year = endDateObj.getFullYear();
        const month = endDateObj.getMonth() + 1;

        const startDate = `${year}-${month.toString().padStart(2, '0')}-01`;
        const table = type === 'voice' ? 'user_voice_stats' : 'user_message_stats';
        const column = type === 'voice' ? 'voice_minutes' : 'message_count';
        const sumColumn = type === 'voice' ? 'total_minutes' : 'total_messages';

        const winner = await db
            .prepare(
                `
            SELECT userId, SUM(${column}) as ${sumColumn}
            FROM ${table}
            WHERE guildId = ? AND date BETWEEN ? AND ?
            GROUP BY userId
            ORDER BY ${sumColumn} DESC
            LIMIT 1 OFFSET ${position - 1}
        `,
            )
            .get(guild.id, startDate, endDate);

        if (!winner) return;

        const monthPeriod = `${year}-${month.toString().padStart(2, '0')}`;
        await this.awardRoleToUser(
            guild,
            roleId,
            winner.userId,
            `monthly_${position}`,
            monthPeriod,
            winner[sumColumn],
            type,
        );
    }

    async awardYearlyRole(guild, roleId, endDate, type, position = 1) {
        const year = new Date(endDate + 'T00:00:00+01:00').getFullYear();
        const startDate = `${year}-01-01`;
        const table = type === 'voice' ? 'user_voice_stats' : 'user_message_stats';
        const column = type === 'voice' ? 'voice_minutes' : 'message_count';
        const sumColumn = type === 'voice' ? 'total_minutes' : 'total_messages';

        const winner = await db
            .prepare(
                `
            SELECT userId, SUM(${column}) as ${sumColumn}
            FROM ${table}
            WHERE guildId = ? AND date BETWEEN ? AND ?
            GROUP BY userId
            ORDER BY ${sumColumn} DESC
            LIMIT 1 OFFSET ${position - 1}
        `,
            )
            .get(guild.id, startDate, endDate);

        if (!winner) return;

        await this.awardRoleToUser(
            guild,
            roleId,
            winner.userId,
            `yearly_${position}`,
            year.toString(),
            winner[sumColumn],
            type,
        );
    }

    async awardRoleToUser(guild, roleId, userId, roleType, period, value, type = 'message') {
        try {
            const role = guild.roles.cache.get(roleId);
            if (!role) {
                this.bot.logger.warn(`[LEADERBOARD] Nie znaleziono roli ${roleId} w gildii ${guild.name}`);
                return;
            }

            const member = await guild.members.fetch(userId).catch(() => null);
            if (!member) {
                this.bot.logger.warn(`[LEADERBOARD] Nie znaleziono członka ${userId} w gildii ${guild.name}`);
                return;
            }

            const previousWinners = await db
                .prepare(
                    `
                SELECT userId FROM leaderboard_roles 
                WHERE guildId = ? AND role_type = ? AND role_id = ?
                ORDER BY awarded_at DESC
            `,
                )
                .all(guild.id, roleType, roleId);

            for (const prevWinner of previousWinners) {
                const prevMember = await guild.members.fetch(prevWinner.userId).catch(() => null);
                if (prevMember && prevMember.roles.cache.has(roleId)) {
                    await prevMember.roles.remove(role);
                    this.bot.logger.info(
                        `[LEADERBOARD] Usunięto rolę ${role.name} od ${prevMember.user.tag} w ${guild.name}`,
                    );
                }
            }

            if (!member.roles.cache.has(roleId)) {
                await member.roles.add(role);
                const unit = type === 'voice' ? 'minut głosowych' : 'wiadomości';
                this.bot.logger.info(
                    `[LEADERBOARD] Nadano rolę ${role.name} dla ${member.user.tag} w ${guild.name} (${roleType}, ${value} ${unit})`,
                );
            }

            await db
                .prepare(
                    `
                INSERT INTO leaderboard_roles 
                (guildId, userId, role_type, role_id, period, awarded_at)
                VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON DUPLICATE KEY UPDATE
                    role_id = VALUES(role_id),
                    awarded_at = CURRENT_TIMESTAMP
            `,
                )
                .run(guild.id, userId, roleType, roleId, period);
        } catch (error) {
            this.bot.logger.error(
                `[LEADERBOARD] Błąd przyznawania roli ${roleType} użytkownikowi ${userId} w gildii ${guild.name}:`,
                error,
            );
        }
    }

    getTodayDateWarsaw() {
        return getWarsawDateString(new Date());
    }

    getYesterdayDateWarsaw() {
        const now = new Date();
        const yesterday = new Date(now.getTime());
        yesterday.setDate(yesterday.getDate() - 1);
        return getWarsawDateString(yesterday);
    }

    formatDatePolish(dateStr) {
        const date = new Date(dateStr + 'T00:00:00+01:00');
        return date.toLocaleDateString('pl-PL', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
            timeZone: 'Europe/Warsaw',
        });
    }

    getWeekNumber(date) {
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
    }

    formatVoiceTime(totalMinutes) {
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        if (hours > 0) {
            return `${hours}h ${minutes}m`;
        }
        return `${minutes}m`;
    }

    stop() {
        if (this.cronJob) {
            this.cronJob.stop();
            this.bot.logger.info('[LEADERBOARD] System codziennych topek zatrzymany');
        }
    }
}

module.exports = LeaderboardHandler;

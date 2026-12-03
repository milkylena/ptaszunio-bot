const instance = require('../../../config/instance');

const db = require('../../../utils/mysql');
const { marked } = require('marked');
const { request } = require('undici');

function isValidUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        new URL(url);
        return true;
    } catch {
        return false;
    }
}

function isValidImageUrl(url) {
    if (!url || typeof url !== 'string') return false;
    try {
        const urlObj = new URL(url);
        return (
            (urlObj.protocol === 'http:' || urlObj.protocol === 'https:') &&
            /\.(jpeg|jpg|gif|png|webp)$/i.test(urlObj.pathname)
        );
    } catch {
        return false;
    }
}

function escapeHtml(text) {
    if (typeof text !== 'string') return text;
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function replaceAdVariablesInText(content, guild) {
    if (!content || !guild) return content;
    return content
        .replace(/{{server}}/gi, guild.name)
        .replace(/{{server\.id}}/gi, guild.id)
        .replace(/{{server\.members}}/gi, guild.memberCount?.toString() || '0')
        .replace(/{{server\.boosts}}/gi, guild.premiumSubscriptionCount?.toString() || '0')
        .replace(/{{server\.icon}}/gi, guild.iconURL({ dynamic: true }) || '')
        .replace(/{{server\.createdAt}}/gi, guild.createdAt?.toLocaleDateString('pl-PL') || '');
}

async function fetchTeamMembers(bot) {
    const teamMembers = [];
    for (const member of instance.team) {
        try {
            const user = await bot.users.fetch(member.userId);
            teamMembers.push({
                userId: member.userId,
                name: user.username,
                role: member.role,
                avatar: user.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }),
            });
        } catch (error) {
            console.warn(
                `[WEB_WARN] Nie udało się pobrać danych użytkownika ${member.userId} dla teamMembers:`,
                error.message,
            );
            teamMembers.push({
                userId: member.userId,
                name: `Nieznany Użytkownik (${member.userId})`,
                role: member.role,
                avatar: 'https://cdn.discordapp.com/embed/avatars/0.png',
            });
        }
    }
    return teamMembers;
}

async function enrichAd(ad, category, bot) {
    let enriched = {
        ...ad,
        category,
        isPremium: false,
        name: ad.name || (category === 'serwery' ? 'Brak nazwy serwera' : 'Brak nazwy bota'),
        icon: ad.icon || 'https://via.placeholder.com/128/1a1a22/e0e0e0?text=?',
        content: ad.content || 'Brak opisu.',
        contentHtml: ad.content || 'Brak opisu.',
        short_descriptionHtml: ad.short_description || 'Brak krótkiego opisu.',
        invite: ad.invite || '#',
        memberCount: 'N/A',
        onlineMembers: 'N/A',
        boostCount: 'N/A',
        total_votes: ad.total_votes || 0,
        createdAt: 'Brak danych',
        activeServers: 'N/A',
        serverCountSource: 'unknown',
        bannerUrl: null,
        tags: Array.isArray(ad.tags)
            ? ad.tags
            : typeof ad.tags === 'string'
              ? ad.tags
                    .split(',')
                    .map((t) => t.trim())
                    .filter(Boolean)
              : [],
        show_stats: ad.show_stats || 0,
        customColor: ad.color,
        customImage: ad.image,
        customLink: ad.customLink,
    };

    try {
        const premiumCheckId = category === 'serwery' ? ad.id : ad.clientId;
        if (premiumCheckId) {
            const premium = await db.queryOne(
                'SELECT 1 FROM premium WHERE guildId = ? AND (expiresAt IS NULL OR expiresAt = 0 OR expiresAt > ?)',
                [premiumCheckId, Date.now()],
            );
            enriched.isPremium = !!premium;
        }

        if (category === 'serwery') {
            const guildIdToFetch = ad.id;
            const guild = guildIdToFetch ? bot.guilds.cache.get(guildIdToFetch) : null;
            const dbGuildData = guildIdToFetch
                ? await db.queryOne('SELECT * FROM guilds WHERE guildId = ?', [guildIdToFetch])
                : null;

            enriched.name = guild?.name || dbGuildData?.name || ad.name || 'Brak nazwy serwera';
            enriched.icon =
                guild?.iconURL({ dynamic: true, size: 128 }) ||
                dbGuildData?.icon ||
                ad.icon ||
                'https://via.placeholder.com/128/4a5568/ffffff?text=S';

            let currentContent = ad.content || dbGuildData?.desc || 'Brak opisu.';
            if (enriched.isPremium && guild) currentContent = replaceAdVariablesInText(currentContent, guild);
            try {
                enriched.content = marked.parse(currentContent || '');
            } catch {
                enriched.content = currentContent;
            }

            try {
                enriched.invite = ad.invite || dbGuildData?.invite || '#';
            } catch {
                enriched.invite = '#';
            }

            if (guild) {
                enriched.memberCount = guild.memberCount || 0;
                try {
                    if (guild.widgetEnabled) guild.setWidgetSettings({ enabled: true, channel: null });
                } catch {}
                try {
                    const widget = await (
                        await request(`https://discord.com/api/guilds/${guild.id}/widget.json`)
                    ).body.json();
                    enriched.onlineMembers = widget?.presence_count || 0;
                } catch {
                    enriched.onlineMembers = 0;
                }
                enriched.boostCount = guild.premiumSubscriptionCount || 0;
            }
        } else if (category === 'boty') {
            const botClientId = ad.clientId;
            if (botClientId) {
                try {
                    let userDiscord =
                        bot.users.cache.get(botClientId) || (await bot.users.fetch(botClientId, { force: true }));
                    enriched.name = userDiscord?.username || ad.name || botClientId || 'Brak nazwy bota';
                    enriched.icon =
                        userDiscord?.displayAvatarURL({ dynamic: true, size: 128, format: 'png' }) ||
                        ad.icon ||
                        'https://via.placeholder.com/128/8b5cf6/ffffff?text=B';
                    enriched.createdAt = userDiscord?.createdAt
                        ? userDiscord.createdAt.toLocaleDateString('pl-PL')
                        : ad.createdAt || 'Brak danych';
                } catch {
                    enriched.name = ad.name || botClientId || 'Brak nazwy bota (błąd API Discord)';
                    enriched.icon = ad.icon || 'https://via.placeholder.com/128/8b5cf6/ffffff?text=B';
                }
            }
            let currentContentBot = ad.content || 'Brak opisu.';
            try {
                enriched.content = marked.parse(currentContentBot || '');
            } catch {
                enriched.content = currentContentBot;
            }
            enriched.invite =
                ad.invite ||
                (botClientId
                    ? `https://discord.com/oauth2/authorize?client_id=${botClientId}&permissions=0&scope=bot%20applications.commands`
                    : '#');
        }
    } catch {}

    if (enriched.isPremium && enriched.customImage && isValidImageUrl(enriched.customImage)) {
        enriched.bannerUrl = enriched.customImage;
    }

    return enriched;
}

async function getGrowthChartData(bot, days = 7) {
    try {
        const data = [];
        const now = Date.now();
        for (let i = days - 1; i >= 0; i--) {
            const date = new Date(now - i * 24 * 60 * 60 * 1000);
            const dateStr = date.toISOString().split('T')[0];
            const startOfDay = new Date(dateStr).getTime();
            const endOfDay = startOfDay + 24 * 60 * 60 * 1000;

            const activeGuilds =
                (
                    await db.queryOne(
                        `
        SELECT COUNT(DISTINCT guildId) as count
        FROM guilds
        WHERE guildId IN (
          SELECT guildId FROM guild_join_log 
          WHERE joined_at <= ? AND (left_at IS NULL OR left_at > ?)
        )
      `,
                        [endOfDay, startOfDay],
                    )
                )?.count || 0;

            const newUsers =
                (
                    await db.queryOne(
                        `
        SELECT COUNT(DISTINCT userId) as count
        FROM user_levels
        WHERE termsAcceptedAt BETWEEN ? AND ?
      `,
                        [startOfDay, endOfDay],
                    )
                )?.count || 0;

            const votes =
                (
                    await db.queryOne(
                        `
        SELECT COUNT(*) as count
        FROM user_votes_cooldown
        WHERE lastVoted BETWEEN ? AND ?
      `,
                        [startOfDay, endOfDay],
                    )
                )?.count || 0;

            data.push({ date: dateStr, activeGuilds, newUsers, votes, timestamp: startOfDay });
        }
        return data;
    } catch (error) {
        const sample = [];
        const now = Date.now();
        for (let i = 6; i >= 0; i--) {
            const date = new Date(now - i * 24 * 60 * 60 * 1000);
            const dateStr = date.toISOString().split('T')[0];
            sample.push({
                date: dateStr,
                activeGuilds: Math.floor(Math.random() * 50) + 100,
                newUsers: Math.floor(Math.random() * 20) + 10,
                votes: Math.floor(Math.random() * 100) + 50,
                timestamp: date.getTime(),
            });
        }
        return sample;
    }
}

async function getHourlyActivityData(bot) {
    try {
        const hourlyData = Array(24)
            .fill(0)
            .map((_, hour) => ({ hour, count: 0 }));
        const votesByHour = await db.query(
            `
      SELECT 
        HOUR(FROM_UNIXTIME(lastVoted / 1000)) as hour,
        COUNT(*) as count
      FROM user_votes_cooldown
      WHERE lastVoted > ?
      GROUP BY hour
      ORDER BY hour
    `,
            [Date.now() - 7 * 24 * 60 * 60 * 1000],
        );
        votesByHour.forEach((row) => {
            const hour = parseInt(row.hour);
            if (!isNaN(hour) && hour >= 0 && hour < 24) hourlyData[hour].count = row.count || 0;
        });
        return hourlyData;
    } catch (error) {
        return Array(24)
            .fill(0)
            .map((_, hour) => ({ hour, count: Math.floor(Math.random() * 50) + 20 }));
    }
}

module.exports = {
    isValidUrl,
    isValidImageUrl,
    escapeHtml,
    replaceAdVariablesInText,
    fetchTeamMembers,
    enrichAd,
    getGrowthChartData,
    getHourlyActivityData,
};

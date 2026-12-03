const express = require('express');
const router = express.Router();
const db = require('../../../../utils/mysql');
const { createEnsureAuthenticatedMiddleware, verifyRealTimePermissions } = require('../../services/security');
const { enrichAd } = require('../../services/shared');

module.exports = (bot) => {
    const ensureAuthenticated = createEnsureAuthenticatedMiddleware();

    async function fetchIdSet(sql, params) {
        try {
            const rows = await db.query(sql, params);
            return new Set((rows || []).map((row) => String(row.guildId)));
        } catch {
            return new Set();
        }
    }

    async function fetchActiveModuleCounts(guildIds) {
        if (!guildIds.length) return new Map();
        const placeholders = guildIds.map(() => '?').join(',');

        const guildRows = await db.query(
            `SELECT guildId, welcomeChannel, goodbyeChannel, welcome_dm_enabled, proposalChannel, partnerships_channel,
                autoroleId, logsChannel, autoVoiceChannel, boostChannel, statsChannel
             FROM guilds
             WHERE guildId IN (${placeholders})`,
            guildIds,
        );
        const guildRowById = new Map((guildRows || []).map((row) => [String(row.guildId), row]));

        const aiChat = await fetchIdSet(
            `SELECT guildId FROM guild_ai_chat_settings WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );
        const activity = await fetchIdSet(
            `SELECT DISTINCT guildId FROM activity_channels WHERE guildId IN (${placeholders})`,
            guildIds,
        );
        const sticky = await fetchIdSet(
            `SELECT guildId FROM guild_sticky_messages WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );
        const levels = await fetchIdSet(
            `SELECT guildId FROM guild_level_settings WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );
        const voiceLeaderboard = await fetchIdSet(
            `SELECT guildId FROM voice_leaderboard_settings WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );
        const leaderboard = await fetchIdSet(
            `SELECT guildId FROM leaderboard_settings WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );
        const verification = await fetchIdSet(
            `SELECT guildId FROM verification_settings WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );
        const antiRaid = await fetchIdSet(
            `SELECT guildId FROM anti_raid_config WHERE enabled = 1 AND guildId IN (${placeholders})`,
            guildIds,
        );

        const ticketRows = await db.query(
            `SELECT guildId, transcriptChannelId, claimEnabled FROM ticket_settings WHERE guildId IN (${placeholders})`,
            guildIds,
        );
        const tickets = new Set(
            (ticketRows || [])
                .filter((row) => row.transcriptChannelId || Number(row.claimEnabled) === 1)
                .map((row) => String(row.guildId)),
        );

        const bumpRows = await db.query(
            `SELECT guildId, bottype, channelId, roleId FROM bump_settings WHERE guildId IN (${placeholders})`,
            guildIds,
        );
        const bumpDisboard = new Set();
        const bumpPtaszunio = new Set();
        for (const row of bumpRows || []) {
            const enabled = !!(row.channelId || row.roleId);
            if (!enabled) continue;
            if (row.bottype === 'disboard') bumpDisboard.add(String(row.guildId));
            if (row.bottype === 'ptaszunio') bumpPtaszunio.add(String(row.guildId));
        }

        const counts = new Map();
        for (const guildId of guildIds) {
            const row = guildRowById.get(String(guildId)) || {};
            let count = 0;
            if (row.welcomeChannel) count += 1;
            if (row.goodbyeChannel) count += 1;
            if (row.welcome_dm_enabled) count += 1;
            if (row.proposalChannel) count += 1;
            if (row.partnerships_channel) count += 1;
            if (row.autoroleId) count += 1;
            if (row.logsChannel) count += 1;
            if (row.autoVoiceChannel) count += 1;
            if (row.boostChannel) count += 1;
            if (row.statsChannel) count += 1;
            if (aiChat.has(String(guildId))) count += 1;
            if (activity.has(String(guildId))) count += 1;
            if (sticky.has(String(guildId))) count += 1;
            if (levels.has(String(guildId))) count += 1;
            if (voiceLeaderboard.has(String(guildId))) count += 1;
            if (leaderboard.has(String(guildId))) count += 1;
            if (verification.has(String(guildId))) count += 1;
            if (antiRaid.has(String(guildId))) count += 1;
            if (tickets.has(String(guildId))) count += 1;
            if (bumpDisboard.has(String(guildId))) count += 1;
            if (bumpPtaszunio.has(String(guildId))) count += 1;
            counts.set(String(guildId), count);
        }

        return counts;
    }

    router.get('/dashboard', ensureAuthenticated, async (req, res) => {
        try {
            const userGuilds = req.user.guilds || [];
            const guildsData = [];

            if (req.user && !req.user.avatarURL) {
                try {
                    const defaultAvatarIndex =
                        req.user.discriminator === '0'
                            ? (BigInt(req.user.id) >> 22n) % 6n
                            : parseInt(req.user.discriminator) % 5;
                    req.user.avatarURL = req.user.avatar
                        ? `https://cdn.discordapp.com/avatars/${req.user.id}/${req.user.avatar}.${req.user.avatar.startsWith('a_') ? 'gif' : 'png'}?size=128`
                        : `https://cdn.discordapp.com/embed/avatars/${defaultAvatarIndex}.png?size=128`;
                } catch {}
            }

            for (const userGuild of userGuilds) {
                const perms = new (require('discord.js').PermissionsBitField)(BigInt(userGuild.permissions || 0));
                const userCanManage = perms.has(require('discord.js').PermissionsBitField.Flags.ManageGuild);
                const botIsOn = bot.guilds.cache.has(userGuild.id);

                let hasDashboardAccess = userCanManage;
                if (botIsOn) {
                    hasDashboardAccess = await verifyRealTimePermissions(req.user.id, userGuild.id, bot);
                }

                if (hasDashboardAccess) {
                    guildsData.push({
                        id: userGuild.id,
                        name: userGuild.name,
                        icon: userGuild.icon
                            ? `https://cdn.discordapp.com/icons/${userGuild.id}/${userGuild.icon}.png?size=128`
                            : null,
                        botIsOn,
                        stats: {
                            activeModules: 0,
                            boostCount: userGuild.premiumSubscriptionCount,
                            memberCount: bot.guilds.cache.get(userGuild.id)?.memberCount || 0,
                        },
                    });
                }
            }

            const activeModuleCounts = await fetchActiveModuleCounts(guildsData.map((g) => g.id));
            for (const guild of guildsData) {
                guild.stats.activeModules = guild.botIsOn ? activeModuleCounts.get(String(guild.id)) || 0 : 0;
            }

            guildsData.sort((a, b) => b.botIsOn - a.botIsOn || a.name.localeCompare(b.name));

            res.locals.settingsPageExists = true;
            res.render('dashboard/index', {
                pageTitle: 'Dashboard - Moje Serwery',
                favicon: bot.user.displayAvatarURL(),
                guilds: guildsData,
                currentAd: null,
                user: req.user,
                isAdmin: res.locals.isAdmin,
                bot,
            });
        } catch (error) {
            console.error('[WEB_ERROR] Error in /dashboard route:', error.stack);
            req.flash && req.flash('error_msg', 'Wystąpił błąd podczas ładowania dashboardu.');
            res.redirect('/');
        }
    });

    router.get('/dashboard/server/:guildId', ensureAuthenticated, async (req, res) => {
        const guildId = req.params.guildId;
        res.redirect(`/dashboard/${guildId}`);
    });

    return router;
};
